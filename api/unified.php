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
require_once dirname(__DIR__) . '/includes/vehicle_meta_overrides.php';

function uniCleanStr($val): string
{
    if ($val === null) {
        return '';
    }
    return trim((string)$val);
}

function uniToFloat($val): float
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

function uniNormalizePlate(string $plate): string
{
    $p = mb_strtolower(trim($plate), 'UTF-8');
    $p = preg_replace('/[\s\-]+/u', '', $p) ?? $p;
    return $p;
}

function uniNormalizePerson(string $raw): string
{
    $s = preg_replace('/\s+/u', ' ', trim($raw)) ?? trim($raw);
    return ($s === '' || $s === '-') ? '' : $s;
}

function uniFormatCarId(string $raw): string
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

function uniParseDate(?string $raw): string
{
    if ($raw === null || trim($raw) === '') {
        return '';
    }
    $s = str_replace(' ', 'T', trim($raw));
    return strlen($s) >= 10 ? substr($s, 0, 10) : '';
}

function uniThaiMonthFull(int $m): string
{
    $months = [
        'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
        'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
    ];
    return $months[max(1, min(12, $m)) - 1];
}

function uniFormatMonthLabel(string $ym): string
{
    if (strlen($ym) < 7) {
        return $ym;
    }
    $y = (int)substr($ym, 0, 4);
    $m = (int)substr($ym, 5, 2);
    return uniThaiMonthFull($m) . ' ' . ($y + 543);
}

function uniDaysBetween(string $d1, string $d2): int
{
    $dt1 = DateTimeImmutable::createFromFormat('!Y-m-d', $d1);
    $dt2 = DateTimeImmutable::createFromFormat('!Y-m-d', $d2);
    if (!$dt1 || !$dt2) {
        return 1;
    }
    return max(1, (int)$dt1->diff($dt2)->days);
}

const UNI_MAX_DAILY_KM = 1500.0;
const UNI_FALLBACK_MAX_GAP_DAYS = 7;

try {
    $tz = new DateTimeZone('Asia/Bangkok');
    $rawMonth = trim((string)($_GET['month'] ?? ''));
    $rawStart = trim((string)($_GET['start'] ?? ''));
    $rawEnd = trim((string)($_GET['end'] ?? ''));
    $forceRefresh = (string)($_GET['refresh'] ?? '') === '1';

    $isCustomRange = (
        preg_match('/^\d{4}-\d{2}-\d{2}$/', $rawStart) === 1 &&
        preg_match('/^\d{4}-\d{2}-\d{2}$/', $rawEnd) === 1
    );

    $cacheKey = $isCustomRange
        ? ('unified_v2|range|' . $rawStart . '|' . $rawEnd)
        : ('unified_v2|month|' . ($rawMonth !== '' ? $rawMonth : 'latest'));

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
    $vehicleMetaOverrides = VehicleMetaStore::loadAll($db);

    $txnDateCol = DatabaseClient::col('วันที่ทำรายการ');
    $mtDateCol = DatabaseClient::col('ประจำวันที่');
    $planStartCol = DatabaseClient::col('วันที่แพลนงาน (เริ่ม)');

    // หาวันล่าสุดจากทั้ง ser_fleet_card และ ser_morning_talk เพื่อตั้งเดือนเริ่มต้น
    $latestProbe = $db->selectAllParallel([
        'fc_latest' => [
            'table' => 'ser_fleet_card',
            'query' => [
                'select' => $txnDateCol,
                'order' => $txnDateCol . '.desc,id.desc',
            ],
            'pageSize' => 1,
            'maxPages' => 1,
        ],
        'mt_latest' => [
            'table' => 'ser_morning_talk',
            'query' => [
                'select' => $mtDateCol,
                'order' => $mtDateCol . '.desc,id.desc',
            ],
            'pageSize' => 1,
            'maxPages' => 1,
        ],
    ], 2);

    $latestFcDate = uniParseDate($latestProbe['fc_latest'][0]['วันที่ทำรายการ'] ?? '');
    $latestMtDate = uniParseDate($latestProbe['mt_latest'][0]['ประจำวันที่'] ?? '');
    $latestDataDate = max($latestFcDate, $latestMtDate);

    $today = new DateTimeImmutable('today', $tz);
    if ($isCustomRange) {
        $parsedStart = DateTimeImmutable::createFromFormat('!Y-m-d', $rawStart, $tz);
        $parsedEnd = DateTimeImmutable::createFromFormat('!Y-m-d', $rawEnd, $tz);
        if (!$parsedStart || !$parsedEnd) {
            throw new InvalidArgumentException('รูปแบบวันที่ไม่ถูกต้อง');
        }
        if ($parsedStart > $parsedEnd) {
            $tmp = $parsedStart;
            $parsedStart = $parsedEnd;
            $parsedEnd = $tmp;
        }
        if ((int)$parsedStart->diff($parsedEnd)->days + 1 > 185) {
            throw new InvalidArgumentException('เลือกช่วงวันที่ได้สูงสุดไม่เกิน 185 วันต่อครั้ง');
        }
        $startDt = $parsedStart;
        $endDt = $parsedEnd;
        $selectedMonth = $startDt->format('Y-m');
    } else {
        if (preg_match('/^\d{4}-\d{2}$/', $rawMonth)) {
            $selectedMonth = $rawMonth;
        } elseif ($latestDataDate !== '') {
            $selectedMonth = substr($latestDataDate, 0, 7);
        } else {
            $selectedMonth = $today->format('Y-m');
        }
        $startDt = DateTimeImmutable::createFromFormat('!Y-m-d', $selectedMonth . '-01', $tz) ?: $today->modify('first day of this month');
        $endDt = $startDt->modify('last day of this month');
    }

    $startDate = $startDt->format('Y-m-d');
    $endDate = $endDt->format('Y-m-d');
    $lookaheadEnd = $endDt->modify('+' . UNI_FALLBACK_MAX_GAP_DAYS . ' days')->format('Y-m-d');
    $fcLookaheadStart = $endDt->modify('+1 day')->format('Y-m-d');
    $fcLookaheadEnd = $endDt->modify('+14 days')->format('Y-m-d');

    // ดึงข้อมูลทั้ง 3 ตารางแบบ Parallel (+ lookahead fleet_card 14 วันเพื่อรู้วันเติมรอบถัดไปสำหรับปิดรอบสุดท้าย)
    $fetched = $db->selectAllParallel([
        'fleet_card' => [
            'table' => 'ser_fleet_card',
            'query' => [
                'select' => 'id,"วันที่ทำรายการ","เวลาที่ทำรายการ","ทะเบียนรถ","หมายเลขบัตรฟลีทการ์ด","ชื่อสถานีบริการน้ำมัน","ประเภทน้ำมัน","จำนวนลิตร","จำนวนเงินรวมภาษีมูลค่","เลขกิโลเมตร","เลขที่ใบกำกับภาษี"',
                $txnDateCol => [
                    'gte.' . $startDate,
                    'lte.' . $endDate,
                ],
                'order' => $txnDateCol . '.asc,"เวลาที่ทำรายการ".asc,id.asc',
            ],
            'pageSize' => 1000,
            'maxPages' => 15,
        ],
        'fleet_card_after' => [
            'table' => 'ser_fleet_card',
            'query' => [
                'select' => 'id,"วันที่ทำรายการ","ทะเบียนรถ"',
                $txnDateCol => [
                    'gte.' . $fcLookaheadStart,
                    'lte.' . $fcLookaheadEnd,
                ],
                'order' => $txnDateCol . '.asc,id.asc',
            ],
            'pageSize' => 1000,
            'maxPages' => 3,
        ],
        'morning_talk' => [
            'table' => 'ser_morning_talk',
            'query' => [
                'select' => 'id,"ประจำวันที่","ทะเบียนรถยนต์","เวลาที่รถออกวิ่งงาน","เลขไมล์รถเริ่ม","เวลาที่รถกลับมาถึง","เลขไมล์สิ้นสุด","สาขา"',
                $mtDateCol => [
                    'gte.' . $startDate,
                    'lte.' . $lookaheadEnd,
                ],
                'order' => $mtDateCol . '.asc,id.asc',
            ],
            'pageSize' => 1000,
            'maxPages' => 10,
        ],
        'plans' => [
            'table' => 'ser_plans',
            'query' => [
                'select' => 'id,"วันที่แพลนงาน (เริ่ม)","เลขที่ SO","ประเภทงาน","ชื่อลูกค้า (Ship To)","รอบบริการ","ทะเบียนรถยนต์","CAR ID","พนักงานบริการ1","พนักงานบริการ2","สาขา","รีพอร์ต"',
                $planStartCol => [
                    'gte.' . $startDate . 'T00:00:00',
                    'lte.' . $endDate . 'T23:59:59',
                ],
                'order' => $planStartCol . '.asc,id.asc',
            ],
            'pageSize' => 1000,
            'maxPages' => 20,
        ],
    ], 3);

    $fleetRows = mergeFleetCardSessions($fetched['fleet_card'] ?? [], 10);
    $fleetAfterRows = $fetched['fleet_card_after'] ?? [];
    $mtRawRows = $fetched['morning_talk'] ?? [];
    $planRows = $fetched['plans'] ?? [];

    // หาวันเติมน้ำมันถัดไปหลัง $endDate ของแต่ละรถ (สำหรับปิดรอบสุดท้ายของช่วง)
    $nextRefuelAfterEndByPlate = [];
    foreach ($fleetAfterRows as $far) {
        $d = uniParseDate($far['วันที่ทำรายการ'] ?? '');
        $pk = uniNormalizePlate(uniCleanStr($far['ทะเบียนรถ'] ?? ''));
        if ($d !== '' && $pk !== '' && !isset($nextRefuelAfterEndByPlate[$pk])) {
            $nextRefuelAfterEndByPlate[$pk] = $d;
        }
    }

    $plateDisplayMap = [];
    $registerPlate = static function (string $pKey, string $raw) use (&$plateDisplayMap): void {
        if ($pKey !== '' && $raw !== '' && !isset($plateDisplayMap[$pKey])) {
            $plateDisplayMap[$pKey] = $raw;
        }
    };

    // 1) จัดกลุ่ม ser_plans ต่อ (plate, date) และสรุปรายรถ
    $plansByPlateDate = [];
    $planMetaByPlate = [];
    $totalPlansCount = 0;
    $totalPlansCompleted = 0;
    $planVehicleSet = [];

    foreach ($planRows as $pr) {
        $d = uniParseDate($pr['วันที่แพลนงาน (เริ่ม)'] ?? '');
        $plateRaw = uniCleanStr($pr['ทะเบียนรถยนต์'] ?? '');
        $pKey = uniNormalizePlate($plateRaw);
        $branch = uniCleanStr($pr['สาขา'] ?? '');
        $carId = uniFormatCarId(uniCleanStr($pr['CAR ID'] ?? ''));
        $staff1 = uniNormalizePerson(uniCleanStr($pr['พนักงานบริการ1'] ?? ''));
        $staff2 = uniNormalizePerson(uniCleanStr($pr['พนักงานบริการ2'] ?? ''));
        $primaryStaff = $staff1 !== '' ? $staff1 : $staff2;
        $reportVal = uniCleanStr($pr['รีพอร์ต'] ?? '');
        $isCompleted = ($reportVal !== '' && $reportVal !== '-');

        $totalPlansCount++;
        if ($isCompleted) {
            $totalPlansCompleted++;
        }

        if ($pKey === '' || $d === '') {
            continue;
        }
        $registerPlate($pKey, $plateRaw);
        $planVehicleSet[$pKey] = true;

        if (!isset($planMetaByPlate[$pKey])) {
            $planMetaByPlate[$pKey] = [
                'car_id' => '',
                'branches' => [],
                'drivers' => [],
            ];
        }
        if ($carId !== '-' && $planMetaByPlate[$pKey]['car_id'] === '') {
            $planMetaByPlate[$pKey]['car_id'] = $carId;
        }
        if ($branch !== '' && $branch !== '-') {
            $planMetaByPlate[$pKey]['branches'][$branch] = ($planMetaByPlate[$pKey]['branches'][$branch] ?? 0) + 1;
        }
        if ($primaryStaff !== '') {
            $planMetaByPlate[$pKey]['drivers'][$primaryStaff] = ($planMetaByPlate[$pKey]['drivers'][$primaryStaff] ?? 0) + 1;
        }

        $key = $pKey . '|' . $d;
        if (!isset($plansByPlateDate[$key])) {
            $plansByPlateDate[$key] = [
                'count' => 0,
                'completed' => 0,
                'branches' => [],
                'drivers' => [],
                'jobs' => [],
            ];
        }
        $plansByPlateDate[$key]['count']++;
        if ($isCompleted) {
            $plansByPlateDate[$key]['completed']++;
        }
        if ($branch !== '' && $branch !== '-') {
            $plansByPlateDate[$key]['branches'][$branch] = ($plansByPlateDate[$key]['branches'][$branch] ?? 0) + 1;
        }
        if ($primaryStaff !== '') {
            $plansByPlateDate[$key]['drivers'][$primaryStaff] = ($plansByPlateDate[$key]['drivers'][$primaryStaff] ?? 0) + 1;
        }
        if (count($plansByPlateDate[$key]['jobs']) < 10) {
            $plansByPlateDate[$key]['jobs'][] = [
                'so_no' => uniCleanStr($pr['เลขที่ SO'] ?? ''),
                'customer' => uniCleanStr($pr['ชื่อลูกค้า (Ship To)'] ?? ''),
                'job_type' => uniCleanStr($pr['ประเภทงาน'] ?? ''),
                'branch' => $branch !== '' ? $branch : '-',
                'driver' => $primaryStaff !== '' ? $primaryStaff : '-',
                'completed' => $isCompleted,
            ];
        }
    }

    // 2) จัดกลุ่มและคำนวณระยะทาง ser_morning_talk ต่อ (plate, date)
    $mtDedupByPlate = [];
    foreach ($mtRawRows as $mr) {
        $d = uniParseDate($mr['ประจำวันที่'] ?? '');
        $plateRaw = uniCleanStr($mr['ทะเบียนรถยนต์'] ?? '');
        $pKey = uniNormalizePlate($plateRaw);
        if ($d === '' || $pKey === '') {
            continue;
        }
        if ($d >= $startDate && $d <= $endDate) {
            $registerPlate($pKey, $plateRaw);
        }

        $s = uniToFloat($mr['เลขไมล์รถเริ่ม'] ?? null);
        $e = uniToFloat($mr['เลขไมล์สิ้นสุด'] ?? null);
        $validDirect = ($s > 0 && $e > $s && ($e - $s) <= UNI_MAX_DAILY_KM);

        $cand = [
            'id' => (int)($mr['id'] ?? 0),
            'date' => $d,
            'start_odo' => $s > 0 ? $s : null,
            'end_odo' => $e > 0 ? $e : null,
            'valid_direct' => $validDirect,
            'time_out' => uniCleanStr($mr['เวลาที่รถออกวิ่งงาน'] ?? ''),
            'time_in' => uniCleanStr($mr['เวลาที่รถกลับมาถึง'] ?? ''),
        ];

        if (!isset($mtDedupByPlate[$pKey][$d])) {
            $mtDedupByPlate[$pKey][$d] = $cand;
        } else {
            $ex = $mtDedupByPlate[$pKey][$d];
            if ($cand['valid_direct'] && !$ex['valid_direct']) {
                $mtDedupByPlate[$pKey][$d] = $cand;
            } elseif ($cand['valid_direct'] === $ex['valid_direct'] && ($cand['start_odo'] ?? 0) > ($ex['start_odo'] ?? 0)) {
                $mtDedupByPlate[$pKey][$d] = $cand;
            }
        }
    }

    $mtByPlateDate = [];
    $mtVehicleSet = [];
    $totalMtRows = 0;
    $totalMtKm = 0.0;

    foreach ($mtDedupByPlate as $pKey => $dateMap) {
        ksort($dateMap);
        $entries = array_values($dateMap);
        $cnt = count($entries);

        for ($i = 0; $i < $cnt; $i++) {
            $cur = $entries[$i];
            $d = $cur['date'];
            if ($d < $startDate || $d > $endDate) {
                continue;
            }
            $s = $cur['start_odo'];
            $e = $cur['end_odo'];
            $dist = 0.0;
            $source = 'invalid_odo';
            $nextOdo = null;
            $nextDate = null;

            if ($cur['valid_direct'] && $s !== null && $e !== null) {
                $dist = round($e - $s, 2);
                $source = 'direct';
            } elseif ($s !== null && $s > 0) {
                $foundFb = false;
                for ($j = $i + 1; $j < $cnt; $j++) {
                    $nxt = $entries[$j];
                    $gap = uniDaysBetween($d, $nxt['date']);
                    if ($gap > UNI_FALLBACK_MAX_GAP_DAYS) {
                        break;
                    }
                    $ns = $nxt['start_odo'];
                    if ($ns !== null && $ns > $s) {
                        $delta = $ns - $s;
                        if ($delta > 0 && $delta <= UNI_MAX_DAILY_KM * $gap) {
                            $dist = round($delta, 2);
                            $source = 'next_start';
                            $nextOdo = $ns;
                            $nextDate = $nxt['date'];
                            $foundFb = true;
                            break;
                        }
                    }
                }
                if (!$foundFb) {
                    $source = ($e === null) ? 'pending_end' : 'invalid_odo';
                }
            }

            $mtVehicleSet[$pKey] = true;
            $totalMtRows++;
            $totalMtKm += $dist;

            $mtByPlateDate[$pKey . '|' . $d] = [
                'id' => $cur['id'],
                'start_odo' => $s,
                'end_odo' => $e,
                'next_start_odo' => $nextOdo,
                'next_start_date' => $nextDate,
                'distance_km' => $dist,
                'source' => $source,
            ];
        }
    }

    // 3) จัดกลุ่ม ser_fleet_card ต่อ (plate, date)
    $fcByPlateDate = [];
    $fcVehicleSet = [];
    $totalFcTxns = 0;
    $totalFcLiters = 0.0;
    $totalFcAmount = 0.0;

    foreach ($fleetRows as $fr) {
        $d = uniParseDate($fr['วันที่ทำรายการ'] ?? '');
        $plateRaw = uniCleanStr($fr['ทะเบียนรถ'] ?? '');
        $pKey = uniNormalizePlate($plateRaw);
        $liters = uniToFloat($fr['จำนวนลิตร'] ?? 0);
        $amount = uniToFloat($fr['จำนวนเงินรวมภาษีมูลค่'] ?? 0);
        $odo = (int)round(uniToFloat($fr['เลขกิโลเมตร'] ?? 0));

        if ($d === '' || $pKey === '') {
            continue;
        }
        $registerPlate($pKey, $plateRaw);
        $fcVehicleSet[$pKey] = true;
        $totalFcTxns++;
        $totalFcLiters += $liters;
        $totalFcAmount += $amount;

        $key = $pKey . '|' . $d;
        if (!isset($fcByPlateDate[$key])) {
            $fcByPlateDate[$key] = [
                'txns' => 0,
                'liters' => 0.0,
                'amount' => 0.0,
                'odo_max' => 0,
                'stations' => [],
                'fuel_types' => [],
                'bills' => [],
            ];
        }
        $fcByPlateDate[$key]['txns']++;
        $fcByPlateDate[$key]['liters'] = round($fcByPlateDate[$key]['liters'] + $liters, 3);
        $fcByPlateDate[$key]['amount'] = round($fcByPlateDate[$key]['amount'] + $amount, 2);
        if ($odo > $fcByPlateDate[$key]['odo_max']) {
            $fcByPlateDate[$key]['odo_max'] = $odo;
        }
        $station = uniCleanStr($fr['ชื่อสถานีบริการน้ำมัน'] ?? '');
        if ($station !== '') {
            $fcByPlateDate[$key]['stations'][$station] = true;
        }
        $fType = uniCleanStr($fr['ประเภทน้ำมัน'] ?? '');
        if ($fType !== '') {
            $fcByPlateDate[$key]['fuel_types'][$fType] = true;
        }
        $fcByPlateDate[$key]['bills'][] = [
            'id' => (int)($fr['id'] ?? 0),
            'time' => uniCleanStr($fr['เวลาที่ทำรายการ'] ?? ''),
            'station' => $station !== '' ? $station : '-',
            'fuel_type' => $fType !== '' ? $fType : '-',
            'liters' => round($liters, 3),
            'amount' => round($amount, 2),
            'odo' => $odo > 0 ? $odo : null,
            'invoice' => uniCleanStr($fr['เลขที่ใบกำกับภาษี'] ?? ''),
        ];
    }

    // 4) Helper resolve vehicle metadata
    $resolveVehicleMeta = static function (string $pKey) use (&$planMetaByPlate, &$vehicleMetaOverrides): array {
        $override = $vehicleMetaOverrides[$pKey] ?? null;
        $carId = '-';
        $branch = 'ไม่ระบุสาขา';
        $driver = '-';
        if (isset($planMetaByPlate[$pKey])) {
            $pm = $planMetaByPlate[$pKey];
            if ($pm['car_id'] !== '') {
                $carId = $pm['car_id'];
            }
            if (!empty($pm['branches'])) {
                arsort($pm['branches']);
                $branch = (string)array_key_first($pm['branches']);
            }
            if (!empty($pm['drivers'])) {
                arsort($pm['drivers']);
                $driver = (string)array_key_first($pm['drivers']);
            }
        }
        if (is_array($override)) {
            if (!empty($override['branch'])) {
                $branch = (string)$override['branch'];
            }
            if (!empty($override['driver'])) {
                $driver = (string)$override['driver'];
            }
            if (!empty($override['car_id'])) {
                $carId = uniFormatCarId((string)$override['car_id']);
            }
        }
        return [
            'car_id' => $carId,
            'branch' => $branch,
            'driver' => $driver,
        ];
    };

    // 5) รวมคีย์ (plate|date) จากทั้ง 3 ตาราง (FULL OUTER JOIN)
    $allKeys = array_unique(array_merge(
        array_keys($plansByPlateDate),
        array_keys($mtByPlateDate),
        array_keys($fcByPlateDate)
    ));

    $rows = [];
    $vehicleAgg = [];
    $branchSet = [];
    $all3Count = 0;

    foreach ($allKeys as $k) {
        [$pKey, $d] = explode('|', $k, 2);
        $meta = $resolveVehicleMeta($pKey);
        $plate = $plateDisplayMap[$pKey] ?? $pKey;

        $pl = $plansByPlateDate[$k] ?? null;
        $mt = $mtByPlateDate[$k] ?? null;
        $fc = $fcByPlateDate[$k] ?? null;

        $hasPlan = $pl !== null;
        $hasMt = $mt !== null;
        $hasFc = $fc !== null;
        if ($hasPlan && $hasMt && $hasFc) {
            $all3Count++;
        }

        // ใช้สาขา/คนขับของวันนั้นถ้ามีในแผนงาน มิฉะนั้นใช้ค่าหลักของรถ
        $dayBranch = $meta['branch'];
        if ($hasPlan && !empty($pl['branches'])) {
            $brCopy = $pl['branches'];
            arsort($brCopy);
            $dayBranch = (string)array_key_first($brCopy);
        }
        $dayDriver = $meta['driver'];
        if ($hasPlan && !empty($pl['drivers'])) {
            $drCopy = $pl['drivers'];
            arsort($drCopy);
            $dayDriver = (string)array_key_first($drCopy);
        }

        if ($dayBranch !== '') {
            $branchSet[$dayBranch] = true;
        }

        $rows[] = [
            'key' => $k,
            'date' => $d,
            'plate_key' => $pKey,
            'plate' => $plate,
            'car_id' => $meta['car_id'],
            'branch' => $dayBranch,
            'driver' => $dayDriver,
            'has_plan' => $hasPlan,
            'has_mt' => $hasMt,
            'has_fc' => $hasFc,
            // ser_plans
            'plan_count' => $hasPlan ? (int)$pl['count'] : 0,
            'plan_completed' => $hasPlan ? (int)$pl['completed'] : 0,
            'plan_jobs' => $hasPlan ? $pl['jobs'] : [],
            // ser_morning_talk
            'mt_start_odo' => $hasMt ? $mt['start_odo'] : null,
            'mt_end_odo' => $hasMt ? $mt['end_odo'] : null,
            'mt_next_start_odo' => $hasMt ? $mt['next_start_odo'] : null,
            'mt_next_start_date' => $hasMt ? $mt['next_start_date'] : null,
            'mt_distance_km' => $hasMt ? (float)$mt['distance_km'] : 0.0,
            'mt_source' => $hasMt ? (string)$mt['source'] : 'none',
            // ser_fleet_card
            'fc_txns' => $hasFc ? (int)$fc['txns'] : 0,
            'fc_liters' => $hasFc ? (float)$fc['liters'] : 0.0,
            'fc_amount' => $hasFc ? (float)$fc['amount'] : 0.0,
            'fc_odo' => ($hasFc && $fc['odo_max'] > 0) ? (int)$fc['odo_max'] : null,
            'fc_stations' => $hasFc ? array_keys($fc['stations']) : [],
            'fc_fuel_types' => $hasFc ? array_keys($fc['fuel_types']) : [],
            'fc_bills' => $hasFc ? $fc['bills'] : [],
        ];

        // Aggregate per vehicle (Vehicle Master 360°)
        if (!isset($vehicleAgg[$pKey])) {
            $vehicleAgg[$pKey] = [
                'plate_key' => $pKey,
                'plate' => $plate,
                'car_id' => $meta['car_id'],
                'branch' => $meta['branch'],
                'driver' => $meta['driver'],
                'active_days' => 0,
                'plan_days' => 0,
                'plan_count' => 0,
                'plan_completed' => 0,
                'mt_days' => 0,
                'mt_distance_km' => 0.0,
                'fc_days' => 0,
                'fc_txns' => 0,
                'fc_liters' => 0.0,
                'fc_amount' => 0.0,
            ];
        }
        $vehicleAgg[$pKey]['active_days']++;
        if ($hasPlan) {
            $vehicleAgg[$pKey]['plan_days']++;
            $vehicleAgg[$pKey]['plan_count'] += (int)$pl['count'];
            $vehicleAgg[$pKey]['plan_completed'] += (int)$pl['completed'];
        }
        if ($hasMt) {
            $vehicleAgg[$pKey]['mt_days']++;
            $vehicleAgg[$pKey]['mt_distance_km'] += (float)$mt['distance_km'];
        }
        if ($hasFc) {
            $vehicleAgg[$pKey]['fc_days']++;
            $vehicleAgg[$pKey]['fc_txns'] += (int)$fc['txns'];
            $vehicleAgg[$pKey]['fc_liters'] += (float)$fc['liters'];
            $vehicleAgg[$pKey]['fc_amount'] += (float)$fc['amount'];
        }
    }

    // 6) คำนวณสูตร "หารลิตรตามวันวิ่งงาน (ser_plans) ในแต่ละรอบเติมน้ำมัน" + แจ้งเตือนข้อมูลไม่ครบ
    //    - รอบที่ i เริ่มตั้งแต่วันเติมน้ำมัน F[i] จนถึงวันก่อนเติมน้ำมันรอบถัดไป F[i+1] - 1 วัน
    //    - นับเฉพาะวันที่มีแผนงานใน ser_plans ในช่วงรอบนั้นเป็นตัวหาร (วันที่ไม่มีงานไม่ต้องนำมาคำนวณ)
    //    - ลิตรเฉลี่ย/วัน = ลิตรที่เติมวันแรกของรอบ ÷ จำนวนวันวิ่งงานจริงในรอบ
    //    - กม./ลิตร ของแต่ละวัน = ระยะทางวิ่งจริงวันนั้น (ser_morning_talk) ÷ ลิตรเฉลี่ย/วัน
    $fcEventsByPlate = [];
    foreach ($fcByPlateDate as $k => $fcInfo) {
        [$pk, $d] = explode('|', $k, 2);
        if ($fcInfo['liters'] > 0) {
            $fcEventsByPlate[$pk][$d] = [
                'date' => $d,
                'liters' => (float)$fcInfo['liters'],
                'amount' => (float)$fcInfo['amount'],
            ];
        }
    }

    $planDatesByPlate = [];
    foreach ($plansByPlateDate as $k => $plInfo) {
        [$pk, $d] = explode('|', $k, 2);
        if ((int)$plInfo['count'] > 0) {
            $planDatesByPlate[$pk][$d] = true;
        }
    }

    $cyclesByPlate = [];
    $alerts = [];

    foreach ($fcEventsByPlate as $pk => $dateEvents) {
        ksort($dateEvents);
        $evList = array_values($dateEvents);
        $evCount = count($evList);
        $pDates = array_keys($planDatesByPlate[$pk] ?? []);
        sort($pDates);

        $meta = $resolveVehicleMeta($pk);
        $plateDisp = $plateDisplayMap[$pk] ?? $pk;

        for ($i = 0; $i < $evCount; $i++) {
            $cur = $evList[$i];
            $cStart = $cur['date'];
            $nextRefuel = null;
            $isClosed = false;

            if ($i + 1 < $evCount) {
                $nextRefuel = $evList[$i + 1]['date'];
                $nDt = DateTimeImmutable::createFromFormat('!Y-m-d', $nextRefuel, $tz);
                $cEnd = $nDt ? $nDt->modify('-1 day')->format('Y-m-d') : $endDate;
                $isClosed = true;
            } elseif (isset($nextRefuelAfterEndByPlate[$pk])) {
                $nextRefuel = $nextRefuelAfterEndByPlate[$pk];
                $nDt = DateTimeImmutable::createFromFormat('!Y-m-d', $nextRefuel, $tz);
                $dayBeforeNext = $nDt ? $nDt->modify('-1 day')->format('Y-m-d') : $endDate;
                $cEnd = min($endDate, $dayBeforeNext);
                $isClosed = ($dayBeforeNext <= $endDate);
            } else {
                $cEnd = $endDate;
                $isClosed = false;
            }

            // นับวันวิ่งงานจริง (มีแผนงานใน ser_plans) ในช่วง [$cStart .. $cEnd]
            $workDays = [];
            foreach ($pDates as $pd) {
                if ($pd >= $cStart && $pd <= $cEnd) {
                    $workDays[] = $pd;
                }
            }
            $workCount = count($workDays);
            $litersPerDay = $workCount > 0 ? ($cur['liters'] / $workCount) : null;
            $amountPerDay = $workCount > 0 ? ($cur['amount'] / $workCount) : null;

            $cycleObj = [
                'cycle_no' => $i + 1,
                'start' => $cStart,
                'end' => $cEnd,
                'next_refuel' => $nextRefuel,
                'is_closed' => $isClosed,
                'liters' => round($cur['liters'], 3),
                'amount' => round($cur['amount'], 2),
                'working_days' => $workCount,
                'liters_per_day' => $litersPerDay !== null ? round($litersPerDay, 3) : null,
                'amount_per_day' => $amountPerDay !== null ? round($amountPerDay, 2) : null,
            ];
            $cyclesByPlate[$pk][] = $cycleObj;

            if ($workCount === 0) {
                $alerts[] = [
                    'type' => 'cycle_no_plans',
                    'severity' => 'high',
                    'date' => $cStart,
                    'plate_key' => $pk,
                    'plate' => $plateDisp,
                    'branch' => $meta['branch'],
                    'driver' => $meta['driver'],
                    'key' => $pk . '|' . $cStart,
                    'title' => 'เติมน้ำมันแต่ไม่พบวันวิ่งงาน (ser_plans)',
                    'detail' => sprintf(
                        'รอบที่ %d (%s–%s) เติม %.2f ลิตร แต่ไม่พบแผนงานใน ser_plans เลย จึงหารจำนวนวันวิ่งงานไม่ได้',
                        $i + 1,
                        $cStart,
                        $cEnd,
                        $cur['liters']
                    ),
                ];
            } elseif (!$isClosed) {
                $alerts[] = [
                    'type' => 'open_cycle',
                    'severity' => 'info',
                    'date' => $cStart,
                    'plate_key' => $pk,
                    'plate' => $plateDisp,
                    'branch' => $meta['branch'],
                    'driver' => $meta['driver'],
                    'key' => $pk . '|' . $cStart,
                    'title' => 'รอบเติมน้ำมันล่าสุดยังไม่ปิดรอบ',
                    'detail' => sprintf(
                        'รอบที่ %d (เริ่ม %s, %.2f ลิตร) ยังไม่พบบิลเติมรอบถัดไป คำนวณชั่วคราวถึง %s (%d วันวิ่งงาน)',
                        $i + 1,
                        $cStart,
                        $cur['liters'],
                        $cEnd,
                        $workCount
                    ),
                ];
            }
        }
    }

    // คำนวณ Cumulative MTD + ผูกรอบเติมน้ำมัน & ตรวจจับข้อมูลไม่ครบในแต่ละแถว
    usort($rows, static function (array $a, array $b): int {
        $c = strcmp($a['date'], $b['date']);
        if ($c !== 0) {
            return $c;
        }
        return strcmp($a['plate'], $b['plate']);
    });

    $cumByPlate = [];
    foreach ($rows as $idx => $r) {
        $pk = $r['plate_key'];
        $d = $r['date'];

        if (!isset($cumByPlate[$pk])) {
            $cumByPlate[$pk] = ['km' => 0.0, 'liters' => 0.0];
        }
        $cumByPlate[$pk]['km'] += $r['mt_distance_km'];
        $cumByPlate[$pk]['liters'] += $r['fc_liters'];
        $cKm = $cumByPlate[$pk]['km'];
        $cLit = $cumByPlate[$pk]['liters'];
        $rows[$idx]['cum_km'] = round($cKm, 2);
        $rows[$idx]['cum_liters'] = round($cLit, 3);
        $rows[$idx]['mtd_kml'] = ($cKm > 0 && $cLit > 0) ? round($cKm / $cLit, 2) : null;

        // ค้นหารอบเติมน้ำมันที่ครอบคลุมวันที่ $d ของรถคันนี้
        $matchedCycle = null;
        foreach ($cyclesByPlate[$pk] ?? [] as $cyc) {
            if ($d >= $cyc['start'] && $d <= $cyc['end']) {
                $matchedCycle = $cyc;
                break;
            }
        }

        $missingFlags = [];
        $cycleStatus = 'excluded_no_plan';
        $allocLiters = null;
        $allocAmount = null;
        $cycleDailyKml = null;
        $cycleDailyBpk = null;

        if (!$r['has_plan']) {
            // วันที่ไม่มีแผนงานใน ser_plans ไม่ต้องนำมาคำนวณตามสูตร
            $cycleStatus = 'excluded_no_plan';
            if ($r['has_fc'] && $matchedCycle !== null && $matchedCycle['working_days'] === 0) {
                $cycleStatus = 'cycle_no_plans';
                $missingFlags[] = 'cycle_no_plans';
            }
        } elseif ($matchedCycle === null) {
            // มีแผนงาน แต่เกิดก่อนวันเติมน้ำมันครั้งแรกของรถคันนี้ในช่วง (หรือรถไม่มีบิลเติมน้ำมันเลย)
            $cycleStatus = 'before_first_refuel';
            $missingFlags[] = 'before_first_refuel';
            $alerts[] = [
                'type' => 'before_first_refuel',
                'severity' => 'warn',
                'date' => $d,
                'plate_key' => $pk,
                'plate' => $r['plate'],
                'branch' => $r['branch'],
                'driver' => $r['driver'],
                'key' => $r['key'],
                'title' => 'มีแผนงานแต่ยังไม่พบวันเติมน้ำมันตั้งต้น',
                'detail' => sprintf('มีแผนงาน %d งาน แต่วันที่ %s อยู่ก่อนวันเติมน้ำมันครั้งแรกในช่วง (หรือยังไม่มีบิล Fleet Card)', $r['plan_count'], $d),
            ];
        } else {
            // อยู่ในรอบเติมน้ำมัน และมีแผนงานใน ser_plans
            $allocLiters = $matchedCycle['liters_per_day'];
            $allocAmount = $matchedCycle['amount_per_day'];

            if (!$r['has_mt']) {
                $cycleStatus = 'missing_mt';
                $missingFlags[] = 'missing_mt';
                $alerts[] = [
                    'type' => 'missing_mt',
                    'severity' => 'high',
                    'date' => $d,
                    'plate_key' => $pk,
                    'plate' => $r['plate'],
                    'branch' => $r['branch'],
                    'driver' => $r['driver'],
                    'key' => $r['key'],
                    'title' => 'มีแผนงานแต่ไม่ลง Morning Talk',
                    'detail' => sprintf('วิ่งงาน %d งาน (รอบที่ %d: %.2f ล./วัน) แต่ไม่มีข้อมูลเลขไมล์ใน ser_morning_talk', $r['plan_count'], $matchedCycle['cycle_no'], (float)$allocLiters),
                ];
            } elseif ($r['mt_source'] === 'pending_end') {
                $cycleStatus = 'missing_mt_end';
                $missingFlags[] = 'missing_mt_end';
                $alerts[] = [
                    'type' => 'missing_mt_end',
                    'severity' => 'warn',
                    'date' => $d,
                    'plate_key' => $pk,
                    'plate' => $r['plate'],
                    'branch' => $r['branch'],
                    'driver' => $r['driver'],
                    'key' => $r['key'],
                    'title' => 'Morning Talk ไม่มีเลขไมล์สิ้นสุด',
                    'detail' => sprintf('กรอกเฉพาะไมล์เริ่ม (%s) ยังไม่มีไมล์สิ้นสุดและหาวันถัดไปแทนไม่ได้', $r['mt_start_odo'] !== null ? number_format($r['mt_start_odo']) : '-'),
                ];
            } elseif ($r['mt_source'] === 'invalid_odo' || $r['mt_distance_km'] <= 0) {
                $cycleStatus = 'invalid_mt_odo';
                $missingFlags[] = 'invalid_mt_odo';
                $alerts[] = [
                    'type' => 'invalid_mt_odo',
                    'severity' => 'high',
                    'date' => $d,
                    'plate_key' => $pk,
                    'plate' => $r['plate'],
                    'branch' => $r['branch'],
                    'driver' => $r['driver'],
                    'key' => $r['key'],
                    'title' => 'เลขไมล์ Morning Talk ผิดปกติ',
                    'detail' => sprintf(
                        'ไมล์เริ่ม %s → สิ้นสุด %s (ติดลบ/เป็น 0/กระโดดเกิน 1,500 กม.) คำนวณ กม./ลิตร ไม่ได้',
                        $r['mt_start_odo'] !== null ? number_format($r['mt_start_odo']) : '-',
                        $r['mt_end_odo'] !== null ? number_format($r['mt_end_odo']) : '-'
                    ),
                ];
            } else {
                $cycleStatus = 'calculated';
                if ($allocLiters !== null && $allocLiters > 0) {
                    $cycleDailyKml = round($r['mt_distance_km'] / $allocLiters, 2);
                }
                if ($allocAmount !== null && $r['mt_distance_km'] > 0) {
                    $cycleDailyBpk = round($allocAmount / $r['mt_distance_km'], 2);
                }
            }
        }

        $rows[$idx]['cycle_no'] = $matchedCycle ? $matchedCycle['cycle_no'] : null;
        $rows[$idx]['cycle_start'] = $matchedCycle ? $matchedCycle['start'] : null;
        $rows[$idx]['cycle_end'] = $matchedCycle ? $matchedCycle['end'] : null;
        $rows[$idx]['cycle_next_refuel'] = $matchedCycle ? $matchedCycle['next_refuel'] : null;
        $rows[$idx]['cycle_closed'] = $matchedCycle ? $matchedCycle['is_closed'] : false;
        $rows[$idx]['cycle_liters'] = $matchedCycle ? $matchedCycle['liters'] : null;
        $rows[$idx]['cycle_working_days'] = $matchedCycle ? $matchedCycle['working_days'] : 0;
        $rows[$idx]['allocated_liters'] = $allocLiters;
        $rows[$idx]['allocated_amount'] = $allocAmount;
        $rows[$idx]['cycle_daily_kml'] = $cycleDailyKml;
        $rows[$idx]['cycle_daily_bpk'] = $cycleDailyBpk;
        $rows[$idx]['cycle_status'] = $cycleStatus;
        $rows[$idx]['missing_flags'] = $missingFlags;
    }

    // เรียง alerts ล่าสุดขึ้นก่อน
    usort($alerts, static function (array $a, array $b): int {
        $c = strcmp($b['date'], $a['date']);
        if ($c !== 0) {
            return $c;
        }
        return strcmp($a['plate'], $b['plate']);
    });

    // เรียง rows ล่าสุดขึ้นก่อน (วันที่มาก -> น้อย)
    usort($rows, static function (array $a, array $b): int {
        $c = strcmp($b['date'], $a['date']);
        if ($c !== 0) {
            return $c;
        }
        return strcmp($a['plate'], $b['plate']);
    });

    $vehiclesOut = [];
    foreach ($vehicleAgg as $v) {
        $km = round($v['mt_distance_km'], 2);
        $liters = round($v['fc_liters'], 3);
        $amount = round($v['fc_amount'], 2);
        $kml = ($km > 0 && $liters > 0) ? round($km / $liters, 2) : null;
        $bpk = ($km > 0 && $amount > 0) ? round($amount / $km, 2) : null;
        $costPerPlan = ($v['plan_count'] > 0 && $amount > 0) ? round($amount / $v['plan_count'], 2) : null;

        $vehiclesOut[] = [
            'plate_key' => $v['plate_key'],
            'plate' => $v['plate'],
            'car_id' => $v['car_id'],
            'branch' => $v['branch'],
            'driver' => $v['driver'],
            'active_days' => $v['active_days'],
            'plan_days' => $v['plan_days'],
            'plan_count' => $v['plan_count'],
            'plan_completed' => $v['plan_completed'],
            'mt_days' => $v['mt_days'],
            'mt_distance_km' => $km,
            'fc_days' => $v['fc_days'],
            'fc_txns' => $v['fc_txns'],
            'fc_liters' => $liters,
            'fc_amount' => $amount,
            'mtd_kml' => $kml,
            'mtd_bpk' => $bpk,
            'cost_per_plan' => $costPerPlan,
        ];
    }

    usort($vehiclesOut, static function (array $a, array $b): int {
        return $b['fc_amount'] <=> $a['fc_amount'];
    });

    $branches = array_keys($branchSet);
    sort($branches);

    // สร้างรายการเดือนย้อนหลัง 12 เดือนสำหรับ Dropdown
    $monthOptions = [];
    $baseM = DateTimeImmutable::createFromFormat('!Y-m-d', ($latestDataDate !== '' ? substr($latestDataDate, 0, 7) : $today->format('Y-m')) . '-01', $tz) ?: $today->modify('first day of this month');
    for ($i = 0; $i < 12; $i++) {
        $ymOpt = $baseM->modify("-{$i} months")->format('Y-m');
        $monthOptions[] = [
            'ym' => $ymOpt,
            'label' => uniFormatMonthLabel($ymOpt),
        ];
    }

    $response = [
        'ok' => true,
        'meta' => [
            'month' => $selectedMonth,
            'month_label' => uniFormatMonthLabel($selectedMonth),
            'is_custom_range' => $isCustomRange,
            'start_date' => $startDate,
            'end_date' => $endDate,
            'latest_data_date' => $latestDataDate,
            'updated_at' => (new DateTimeImmutable('now', $tz))->format('Y-m-d H:i:s'),
            'month_options' => $monthOptions,
            'branches' => $branches,
        ],
        'summary' => [
            'total_rows' => count($rows),
            'total_vehicles' => count($vehiclesOut),
            'all3_rows' => $all3Count,
            'plan_count' => $totalPlansCount,
            'plan_completed' => $totalPlansCompleted,
            'plan_vehicles' => count($planVehicleSet),
            'mt_rows' => $totalMtRows,
            'mt_distance_km' => round($totalMtKm, 2),
            'mt_vehicles' => count($mtVehicleSet),
            'fc_txns' => $totalFcTxns,
            'fc_liters' => round($totalFcLiters, 2),
            'fc_amount' => round($totalFcAmount, 2),
            'fc_vehicles' => count($fcVehicleSet),
            'alert_count' => count($alerts),
        ],
        'rows' => $rows,
        'vehicles' => $vehiclesOut,
        'alerts' => $alerts,
    ];

    $json = json_encode($response, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    if ($json === false) {
        throw new RuntimeException('ไม่สามารถแปลงผลลัพธ์เป็น JSON ได้');
    }

    $etag = FuelCache::set($cacheKey, $json);
    header('Cache-Control: private, max-age=60');
    header('ETag: ' . $etag);
    header('X-Cache: MISS');
    echo $json;
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode([
        'ok' => false,
        'error' => $e->getMessage(),
    ], JSON_UNESCAPED_UNICODE);
}
