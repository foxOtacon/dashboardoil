<?php
declare(strict_types=1);

date_default_timezone_set('Asia/Bangkok');

if (
    PHP_SAPI !== 'cli' &&
    !ini_get('zlib.output_compression') &&
    isset($_SERVER['HTTP_ACCEPT_ENCODING']) &&
    strpos((string)$_SERVER['HTTP_ACCEPT_ENCODING'], 'gzip') !== false
) {
    ob_start('ob_gzhandler');
}

header('Content-Type: application/json; charset=utf-8');

require_once dirname(__DIR__) . '/DatabaseClient.php';
require_once dirname(__DIR__) . '/includes/cache.php';
require_once dirname(__DIR__) . '/includes/fleet_merge.php';

function auditCleanStr($val): string
{
    if ($val === null) {
        return '';
    }
    return trim((string)$val);
}

function auditToFloat($val): float
{
    if ($val === null || $val === '') {
        return 0.0;
    }
    if (is_numeric($val)) {
        return (float)$val;
    }
    $cleaned = str_replace([',', ' '], '', (string)$val);
    return is_numeric($cleaned) ? (float)$cleaned : 0.0;
}

function auditNormalizePlate(string $plate): string
{
    $p = mb_strtolower(trim($plate), 'UTF-8');
    $p = preg_replace('/[\s\-]+/u', '', $p) ?? $p;
    return $p;
}

function auditNormalizeTime(string $raw): string
{
    $s = trim($raw);
    if ($s === '' || $s === '-') {
        return '00:00:00';
    }
    if (preg_match('/(\d{1,2}):(\d{2})(?::(\d{2}))?/', $s, $m)) {
        return sprintf('%02d:%02d:%02d', (int)$m[1], (int)$m[2], isset($m[3]) && $m[3] !== '' ? (int)$m[3] : 0);
    }
    return '00:00:00';
}

function auditNormalizePerson(string $raw): string
{
    $s = preg_replace('/\s+/u', ' ', trim($raw)) ?? trim($raw);
    return ($s === '' || $s === '-') ? '' : $s;
}

function auditFormatCarId(string $raw): string
{
    $s = trim($raw);
    if ($s === '' || $s === '-') {
        return '-';
    }
    if (ctype_digit($s)) {
        return str_pad($s, 3, '0', STR_PAD_LEFT);
    }
    return $s;
}

function auditThaiMonthShort(int $m): string
{
    $months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    return $months[max(1, min(12, $m)) - 1];
}

function auditFormatMonthLabel(string $ym): string
{
    if (strlen($ym) < 7) {
        return $ym;
    }
    $y = (int)substr($ym, 0, 4);
    $m = (int)substr($ym, 5, 2);
    return auditThaiMonthShort($m) . ' ' . substr((string)($y + 543), -2);
}

function auditParsePlanDate(?string $raw): string
{
    if ($raw === null || trim($raw) === '') {
        return '';
    }
    $s = str_replace(' ', 'T', trim($raw));
    return strlen($s) >= 10 ? substr($s, 0, 10) : '';
}

function auditNormalizeFuelCategory(string $raw): string
{
    $s = preg_replace('/\s+/u', ' ', trim($raw)) ?? trim($raw);
    if ($s === '' || $s === '-') {
        return 'ไม่ระบุ';
    }
    $lower = mb_strtolower($s, 'UTF-8');
    if (strpos($lower, 'diesel') !== false || strpos($lower, 'ดีเซล') !== false) {
        return 'Diesel';
    }
    if (strpos($lower, 'e85') !== false) {
        return 'Gasohol E85';
    }
    if (strpos($lower, 'e20') !== false) {
        return 'Gasohol E20';
    }
    if (
        (strpos($lower, 'gasohol') !== false || strpos($lower, 'แก๊สโซฮอล') !== false || strpos($lower, 'g91') !== false) &&
        strpos($lower, '91') !== false
    ) {
        return 'Gasohol 91';
    }
    if (
        (strpos($lower, 'gasohol') !== false || strpos($lower, 'แก๊สโซฮอล') !== false || strpos($lower, 'g95') !== false) &&
        strpos($lower, '95') !== false
    ) {
        return 'Gasohol 95';
    }
    return $s;
}

function auditTopCountKey(array $counts): string
{
    if ($counts === []) {
        return '';
    }
    arsort($counts);
    return (string)array_key_first($counts);
}

try {
    $tz = new DateTimeZone('Asia/Bangkok');

    $mode = trim((string)($_GET['mode'] ?? '4m'));
    if (!in_array($mode, ['4m', 'this_month', '3m', 'ytd', 'all', 'date_range', 'month_range', 'year'], true)) {
        $mode = '4m';
    }
    $forceRefresh = (string)($_GET['refresh'] ?? '') === '1';

    $rawStart = trim((string)($_GET['start'] ?? ''));
    $rawEnd = trim((string)($_GET['end'] ?? $rawStart));
    $rawStartMonth = trim((string)($_GET['start_month'] ?? ''));
    $rawEndMonth = trim((string)($_GET['end_month'] ?? $rawStartMonth));
    $rawYear = trim((string)($_GET['year'] ?? ''));

    $cacheKey = 'audit_4m_v4|' . $mode . '|' . $rawStart . '|' . $rawEnd . '|' . $rawStartMonth . '|' . $rawEndMonth . '|' . $rawYear;
    if (!$forceRefresh) {
        $cached = FuelCache::get($cacheKey, 180);
        if ($cached !== null) {
            header('Cache-Control: private, max-age=60');
            header('ETag: ' . $cached['etag']);
            header('X-Cache: HIT');
            $ifNoneMatch = trim((string)($_SERVER['HTTP_IF_NONE_MATCH'] ?? ''));
            if ($ifNoneMatch !== '' && $ifNoneMatch === $cached['etag']) {
                http_response_code(304);
                exit;
            }
            echo $cached['body'];
            exit;
        }
    }

    $db = DatabaseClient::fromConfig(dirname(__DIR__) . '/config.php');
    $txnDateCol = DatabaseClient::col('วันที่ทำรายการ');

    // หาวันแรกสุดและล่าสุดในระบบเพื่อสร้างช่วงเวลาและรายการปีที่มีข้อมูลจริง
    $edgeJobs = [
        'latest' => [
            'table' => 'ser_fleet_card',
            'query' => [
                'select' => 'id,' . $txnDateCol,
                'order' => $txnDateCol . '.desc,id.desc',
            ],
            'pageSize' => 1,
            'maxPages' => 1,
        ],
        'earliest' => [
            'table' => 'ser_fleet_card',
            'query' => [
                'select' => 'id,' . $txnDateCol,
                $txnDateCol => 'gte.2020-01-01',
                'order' => $txnDateCol . '.asc,id.asc',
            ],
            'pageSize' => 1,
            'maxPages' => 1,
        ],
    ];
    $edges = $db->selectAllParallel($edgeJobs, 2);

    $today = new DateTimeImmutable('today', $tz);
    $latestDataDateStr = !empty($edges['latest'][0]['วันที่ทำรายการ'])
        ? substr(auditCleanStr($edges['latest'][0]['วันที่ทำรายการ']), 0, 10)
        : $today->format('Y-m-d');
    $earliestDataDateStr = !empty($edges['earliest'][0]['วันที่ทำรายการ'])
        ? substr(auditCleanStr($edges['earliest'][0]['วันที่ทำรายการ']), 0, 10)
        : $latestDataDateStr;

    $latestDt = DateTimeImmutable::createFromFormat('!Y-m-d', $latestDataDateStr, $tz) ?: $today;
    $earliestDt = DateTimeImmutable::createFromFormat('!Y-m-d', $earliestDataDateStr, $tz) ?: $latestDt;
    $latestMonthStart = $latestDt->modify('first day of this month');
    $latestMonthEnd = $latestDt->modify('last day of this month');

    $minYear = (int)$earliestDt->format('Y');
    $maxYear = max((int)$latestDt->format('Y'), (int)$today->format('Y'));
    $availableYears = [];
    for ($y = $maxYear; $y >= $minYear; $y--) {
        $availableYears[] = $y;
    }

    if ($mode === 'date_range') {
        $parsedStart = DateTimeImmutable::createFromFormat('!Y-m-d', $rawStart, $tz);
        $parsedEnd = DateTimeImmutable::createFromFormat('!Y-m-d', $rawEnd, $tz);
        if (!$parsedStart || !$parsedEnd) {
            throw new InvalidArgumentException('รูปแบบวันที่ไม่ถูกต้อง กรุณาเลือกวันเริ่มต้นและวันสิ้นสุด');
        }
        if ($parsedStart > $parsedEnd) {
            $tmp = $parsedStart;
            $parsedStart = $parsedEnd;
            $parsedEnd = $tmp;
        }
        $startDt = $parsedStart;
        $endDt = $parsedEnd;
        $rangeLabel = 'กรองตามช่วงวัน';
    } elseif ($mode === 'month_range') {
        $pStartM = preg_match('/^\d{4}-\d{2}$/', $rawStartMonth)
            ? DateTimeImmutable::createFromFormat('!Y-m-d', $rawStartMonth . '-01', $tz)
            : false;
        $pEndM = preg_match('/^\d{4}-\d{2}$/', $rawEndMonth)
            ? DateTimeImmutable::createFromFormat('!Y-m-d', $rawEndMonth . '-01', $tz)
            : $pStartM;
        if (!$pStartM || !$pEndM) {
            throw new InvalidArgumentException('รูปแบบเดือนไม่ถูกต้อง กรุณาเลือกเดือนและปี');
        }
        if ($pStartM > $pEndM) {
            $tmp = $pStartM;
            $pStartM = $pEndM;
            $pEndM = $tmp;
        }
        $startDt = $pStartM->modify('first day of this month');
        $endDt = $pEndM->modify('last day of this month');
        $m1Label = auditFormatMonthLabel($startDt->format('Y-m'));
        $m2Label = auditFormatMonthLabel($endDt->format('Y-m'));
        $rangeLabel = $m1Label === $m2Label ? "ประจำเดือน {$m1Label}" : "ช่วงเดือน {$m1Label} – {$m2Label}";
    } elseif ($mode === 'year') {
        $yr = ctype_digit($rawYear) ? (int)$rawYear : (int)$latestDt->format('Y');
        if ($yr > 2400) {
            $yr -= 543;
        }
        if ($yr < 2015 || $yr > 2100) {
            throw new InvalidArgumentException('ปีที่เลือกไม่ถูกต้อง');
        }
        $startDt = DateTimeImmutable::createFromFormat('!Y-m-d', "{$yr}-01-01", $tz);
        $endDt = DateTimeImmutable::createFromFormat('!Y-m-d', "{$yr}-12-31", $tz);
        $rangeLabel = 'ประจำปี ' . ($yr + 543) . " ({$yr})";
    } elseif ($mode === 'this_month') {
        $startDt = $latestMonthStart;
        $endDt = $latestMonthEnd;
        $rangeLabel = 'เดือนล่าสุด (' . auditFormatMonthLabel($latestDt->format('Y-m')) . ')';
    } elseif ($mode === '3m') {
        $startDt = $latestMonthStart->modify('-2 months');
        $endDt = $latestMonthEnd;
        $rangeLabel = '3 เดือนล่าสุด';
    } elseif ($mode === 'ytd') {
        $yr = (int)$latestDt->format('Y');
        $startDt = DateTimeImmutable::createFromFormat('!Y-m-d', "{$yr}-01-01", $tz);
        $endDt = $latestMonthEnd;
        $rangeLabel = 'ปีนี้ ' . ($yr + 543) . ' (YTD)';
    } elseif ($mode === 'all') {
        $startDt = $earliestDt;
        $endDt = $latestMonthEnd;
        $rangeLabel = 'ข้อมูลทั้งหมดในระบบ';
    } else {
        // Default: ย้อนหลัง 4 เดือน (4 เดือนล่าสุดรวมเดือนปัจจุบัน)
        $startDt = $latestMonthStart->modify('-3 months');
        $endDt = $latestMonthEnd;
        $rangeLabel = 'ย้อนหลัง 4 เดือนล่าสุด';
    }

    $startDate = $startDt->format('Y-m-d');
    $endDate = $endDt->format('Y-m-d');
    $seedStartDate = $startDt->modify('-45 days')->format('Y-m-d');
    $seedEndDate = $startDt->modify('-1 day')->format('Y-m-d');

    $fleetSelect = implode(',', [
        'id',
        '"วันที่ทำรายการ"',
        '"เวลาที่ทำรายการ"',
        '"วันที่เรียกเก็บเงิน"',
        '"ทะเบียนรถ"',
        '"หมายเลขบัตรฟลีทการ์ด"',
        '"วงเงินบัตรต่อเดือน-บา"',
        '"เลขที่ใบกำกับภาษี"',
        '"ชื่อสถานีบริการน้ำมัน"',
        '"สาขาที่สถานี"',
        '"จำนวนเงินก่อนภาษีมูลค"',
        '"ภาษีมูลค่าเพิ่ม - บาท"',
        '"จำนวนเงินรวมภาษีมูลค่"',
        '"ประเภทน้ำมัน"',
        '"จำนวนลิตร"',
        '"เลขกิโลเมตร"',
        '"หลักฐานใบเสร็จ"',
    ]);

    $planStartCol = DatabaseClient::col('วันที่แพลนงาน (เริ่ม)');
    $planSelect = '"วันที่แพลนงาน (เริ่ม)","ทะเบียนรถยนต์","CAR ID","พนักงานบริการ1","พนักงานบริการ2","สาขา","รีพอร์ต"';

    $jobs = [
        'fleet_main' => [
            'table' => 'ser_fleet_card',
            'query' => [
                'select' => $fleetSelect,
                $txnDateCol => [
                    'gte.' . $startDate,
                    'lte.' . $endDate,
                ],
                'order' => $txnDateCol . '.asc,"เวลาที่ทำรายการ".asc,id.asc',
            ],
            'pageSize' => 1000,
            'maxPages' => 25,
        ],
        'fleet_seed' => [
            'table' => 'ser_fleet_card',
            'query' => [
                'select' => 'id,"วันที่ทำรายการ","เวลาที่ทำรายการ","ทะเบียนรถ","หมายเลขบัตรฟลีทการ์ด","เลขกิโลเมตร","จำนวนลิตร","จำนวนเงินรวมภาษีมูลค่"',
                $txnDateCol => [
                    'gte.' . $seedStartDate,
                    'lte.' . $seedEndDate,
                ],
                'order' => $txnDateCol . '.asc,"เวลาที่ทำรายการ".asc,id.asc',
            ],
            'pageSize' => 1000,
            'maxPages' => 5,
        ],
        'plans_main' => [
            'table' => 'ser_plans',
            'query' => [
                'select' => $planSelect,
                $planStartCol => [
                    'gte.' . $startDate . 'T00:00:00',
                    'lte.' . $endDate . 'T23:59:59',
                ],
            ],
            'pageSize' => 1000,
            'maxPages' => 25,
        ],
    ];

    $fetched = $db->selectAllParallel($jobs, 2);
    $rawFleetRows = $fetched['fleet_main'] ?? [];
    $rawSeedRows = $fetched['fleet_seed'] ?? [];
    $planRows = $fetched['plans_main'] ?? [];

    // รวมรายการเติมน้ำมันของบัตรฟลีทการ์ดใบเดียวกันที่ห่างกันไม่เกิน 10 นาที ให้เป็นการเติมครั้งเดียวกัน
    $fleetRows = mergeFleetCardSessions($rawFleetRows, 10);
    $seedRows = mergeFleetCardSessions($rawSeedRows, 10);
    $mergedSessionsCount = 0;
    foreach ($fleetRows as $frTmp) {
        if ((int)($frTmp['_merged_count'] ?? 1) > 1) {
            $mergedSessionsCount++;
        }
    }

    // ชื่อประจำรถเพิ่มเติม (สอดคล้องกับ api/fuel.php)
    $plateOwnerNames = [
        auditNormalizePlate('5กฮ6260') => 'qa',
        auditNormalizePlate('กพ5673') => 'รถส่วนตัวพี่ตั้ม',
        auditNormalizePlate('6กข9070') => 'qa',
        auditNormalizePlate('6กณ2443') => 'รถผู้บริหารคุณท็อป',
        auditNormalizePlate('1ฒห5665') => 'ช่างเก๋ ชะอำ',
    ];

    // สร้างข้อมูลเมตาของรถและคนขับจาก ser_plans
    $vehPlanMeta = [];
    $driverByVehDate = [];
    $driverByVehMonth = [];
    $dayJobsCount = [];

    foreach ($planRows as $p) {
        $pDate = auditParsePlanDate($p['วันที่แพลนงาน (เริ่ม)'] ?? null);
        $pMonth = strlen($pDate) >= 7 ? substr($pDate, 0, 7) : '';
        $plRaw = auditCleanStr($p['ทะเบียนรถยนต์'] ?? '');
        if ($plRaw === '' || $plRaw === '-') {
            continue;
        }
        $pk = auditNormalizePlate($plRaw);
        $carId = auditFormatCarId(auditCleanStr($p['CAR ID'] ?? ''));
        $branch = auditCleanStr($p['สาขา'] ?? '') ?: 'ไม่ระบุ';
        $s1 = auditNormalizePerson(auditCleanStr($p['พนักงานบริการ1'] ?? ''));
        $s2 = auditNormalizePerson(auditCleanStr($p['พนักงานบริการ2'] ?? ''));
        $drv = $s1 !== '' ? $s1 : $s2;

        if (!isset($vehPlanMeta[$pk])) {
            $vehPlanMeta[$pk] = [
                'car_id' => '-',
                'branches' => [],
                'drivers' => [],
            ];
        }
        if ($carId !== '-' && $vehPlanMeta[$pk]['car_id'] === '-') {
            $vehPlanMeta[$pk]['car_id'] = $carId;
        }
        $vehPlanMeta[$pk]['branches'][$branch] = ($vehPlanMeta[$pk]['branches'][$branch] ?? 0) + 1;
        if ($drv !== '') {
            $vehPlanMeta[$pk]['drivers'][$drv] = ($vehPlanMeta[$pk]['drivers'][$drv] ?? 0) + 1;
            if ($pDate !== '') {
                $driverByVehDate[$pk . '|' . $pDate][$drv] = ($driverByVehDate[$pk . '|' . $pDate][$drv] ?? 0) + 1;
            }
            if ($pMonth !== '') {
                $driverByVehMonth[$pk . '|' . $pMonth][$drv] = ($driverByVehMonth[$pk . '|' . $pMonth][$drv] ?? 0) + 1;
            }
        }
        if ($pDate !== '') {
            $dayJobsCount[$pk . '|' . $pDate] = ($dayJobsCount[$pk . '|' . $pDate] ?? 0) + 1;
        }
    }

    // รวมรายการฐานเลขไมล์ย้อนหลัง 45 วัน + ช่วงหลัก เพื่อคัดกรองเลขไมล์คีย์ผิดและคำนวณระยะทางรายบิล
    $allByPlate = [];
    foreach ($seedRows as $idx => $sr) {
        $pl = auditCleanStr($sr['ทะเบียนรถ'] ?? '');
        $pk = $pl !== '' ? auditNormalizePlate($pl) : '';
        if ($pk === '') {
            continue;
        }
        $d = substr(auditCleanStr($sr['วันที่ทำรายการ'] ?? ''), 0, 10);
        $t = auditNormalizeTime(auditCleanStr($sr['เวลาที่ทำรายการ'] ?? ''));
        $allByPlate[$pk][] = [
            'role' => 'seed',
            'key' => 'seed:' . $idx,
            'id' => (int)($sr['id'] ?? $idx),
            'date' => $d,
            'time' => $t,
            'ts' => $d !== '' ? (strtotime($d . ' ' . $t) ?: 0) : 0,
            'odo' => (int)round(auditToFloat($sr['เลขกิโลเมตร'] ?? 0)),
            'liters' => auditToFloat($sr['จำนวนลิตร'] ?? 0),
            'amount' => auditToFloat($sr['จำนวนเงินรวมภาษีมูลค่'] ?? 0),
        ];
    }

    $sameDayCount = [];
    foreach ($fleetRows as $idx => $fr) {
        $pl = auditCleanStr($fr['ทะเบียนรถ'] ?? '');
        $pk = $pl !== '' ? auditNormalizePlate($pl) : '__unknown__';
        $d = substr(auditCleanStr($fr['วันที่ทำรายการ'] ?? ''), 0, 10);
        $t = auditNormalizeTime(auditCleanStr($fr['เวลาที่ทำรายการ'] ?? ''));
        if ($d !== '' && $pk !== '__unknown__') {
            $sameDayCount[$pk . '|' . $d] = ($sameDayCount[$pk . '|' . $d] ?? 0) + 1;
        }
        $allByPlate[$pk][] = [
            'role' => 'main',
            'key' => 'main:' . $idx,
            'id' => (int)($fr['id'] ?? $idx),
            'date' => $d,
            'time' => $t,
            'ts' => $d !== '' ? (strtotime($d . ' ' . $t) ?: 0) : 0,
            'odo' => (int)round(auditToFloat($fr['เลขกิโลเมตร'] ?? 0)),
            'liters' => auditToFloat($fr['จำนวนลิตร'] ?? 0),
            'amount' => auditToFloat($fr['จำนวนเงินรวมภาษีมูลค่'] ?? 0),
        ];
    }

    // คัดกรองเลขไมล์ด้วย Median Deviation รายคัน และคำนวณ delta_km / กม./ลิตร / บาท/กม. รายบิล
    $spanMonths = max(1, (int)ceil(((int)$startDt->diff($endDt)->days + 1) / 30)) + 2;
    $maxOdoDev = max(12000, $spanMonths * 2800);
    $billMetricsByMainKey = [];

    foreach ($allByPlate as $pk => $list) {
        usort($list, static function (array $a, array $b): int {
            $c = strcmp($a['date'], $b['date']);
            if ($c !== 0) {
                return $c;
            }
            $c = strcmp($a['time'], $b['time']);
            if ($c !== 0) {
                return $c;
            }
            return $a['id'] <=> $b['id'];
        });

        $posOdos = [];
        foreach ($list as $it) {
            if ($it['odo'] > 0) {
                $posOdos[] = $it['odo'];
            }
        }
        $medianOdo = null;
        $cntPos = count($posOdos);
        if ($cntPos >= 3) {
            sort($posOdos);
            $mid = intdiv($cntPos, 2);
            $medianOdo = ($cntPos % 2 === 1)
                ? (float)$posOdos[$mid]
                : ($posOdos[$mid - 1] + $posOdos[$mid]) / 2.0;
        }

        $prevValid = null;
        $prevAny = null;
        $pendingLiters = 0.0;
        $pendingAmount = 0.0;
        $pendingBills = 0;

        foreach ($list as $it) {
            $odoValid = ($it['odo'] > 0);
            if ($odoValid && $medianOdo !== null && abs($it['odo'] - $medianOdo) > $maxOdoDev) {
                $odoValid = false;
            }

            $hoursSincePrev = null;
            if ($prevAny !== null && $prevAny['ts'] > 0 && $it['ts'] >= $prevAny['ts']) {
                $hoursSincePrev = round(($it['ts'] - $prevAny['ts']) / 3600.0, 1);
            }

            $deltaKm = null;
            $prevOdo = null;
            $prevDate = '';
            $prevTime = '';
            $kml = null;
            $bpk = null;
            $odoAnomaly = '';
            $effLiters = (float)$it['liters'];
            $effAmount = (float)$it['amount'];
            $mergedMissingBills = 0;

            if ($it['odo'] <= 0) {
                $odoAnomaly = 'missing_odo';
                if ($prevValid !== null) {
                    $pendingLiters += (float)$it['liters'];
                    $pendingAmount += (float)$it['amount'];
                    $pendingBills++;
                }
            } elseif (!$odoValid) {
                $odoAnomaly = 'typo_odo';
                if ($prevValid !== null) {
                    $pendingLiters += (float)$it['liters'];
                    $pendingAmount += (float)$it['amount'];
                    $pendingBills++;
                }
            } elseif ($prevValid !== null) {
                $diff = $it['odo'] - $prevValid['odo'];
                $prevOdo = $prevValid['odo'];
                $prevDate = $prevValid['date'];
                $prevTime = substr($prevValid['time'], 0, 5);
                if ($diff < 0) {
                    $odoAnomaly = 'rollback_odo';
                } elseif ($diff === 0) {
                    $deltaKm = 0;
                    $odoAnomaly = 'zero_delta';
                    $pendingLiters += (float)$it['liters'];
                    $pendingAmount += (float)$it['amount'];
                    $pendingBills++;
                } elseif ($diff > 3500) {
                    $odoAnomaly = 'jump_odo';
                    $pendingLiters = 0.0;
                    $pendingAmount = 0.0;
                    $pendingBills = 0;
                } else {
                    $deltaKm = $diff;
                    $effLiters = (float)$it['liters'] + $pendingLiters;
                    $effAmount = (float)$it['amount'] + $pendingAmount;
                    $mergedMissingBills = $pendingBills;
                    if ($effLiters > 0.0) {
                        $rawKml = $deltaKm / $effLiters;
                        if ($rawKml >= 1.0 && $rawKml <= 45.0) {
                            $kml = round($rawKml, 2);
                            $bpk = $deltaKm > 0 ? round($effAmount / $deltaKm, 2) : null;
                        }
                    }
                    $pendingLiters = 0.0;
                    $pendingAmount = 0.0;
                    $pendingBills = 0;
                }
            }

            if ($it['role'] === 'main') {
                $billMetricsByMainKey[$it['key']] = [
                    'odo_valid' => $odoValid,
                    'odo_anomaly' => $odoAnomaly,
                    'delta_km' => $deltaKm,
                    'prev_odometer' => $prevOdo,
                    'prev_date' => $prevDate,
                    'prev_time' => $prevTime,
                    'hours_since_prev' => $hoursSincePrev,
                    'eff_liters' => round($effLiters, 2),
                    'eff_amount' => round($effAmount, 2),
                    'merged_missing_bills' => $mergedMissingBills,
                    'km_per_liter' => $kml,
                    'baht_per_km' => $bpk,
                ];
            }

            // อัปเดตฐานเลขไมล์เฉพาะกรณีที่เลขไมล์ถูกต้องและไม่ถอยหลัง/กระโดดผิดปกติ
            if ($odoValid) {
                if ($prevValid === null) {
                    $prevValid = $it;
                    $pendingLiters = 0.0;
                    $pendingAmount = 0.0;
                    $pendingBills = 0;
                } elseif ($it['odo'] >= $prevValid['odo'] && ($it['odo'] - $prevValid['odo']) <= 3500) {
                    $prevValid = $it;
                }
            }
            $prevAny = $it;
        }
    }

    // สร้างรายการบิลสำหรับส่งออกให้หน้าเว็บนำไปกรอง/เรียง/วิเคราะห์ได้แบบเรียลไทม์
    $rowsOut = [];
    $vehiclesFilter = [];
    $driversSet = [];
    $branchesSet = [];
    $fuelsSet = [];

    foreach ($fleetRows as $idx => $r) {
        $id = (int)($r['id'] ?? 0);
        $txnDate = substr(auditCleanStr($r['วันที่ทำรายการ'] ?? ''), 0, 10);
        $txnTimeRaw = auditCleanStr($r['เวลาที่ทำรายการ'] ?? '');
        $txnTime = substr(auditNormalizeTime($txnTimeRaw), 0, 5);
        $month = strlen($txnDate) >= 7 ? substr($txnDate, 0, 7) : '';

        $plateRaw = auditCleanStr($r['ทะเบียนรถ'] ?? '');
        $pk = $plateRaw !== '' ? auditNormalizePlate($plateRaw) : '__unknown__';
        $plateDisplay = $plateRaw !== '' ? $plateRaw : 'ไม่ระบุทะเบียน';
        if (isset($plateOwnerNames[$pk]) && strpos($plateDisplay, $plateOwnerNames[$pk]) === false) {
            $plateDisplay .= ' (' . $plateOwnerNames[$pk] . ')';
        }

        $metaV = $vehPlanMeta[$pk] ?? null;
        $carId = $metaV ? $metaV['car_id'] : '-';
        $branch = ($metaV && !empty($metaV['branches'])) ? auditTopCountKey($metaV['branches']) : 'ไม่ระบุสาขา';

        $driver = '';
        if (isset($plateOwnerNames[$pk])) {
            $driver = $plateOwnerNames[$pk];
        } elseif (!empty($driverByVehDate[$pk . '|' . $txnDate])) {
            $driver = auditTopCountKey($driverByVehDate[$pk . '|' . $txnDate]);
        } elseif (!empty($driverByVehMonth[$pk . '|' . $month])) {
            $driver = auditTopCountKey($driverByVehMonth[$pk . '|' . $month]);
        } elseif ($metaV && !empty($metaV['drivers'])) {
            $driver = auditTopCountKey($metaV['drivers']);
        }
        if ($driver === '') {
            $driver = 'ไม่ระบุคนขับ';
        }

        $fuelType = preg_replace('/\s+/u', ' ', auditCleanStr($r['ประเภทน้ำมัน'] ?? '')) ?: 'ไม่ระบุ';
        $fuelCategory = auditNormalizeFuelCategory($fuelType);
        $amount = round(auditToFloat($r['จำนวนเงินรวมภาษีมูลค่'] ?? 0), 2);
        $beforeVat = round(auditToFloat($r['จำนวนเงินก่อนภาษีมูลค'] ?? 0), 2);
        $vat = round(auditToFloat($r['ภาษีมูลค่าเพิ่ม - บาท'] ?? 0), 2);
        $liters = round(auditToFloat($r['จำนวนลิตร'] ?? 0), 3);
        $unitPrice = $liters > 0 ? round($amount / $liters, 2) : 0.0;
        $odometer = (int)round(auditToFloat($r['เลขกิโลเมตร'] ?? 0));

        $bm = $billMetricsByMainKey['main:' . $idx] ?? [
            'odo_valid' => false,
            'odo_anomaly' => 'missing_odo',
            'delta_km' => null,
            'prev_odometer' => null,
            'prev_date' => '',
            'prev_time' => '',
            'hours_since_prev' => null,
            'eff_liters' => round($liters, 2),
            'eff_amount' => $amount,
            'merged_missing_bills' => 0,
            'km_per_liter' => null,
            'baht_per_km' => null,
        ];

        $vehiclesFilter[$pk] = [
            'plate_key' => $pk,
            'plate' => $plateDisplay,
            'car_id' => $carId,
            'branch' => $branch,
        ];
        $driversSet[$driver] = true;
        $branchesSet[$branch] = true;
        $fuelsSet[$fuelCategory] = true;

        $rowsOut[] = [
            'id' => $id,
            'txn_date' => $txnDate,
            'txn_time' => $txnTime,
            'month' => $month,
            'month_label' => auditFormatMonthLabel($month),
            'bill_date' => substr(auditCleanStr($r['วันที่เรียกเก็บเงิน'] ?? ''), 0, 10),
            'car_id' => $carId,
            'plate' => $plateDisplay,
            'plate_key' => $pk,
            'branch' => $branch,
            'driver' => $driver,
            'card_no' => auditCleanStr($r['หมายเลขบัตรฟลีทการ์ด'] ?? ''),
            'monthly_limit' => round(auditToFloat($r['วงเงินบัตรต่อเดือน-บา'] ?? 0), 2),
            'tax_invoice' => auditCleanStr($r['เลขที่ใบกำกับภาษี'] ?? ''),
            'station' => auditCleanStr($r['ชื่อสถานีบริการน้ำมัน'] ?? '') ?: 'ไม่ระบุสถานี',
            'station_branch' => auditCleanStr($r['สาขาที่สถานี'] ?? ''),
            'fuel_type' => $fuelType,
            'fuel_category' => $fuelCategory,
            'before_vat' => $beforeVat,
            'vat' => $vat,
            'amount' => $amount,
            'liters' => round($liters, 2),
            'unit_price' => $unitPrice,
            'odometer' => $odometer,
            'prev_odometer' => $bm['prev_odometer'],
            'prev_date' => $bm['prev_date'],
            'prev_time' => $bm['prev_time'],
            'delta_km' => $bm['delta_km'],
            'hours_since_prev' => $bm['hours_since_prev'],
            'same_day_count' => (int)($sameDayCount[$pk . '|' . $txnDate] ?? 1),
            'day_jobs_count' => (int)($dayJobsCount[$pk . '|' . $txnDate] ?? 0),
            'odo_valid' => $bm['odo_valid'],
            'odo_anomaly' => $bm['odo_anomaly'],
            'eff_liters' => $bm['eff_liters'] ?? round($liters, 2),
            'eff_amount' => $bm['eff_amount'] ?? $amount,
            'merged_missing_bills' => (int)($bm['merged_missing_bills'] ?? 0),
            'merged_count' => (int)($r['_merged_count'] ?? 1),
            'merged_span_minutes' => (float)($r['_merged_span_minutes'] ?? 0.0),
            'merged_time_range' => (string)($r['_merged_time_range'] ?? ''),
            'merged_ids' => $r['_merged_ids'] ?? [$id],
            'merged_bills' => $r['_merged_bills'] ?? [],
            'km_per_liter' => $bm['km_per_liter'],
            'baht_per_km' => $bm['baht_per_km'],
            'receipt_url' => auditCleanStr($r['หลักฐานใบเสร็จ'] ?? ''),
        ];
    }

    $vehiclesList = array_values($vehiclesFilter);
    usort($vehiclesList, static fn(array $a, array $b): int => strcmp($a['plate'], $b['plate']));
    $driversList = array_keys($driversSet);
    sort($driversList);
    $branchesList = array_keys($branchesSet);
    sort($branchesList);
    $fuelsList = array_keys($fuelsSet);
    sort($fuelsList);

    $payload = json_encode([
        'ok' => true,
        'meta' => [
            'mode' => $mode,
            'range_label' => $rangeLabel,
            'start_date' => $startDate,
            'end_date' => $endDate,
            'latest_data_date' => $latestDataDateStr,
            'earliest_data_date' => $earliestDataDateStr,
            'available_years' => $availableYears,
            'total_rows' => count($rowsOut),
            'raw_rows' => count($rawFleetRows),
            'merged_sessions_count' => $mergedSessionsCount,
            'merge_window_minutes' => 10,
            'updated_at' => date('Y-m-d H:i:s'),
        ],
        'filters' => [
            'vehicles' => $vehiclesList,
            'drivers' => $driversList,
            'branches' => $branchesList,
            'fuel_types' => $fuelsList,
        ],
        'rows' => array_reverse($rowsOut),
    ], JSON_UNESCAPED_UNICODE);

    if ($payload !== false) {
        $etag = FuelCache::set($cacheKey, $payload);
        header('Cache-Control: private, max-age=60');
        header('ETag: ' . $etag);
        header('X-Cache: MISS');
        echo $payload;
    }
} catch (InvalidArgumentException $e) {
    http_response_code(400);
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    echo json_encode(['ok' => false, 'error' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
} catch (Throwable $e) {
    http_response_code(500);
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    echo json_encode(['ok' => false, 'error' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
}
