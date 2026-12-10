<?php
declare(strict_types=1);

date_default_timezone_set('Asia/Bangkok');

// เปิด gzip compression สำหรับ HTTP response (ลดขนาด JSON ได้ ~80%)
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
require_once dirname(__DIR__) . '/includes/distance_overrides.php';
require_once dirname(__DIR__) . '/includes/vehicle_meta_overrides.php';
require_once dirname(__DIR__) . '/includes/fleet_merge.php';

function cleanStr($value): string
{
    if ($value === null) {
        return '';
    }
    return trim((string)$value);
}

function normalizePersonName(string $raw): string
{
    $s = preg_replace('/\s+/u', ' ', trim($raw)) ?? trim($raw);
    return ($s === '' || $s === '-') ? '' : $s;
}

function toFloat($value): float
{
    if ($value === null || $value === '') {
        return 0.0;
    }
    if (is_numeric($value)) {
        return (float)$value;
    }
    $cleaned = str_replace([',', ' '], '', (string)$value);
    return is_numeric($cleaned) ? (float)$cleaned : 0.0;
}

function normalizePlate(string $plate): string
{
    static $cache = [];
    if (isset($cache[$plate])) {
        return $cache[$plate];
    }
    $p = mb_strtolower(trim($plate), 'UTF-8');
    $p = preg_replace('/[\s\-]+/u', '', $p) ?? $p;
    return $cache[$plate] = $p;
}

function formatCarId(string $raw): string
{
    $s = trim($raw);
    if ($s === '' || $s === '-') {
        return '';
    }
    if (ctype_digit($s)) {
        return str_pad($s, 3, '0', STR_PAD_LEFT);
    }
    return $s;
}

function parsePlanDate(?string $raw): string
{
    if ($raw === null || trim($raw) === '') {
        return '';
    }
    $s = str_replace(' ', 'T', trim($raw));
    return strlen($s) >= 10 ? substr($s, 0, 10) : '';
}

function thaiMonthShort(int $month): string
{
    $months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    return $months[max(1, min(12, $month)) - 1];
}

function formatMonthLabel(string $ym): string
{
    if (strlen($ym) < 7) {
        return $ym;
    }
    $y = (int)substr($ym, 0, 4);
    $m = (int)substr($ym, 5, 2);
    return thaiMonthShort($m) . ' ' . substr((string)($y + 543), -2);
}

/**
 * จัดกลุ่มประเภทน้ำมัน (รวม Diesel PTT/BCP เป็น "Diesel", รวม Gasohol 91 PTT/BCP เป็น "Gasohol 91" ฯลฯ)
 */
function normalizeFuelCategory(string $raw): string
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

/**
 * ประเมินเกรดอัตราสิ้นเปลือง [กม./ลิตร] ตามเกณฑ์มาตรฐาน Bug Solutions
 * ดีมาก: > 13.0 | ดี: 11.0 - 12.99 | พอใช้: 9.0 - 10.99 | ปรับปรุง: < 9.0
 */
function gradeKmPerLiter(?float $kml): string
{
    if ($kml === null) {
        return 'none';
    }
    if ($kml > 13.0) {
        return 'excellent';
    }
    if ($kml >= 11.0) {
        return 'good';
    }
    if ($kml >= 9.0) {
        return 'fair';
    }
    return 'poor';
}

/**
 * ประเมินเกรดอัตราค่าใช้จ่าย [บาท/กม.] ตามเกณฑ์มาตรฐาน Bug Solutions
 * ดีมาก: < 2.60 | ดี: 2.60 - 3.10 | พอใช้: 3.11 - 3.80 | ปรับปรุง: > 3.80
 */
function gradeBahtPerKm(?float $bpk): string
{
    if ($bpk === null) {
        return 'none';
    }
    if ($bpk < 2.60) {
        return 'excellent';
    }
    if ($bpk <= 3.10) {
        return 'good';
    }
    if ($bpk <= 3.80) {
        return 'fair';
    }
    return 'poor';
}

/**
 * สกัดชื่อจังหวัดจากที่อยู่สถานีบริการน้ำมัน (สถานที่ตั้ง (ที่อยู่))
 */
function extractThaiProvince(string $address): string
{
    if ($address === '') {
        return 'ไม่ระบุจังหวัด';
    }
    static $addrCache = [];
    if (isset($addrCache[$address])) {
        return $addrCache[$address];
    }
    static $provinces = [
        'กรุงเทพมหานคร', 'สมุทรปราการ', 'นนทบุรี', 'ปทุมธานี', 'พระนครศรีอยุธยา',
        'อ่างทอง', 'ลพบุรี', 'สิงห์บุรี', 'ชัยนาท', 'สระบุรี',
        'ชลบุรี', 'ระยอง', 'จันทบุรี', 'ตราด', 'ฉะเชิงเทรา',
        'ปราจีนบุรี', 'นครนายก', 'สระแก้ว', 'นครราชสีมา', 'บุรีรัมย์',
        'สุรินทร์', 'ศรีสะเกษ', 'อุบลราชธานี', 'ยโสธร', 'ชัยภูมิ',
        'อำนาจเจริญ', 'บึงกาฬ', 'หนองบัวลำภู', 'ขอนแก่น', 'อุดรธานี',
        'เลย', 'หนองคาย', 'มหาสารคาม', 'ร้อยเอ็ด', 'กาฬสินธุ์',
        'สกลนคร', 'นครพนม', 'มุกดาหาร', 'เชียงใหม่', 'ลำพูน',
        'ลำปาง', 'อุตรดิตถ์', 'แพร่', 'น่าน', 'พะเยา',
        'เชียงราย', 'แม่ฮ่องสอน', 'นครสวรรค์', 'อุทัยธานี', 'กำแพงเพชร',
        'ตาก', 'สุโขทัย', 'พิษณุโลก', 'พิจิตร', 'เพชรบูรณ์',
        'ราชบุรี', 'กาญจนบุรี', 'สุพรรณบุรี', 'นครปฐม', 'สมุทรสาคร',
        'สมุทรสงคราม', 'เพชรบุรี', 'ประจวบคีรีขันธ์', 'นครศรีธรรมราช', 'กระบี่',
        'พังงา', 'ภูเก็ต', 'สุราษฎร์ธานี', 'ระนอง', 'ชุมพร',
        'สงขลา', 'สตูล', 'ตรัง', 'พัทลุง', 'ปัตตานี',
        'ยะลา', 'นราธิวาส',
    ];

    if (strpos($address, 'กรุงเทพ') !== false || strpos($address, 'กทม') !== false) {
        return $addrCache[$address] = 'กรุงเทพมหานคร';
    }
    foreach ($provinces as $prov) {
        if (strpos($address, $prov) !== false) {
            return $addrCache[$address] = $prov;
        }
    }
    return $addrCache[$address] = 'อื่นๆ / ไม่ระบุ';
}

function normalizeTimeForSort(string $raw): string
{
    $s = trim($raw);
    if ($s === '') {
        return '00:00:00';
    }
    if (preg_match('/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/', $s, $m)) {
        return sprintf('%02d:%02d:%02d', (int)$m[1], (int)$m[2], isset($m[3]) ? (int)$m[3] : 0);
    }
    return $s;
}

function nextMonthKey(string $ym): string
{
    $dt = DateTimeImmutable::createFromFormat('!Y-m-d', $ym . '-01');
    return $dt ? $dt->modify('+1 month')->format('Y-m') : '';
}

function lastDayOfMonth(string $ym): string
{
    $dt = DateTimeImmutable::createFromFormat('!Y-m-d', $ym . '-01');
    return $dt ? $dt->modify('last day of this month')->format('Y-m-d') : '';
}

/**
 * เรียงรายการเติมน้ำมันของรถ 1 คันตามวัน-เวลา และกรองค่าเลขไมล์ที่คีย์ผิด/กระโดดผิดปกติด้วย Median Deviation
 *
 * @param array<int, array{row_key:string, role:string, date:string, time:string, id:int, month:string, odo:int, amount:float, liters:float}> $txns
 * @param int $spanMonths
 * @return array<int, array{row_key:string, role:string, date:string, time:string, id:int, month:string, odo:int, amount:float, liters:float, odo_valid:bool}>
 */
function cleanAndSortVehicleOdos(array $txns, int $spanMonths): array
{
    usort($txns, static function (array $a, array $b): int {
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

    $pos = [];
    foreach ($txns as $t) {
        if ($t['odo'] > 0) {
            $pos[] = $t['odo'];
        }
    }

    $median = null;
    $posCount = count($pos);
    if ($posCount >= 3) {
        sort($pos);
        $mid = intdiv($posCount, 2);
        $median = ($posCount % 2 === 1)
            ? (float)$pos[$mid]
            : ($pos[$mid - 1] + $pos[$mid]) / 2.0;
    }

    $maxDev = max(12000, $spanMonths * 2500);
    foreach ($txns as $idx => $t) {
        $valid = ($t['odo'] > 0);
        if ($valid && $median !== null && abs($t['odo'] - $median) > $maxDev) {
            $valid = false;
        }
        $txns[$idx]['odo_valid'] = $valid;
    }
    return $txns;
}

/**
 * คำนวณระยะทางและอัตราสิ้นเปลืองรายเดือนของรถ 1 คัน:
 *   ระยะทางเดือน M = เลขไมล์(บิลแรกที่ไมล์ถูกต้องของเดือน M+1) - เลขไมล์(บิลแรกที่ไมล์ถูกต้องของเดือน M)
 *   - ใช้ทุกบิลตั้งแต่บิลแรกที่ไมล์ถูกต้องของเดือน M จนจบเดือน M (รวม VAT)
 *   - กรณีไม่มีบิลเดือน M+1 หรือช่วงที่เลือกยังไม่จบเดือน M: Fallback เป็น
 *     เลขไมล์(บิลสุดท้ายที่ถูกต้องในเดือน M) - เลขไมล์(บิลแรกที่ถูกต้องในเดือน M)
 *     และรวมลิตร/เงินเฉพาะบิลตั้งแต่บิลแรกที่ถูกต้องจนถึงก่อนบิลสุดท้ายของเดือน M
 *
 * @param array<int, array{row_key:string, role:string, date:string, time:string, id:int, month:string, odo:int, amount:float, liters:float, odo_valid:bool}> $cleanedTxns
 * @param array<string, mixed> $targetMonthSet
 * @param string $rangeEndDate
 * @return array<string, array{valid_km:float, valid_km_liters:float, valid_km_cost:float, km_per_liter:?float, baht_per_km:?float, distance_mode:string}>
 */
function computeVehicleMonthlyEfficiency(array $cleanedTxns, array $targetMonthSet, string $rangeEndDate): array
{
    $mainByMonth = [];
    $firstValidMainByMonth = [];
    $firstValidNextByMonth = [];

    foreach ($cleanedTxns as $t) {
        $m = $t['month'];
        if ($m === '') {
            continue;
        }
        if ($t['role'] === 'main') {
            $idx = count($mainByMonth[$m] ?? []);
            $mainByMonth[$m][] = $t;
            if ($t['odo_valid'] && !isset($firstValidMainByMonth[$m])) {
                $firstValidMainByMonth[$m] = ['idx' => $idx, 'odo' => $t['odo']];
            }
        } elseif ($t['role'] === 'next') {
            if ($t['odo_valid'] && !isset($firstValidNextByMonth[$m])) {
                $firstValidNextByMonth[$m] = ['odo' => $t['odo']];
            }
        }
    }

    $result = [];
    foreach (array_keys($targetMonthSet) as $m) {
        if (empty($mainByMonth[$m])) {
            continue;
        }
        $mList = $mainByMonth[$m];
        $start = $firstValidMainByMonth[$m] ?? null;

        $dist = 0.0;
        $effLiters = 0.0;
        $effCost = 0.0;
        $mode = 'none';

        if ($start !== null) {
            $monthLastDay = lastDayOfMonth($m);
            $canUseNextMonth = ($monthLastDay !== '' && $rangeEndDate >= $monthLastDay);
            $nextM = nextMonthKey($m);
            $nextFirst = null;
            if ($canUseNextMonth && $nextM !== '') {
                $nextFirst = $firstValidMainByMonth[$nextM] ?? $firstValidNextByMonth[$nextM] ?? null;
            }

            if (
                $nextFirst !== null &&
                $nextFirst['odo'] > $start['odo'] &&
                ($nextFirst['odo'] - $start['odo']) <= 15000
            ) {
                $mode = 'next_month';
                $dist = (float)($nextFirst['odo'] - $start['odo']);
                for ($i = $start['idx']; $i < count($mList); $i++) {
                    $effLiters += $mList[$i]['liters'];
                    $effCost += $mList[$i]['amount'];
                }
            } else {
                // Fallback สำหรับเดือนปัจจุบันที่ยังไม่มีบิลเดือนถัดไป หรือช่วง custom ที่ไม่เต็มเดือน
                $endIdx = -1;
                $endOdo = 0;
                for ($i = count($mList) - 1; $i > $start['idx']; $i--) {
                    if (
                        $mList[$i]['odo_valid'] &&
                        $mList[$i]['odo'] > $start['odo'] &&
                        ($mList[$i]['odo'] - $start['odo']) <= 15000
                    ) {
                        $endIdx = $i;
                        $endOdo = $mList[$i]['odo'];
                        break;
                    }
                }
                if ($endIdx > $start['idx']) {
                    $mode = 'same_month_fallback';
                    $dist = (float)($endOdo - $start['odo']);
                    for ($i = $start['idx']; $i < $endIdx; $i++) {
                        $effLiters += $mList[$i]['liters'];
                        $effCost += $mList[$i]['amount'];
                    }
                }
            }
        }

        $kml = null;
        $bpk = null;
        if ($dist >= 50.0 && $effLiters > 0.0) {
            $rawKml = $dist / $effLiters;
            if ($rawKml >= 2.0 && $rawKml <= 35.0) {
                $kml = round($rawKml, 2);
                $bpk = round($effCost / $dist, 2);
            } else {
                $dist = 0.0;
                $effLiters = 0.0;
                $effCost = 0.0;
                $mode = 'none';
            }
        } else {
            $dist = 0.0;
            $effLiters = 0.0;
            $effCost = 0.0;
            $mode = 'none';
        }

        $result[$m] = [
            'valid_km' => $dist,
            'valid_km_liters' => $effLiters,
            'valid_km_cost' => $effCost,
            'km_per_liter' => $kml,
            'baht_per_km' => $bpk,
            'distance_mode' => $mode,
        ];
    }

    return $result;
}

try {
    $tz = new DateTimeZone('Asia/Bangkok');

    $range = (string)($_GET['range'] ?? 'latest_month');
    if (!in_array($range, ['latest_month', 'month', '3m', '6m', 'ytd', 'custom'], true)) {
        $range = 'latest_month';
    }
    $forceRefresh = (string)($_GET['refresh'] ?? '') === '1';
    $rawStartParam = trim((string)($_GET['start'] ?? ''));
    $rawEndParam = trim((string)($_GET['end'] ?? $rawStartParam));
    $rawMonthParam = trim((string)($_GET['month'] ?? ''));

    // ตรวจสอบ Server-Side Cache ก่อนยิง API ภายนอก (TTL 3 นาที, ล้างอัตโนมัติเมื่อนำเข้า CSV ใหม่)
    $cacheSuffix = $range === 'custom'
        ? ($rawStartParam . '|' . $rawEndParam)
        : ($range === 'month' ? $rawMonthParam : '');
    $cacheKey = 'fuel_v13|' . $range . '|' . $cacheSuffix;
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
    $distanceOverrides = DistanceOverrideStore::loadAll($db);
    $vehicleMetaOverrides = VehicleMetaStore::loadAll($db);

    $txnDateCol = DatabaseClient::col('วันที่ทำรายการ');
    $latestRow = $db->select('ser_fleet_card', [
        'select' => 'id,' . $txnDateCol,
        'order' => $txnDateCol . '.desc,id.desc',
        'limit' => 1,
    ]);

    $today = new DateTimeImmutable('today', $tz);
    $latestDataDateStr = !empty($latestRow[0]['วันที่ทำรายการ'])
        ? substr(cleanStr($latestRow[0]['วันที่ทำรายการ']), 0, 10)
        : $today->format('Y-m-d');

    $latestDt = DateTimeImmutable::createFromFormat('!Y-m-d', $latestDataDateStr, $tz) ?: $today;
    $latestMonthStart = $latestDt->modify('first day of this month');
    $latestMonthEnd = $latestDt->modify('last day of this month');

    $prevStartDt = null;
    $prevEndDt = null;
    $prevPeriodLabel = '';

    if ($range === 'custom') {
        $rawStart = trim((string)($_GET['start'] ?? ''));
        $rawEnd = trim((string)($_GET['end'] ?? $rawStart));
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
        $daysDiff = (int)$parsedStart->diff($parsedEnd)->days;
        if ($daysDiff > 730) {
            throw new InvalidArgumentException('เลือกช่วงวันที่ได้สูงสุดไม่เกิน 730 วัน (2 ปี) ต่อครั้ง');
        }
        $startDt = $parsedStart;
        $endDt = $parsedEnd;
        $rangeLabel = 'กำหนดช่วงวันเอง';

        $spanDays = $daysDiff + 1;
        $prevEndDt = $startDt->modify('-1 day');
        $prevStartDt = $prevEndDt->modify('-' . ($spanDays - 1) . ' days');
        $prevPeriodLabel = 'ช่วงก่อนหน้า';
    } elseif ($range === 'month') {
        $parsedMonth = preg_match('/^\d{4}-\d{2}$/', $rawMonthParam)
            ? DateTimeImmutable::createFromFormat('!Y-m-d', $rawMonthParam . '-01', $tz)
            : false;
        if (!$parsedMonth) {
            throw new InvalidArgumentException('รูปแบบเดือนไม่ถูกต้อง กรุณาเลือกเดือนและปีที่ต้องการ');
        }
        $startDt = $parsedMonth->modify('first day of this month');
        $endDt = $parsedMonth->modify('last day of this month');
        $rangeLabel = 'ประจำเดือน ' . thaiMonthShort((int)$startDt->format('n')) . ' ' . ((int)$startDt->format('Y') + 543);
        $prevStartDt = $startDt->modify('-1 month');
        $prevEndDt = $prevStartDt->modify('last day of this month');
        $prevPeriodLabel = 'เดือนก่อนหน้า';
    } elseif ($range === '3m') {
        $startDt = $latestMonthStart->modify('-2 months');
        $endDt = $latestMonthEnd;
        $rangeLabel = '3 เดือนล่าสุด';
        $prevEndDt = $startDt->modify('-1 day');
        $prevStartDt = $startDt->modify('-3 months');
        $prevPeriodLabel = '3 เดือนก่อนหน้า';
    } elseif ($range === '6m') {
        $startDt = $latestMonthStart->modify('-5 months');
        $endDt = $latestMonthEnd;
        $rangeLabel = '6 เดือนล่าสุด';
        $prevEndDt = $startDt->modify('-1 day');
        $prevStartDt = $startDt->modify('-6 months');
        $prevPeriodLabel = '6 เดือนก่อนหน้า';
    } elseif ($range === 'ytd') {
        $year = (int)$latestDt->format('Y');
        $startDt = DateTimeImmutable::createFromFormat('!Y-m-d', "{$year}-01-01", $tz);
        $endDt = $latestMonthEnd;
        $rangeLabel = 'ปี ' . ($year + 543) . ' (YTD)';
        $prevYear = $year - 1;
        $prevStartDt = DateTimeImmutable::createFromFormat('!Y-m-d', "{$prevYear}-01-01", $tz);
        $prevEndDt = DateTimeImmutable::createFromFormat('!Y-m-d', "{$prevYear}-" . $latestMonthEnd->format('m-d'), $tz)
            ?: $startDt->modify('-1 day');
        $prevPeriodLabel = 'ช่วงเดียวกันปีก่อน';
    } else {
        $startDt = $latestMonthStart;
        $endDt = $latestMonthEnd;
        $rangeLabel = 'เดือนล่าสุด (' . thaiMonthShort((int)$latestDt->format('n')) . ' ' . ((int)$latestDt->format('Y') + 543) . ')';
        $prevStartDt = $latestMonthStart->modify('-1 month');
        $prevEndDt = $prevStartDt->modify('last day of this month');
        $prevPeriodLabel = 'เดือนก่อนหน้า';
    }

    $startDate = $startDt->format('Y-m-d');
    $endDate = $endDt->format('Y-m-d');
    $totalDays = (int)$startDt->diff($endDt)->days + 1;

    $singleFullMonthKey = '';
    if (
        strlen($startDate) === 10 &&
        strlen($endDate) === 10 &&
        substr($startDate, 0, 7) === substr($endDate, 0, 7) &&
        substr($startDate, 8, 2) === '01' &&
        $endDate === lastDayOfMonth(substr($startDate, 0, 7))
    ) {
        $singleFullMonthKey = substr($startDate, 0, 7);
    }
    $customRangePeriodKey = $singleFullMonthKey === '' ? ('range:' . $startDate . '..' . $endDate) : '';

    // 1) เตรียมช่วงเวลาทั้งหมด (หลัก + เปรียบเทียบก่อนหน้า + ฐานเลขไมล์ 45 วัน + เปรียบเทียบ 3 เดือน)
    //    แล้วรวมยิงแบบขนาน (Parallel) โดยไม่ดึงช่วงวันที่ซ้ำซ้อนกัน
    $fleetSelect = implode(',', [
        'id',
        '"วันที่ทำรายการ"',
        '"เวลาที่ทำรายการ"',
        '"วันที่เรียกเก็บเงิน"',
        '"ทะเบียนรถ"',
        '"หมายเลขบัตรฟลีทการ์ด"',
        '"ชื่อ-สกุลผู้ถือบัตร"',
        '"วงเงินบัตรต่อเดือน-บา"',
        '"เลขที่ใบกำกับภาษี"',
        '"ชื่อสถานีบริการน้ำมัน"',
        '"สาขาที่สถานี"',
        '"สถานที่ตั้ง (ที่อยู่)"',
        '"จำนวนเงินก่อนภาษีมูลค"',
        '"ภาษีมูลค่าเพิ่ม - บาท"',
        '"จำนวนเงินรวมภาษีมูลค่"',
        '"ประเภทน้ำมัน"',
        '"จำนวนลิตร"',
        '"เลขกิโลเมตร"',
        '"หลักฐานใบเสร็จ"',
    ]);

    $planStartCol = DatabaseClient::col('วันที่แพลนงาน (เริ่ม)');
    $planSelect = implode(',', [
        'id',
        '"วันที่แพลนงาน (เริ่ม)"',
        '"เลขที่ SO"',
        '"ประเภทงาน"',
        '"ชื่อลูกค้า (Ship To)"',
        '"รอบบริการ"',
        '"ทะเบียนรถยนต์"',
        '"CAR ID"',
        '"พนักงานบริการ1"',
        '"พนักงานบริการ2"',
        '"สาขา"',
        '"รีพอร์ต"',
    ]);

    $odoLookbackStart = $startDt->modify('-45 days')->format('Y-m-d');
    $odoLookbackEnd = $startDt->modify('-1 day')->format('Y-m-d');

    $cmpEndMonth = $endDt->modify('first day of this month');
    $cmpMonthKeys = [
        $cmpEndMonth->modify('-2 months')->format('Y-m'),
        $cmpEndMonth->modify('-1 month')->format('Y-m'),
        $cmpEndMonth->format('Y-m'),
    ];
    $cmpStartDt = $cmpEndMonth->modify('-2 months');
    $cmpEndDt = $cmpEndMonth->modify('last day of this month');
    $cmpMonthSet = array_flip($cmpMonthKeys);
    $cmpStartStr = $cmpStartDt->format('Y-m-d');
    $cmpEndStr = $cmpEndDt->format('Y-m-d');
    $needExtraCmp = ($startDt > $cmpStartDt);

    $parallelJobs = [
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
            'maxPages' => 15,
        ],
        'plans_main' => [
            'table' => 'ser_plans',
            'query' => [
                'select' => $planSelect,
                $planStartCol => [
                    'gte.' . $startDate . 'T00:00:00',
                    'lte.' . $endDate . 'T23:59:59',
                ],
                'order' => $planStartCol . '.asc,id.asc',
            ],
            'pageSize' => 1000,
            'maxPages' => 20,
        ],
    ];

    $prevStartStr = $prevStartDt ? $prevStartDt->format('Y-m-d') : '';
    $prevEndStr = $prevEndDt ? $prevEndDt->format('Y-m-d') : '';
    $prevCoveredByCmpBefore = false;

    if ($needExtraCmp) {
        $beforeEndStr = $startDt->modify('-1 day')->format('Y-m-d');
        $parallelJobs['fleet_cmp_before'] = [
            'table' => 'ser_fleet_card',
            'query' => [
                'select' => 'id,"วันที่ทำรายการ","เวลาที่ทำรายการ","ทะเบียนรถ","หมายเลขบัตรฟลีทการ์ด","วงเงินบัตรต่อเดือน-บา","จำนวนเงินรวมภาษีมูลค่","จำนวนลิตร","เลขกิโลเมตร"',
                $txnDateCol => [
                    'gte.' . $cmpStartStr,
                    'lte.' . $beforeEndStr,
                ],
                'order' => $txnDateCol . '.asc,"เวลาที่ทำรายการ".asc,id.asc',
            ],
            'pageSize' => 1000,
            'maxPages' => 10,
        ];
        $parallelJobs['fleet_cmp_odo'] = [
            'table' => 'ser_fleet_card',
            'query' => [
                'select' => 'id,"วันที่ทำรายการ","เวลาที่ทำรายการ","ทะเบียนรถ","หมายเลขบัตรฟลีทการ์ด","เลขกิโลเมตร"',
                $txnDateCol => [
                    'gte.' . $cmpStartDt->modify('-45 days')->format('Y-m-d'),
                    'lte.' . $cmpStartDt->modify('-1 day')->format('Y-m-d'),
                ],
                'order' => $txnDateCol . '.asc,"เวลาที่ทำรายการ".asc,id.asc',
            ],
            'pageSize' => 1000,
            'maxPages' => 5,
        ];
        $parallelJobs['plans_cmp_before'] = [
            'table' => 'ser_plans',
            'query' => [
                'select' => '"วันที่แพลนงาน (เริ่ม)","ทะเบียนรถยนต์","CAR ID","สาขา","พนักงานบริการ1","รีพอร์ต"',
                $planStartCol => [
                    'gte.' . $cmpStartStr . 'T00:00:00',
                    'lte.' . $beforeEndStr . 'T23:59:59',
                ],
            ],
            'pageSize' => 1000,
            'maxPages' => 15,
        ];

        // กรณี custom range สิ้นสุดกลางเดือน ให้ดึงช่วงท้ายเดือนของ 3M เพิ่มเฉพาะส่วนที่ยังไม่ครอบคลุม
        if ($endDate < $cmpEndStr) {
            $afterStartStr = $endDt->modify('+1 day')->format('Y-m-d');
            $parallelJobs['fleet_cmp_after'] = [
                'table' => 'ser_fleet_card',
                'query' => [
                    'select' => 'id,"วันที่ทำรายการ","เวลาที่ทำรายการ","ทะเบียนรถ","หมายเลขบัตรฟลีทการ์ด","วงเงินบัตรต่อเดือน-บา","จำนวนเงินรวมภาษีมูลค่","จำนวนลิตร","เลขกิโลเมตร"',
                    $txnDateCol => [
                        'gte.' . $afterStartStr,
                        'lte.' . $cmpEndStr,
                    ],
                    'order' => $txnDateCol . '.asc,"เวลาที่ทำรายการ".asc,id.asc',
                ],
                'pageSize' => 1000,
                'maxPages' => 5,
            ];
            $parallelJobs['plans_cmp_after'] = [
                'table' => 'ser_plans',
                'query' => [
                    'select' => '"วันที่แพลนงาน (เริ่ม)","ทะเบียนรถยนต์","CAR ID","สาขา","พนักงานบริการ1","รีพอร์ต"',
                    $planStartCol => [
                        'gte.' . $afterStartStr . 'T00:00:00',
                        'lte.' . $cmpEndStr . 'T23:59:59',
                    ],
                ],
                'pageSize' => 1000,
                'maxPages' => 5,
            ];
        }

        if ($prevStartDt && $prevEndDt && $prevStartStr >= $cmpStartStr && $prevEndStr <= $beforeEndStr) {
            $prevCoveredByCmpBefore = true;
        } elseif ($prevStartDt && $prevEndDt) {
            $parallelJobs['fleet_prev'] = [
                'table' => 'ser_fleet_card',
                'query' => [
                    'select' => '"จำนวนเงินรวมภาษีมูลค่","จำนวนลิตร"',
                    $txnDateCol => [
                        'gte.' . $prevStartStr,
                        'lte.' . $prevEndStr,
                    ],
                ],
                'pageSize' => 1000,
                'maxPages' => 10,
            ];
        }
    } else {
        $parallelJobs['fleet_odo'] = [
            'table' => 'ser_fleet_card',
            'query' => [
                'select' => 'id,"วันที่ทำรายการ","เวลาที่ทำรายการ","ทะเบียนรถ","หมายเลขบัตรฟลีทการ์ด","เลขกิโลเมตร"',
                $txnDateCol => [
                    'gte.' . $odoLookbackStart,
                    'lte.' . $odoLookbackEnd,
                ],
                'order' => $txnDateCol . '.asc,"เวลาที่ทำรายการ".asc,id.asc',
            ],
            'pageSize' => 1000,
            'maxPages' => 5,
        ];
        if ($prevStartDt && $prevEndDt) {
            $parallelJobs['fleet_prev'] = [
                'table' => 'ser_fleet_card',
                'query' => [
                    'select' => '"จำนวนเงินรวมภาษีมูลค่","จำนวนลิตร"',
                    $txnDateCol => [
                        'gte.' . $prevStartStr,
                        'lte.' . $prevEndStr,
                    ],
                ],
                'pageSize' => 1000,
                'maxPages' => 10,
            ];
        }
    }

    // ดึงบิลของเดือนถัดไปจาก $endDt แบบขนาน (เฉพาะเมื่อมีข้อมูลในเดือนถัดไปจริง) เพื่อใช้คำนวณ:
    // ระยะทางเดือน M = เลขกิโลเมตร(บิลแรกเดือน M+1) - เลขกิโลเมตร(บิลแรกเดือน M)
    $nextMonthStartDt = $endDt->modify('first day of next month');
    $nextMonthEndDt = $nextMonthStartDt->modify('last day of this month');
    $lookaheadStart = $nextMonthStartDt->format('Y-m-d');
    $lookaheadEnd = $nextMonthEndDt->format('Y-m-d');
    if ($lookaheadStart <= $latestDataDateStr) {
        $parallelJobs['fleet_next_month'] = [
            'table' => 'ser_fleet_card',
            'query' => [
                'select' => 'id,"วันที่ทำรายการ","เวลาที่ทำรายการ","ทะเบียนรถ","หมายเลขบัตรฟลีทการ์ด","เลขกิโลเมตร"',
                $txnDateCol => [
                    'gte.' . $lookaheadStart,
                    'lte.' . $lookaheadEnd,
                ],
                'order' => $txnDateCol . '.asc,"เวลาที่ทำรายการ".asc,id.asc',
            ],
            'pageSize' => 1000,
            'maxPages' => 5,
        ];
    }

    $fetched = $db->selectAllParallel($parallelJobs);

    $fleetRows = mergeFleetCardSessions($fetched['fleet_main'] ?? [], 10);
    $planRows = $fetched['plans_main'] ?? [];
    $fleetNextMonthRows = mergeFleetCardSessions($fetched['fleet_next_month'] ?? [], 10);

    // 2) คำนวณยอดเปรียบเทียบช่วงก่อนหน้า และฐานเลขกิโลเมตรโดยไม่ต้องยิง query ซ้ำ
    $prevAmount = 0.0;
    $prevLiters = 0.0;
    if ($prevCoveredByCmpBefore) {
        foreach ($fetched['fleet_cmp_before'] ?? [] as $pr) {
            $d = substr(cleanStr($pr['วันที่ทำรายการ'] ?? ''), 0, 10);
            if ($d >= $prevStartStr && $d <= $prevEndStr) {
                $prevAmount += toFloat($pr['จำนวนเงินรวมภาษีมูลค่'] ?? 0);
                $prevLiters += toFloat($pr['จำนวนลิตร'] ?? 0);
            }
        }
    } elseif ($prevStartDt && $prevEndDt) {
        foreach ($fetched['fleet_prev'] ?? [] as $pr) {
            $prevAmount += toFloat($pr['จำนวนเงินรวมภาษีมูลค่'] ?? 0);
            $prevLiters += toFloat($pr['จำนวนลิตร'] ?? 0);
        }
    }

    if ($needExtraCmp) {
        $fleetCmpBefore = mergeFleetCardSessions($fetched['fleet_cmp_before'] ?? [], 10);
        $fleetCmpOdo = mergeFleetCardSessions($fetched['fleet_cmp_odo'] ?? [], 10);
        $fleetCmpAfter = mergeFleetCardSessions($fetched['fleet_cmp_after'] ?? [], 10);
        $plansCmpBefore = $fetched['plans_cmp_before'] ?? [];
        $plansCmpAfter = $fetched['plans_cmp_after'] ?? [];

        $odoSeedRows = [];
        foreach (array_merge($fleetCmpOdo, $fleetCmpBefore) as $osRow) {
            $d = substr(cleanStr($osRow['วันที่ทำรายการ'] ?? ''), 0, 10);
            if ($d >= $odoLookbackStart && $d <= $odoLookbackEnd) {
                $odoSeedRows[] = $osRow;
            }
        }

        $cmpFleetRows = array_merge($fleetCmpBefore, $fleetRows, $fleetCmpAfter);
        $cmpOdoSeedRows = $fleetCmpOdo;
        $cmpPlanRows = array_merge($plansCmpBefore, $planRows, $plansCmpAfter);
    } else {
        $odoSeedRows = mergeFleetCardSessions($fetched['fleet_odo'] ?? [], 10);
        $cmpFleetRows = $fleetRows;
        $cmpOdoSeedRows = $odoSeedRows;
        $cmpPlanRows = $planRows;
    }

    // วิเคราะห์ข้อมูล ser_plans รายรถ รายบุคคล รายเดือน รายสาขา และ Pivot สาขา x รถ
    $planByVehicle = [];
    $planByPerson = [];
    $plansByPersonMonth = [];
    $completedPlansByPersonMonth = [];
    $plansByPersonVehicle = [];
    $completedPlansByPersonVehicle = [];
    $driverByVehicleDate = [];
    $driverByVehicleMonth = [];
    $plansByDate = [];
    $plansByMonth = [];
    $plansByVehicleMonth = [];
    $completedPlansByVehicleMonth = [];
    $plansByVehicleDate = [];
    $branchPivotCounts = []; // [branch][pKey] => count
    $totalPlansAll = 0;
    $completedPlansAll = 0;

    foreach ($planRows as $p) {
        $pDate = parsePlanDate($p['วันที่แพลนงาน (เริ่ม)'] ?? null);
        $pMonth = strlen($pDate) >= 7 ? substr($pDate, 0, 7) : '';
        $plateRaw = cleanStr($p['ทะเบียนรถยนต์'] ?? '');
        $carIdRaw = formatCarId(cleanStr($p['CAR ID'] ?? ''));
        $branch = cleanStr($p['สาขา'] ?? '');
        $branchClean = $branch !== '' ? $branch : 'ไม่ระบุ';
        $staff1 = normalizePersonName(cleanStr($p['พนักงานบริการ1'] ?? ''));
        $staff2 = normalizePersonName(cleanStr($p['พนักงานบริการ2'] ?? ''));
        $primaryStaff = $staff1 !== '' ? $staff1 : $staff2;
        $reportVal = cleanStr($p['รีพอร์ต'] ?? '');
        $isCompleted = ($reportVal !== '' && $reportVal !== '-');

        $totalPlansAll++;
        if ($isCompleted) {
            $completedPlansAll++;
        }
        if ($pDate !== '') {
            $plansByDate[$pDate] = ($plansByDate[$pDate] ?? 0) + 1;
        }
        if ($pMonth !== '') {
            $plansByMonth[$pMonth] = ($plansByMonth[$pMonth] ?? 0) + 1;
        }

        $pKey = ($plateRaw !== '' && $plateRaw !== '-') ? normalizePlate($plateRaw) : '';

        // สะสมแผนงานรายบุคคล (พนักงานบริการหลัก)
        if ($primaryStaff !== '') {
            if (!isset($planByPerson[$primaryStaff])) {
                $planByPerson[$primaryStaff] = [
                    'plans' => 0,
                    'completed' => 0,
                    'branches' => [],
                    'vehicles' => [],
                    'active_dates' => [],
                    'recent_jobs' => [],
                ];
            }
            $planByPerson[$primaryStaff]['plans']++;
            if ($isCompleted) {
                $planByPerson[$primaryStaff]['completed']++;
            }
            $planByPerson[$primaryStaff]['branches'][$branchClean] = ($planByPerson[$primaryStaff]['branches'][$branchClean] ?? 0) + 1;
            if ($pKey !== '') {
                $planByPerson[$primaryStaff]['vehicles'][$pKey] = ($planByPerson[$primaryStaff]['vehicles'][$pKey] ?? 0) + 1;
                $pvKey = $primaryStaff . '|' . $pKey;
                $plansByPersonVehicle[$pvKey] = ($plansByPersonVehicle[$pvKey] ?? 0) + 1;
                if ($isCompleted) {
                    $completedPlansByPersonVehicle[$pvKey] = ($completedPlansByPersonVehicle[$pvKey] ?? 0) + 1;
                }
            }
            if ($pMonth !== '') {
                $persMKey = $primaryStaff . '|' . $pMonth;
                $plansByPersonMonth[$persMKey] = ($plansByPersonMonth[$persMKey] ?? 0) + 1;
                if ($isCompleted) {
                    $completedPlansByPersonMonth[$persMKey] = ($completedPlansByPersonMonth[$persMKey] ?? 0) + 1;
                }
            }
            if ($pDate !== '') {
                $planByPerson[$primaryStaff]['active_dates'][$pDate] = true;
            }
            $planByPerson[$primaryStaff]['recent_jobs'][] = [
                'date' => $pDate,
                'so_no' => cleanStr($p['เลขที่ SO'] ?? ''),
                'customer' => cleanStr($p['ชื่อลูกค้า (Ship To)'] ?? ''),
                'plate' => $plateRaw !== '' ? $plateRaw : '-',
                'branch' => $branchClean,
                'completed' => $isCompleted,
            ];
            if (count($planByPerson[$primaryStaff]['recent_jobs']) > 12) {
                array_shift($planByPerson[$primaryStaff]['recent_jobs']);
            }
        }

        if ($pKey === '') {
            continue;
        }

        if (!isset($planByVehicle[$pKey])) {
            $planByVehicle[$pKey] = [
                'plate_display' => $plateRaw,
                'car_id' => $carIdRaw,
                'plans' => 0,
                'completed' => 0,
                'branches' => [],
                'drivers' => [],
                'active_dates' => [],
                'recent_jobs' => [],
            ];
        }
        if ($carIdRaw !== '' && $planByVehicle[$pKey]['car_id'] === '') {
            $planByVehicle[$pKey]['car_id'] = $carIdRaw;
        }

        $planByVehicle[$pKey]['plans']++;
        if ($isCompleted) {
            $planByVehicle[$pKey]['completed']++;
        }
        $planByVehicle[$pKey]['branches'][$branchClean] = ($planByVehicle[$pKey]['branches'][$branchClean] ?? 0) + 1;
        $branchPivotCounts[$branchClean][$pKey] = ($branchPivotCounts[$branchClean][$pKey] ?? 0) + 1;

        if ($primaryStaff !== '') {
            $planByVehicle[$pKey]['drivers'][$primaryStaff] = ($planByVehicle[$pKey]['drivers'][$primaryStaff] ?? 0) + 1;
            if ($pDate !== '') {
                $vdDrvKey = $pKey . '|' . $pDate;
                $driverByVehicleDate[$vdDrvKey][$primaryStaff] = ($driverByVehicleDate[$vdDrvKey][$primaryStaff] ?? 0) + 1;
            }
            if ($pMonth !== '') {
                $vmDrvKey = $pKey . '|' . $pMonth;
                $driverByVehicleMonth[$vmDrvKey][$primaryStaff] = ($driverByVehicleMonth[$vmDrvKey][$primaryStaff] ?? 0) + 1;
            }
        }
        if ($pMonth !== '') {
            $pmKey = $pKey . '|' . $pMonth;
            $plansByVehicleMonth[$pmKey] = ($plansByVehicleMonth[$pmKey] ?? 0) + 1;
            if ($isCompleted) {
                $completedPlansByVehicleMonth[$pmKey] = ($completedPlansByVehicleMonth[$pmKey] ?? 0) + 1;
            }
        }
        if ($pDate !== '') {
            $planByVehicle[$pKey]['active_dates'][$pDate] = true;
            $vdKey = $pKey . '|' . $pDate;
            if (!isset($plansByVehicleDate[$vdKey])) {
                $plansByVehicleDate[$vdKey] = ['count' => 0, 'jobs' => []];
            }
            $plansByVehicleDate[$vdKey]['count']++;
            if (count($plansByVehicleDate[$vdKey]['jobs']) < 6) {
                $plansByVehicleDate[$vdKey]['jobs'][] = [
                    'so_no' => cleanStr($p['เลขที่ SO'] ?? ''),
                    'customer' => cleanStr($p['ชื่อลูกค้า (Ship To)'] ?? ''),
                    'job_type' => cleanStr($p['ประเภทงาน'] ?? ''),
                    'service_round' => cleanStr($p['รอบบริการ'] ?? ''),
                    'branch' => $branchClean,
                    'completed' => $isCompleted,
                ];
            }
        }

        if (count($planByVehicle[$pKey]['recent_jobs']) < 8) {
            $planByVehicle[$pKey]['recent_jobs'][] = [
                'date' => $pDate,
                'so_no' => cleanStr($p['เลขที่ SO'] ?? ''),
                'customer' => cleanStr($p['ชื่อลูกค้า (Ship To)'] ?? ''),
                'branch' => $branchClean,
                'driver' => $staff1 !== '' ? $staff1 : $staff2,
                'completed' => $isCompleted,
            ];
        }
    }

    // ชื่อประจำรถสำหรับทะเบียนที่ระบุเพิ่มเติม (แสดงต่อท้ายทะเบียนรถและติดในข้อมูลผู้ใช้งาน)
    $plateOwnerNames = [
        normalizePlate('5กฮ6260') => 'qa',
        normalizePlate('กพ5673') => 'รถส่วนตัวพี่ตั้ม',
        normalizePlate('6กข9070') => 'qa',
        normalizePlate('6กณ2443') => 'รถผู้บริหารคุณท็อป',
        normalizePlate('1ฒห5665') => 'ช่างเก๋ ชะอำ',
    ];

    $formatPlateDisplay = static function (string $plateRaw, string $pKey) use ($plateOwnerNames): string {
        $base = $plateRaw !== '' ? $plateRaw : 'ไม่ระบุทะเบียน';
        if (isset($plateOwnerNames[$pKey])) {
            return $base . ' (' . $plateOwnerNames[$pKey] . ')';
        }
        return $base;
    };

    $vehicleMetaCache = [];
    $resolveVehicleMeta = static function (string $pKey) use (&$planByVehicle, &$vehicleMetaCache, $plateOwnerNames): array {
        if (isset($vehicleMetaCache[$pKey])) {
            return $vehicleMetaCache[$pKey];
        }
        $overrideName = $plateOwnerNames[$pKey] ?? null;
        if (!isset($planByVehicle[$pKey])) {
            return $vehicleMetaCache[$pKey] = [
                'car_id' => '-',
                'branch' => 'ไม่ระบุ (ไม่มีแผนงาน)',
                'driver' => $overrideName ?? '-',
                'plans' => 0,
                'completed_plans' => 0,
                'active_plan_days' => 0,
                'recent_jobs' => [],
            ];
        }
        $info = $planByVehicle[$pKey];
        $branch = 'ไม่ระบุ';
        if (!empty($info['branches'])) {
            arsort($info['branches']);
            $branch = (string)array_key_first($info['branches']);
        }
        $driver = '-';
        if ($overrideName !== null) {
            $driver = $overrideName;
        } elseif (!empty($info['drivers'])) {
            arsort($info['drivers']);
            $driver = (string)array_key_first($info['drivers']);
        }
        return $vehicleMetaCache[$pKey] = [
            'car_id' => $info['car_id'] !== '' ? $info['car_id'] : '-',
            'branch' => $branch,
            'driver' => $driver,
            'plans' => (int)$info['plans'],
            'completed_plans' => (int)$info['completed'],
            'active_plan_days' => count($info['active_dates']),
            'recent_jobs' => array_reverse($info['recent_jobs']),
        ];
    };

    // เตรียมโครงสร้างกราฟรายวัน & รายเดือน
    $dailyMap = [];
    if ($totalDays <= 62) {
        $cursor = $startDt;
        while ($cursor <= $endDt) {
            $dKey = $cursor->format('Y-m-d');
            $dailyMap[$dKey] = [
                'key' => $dKey,
                'label' => $cursor->format('d/m'),
                'amount' => 0.0,
                'liters' => 0.0,
                'txns' => 0,
                'plans' => (int)($plansByDate[$dKey] ?? 0),
            ];
            $cursor = $cursor->modify('+1 day');
        }
    }

    $monthlyMap = [];
    $mCursor = $startDt->modify('first day of this month');
    $mEnd = $endDt->modify('first day of this month');
    while ($mCursor <= $mEnd) {
        $mKey = $mCursor->format('Y-m');
        $monthlyMap[$mKey] = [
            'key' => $mKey,
            'label' => formatMonthLabel($mKey),
            'amount' => 0.0,
            'liters' => 0.0,
            'txns' => 0,
            'plans' => (int)($plansByMonth[$mKey] ?? 0),
        ];
        $mCursor = $mCursor->modify('+1 month');
    }

    // นับจำนวนครั้งเติมต่อ (รถ, วัน)
    $vehicleDateCount = [];
    foreach ($fleetRows as $r) {
        $d = substr(cleanStr($r['วันที่ทำรายการ'] ?? ''), 0, 10);
        $pk = normalizePlate(cleanStr($r['ทะเบียนรถ'] ?? ''));
        if ($d !== '' && $pk !== '') {
            $k = $pk . '|' . $d;
            $vehicleDateCount[$k] = ($vehicleDateCount[$k] ?? 0) + 1;
        }
    }

    // ประมวลผลรายการเติมน้ำมันทั้งหมด
    $totalAmount = 0.0;
    $totalBeforeVat = 0.0;
    $totalVat = 0.0;
    $totalLiters = 0.0;
    $totalTxns = 0;

    $fuelCatMap = [];
    $branchMap = [];
    $stationMap = [];
    $vehiclesMap = [];
    $vehicleMonthlyMap = []; // [pKey|YYYY-MM] => metrics
    $personsMap = []; // [personName] => metrics
    $personMonthlyMap = []; // [personName|YYYY-MM] => metrics
    $personVehicleMap = []; // [personName|pKey] => metrics
    $vmPersonLiters = []; // [pKey|YYYY-MM][personName] => liters
    $vmPersonAmount = []; // [pKey|YYYY-MM][personName] => amount
    $provincePivotCounts = []; // [province][pKey] => count
    $lastOdoByVehicle = [];

    // ทะเบียนรถที่ตัดออกจากตารางสรุป (รายคัน / รายบุคคล / รายเดือน / Pivot)
    $excludedSummaryPlates = array_flip(array_map('normalizePlate', [
        'กพ5673',
        '6กณ2443',
    ]));

    $topCountKey = static function (array $counts): string {
        if (empty($counts)) {
            return '';
        }
        arsort($counts);
        return (string)array_key_first($counts);
    };

    // เตรียมข้อมูลเลขกิโลเมตรแยกตามทะเบียนรถ (ฐานย้อนหลัง + ช่วงหลัก + บิลเดือนถัดไป)
    // เพื่อกรองเลขไมล์คีย์ผิด และคำนวณระยะทางรายเดือนแบบ "บิลแรกเดือนถัดไป - บิลแรกเดือนนี้"
    $mainOdoRawByPlate = [];
    foreach ($odoSeedRows as $sIdx => $os) {
        $pkSeed = normalizePlate(cleanStr($os['ทะเบียนรถ'] ?? ''));
        if ($pkSeed === '') {
            continue;
        }
        $dSeed = substr(cleanStr($os['วันที่ทำรายการ'] ?? ''), 0, 10);
        $mainOdoRawByPlate[$pkSeed][] = [
            'row_key' => 'seed:' . $sIdx,
            'role' => 'seed',
            'date' => $dSeed,
            'time' => normalizeTimeForSort(cleanStr($os['เวลาที่ทำรายการ'] ?? '')),
            'id' => (int)($os['id'] ?? $sIdx),
            'month' => strlen($dSeed) >= 7 ? substr($dSeed, 0, 7) : '',
            'odo' => (int)round(toFloat($os['เลขกิโลเมตร'] ?? 0)),
            'amount' => 0.0,
            'liters' => 0.0,
        ];
    }
    foreach ($fleetRows as $fIdx => $fr) {
        $plRaw = cleanStr($fr['ทะเบียนรถ'] ?? '');
        $pkMain = $plRaw !== '' ? normalizePlate($plRaw) : '__unknown__';
        $dMain = substr(cleanStr($fr['วันที่ทำรายการ'] ?? ''), 0, 10);
        $mainOdoRawByPlate[$pkMain][] = [
            'row_key' => 'main:' . $fIdx,
            'role' => 'main',
            'date' => $dMain,
            'time' => normalizeTimeForSort(cleanStr($fr['เวลาที่ทำรายการ'] ?? '')),
            'id' => (int)($fr['id'] ?? $fIdx),
            'month' => strlen($dMain) >= 7 ? substr($dMain, 0, 7) : '',
            'odo' => (int)round(toFloat($fr['เลขกิโลเมตร'] ?? 0)),
            'amount' => toFloat($fr['จำนวนเงินรวมภาษีมูลค่'] ?? 0),
            'liters' => toFloat($fr['จำนวนลิตร'] ?? 0),
        ];
    }
    foreach ($fleetNextMonthRows as $nIdx => $nr) {
        $pkNext = normalizePlate(cleanStr($nr['ทะเบียนรถ'] ?? ''));
        if ($pkNext === '') {
            continue;
        }
        $dNext = substr(cleanStr($nr['วันที่ทำรายการ'] ?? ''), 0, 10);
        $mainOdoRawByPlate[$pkNext][] = [
            'row_key' => 'next:' . $nIdx,
            'role' => 'next',
            'date' => $dNext,
            'time' => normalizeTimeForSort(cleanStr($nr['เวลาที่ทำรายการ'] ?? '')),
            'id' => (int)($nr['id'] ?? $nIdx),
            'month' => strlen($dNext) >= 7 ? substr($dNext, 0, 7) : '',
            'odo' => (int)round(toFloat($nr['เลขกิโลเมตร'] ?? 0)),
            'amount' => 0.0,
            'liters' => 0.0,
        ];
    }

    $mainOdoValidByRowKey = [];
    $mainMonthlyEffByPlate = [];
    $mainSpanMonths = max(1, count($monthlyMap)) + 2;
    foreach ($mainOdoRawByPlate as $pkOdo => $rawList) {
        $cleanedList = cleanAndSortVehicleOdos($rawList, $mainSpanMonths);
        foreach ($cleanedList as $item) {
            if ($item['role'] === 'seed' && $item['odo_valid']) {
                $lastOdoByVehicle[$pkOdo] = $item['odo'];
            } elseif ($item['role'] === 'main') {
                $mainOdoValidByRowKey[$item['row_key']] = $item['odo_valid'];
            }
        }
        $mainMonthlyEffByPlate[$pkOdo] = computeVehicleMonthlyEfficiency($cleanedList, $monthlyMap, $endDate);
    }

    $fleetValidKm = 0.0;
    $fleetValidLiters = 0.0;
    $fleetValidCost = 0.0;

    $sameDayRepeatTxns = 0;
    $missingOdoTxns = 0;
    $noPlanTxns = 0;

    $txnsOut = [];

    foreach ($fleetRows as $fIdx => $r) {
        $id = (int)($r['id'] ?? 0);
        $txnDate = substr(cleanStr($r['วันที่ทำรายการ'] ?? ''), 0, 10);
        $txnTime = cleanStr($r['เวลาที่ทำรายการ'] ?? '');
        $txnMonth = strlen($txnDate) >= 7 ? substr($txnDate, 0, 7) : '';
        $billDate = substr(cleanStr($r['วันที่เรียกเก็บเงิน'] ?? ''), 0, 10);

        $plateRaw = cleanStr($r['ทะเบียนรถ'] ?? '');
        $pKey = $plateRaw !== '' ? normalizePlate($plateRaw) : '__unknown__';
        $plateDisplay = $formatPlateDisplay($plateRaw, $pKey);

        $cardNo = cleanStr($r['หมายเลขบัตรฟลีทการ์ด'] ?? '');
        $cardHolder = cleanStr($r['ชื่อ-สกุลผู้ถือบัตร'] ?? '');
        $monthlyLimit = toFloat($r['วงเงินบัตรต่อเดือน-บา'] ?? 0);
        $taxInv = cleanStr($r['เลขที่ใบกำกับภาษี'] ?? '');
        $station = cleanStr($r['ชื่อสถานีบริการน้ำมัน'] ?? '');
        $stationBranch = cleanStr($r['สาขาที่สถานี'] ?? '');
        $stationAddr = cleanStr($r['สถานที่ตั้ง (ที่อยู่)'] ?? '');
        $province = extractThaiProvince($stationAddr);
        $beforeVat = toFloat($r['จำนวนเงินก่อนภาษีมูลค'] ?? 0);
        $vat = toFloat($r['ภาษีมูลค่าเพิ่ม - บาท'] ?? 0);
        $amount = toFloat($r['จำนวนเงินรวมภาษีมูลค่'] ?? 0);
        $fuelRaw = cleanStr($r['ประเภทน้ำมัน'] ?? '');
        $fuelCat = normalizeFuelCategory($fuelRaw);
        $liters = toFloat($r['จำนวนลิตร'] ?? 0);
        $odometer = (int)round(toFloat($r['เลขกิโลเมตร'] ?? 0));
        $receiptUrl = cleanStr($r['หลักฐานใบเสร็จ'] ?? '');
        $unitPrice = $liters > 0 ? round($amount / $liters, 2) : 0.0;

        $vMeta = $resolveVehicleMeta($pKey);
        $branchKey = $vMeta['branch'];

        if (!isset($vehiclesMap[$pKey])) {
            $vehiclesMap[$pKey] = [
                'car_id' => $vMeta['car_id'],
                'plate' => $plateDisplay,
                'plate_key' => $pKey,
                'card_no' => $cardNo,
                'branch' => $branchKey,
                'driver' => $vMeta['driver'],
                'monthly_limit' => $monthlyLimit,
                'total_amount' => 0.0,
                'total_before_vat' => 0.0,
                'total_vat' => 0.0,
                'total_liters' => 0.0,
                'txns' => 0,
                'plans' => $vMeta['plans'],
                'completed_plans' => $vMeta['completed_plans'],
                'active_plan_days' => $vMeta['active_plan_days'],
                'fuel_types' => [],
                'monthly_spend' => [],
                'valid_km' => 0.0,
                'auto_km' => 0.0,
                'auto_km_liters' => 0.0,
                'auto_km_cost' => 0.0,
                'valid_km_liters' => 0.0,
                'valid_km_cost' => 0.0,
                'has_manual_distance' => false,
                'is_range_manual_distance' => false,
                'manual_months' => [],
                'missing_odo_count' => 0,
                'same_day_repeat_count' => 0,
                'no_plan_txn_count' => 0,
                'last_txn_date' => '',
                'last_odometer' => 0,
                'recent_txns' => [],
                'recent_jobs' => $vMeta['recent_jobs'],
            ];
        }

        if ($monthlyLimit > 0) {
            $vehiclesMap[$pKey]['monthly_limit'] = $monthlyLimit;
        }
        if ($cardNo !== '') {
            $vehiclesMap[$pKey]['card_no'] = $cardNo;
        }

        // สร้างโครงสร้างรายคัน x รายเดือน (สำหรับตารางแบบรูปที่ 2)
        $vmKey = $pKey . '|' . $txnMonth;
        if ($txnMonth !== '' && !isset($vehicleMonthlyMap[$vmKey])) {
            $vehicleMonthlyMap[$vmKey] = [
                'car_id' => $vMeta['car_id'],
                'plate' => $plateDisplay,
                'plate_key' => $pKey,
                'branch' => $branchKey,
                'driver' => $vMeta['driver'],
                'month' => $txnMonth,
                'monthly_limit' => $monthlyLimit,
                'plans' => (int)($plansByVehicleMonth[$vmKey] ?? 0),
                'completed_plans' => (int)($completedPlansByVehicleMonth[$vmKey] ?? 0),
                'amount' => 0.0,
                'liters' => 0.0,
                'txns' => 0,
                'valid_km' => 0.0,
                'auto_km' => 0.0,
                'auto_km_liters' => 0.0,
                'auto_km_cost' => 0.0,
                'valid_km_liters' => 0.0,
                'valid_km_cost' => 0.0,
                'is_manual_distance' => false,
            ];
        }
        if ($txnMonth !== '' && $monthlyLimit > 0) {
            $vehicleMonthlyMap[$vmKey]['monthly_limit'] = $monthlyLimit;
        }

        // คำนวณระยะทางเพิ่มรายบิล (delta_km สำหรับหน้ารายการเติมน้ำมัน)
        // ป้องกันเลขไมล์คีย์ผิด/ติดลบไม่ให้ทับค่าฐาน $lastOdoByVehicle
        $deltaKm = null;
        $isOdoValid = !empty($mainOdoValidByRowKey['main:' . $fIdx]);
        if ($odometer > 0) {
            if ($isOdoValid) {
                if (isset($lastOdoByVehicle[$pKey])) {
                    $diff = $odometer - $lastOdoByVehicle[$pKey];
                    if ($diff > 0 && $diff <= 3000) {
                        $deltaKm = $diff;
                        $lastOdoByVehicle[$pKey] = $odometer;
                    } elseif ($diff === 0) {
                        // เติมซ้ำที่เลขไมล์เดิม ไม่เปลี่ยนฐาน
                    }
                    // กรณี diff < 0 หรือ diff > 3000: ไม่ทับ $lastOdoByVehicle เพื่อไม่ให้กระทบการคำนวณบิลถัดไป
                } else {
                    $lastOdoByVehicle[$pKey] = $odometer;
                }
                $vehiclesMap[$pKey]['last_odometer'] = $odometer;
            }
        } else {
            $vehiclesMap[$pKey]['missing_odo_count']++;
            $missingOdoTxns++;
        }

        // ตรวจจับความผิดปกติ (Audit Flags)
        $vdKey = $pKey . '|' . $txnDate;
        $isSameDayRepeat = ($vehicleDateCount[$vdKey] ?? 0) >= 2;
        $dayPlansInfo = $plansByVehicleDate[$vdKey] ?? ['count' => 0, 'jobs' => []];
        $isNoPlanOnDay = $dayPlansInfo['count'] === 0;

        $flags = [];
        if ($isSameDayRepeat) {
            $flags[] = 'same_day_repeat';
            $sameDayRepeatTxns++;
            $vehiclesMap[$pKey]['same_day_repeat_count']++;
        }
        if ($odometer <= 0) {
            $flags[] = 'missing_odometer';
        }
        if ($isNoPlanOnDay) {
            $flags[] = 'no_plan_on_day';
            $noPlanTxns++;
            $vehiclesMap[$pKey]['no_plan_txn_count']++;
        }

        // สะสมยอดรวม
        $totalAmount += $amount;
        $totalBeforeVat += $beforeVat;
        $totalVat += $vat;
        $totalLiters += $liters;
        $totalTxns++;

        // สะสมรายคัน
        $vehiclesMap[$pKey]['total_amount'] += $amount;
        $vehiclesMap[$pKey]['total_before_vat'] += $beforeVat;
        $vehiclesMap[$pKey]['total_vat'] += $vat;
        $vehiclesMap[$pKey]['total_liters'] += $liters;
        $vehiclesMap[$pKey]['txns']++;
        $vehiclesMap[$pKey]['last_txn_date'] = $txnDate;
        if ($fuelCat !== '') {
            $vehiclesMap[$pKey]['fuel_types'][$fuelCat] = ($vehiclesMap[$pKey]['fuel_types'][$fuelCat] ?? 0) + 1;
        }
        if ($txnMonth !== '') {
            $vehiclesMap[$pKey]['monthly_spend'][$txnMonth] = ($vehiclesMap[$pKey]['monthly_spend'][$txnMonth] ?? 0.0) + $amount;
            $vehicleMonthlyMap[$vmKey]['amount'] += $amount;
            $vehicleMonthlyMap[$vmKey]['liters'] += $liters;
            $vehicleMonthlyMap[$vmKey]['txns']++;
        }

        // สะสม Pivot จังหวัดที่เติมน้ำมัน
        $provincePivotCounts[$province][$pKey] = ($provincePivotCounts[$province][$pKey] ?? 0) + 1;

        // สะสมรายวัน & รายเดือน
        if ($txnDate !== '' && isset($dailyMap[$txnDate])) {
            $dailyMap[$txnDate]['amount'] += $amount;
            $dailyMap[$txnDate]['liters'] += $liters;
            $dailyMap[$txnDate]['txns']++;
        }
        if ($txnMonth !== '' && isset($monthlyMap[$txnMonth])) {
            $monthlyMap[$txnMonth]['amount'] += $amount;
            $monthlyMap[$txnMonth]['liters'] += $liters;
            $monthlyMap[$txnMonth]['txns']++;
        }

        // สะสมประเภทน้ำมัน
        if (!isset($fuelCatMap[$fuelCat])) {
            $fuelCatMap[$fuelCat] = ['label' => $fuelCat, 'amount' => 0.0, 'liters' => 0.0, 'txns' => 0];
        }
        $fuelCatMap[$fuelCat]['amount'] += $amount;
        $fuelCatMap[$fuelCat]['liters'] += $liters;
        $fuelCatMap[$fuelCat]['txns']++;

        // สะสมรายสาขา
        if (!isset($branchMap[$branchKey])) {
            $branchMap[$branchKey] = [
                'label' => $branchKey,
                'amount' => 0.0,
                'liters' => 0.0,
                'txns' => 0,
                'vehicles_set' => [],
                'plans' => 0,
                'completed_plans' => 0,
            ];
        }
        $branchMap[$branchKey]['amount'] += $amount;
        $branchMap[$branchKey]['liters'] += $liters;
        $branchMap[$branchKey]['txns']++;
        $branchMap[$branchKey]['vehicles_set'][$pKey] = true;

        // สะสมสถานีบริการ
        $stKey = $station !== '' ? $station : 'ไม่ระบุสถานี';
        if (!isset($stationMap[$stKey])) {
            $stationMap[$stKey] = ['label' => $stKey, 'amount' => 0.0, 'liters' => 0.0, 'txns' => 0];
        }
        $stationMap[$stKey]['amount'] += $amount;
        $stationMap[$stKey]['liters'] += $liters;
        $stationMap[$stKey]['txns']++;

        // ระบุตัวบุคคลที่รับผิดชอบรายการเติมน้ำมันนี้ (ตามชื่อประจำรถ -> แผนงานวันนั้น -> แผนงานเดือนนั้น -> พนักงานหลักของรถ)
        $personName = '';
        if (isset($plateOwnerNames[$pKey])) {
            $personName = normalizePersonName($plateOwnerNames[$pKey]);
        } else {
            $vdDrvKey = $pKey . '|' . $txnDate;
            $vmDrvKey = $pKey . '|' . $txnMonth;
            if (!empty($driverByVehicleDate[$vdDrvKey])) {
                $personName = $topCountKey($driverByVehicleDate[$vdDrvKey]);
            } elseif (!empty($driverByVehicleMonth[$vmDrvKey])) {
                $personName = $topCountKey($driverByVehicleMonth[$vmDrvKey]);
            } elseif ($vMeta['driver'] !== '' && $vMeta['driver'] !== '-') {
                $personName = normalizePersonName($vMeta['driver']);
            }
        }
        if ($personName === '') {
            $personName = 'ไม่ระบุผู้ใช้งาน';
        }
        $txnDriverDisplay = $personName !== 'ไม่ระบุผู้ใช้งาน' ? $personName : $vMeta['driver'];

        // สะสมรายบุคคล (เฉพาะรถที่ไม่ถูกตัดออกจากรายงานสรุป)
        if (!isset($excludedSummaryPlates[$pKey])) {
            if (!isset($personsMap[$personName])) {
                $pInfo = $planByPerson[$personName] ?? null;
                $pBranch = $branchKey;
                if ($pInfo && !empty($pInfo['branches'])) {
                    $pBranch = $topCountKey($pInfo['branches']);
                }
                $personsMap[$personName] = [
                    'name' => $personName,
                    'branch' => $pBranch,
                    'branches_count' => $pInfo ? $pInfo['branches'] : [],
                    'total_amount' => 0.0,
                    'total_before_vat' => 0.0,
                    'total_vat' => 0.0,
                    'total_liters' => 0.0,
                    'txns' => 0,
                    'plans' => $pInfo ? (int)$pInfo['plans'] : 0,
                    'completed_plans' => $pInfo ? (int)$pInfo['completed'] : 0,
                    'active_plan_days' => $pInfo ? count($pInfo['active_dates']) : 0,
                    'fuel_types' => [],
                    'monthly_spend' => [],
                    'vehicles_used' => [],
                    'valid_km' => 0.0,
                    'valid_km_liters' => 0.0,
                    'valid_km_cost' => 0.0,
                    'has_manual_distance' => false,
                    'missing_odo_count' => 0,
                    'same_day_repeat_count' => 0,
                    'no_plan_txn_count' => 0,
                    'flagged_txns_count' => 0,
                    'last_txn_date' => '',
                    'recent_txns' => [],
                    'recent_jobs' => $pInfo ? array_slice(array_reverse($pInfo['recent_jobs']), 0, 10) : [],
                ];
            }
            $personsMap[$personName]['total_amount'] += $amount;
            $personsMap[$personName]['total_before_vat'] += $beforeVat;
            $personsMap[$personName]['total_vat'] += $vat;
            $personsMap[$personName]['total_liters'] += $liters;
            $personsMap[$personName]['txns']++;
            if ($txnDate >= $personsMap[$personName]['last_txn_date']) {
                $personsMap[$personName]['last_txn_date'] = $txnDate;
            }
            if ($fuelCat !== '') {
                $personsMap[$personName]['fuel_types'][$fuelCat] = ($personsMap[$personName]['fuel_types'][$fuelCat] ?? 0) + 1;
            }
            if ($odometer <= 0) {
                $personsMap[$personName]['missing_odo_count']++;
            }
            if ($isSameDayRepeat) {
                $personsMap[$personName]['same_day_repeat_count']++;
            }
            if ($isNoPlanOnDay) {
                $personsMap[$personName]['no_plan_txn_count']++;
            }
            if (!empty($flags)) {
                $personsMap[$personName]['flagged_txns_count']++;
            }
            if (!isset($personsMap[$personName]['vehicles_used'][$pKey])) {
                $pvLookup = $personName . '|' . $pKey;
                $personsMap[$personName]['vehicles_used'][$pKey] = [
                    'car_id' => $vMeta['car_id'],
                    'plate' => $plateDisplay,
                    'plate_key' => $pKey,
                    'branch' => $branchKey,
                    'amount' => 0.0,
                    'liters' => 0.0,
                    'txns' => 0,
                    'plans' => (int)($plansByPersonVehicle[$pvLookup] ?? 0),
                    'completed_plans' => (int)($completedPlansByPersonVehicle[$pvLookup] ?? 0),
                ];
            }
            $personsMap[$personName]['vehicles_used'][$pKey]['amount'] += $amount;
            $personsMap[$personName]['vehicles_used'][$pKey]['liters'] += $liters;
            $personsMap[$personName]['vehicles_used'][$pKey]['txns']++;
            $personsMap[$personName]['recent_txns'][] = [
                'id' => $id,
                'txn_date' => $txnDate,
                'txn_time' => substr($txnTime, 0, 5),
                'plate' => $plateDisplay,
                'station' => $stKey,
                'fuel_type' => $fuelRaw !== '' ? $fuelRaw : 'ไม่ระบุ',
                'liters' => round($liters, 2),
                'amount' => round($amount, 2),
                'odometer' => $odometer,
                'delta_km' => $deltaKm,
                'flags' => $flags,
            ];

            // สะสมรายบุคคล x รายเดือน
            if ($txnMonth !== '') {
                $personsMap[$personName]['monthly_spend'][$txnMonth] = ($personsMap[$personName]['monthly_spend'][$txnMonth] ?? 0.0) + $amount;
                $pmPersKey = $personName . '|' . $txnMonth;
                if (!isset($personMonthlyMap[$pmPersKey])) {
                    $personMonthlyMap[$pmPersKey] = [
                        'name' => $personName,
                        'branch' => $personsMap[$personName]['branch'],
                        'month' => $txnMonth,
                        'vehicles_set' => [],
                        'plans' => (int)($plansByPersonMonth[$pmPersKey] ?? 0),
                        'completed_plans' => (int)($completedPlansByPersonMonth[$pmPersKey] ?? 0),
                        'amount' => 0.0,
                        'liters' => 0.0,
                        'txns' => 0,
                        'valid_km' => 0.0,
                        'valid_km_liters' => 0.0,
                        'valid_km_cost' => 0.0,
                        'has_manual_distance' => false,
                        'flagged_txns_count' => 0,
                    ];
                }
                $personMonthlyMap[$pmPersKey]['amount'] += $amount;
                $personMonthlyMap[$pmPersKey]['liters'] += $liters;
                $personMonthlyMap[$pmPersKey]['txns']++;
                $personMonthlyMap[$pmPersKey]['vehicles_set'][$plateDisplay] = true;
                if (!empty($flags)) {
                    $personMonthlyMap[$pmPersKey]['flagged_txns_count']++;
                }

                $vmPersonLiters[$vmKey][$personName] = ($vmPersonLiters[$vmKey][$personName] ?? 0.0) + $liters;
                $vmPersonAmount[$vmKey][$personName] = ($vmPersonAmount[$vmKey][$personName] ?? 0.0) + $amount;
            }

            // สะสมรายบุคคล x รถยนต์
            $pvMapKey = $personName . '|' . $pKey;
            if (!isset($personVehicleMap[$pvMapKey])) {
                $personVehicleMap[$pvMapKey] = [
                    'name' => $personName,
                    'branch' => $personsMap[$personName]['branch'],
                    'car_id' => $vMeta['car_id'],
                    'plate' => $plateDisplay,
                    'plate_key' => $pKey,
                    'vehicle_branch' => $branchKey,
                    'plans' => (int)($plansByPersonVehicle[$pvMapKey] ?? 0),
                    'completed_plans' => (int)($completedPlansByPersonVehicle[$pvMapKey] ?? 0),
                    'amount' => 0.0,
                    'liters' => 0.0,
                    'txns' => 0,
                    'valid_km' => 0.0,
                    'valid_km_liters' => 0.0,
                    'valid_km_cost' => 0.0,
                    'has_manual_distance' => false,
                ];
            }
            $personVehicleMap[$pvMapKey]['amount'] += $amount;
            $personVehicleMap[$pvMapKey]['liters'] += $liters;
            $personVehicleMap[$pvMapKey]['txns']++;
        }

        $txnsOut[] = [
            'id' => $id,
            'txn_date' => $txnDate,
            'txn_time' => substr($txnTime, 0, 5),
            'bill_date' => $billDate,
            'car_id' => $vMeta['car_id'],
            'plate' => $plateDisplay,
            'plate_key' => $pKey,
            'branch' => $branchKey,
            'province' => $province,
            'driver' => $txnDriverDisplay,
            'card_no' => $cardNo,
            'card_holder' => $cardHolder,
            'monthly_limit' => round($monthlyLimit, 2),
            'tax_invoice' => $taxInv,
            'station' => $stKey,
            'station_branch' => $stationBranch,
            'station_address' => $stationAddr,
            'before_vat' => round($beforeVat, 2),
            'vat' => round($vat, 2),
            'amount' => round($amount, 2),
            'fuel_type' => $fuelRaw !== '' ? $fuelRaw : 'ไม่ระบุ',
            'fuel_category' => $fuelCat,
            'liters' => round($liters, 3),
            'unit_price' => $unitPrice,
            'odometer' => $odometer,
            'delta_km' => $deltaKm,
            'receipt_url' => $receiptUrl,
            'day_plans_count' => $dayPlansInfo['count'],
            'day_plans' => $dayPlansInfo['jobs'],
            'flags' => $flags,
            'merged_count' => (int)($r['_merged_count'] ?? 1),
            'merged_span_minutes' => (float)($r['_merged_span_minutes'] ?? 0.0),
            'merged_time_range' => (string)($r['_merged_time_range'] ?? ''),
            'merged_ids' => $r['_merged_ids'] ?? [$id],
            'merged_bills' => $r['_merged_bills'] ?? [],
        ];

        $vehiclesMap[$pKey]['recent_txns'][] = [
            'id' => $id,
            'txn_date' => $txnDate,
            'txn_time' => substr($txnTime, 0, 5),
            'station' => $stKey,
            'fuel_type' => $fuelRaw !== '' ? $fuelRaw : 'ไม่ระบุ',
            'liters' => round($liters, 2),
            'amount' => round($amount, 2),
            'odometer' => $odometer,
            'delta_km' => $deltaKm,
            'flags' => $flags,
        ];
    }

    // นำผลลัพธ์ระยะทางและอัตราสิ้นเปลืองรายเดือน (บิลแรกเดือนถัดไป - บิลแรกเดือนนี้ หรือค่าที่ผู้ใช้กรอกเอง) มาผูกเข้ากับรายเดือน, รายคัน และภาพรวมฟลีท
    $fleetHasManualDistance = false;
    foreach ($vehicleMonthlyMap as $vmKey => $vm) {
        $eff = $mainMonthlyEffByPlate[$vm['plate_key']][$vm['month']] ?? null;
        $autoKm = ($eff !== null && $eff['valid_km'] > 0) ? (float)$eff['valid_km'] : 0.0;
        $autoLiters = ($eff !== null && $eff['valid_km'] > 0) ? (float)$eff['valid_km_liters'] : 0.0;
        $autoCost = ($eff !== null && $eff['valid_km'] > 0) ? (float)$eff['valid_km_cost'] : 0.0;
        $vehicleMonthlyMap[$vmKey]['auto_km'] = $autoKm;
        $vehicleMonthlyMap[$vmKey]['auto_km_liters'] = $autoLiters;
        $vehicleMonthlyMap[$vmKey]['auto_km_cost'] = $autoCost;
        if (isset($vehiclesMap[$vm['plate_key']])) {
            $vehiclesMap[$vm['plate_key']]['auto_km'] += $autoKm;
            $vehiclesMap[$vm['plate_key']]['auto_km_liters'] += $autoLiters;
            $vehiclesMap[$vm['plate_key']]['auto_km_cost'] += $autoCost;
        }

        $ovKey = DistanceOverrideStore::makeCompositeKey($vm['plate_key'], $vm['month']);
        $manualOv = $distanceOverrides[$ovKey] ?? null;

        $effKm = 0.0;
        $effLiters = 0.0;
        $effCost = 0.0;
        $effMode = 'none';
        $isManual = false;

        if ($manualOv !== null && (float)$manualOv['distance_km'] > 0.0) {
            $effKm = (float)$manualOv['distance_km'];
            $effLiters = (float)$vm['liters'];
            $effCost = (float)$vm['amount'];
            $effMode = 'manual';
            $isManual = true;
            $fleetHasManualDistance = true;
        } elseif ($eff !== null && $eff['valid_km'] > 0) {
            $effKm = (float)$eff['valid_km'];
            $effLiters = (float)$eff['valid_km_liters'];
            $effCost = (float)$eff['valid_km_cost'];
            $effMode = (string)$eff['distance_mode'];
        }

        if ($effKm > 0.0) {
            $vehicleMonthlyMap[$vmKey]['valid_km'] = $effKm;
            $vehicleMonthlyMap[$vmKey]['valid_km_liters'] = $effLiters;
            $vehicleMonthlyMap[$vmKey]['valid_km_cost'] = $effCost;
            $vehicleMonthlyMap[$vmKey]['distance_mode'] = $effMode;
            $vehicleMonthlyMap[$vmKey]['is_manual_distance'] = $isManual;
            if (isset($vehiclesMap[$vm['plate_key']])) {
                $vehiclesMap[$vm['plate_key']]['valid_km'] += $effKm;
                $vehiclesMap[$vm['plate_key']]['valid_km_liters'] += $effLiters;
                $vehiclesMap[$vm['plate_key']]['valid_km_cost'] += $effCost;
                if ($isManual) {
                    $vehiclesMap[$vm['plate_key']]['has_manual_distance'] = true;
                    $vehiclesMap[$vm['plate_key']]['manual_months'][] = $vm['month'];
                }
            }
            $fleetValidKm += $effKm;
            $fleetValidLiters += $effLiters;
            $fleetValidCost += $effCost;

            // แบ่งปันระยะทางและฐานคำนวณอัตราสิ้นเปลืองรายเดือนของรถคันนี้ไปยังผู้ใช้งานจริงตามสัดส่วนน้ำมันที่ใช้ในเดือนนั้น
            if (!isset($excludedSummaryPlates[$vm['plate_key']])) {
                $weights = $vmPersonLiters[$vmKey] ?? [];
                $weightSum = array_sum($weights);
                if ($weightSum <= 0.0) {
                    $weights = $vmPersonAmount[$vmKey] ?? [];
                    $weightSum = array_sum($weights);
                }
                if ($weightSum > 0.0) {
                    foreach ($weights as $pName => $w) {
                        if ($w <= 0.0) {
                            continue;
                        }
                        $share = $w / $weightSum;
                        $shareKm = $effKm * $share;
                        $shareLiters = $effLiters * $share;
                        $shareCost = $effCost * $share;
                        if (isset($personsMap[$pName])) {
                            $personsMap[$pName]['valid_km'] += $shareKm;
                            $personsMap[$pName]['valid_km_liters'] += $shareLiters;
                            $personsMap[$pName]['valid_km_cost'] += $shareCost;
                            if ($isManual) {
                                $personsMap[$pName]['has_manual_distance'] = true;
                            }
                        }
                        $pmPersKey = $pName . '|' . $vm['month'];
                        if (isset($personMonthlyMap[$pmPersKey])) {
                            $personMonthlyMap[$pmPersKey]['valid_km'] += $shareKm;
                            $personMonthlyMap[$pmPersKey]['valid_km_liters'] += $shareLiters;
                            $personMonthlyMap[$pmPersKey]['valid_km_cost'] += $shareCost;
                            if ($isManual) {
                                $personMonthlyMap[$pmPersKey]['has_manual_distance'] = true;
                            }
                        }
                        $pvMapKey = $pName . '|' . $vm['plate_key'];
                        if (isset($personVehicleMap[$pvMapKey])) {
                            $personVehicleMap[$pvMapKey]['valid_km'] += $shareKm;
                            $personVehicleMap[$pvMapKey]['valid_km_liters'] += $shareLiters;
                            $personVehicleMap[$pvMapKey]['valid_km_cost'] += $shareCost;
                            if ($isManual) {
                                $personVehicleMap[$pvMapKey]['has_manual_distance'] = true;
                            }
                        }
                    }
                }
            }
        }
    }

    // กรณีเลือกช่วงวันกำหนดเอง (ที่ไม่ตรงกับเดือนปฏิทินเต็ม 1 เดือน) และมีการกำหนดระยะทางเองเฉพาะช่วงนั้น
    if ($customRangePeriodKey !== '') {
        foreach ($vehiclesMap as $pKey => $v) {
            $rangeOvKey = DistanceOverrideStore::makeCompositeKey($pKey, $customRangePeriodKey);
            $rangeOv = $distanceOverrides[$rangeOvKey] ?? null;
            if ($rangeOv !== null && (float)$rangeOv['distance_km'] > 0.0) {
                $newKm = (float)$rangeOv['distance_km'];
                $newLiters = (float)$v['total_liters'];
                $newCost = (float)$v['total_amount'];

                $fleetValidKm += ($newKm - $v['valid_km']);
                $fleetValidLiters += ($newLiters - $v['valid_km_liters']);
                $fleetValidCost += ($newCost - $v['valid_km_cost']);

                $vehiclesMap[$pKey]['valid_km'] = $newKm;
                $vehiclesMap[$pKey]['valid_km_liters'] = $newLiters;
                $vehiclesMap[$pKey]['valid_km_cost'] = $newCost;
                $vehiclesMap[$pKey]['has_manual_distance'] = true;
                $vehiclesMap[$pKey]['is_range_manual_distance'] = true;
                $fleetHasManualDistance = true;
            }
        }
    }

    $formatKmVal = static function (float $km) {
        $r = round($km, 2);
        return abs($r - round($r)) < 0.005 ? (int)round($r) : $r;
    };

    // รวมจำนวนแผนงานของรถแต่ละสาขาและคำนวณ metrics รายคัน
    $overLimitVehicles = 0;
    $nearLimitVehicles = 0;
    $noPlanVehicles = 0;
    $limitUtilSum = 0.0;
    $limitUtilCount = 0;

    $vehiclesOut = [];
    $vehiclesOutAmount = 0.0;
    foreach ($vehiclesMap as $pKey => $v) {
        if (isset($branchMap[$v['branch']])) {
            $branchMap[$v['branch']]['plans'] += $v['plans'];
            $branchMap[$v['branch']]['completed_plans'] += $v['completed_plans'];
        }
        if (isset($excludedSummaryPlates[$pKey])) {
            continue;
        }
        $vehiclesOutAmount += $v['total_amount'];

        $peakMonthSpend = 0.0;
        $peakMonthKey = '';
        foreach ($v['monthly_spend'] as $mk => $ms) {
            if ($ms > $peakMonthSpend) {
                $peakMonthSpend = $ms;
                $peakMonthKey = (string)$mk;
            }
        }

        $limitPct = null;
        $limitStatus = 'no_limit';
        if ($v['monthly_limit'] > 0) {
            $limitPct = round(($peakMonthSpend / $v['monthly_limit']) * 100, 1);
            $limitUtilSum += $limitPct;
            $limitUtilCount++;
            if ($limitPct >= 100.0) {
                $limitStatus = 'over_limit';
                $overLimitVehicles++;
            } elseif ($limitPct >= 85.0) {
                $limitStatus = 'near_limit';
                $nearLimitVehicles++;
            } else {
                $limitStatus = 'normal';
            }
        }

        if ($v['plans'] === 0) {
            $noPlanVehicles++;
        }

        $hasManualDist = !empty($v['has_manual_distance']);
        $kmPerLiter = null;
        $bahtPerKm = null;
        if ($hasManualDist) {
            if ($v['valid_km'] > 0) {
                if ($v['valid_km_liters'] > 0) {
                    $kmPerLiter = round($v['valid_km'] / $v['valid_km_liters'], 2);
                }
                if ($v['valid_km_cost'] > 0) {
                    $bahtPerKm = round($v['valid_km_cost'] / $v['valid_km'], 2);
                }
            }
        } elseif ($v['valid_km'] >= 50 && $v['valid_km_liters'] > 0) {
            $rawKml = $v['valid_km'] / $v['valid_km_liters'];
            if ($rawKml >= 2.0 && $rawKml <= 35.0) {
                $kmPerLiter = round($rawKml, 2);
                $bahtPerKm = round($v['valid_km_cost'] / $v['valid_km'], 2);
            }
        }

        $costPerPlan = $v['completed_plans'] > 0 ? round($v['total_amount'] / $v['completed_plans'], 2) : null;
        $litersPerPlan = $v['completed_plans'] > 0 ? round($v['total_liters'] / $v['completed_plans'], 2) : null;
        $kmPerPlan = ($v['valid_km'] > 0 && $v['completed_plans'] > 0) ? round($v['valid_km'] / $v['completed_plans'], 2) : null;
        $avgPrice = $v['total_liters'] > 0 ? round($v['total_amount'] / $v['total_liters'], 2) : 0.0;

        $mainFuel = 'ไม่ระบุ';
        if (!empty($v['fuel_types'])) {
            arsort($v['fuel_types']);
            $mainFuel = (string)array_key_first($v['fuel_types']);
        }

        $vAge = (string)($vehicleMetaOverrides[$v['plate_key']]['vehicle_age'] ?? '');
        $vAgeSort = VehicleMetaStore::parseAgeSortValue($vAge);

        $vehiclesOut[] = [
            'car_id' => $v['car_id'],
            'plate' => $v['plate'],
            'plate_key' => $v['plate_key'],
            'vehicle_age' => $vAge,
            'vehicle_age_sort' => $vAgeSort,
            'card_no' => $v['card_no'],
            'branch' => $v['branch'],
            'driver' => $v['driver'],
            'main_fuel' => $mainFuel,
            'monthly_limit' => round($v['monthly_limit'], 2),
            'peak_month_spend' => round($peakMonthSpend, 2),
            'peak_month' => $peakMonthKey,
            'limit_pct' => $limitPct,
            'limit_status' => $limitStatus,
            'total_amount' => round($v['total_amount'], 2),
            'total_before_vat' => round($v['total_before_vat'], 2),
            'total_vat' => round($v['total_vat'], 2),
            'total_liters' => round($v['total_liters'], 2),
            'avg_price' => $avgPrice,
            'txns' => $v['txns'],
            'plans' => $v['plans'],
            'completed_plans' => $v['completed_plans'],
            'active_plan_days' => $v['active_plan_days'],
            'cost_per_plan' => $costPerPlan,
            'liters_per_plan' => $litersPerPlan,
            'km_per_plan' => $kmPerPlan,
            'km_per_liter' => $kmPerLiter,
            'baht_per_km' => $bahtPerKm,
            'kml_grade' => gradeKmPerLiter($kmPerLiter),
            'bpk_grade' => gradeBahtPerKm($bahtPerKm),
            'valid_km' => $formatKmVal((float)$v['valid_km']),
            'auto_km' => $formatKmVal((float)($v['auto_km'] ?? 0)),
            'auto_km_liters' => round((float)($v['auto_km_liters'] ?? 0), 3),
            'auto_km_cost' => round((float)($v['auto_km_cost'] ?? 0), 2),
            'is_manual_distance' => $hasManualDist,
            'is_range_manual_distance' => !empty($v['is_range_manual_distance']),
            'manual_months' => array_values(array_unique($v['manual_months'] ?? [])),
            'valid_km_liters' => round($v['valid_km_liters'], 3),
            'valid_km_cost' => round($v['valid_km_cost'], 2),
            'last_odometer' => $v['last_odometer'],
            'missing_odo_count' => $v['missing_odo_count'],
            'same_day_repeat_count' => $v['same_day_repeat_count'],
            'no_plan_txn_count' => $v['no_plan_txn_count'],
            'last_txn_date' => $v['last_txn_date'],
            'recent_txns' => array_slice(array_reverse($v['recent_txns']), 0, 10),
            'recent_jobs' => $v['recent_jobs'],
        ];
    }

    usort($vehiclesOut, static fn(array $a, array $b): int => $b['total_amount'] <=> $a['total_amount']);

    // จัดเตรียมตารางรายคัน x รายเดือน (สำหรับมุมมองรูปที่ 2)
    $vehicleMonthlyOut = [];
    foreach ($vehicleMonthlyMap as $vm) {
        if (isset($excludedSummaryPlates[$vm['plate_key']])) {
            continue;
        }
        $vmIsManual = !empty($vm['is_manual_distance']);
        $kml = null;
        $bpk = null;
        if ($vmIsManual) {
            if ($vm['valid_km'] > 0) {
                if ($vm['valid_km_liters'] > 0) {
                    $kml = round($vm['valid_km'] / $vm['valid_km_liters'], 2);
                }
                if ($vm['valid_km_cost'] > 0) {
                    $bpk = round($vm['valid_km_cost'] / $vm['valid_km'], 2);
                }
            }
        } elseif ($vm['valid_km'] >= 50 && $vm['valid_km_liters'] > 0) {
            $rawKml = $vm['valid_km'] / $vm['valid_km_liters'];
            if ($rawKml >= 2.0 && $rawKml <= 35.0) {
                $kml = round($rawKml, 2);
                $bpk = round($vm['valid_km_cost'] / $vm['valid_km'], 2);
            }
        }
        $avgPrice = $vm['liters'] > 0 ? round($vm['amount'] / $vm['liters'], 2) : 0.0;
        $costPerPlan = $vm['completed_plans'] > 0 ? round($vm['amount'] / $vm['completed_plans'], 2) : null;
        $kmPerPlan = ($vm['valid_km'] > 0 && $vm['completed_plans'] > 0) ? round($vm['valid_km'] / $vm['completed_plans'], 2) : null;

        $vmAge = (string)($vehicleMetaOverrides[$vm['plate_key']]['vehicle_age'] ?? '');
        $vmAgeSort = VehicleMetaStore::parseAgeSortValue($vmAge);

        $vehicleMonthlyOut[] = [
            'car_id' => $vm['car_id'],
            'plate' => $vm['plate'],
            'plate_key' => $vm['plate_key'],
            'vehicle_age' => $vmAge,
            'vehicle_age_sort' => $vmAgeSort,
            'branch' => $vm['branch'],
            'driver' => $vm['driver'],
            'month' => $vm['month'],
            'monthly_limit' => round($vm['monthly_limit'], 2),
            'plans' => $vm['plans'],
            'completed_plans' => $vm['completed_plans'],
            'amount' => round($vm['amount'], 2),
            'liters' => round($vm['liters'], 2),
            'txns' => $vm['txns'],
            'distance_km' => $formatKmVal((float)$vm['valid_km']),
            'auto_km' => $formatKmVal((float)($vm['auto_km'] ?? 0)),
            'auto_km_liters' => round((float)($vm['auto_km_liters'] ?? 0), 3),
            'auto_km_cost' => round((float)($vm['auto_km_cost'] ?? 0), 2),
            'is_manual_distance' => $vmIsManual,
            'km_per_plan' => $kmPerPlan,
            'valid_km_liters' => round($vm['valid_km_liters'], 3),
            'valid_km_cost' => round($vm['valid_km_cost'], 2),
            'distance_mode' => $vm['distance_mode'] ?? 'none',
            'avg_price' => $avgPrice,
            'cost_per_plan' => $costPerPlan,
            'km_per_liter' => $kml,
            'baht_per_km' => $bpk,
            'kml_grade' => gradeKmPerLiter($kml),
            'bpk_grade' => gradeBahtPerKm($bpk),
        ];
    }
    usort($vehicleMonthlyOut, static function (array $a, array $b): int {
        $cmp = strcmp($b['month'], $a['month']);
        return $cmp !== 0 ? $cmp : ($b['amount'] <=> $a['amount']);
    });

    // จัดเตรียมสรุปรายบุคคล (Per-Person Summary, Monthly, Person x Vehicle)
    $personsOut = [];
    foreach ($personsMap as $p) {
        $pKml = null;
        $pBpk = null;
        if (!empty($p['has_manual_distance']) && $p['valid_km'] > 0.0 && $p['valid_km_liters'] > 0.0) {
            $pKml = round($p['valid_km'] / $p['valid_km_liters'], 2);
            $pBpk = round($p['valid_km_cost'] / $p['valid_km'], 2);
        } elseif ($p['valid_km'] >= 50.0 && $p['valid_km_liters'] > 0.0) {
            $rawKml = $p['valid_km'] / $p['valid_km_liters'];
            if ($rawKml >= 2.0 && $rawKml <= 35.0) {
                $pKml = round($rawKml, 2);
                $pBpk = round($p['valid_km_cost'] / $p['valid_km'], 2);
            }
        }
        $pCostPerPlan = $p['completed_plans'] > 0 ? round($p['total_amount'] / $p['completed_plans'], 2) : null;
        $pLitersPerPlan = $p['completed_plans'] > 0 ? round($p['total_liters'] / $p['completed_plans'], 2) : null;
        $pKmPerPlan = ($p['valid_km'] > 0 && $p['completed_plans'] > 0) ? round($p['valid_km'] / $p['completed_plans'], 2) : null;
        $pAvgPrice = $p['total_liters'] > 0 ? round($p['total_amount'] / $p['total_liters'], 2) : 0.0;
        $pAvgPerTxn = $p['txns'] > 0 ? round($p['total_amount'] / $p['txns'], 2) : 0.0;

        $pMainFuel = 'ไม่ระบุ';
        if (!empty($p['fuel_types'])) {
            arsort($p['fuel_types']);
            $pMainFuel = (string)array_key_first($p['fuel_types']);
        }

        $pPeakSpend = 0.0;
        $pPeakMonth = '';
        foreach ($p['monthly_spend'] as $mk => $ms) {
            if ($ms > $pPeakSpend) {
                $pPeakSpend = $ms;
                $pPeakMonth = (string)$mk;
            }
        }
        $activeMonthsCnt = count($p['monthly_spend']);
        $avgMonthlySpend = $activeMonthsCnt > 0 ? round($p['total_amount'] / $activeMonthsCnt, 2) : round($p['total_amount'], 2);

        $vehList = array_values($p['vehicles_used']);
        usort($vehList, static fn(array $a, array $b): int => $b['amount'] <=> $a['amount']);
        $vehListOut = array_map(static fn(array $vu): array => [
            'car_id' => $vu['car_id'],
            'plate' => $vu['plate'],
            'plate_key' => $vu['plate_key'],
            'branch' => $vu['branch'],
            'amount' => round($vu['amount'], 2),
            'liters' => round($vu['liters'], 2),
            'txns' => $vu['txns'],
            'plans' => $vu['plans'],
            'completed_plans' => $vu['completed_plans'],
        ], $vehList);

        $primaryPlate = !empty($vehListOut) ? $vehListOut[0]['plate'] : '-';
        $monthlyBreakdown = [];
        krsort($p['monthly_spend']);
        foreach ($p['monthly_spend'] as $mk => $ms) {
            $pmKeyLookup = $p['name'] . '|' . $mk;
            $pmRow = $personMonthlyMap[$pmKeyLookup] ?? null;
            $monthlyBreakdown[] = [
                'month' => (string)$mk,
                'label' => formatMonthLabel((string)$mk),
                'amount' => round($ms, 2),
                'liters' => $pmRow ? round($pmRow['liters'], 2) : 0.0,
                'txns' => $pmRow ? $pmRow['txns'] : 0,
                'plans' => $pmRow ? $pmRow['plans'] : 0,
                'completed_plans' => $pmRow ? $pmRow['completed_plans'] : 0,
            ];
        }

        $personsOut[] = [
            'name' => $p['name'],
            'branch' => $p['branch'],
            'main_fuel' => $pMainFuel,
            'primary_plate' => $primaryPlate,
            'vehicle_count' => count($vehListOut),
            'vehicles' => $vehListOut,
            'total_amount' => round($p['total_amount'], 2),
            'total_before_vat' => round($p['total_before_vat'], 2),
            'total_vat' => round($p['total_vat'], 2),
            'total_liters' => round($p['total_liters'], 2),
            'avg_price' => $pAvgPrice,
            'avg_per_txn' => $pAvgPerTxn,
            'txns' => $p['txns'],
            'active_months' => $activeMonthsCnt,
            'avg_monthly_spend' => $avgMonthlySpend,
            'peak_month_spend' => round($pPeakSpend, 2),
            'peak_month' => $pPeakMonth,
            'plans' => $p['plans'],
            'completed_plans' => $p['completed_plans'],
            'active_plan_days' => $p['active_plan_days'],
            'cost_per_plan' => $pCostPerPlan,
            'liters_per_plan' => $pLitersPerPlan,
            'km_per_plan' => $pKmPerPlan,
            'km_per_liter' => $pKml,
            'baht_per_km' => $pBpk,
            'kml_grade' => gradeKmPerLiter($pKml),
            'bpk_grade' => gradeBahtPerKm($pBpk),
            'valid_km' => (int)round($p['valid_km']),
            'valid_km_liters' => round($p['valid_km_liters'], 3),
            'valid_km_cost' => round($p['valid_km_cost'], 2),
            'missing_odo_count' => $p['missing_odo_count'],
            'same_day_repeat_count' => $p['same_day_repeat_count'],
            'no_plan_txn_count' => $p['no_plan_txn_count'],
            'flagged_txns_count' => $p['flagged_txns_count'],
            'last_txn_date' => $p['last_txn_date'],
            'monthly_breakdown' => $monthlyBreakdown,
            'recent_txns' => array_slice(array_reverse($p['recent_txns']), 0, 12),
            'recent_jobs' => $p['recent_jobs'],
        ];
    }
    usort($personsOut, static fn(array $a, array $b): int => $b['total_amount'] <=> $a['total_amount']);

    $personMonthlyOut = [];
    foreach ($personMonthlyMap as $pm) {
        $pmKml = null;
        $pmBpk = null;
        if (!empty($pm['has_manual_distance']) && $pm['valid_km'] > 0.0 && $pm['valid_km_liters'] > 0.0) {
            $pmKml = round($pm['valid_km'] / $pm['valid_km_liters'], 2);
            $pmBpk = round($pm['valid_km_cost'] / $pm['valid_km'], 2);
        } elseif ($pm['valid_km'] >= 50.0 && $pm['valid_km_liters'] > 0.0) {
            $rawKml = $pm['valid_km'] / $pm['valid_km_liters'];
            if ($rawKml >= 2.0 && $rawKml <= 35.0) {
                $pmKml = round($rawKml, 2);
                $pmBpk = round($pm['valid_km_cost'] / $pm['valid_km'], 2);
            }
        }
        $pmAvgPrice = $pm['liters'] > 0 ? round($pm['amount'] / $pm['liters'], 2) : 0.0;
        $pmCostPerPlan = $pm['completed_plans'] > 0 ? round($pm['amount'] / $pm['completed_plans'], 2) : null;
        $pmKmPerPlan = ($pm['valid_km'] > 0 && $pm['completed_plans'] > 0) ? round($pm['valid_km'] / $pm['completed_plans'], 2) : null;

        $personMonthlyOut[] = [
            'name' => $pm['name'],
            'branch' => $pm['branch'],
            'month' => $pm['month'],
            'month_label' => formatMonthLabel($pm['month']),
            'plates' => array_keys($pm['vehicles_set']),
            'plans' => $pm['plans'],
            'completed_plans' => $pm['completed_plans'],
            'amount' => round($pm['amount'], 2),
            'liters' => round($pm['liters'], 2),
            'txns' => $pm['txns'],
            'distance_km' => (int)round($pm['valid_km']),
            'km_per_plan' => $pmKmPerPlan,
            'valid_km_liters' => round($pm['valid_km_liters'], 3),
            'valid_km_cost' => round($pm['valid_km_cost'], 2),
            'avg_price' => $pmAvgPrice,
            'cost_per_plan' => $pmCostPerPlan,
            'km_per_liter' => $pmKml,
            'baht_per_km' => $pmBpk,
            'kml_grade' => gradeKmPerLiter($pmKml),
            'bpk_grade' => gradeBahtPerKm($pmBpk),
            'flagged_txns_count' => $pm['flagged_txns_count'],
        ];
    }
    usort($personMonthlyOut, static function (array $a, array $b): int {
        $cmp = strcmp($b['month'], $a['month']);
        return $cmp !== 0 ? $cmp : ($b['amount'] <=> $a['amount']);
    });

    $personVehiclesOut = [];
    foreach ($personVehicleMap as $pv) {
        $pvKml = null;
        $pvBpk = null;
        if (!empty($pv['has_manual_distance']) && $pv['valid_km'] > 0.0 && $pv['valid_km_liters'] > 0.0) {
            $pvKml = round($pv['valid_km'] / $pv['valid_km_liters'], 2);
            $pvBpk = round($pv['valid_km_cost'] / $pv['valid_km'], 2);
        } elseif ($pv['valid_km'] >= 50.0 && $pv['valid_km_liters'] > 0.0) {
            $rawKml = $pv['valid_km'] / $pv['valid_km_liters'];
            if ($rawKml >= 2.0 && $rawKml <= 35.0) {
                $pvKml = round($rawKml, 2);
                $pvBpk = round($pv['valid_km_cost'] / $pv['valid_km'], 2);
            }
        }
        $pvAvgPrice = $pv['liters'] > 0 ? round($pv['amount'] / $pv['liters'], 2) : 0.0;
        $pvCostPerPlan = $pv['completed_plans'] > 0 ? round($pv['amount'] / $pv['completed_plans'], 2) : null;
        $pvKmPerPlan = ($pv['valid_km'] > 0 && $pv['completed_plans'] > 0) ? round($pv['valid_km'] / $pv['completed_plans'], 2) : null;

        $personVehiclesOut[] = [
            'name' => $pv['name'],
            'branch' => $pv['branch'],
            'car_id' => $pv['car_id'],
            'plate' => $pv['plate'],
            'plate_key' => $pv['plate_key'],
            'vehicle_branch' => $pv['vehicle_branch'],
            'plans' => $pv['plans'],
            'completed_plans' => $pv['completed_plans'],
            'amount' => round($pv['amount'], 2),
            'liters' => round($pv['liters'], 2),
            'txns' => $pv['txns'],
            'distance_km' => (int)round($pv['valid_km']),
            'km_per_plan' => $pvKmPerPlan,
            'valid_km_liters' => round($pv['valid_km_liters'], 3),
            'valid_km_cost' => round($pv['valid_km_cost'], 2),
            'avg_price' => $pvAvgPrice,
            'cost_per_plan' => $pvCostPerPlan,
            'km_per_liter' => $pvKml,
            'baht_per_km' => $pvBpk,
            'kml_grade' => gradeKmPerLiter($pvKml),
            'bpk_grade' => gradeBahtPerKm($pvBpk),
        ];
    }
    usort($personVehiclesOut, static fn(array $a, array $b): int => $b['amount'] <=> $a['amount']);

    // สร้าง Pivot Matrix: สาขาแผนงาน (ser_plans) x รถ และ จังหวัดที่เติมน้ำมัน (ser_fleet_card) x รถ
    $buildPivot = static function (array $countsMap, array $vehCols): array {
        $rows = [];
        $colTotals = [];
        foreach ($vehCols as $vc) {
            $colTotals[$vc['plate_key']] = 0;
        }
        $grandTotal = 0;

        foreach ($countsMap as $rowLabel => $plateCounts) {
            $cells = [];
            $rowTotal = 0;
            foreach ($vehCols as $vc) {
                $pk = $vc['plate_key'];
                $val = (int)($plateCounts[$pk] ?? 0);
                $cells[$pk] = $val;
                $rowTotal += $val;
                $colTotals[$pk] += $val;
            }
            if ($rowTotal > 0) {
                $grandTotal += $rowTotal;
                $rows[] = [
                    'label' => (string)$rowLabel,
                    'cells' => $cells,
                    'total' => $rowTotal,
                ];
            }
        }
        usort($rows, static fn(array $a, array $b): int => $b['total'] <=> $a['total']);
        return [
            'columns' => $vehCols,
            'rows' => $rows,
            'col_totals' => $colTotals,
            'grand_total' => $grandTotal,
        ];
    };

    $pivotCols = array_map(static fn(array $v): array => [
        'plate_key' => $v['plate_key'],
        'plate' => $v['plate'],
        'car_id' => $v['car_id'],
        'driver' => $v['driver'],
    ], array_slice($vehiclesOut, 0, 14));

    $pivotBranch = $buildPivot($branchPivotCounts, $pivotCols);
    $pivotProvince = $buildPivot($provincePivotCounts, $pivotCols);

    // จัดเตรียมข้อมูลกราฟ
    $branchesChart = [];
    foreach ($branchMap as $b) {
        $plansCnt = (int)$b['plans'];
        $completedCnt = (int)$b['completed_plans'];
        $branchesChart[] = [
            'label' => $b['label'],
            'amount' => round($b['amount'], 2),
            'liters' => round($b['liters'], 2),
            'txns' => $b['txns'],
            'vehicles' => count($b['vehicles_set']),
            'plans' => $plansCnt,
            'completed_plans' => $completedCnt,
            'cost_per_plan' => $completedCnt > 0 ? round($b['amount'] / $completedCnt, 2) : null,
        ];
    }
    usort($branchesChart, static fn(array $a, array $b): int => $b['amount'] <=> $a['amount']);

    $fuelTypeChart = [];
    foreach ($fuelCatMap as $fc) {
        $fuelTypeChart[] = [
            'label' => $fc['label'],
            'amount' => round($fc['amount'], 2),
            'liters' => round($fc['liters'], 2),
            'txns' => $fc['txns'],
            'avg_price' => $fc['liters'] > 0 ? round($fc['amount'] / $fc['liters'], 2) : 0.0,
        ];
    }
    usort($fuelTypeChart, static fn(array $a, array $b): int => $b['amount'] <=> $a['amount']);

    $stationsChart = [];
    foreach ($stationMap as $st) {
        $stationsChart[] = [
            'label' => $st['label'],
            'amount' => round($st['amount'], 2),
            'liters' => round($st['liters'], 2),
            'txns' => $st['txns'],
        ];
    }
    usort($stationsChart, static fn(array $a, array $b): int => $b['amount'] <=> $a['amount']);

    // สรุป KPI ภาพรวม
    $vehicleCount = count($vehiclesOut);
    $avgPricePerLiter = $totalLiters > 0 ? round($totalAmount / $totalLiters, 2) : 0.0;
    $avgCostPerVehicle = $vehicleCount > 0 ? round($vehiclesOutAmount / $vehicleCount, 2) : 0.0;
    $avgLimitUtil = $limitUtilCount > 0 ? round($limitUtilSum / $limitUtilCount, 1) : 0.0;
    $costPerPlanAll = $completedPlansAll > 0 ? round($totalAmount / $completedPlansAll, 2) : null;
    $litersPerPlanAll = $completedPlansAll > 0 ? round($totalLiters / $completedPlansAll, 2) : null;

    $fleetKmPerLiter = null;
    $fleetBahtPerKm = null;
    if ($fleetHasManualDistance && $fleetValidKm > 0 && $fleetValidLiters > 0) {
        $fleetKmPerLiter = round($fleetValidKm / $fleetValidLiters, 2);
        $fleetBahtPerKm = round($fleetValidCost / $fleetValidKm, 2);
    } elseif ($fleetValidKm >= 100 && $fleetValidLiters > 0) {
        $rawFleetKml = $fleetValidKm / $fleetValidLiters;
        if ($rawFleetKml >= 2.0 && $rawFleetKml <= 35.0) {
            $fleetKmPerLiter = round($rawFleetKml, 2);
            $fleetBahtPerKm = round($fleetValidCost / $fleetValidKm, 2);
        }
    }

    $amountChangePct = $prevAmount > 0 ? round((($totalAmount - $prevAmount) / $prevAmount) * 100, 1) : null;
    $litersChangePct = $prevLiters > 0 ? round((($totalLiters - $prevLiters) / $prevLiters) * 100, 1) : null;

    $branchFilterList = array_map(static fn(array $b): string => $b['label'], $branchesChart);
    sort($branchFilterList);
    $fuelFilterList = array_map(static fn(array $f): string => $f['label'], $fuelTypeChart);

    $trendDaily = array_map(static fn(array $d): array => [
        'key' => $d['key'],
        'label' => $d['label'],
        'amount' => round($d['amount'], 2),
        'liters' => round($d['liters'], 2),
        'txns' => $d['txns'],
        'plans' => $d['plans'],
    ], array_values($dailyMap));

    $trendMonthly = array_map(static fn(array $m): array => [
        'key' => $m['key'],
        'label' => $m['label'],
        'amount' => round($m['amount'], 2),
        'liters' => round($m['liters'], 2),
        'txns' => $m['txns'],
        'plans' => $m['plans'],
    ], array_values($monthlyMap));

    // =========================================================================
    // เปรียบเทียบรายเดือนย้อนหลัง 3 เดือน (Month-by-Month 3M Comparison)
    // ใช้ข้อมูล $cmpFleetRows / $cmpOdoSeedRows / $fleetNextMonthRows / $cmpPlanRows ที่ดึงแบบขนานไว้แล้ว
    // =========================================================================
    $cmpPlansByMonth = [];
    $cmpCompletedByMonth = [];
    $cmpPlansByVehMonth = [];
    $cmpCompletedByVehMonth = [];
    $cmpVehMeta = [];
    foreach ($cmpPlanRows as $p) {
        $pd = parsePlanDate($p['วันที่แพลนงาน (เริ่ม)'] ?? null);
        $pm = strlen($pd) >= 7 ? substr($pd, 0, 7) : '';
        if (!isset($cmpMonthSet[$pm])) {
            continue;
        }
        $cmpReportVal = cleanStr($p['รีพอร์ต'] ?? '');
        $isCmpCompleted = ($cmpReportVal !== '' && $cmpReportVal !== '-');
        $cmpPlansByMonth[$pm] = ($cmpPlansByMonth[$pm] ?? 0) + 1;
        if ($isCmpCompleted) {
            $cmpCompletedByMonth[$pm] = ($cmpCompletedByMonth[$pm] ?? 0) + 1;
        }
        $pl = cleanStr($p['ทะเบียนรถยนต์'] ?? '');
        if ($pl === '' || $pl === '-') {
            continue;
        }
        $pk = normalizePlate($pl);
        $cmpPlansByVehMonth[$pk . '|' . $pm] = ($cmpPlansByVehMonth[$pk . '|' . $pm] ?? 0) + 1;
        if ($isCmpCompleted) {
            $cmpCompletedByVehMonth[$pk . '|' . $pm] = ($cmpCompletedByVehMonth[$pk . '|' . $pm] ?? 0) + 1;
        }
        if (!isset($cmpVehMeta[$pk])) {
            $cmpVehMeta[$pk] = ['car_id' => '', 'branches' => [], 'drivers' => []];
        }
        $cid = formatCarId(cleanStr($p['CAR ID'] ?? ''));
        if ($cid !== '' && $cmpVehMeta[$pk]['car_id'] === '') {
            $cmpVehMeta[$pk]['car_id'] = $cid;
        }
        $br = cleanStr($p['สาขา'] ?? '');
        if ($br !== '') {
            $cmpVehMeta[$pk]['branches'][$br] = ($cmpVehMeta[$pk]['branches'][$br] ?? 0) + 1;
        }
        $dr = cleanStr($p['พนักงานบริการ1'] ?? '');
        if ($dr !== '') {
            $cmpVehMeta[$pk]['drivers'][$dr] = ($cmpVehMeta[$pk]['drivers'][$dr] ?? 0) + 1;
        }
    }

    $cmpMonthsData = [];
    foreach ($cmpMonthKeys as $mk) {
        $cmpMonthsData[$mk] = [
            'month' => $mk,
            'label' => formatMonthLabel($mk),
            'amount' => 0.0,
            'liters' => 0.0,
            'txns' => 0,
            'vehicles_set' => [],
            'plans' => (int)($cmpPlansByMonth[$mk] ?? 0),
            'completed_plans' => (int)($cmpCompletedByMonth[$mk] ?? 0),
            'valid_km' => 0.0,
            'valid_liters' => 0.0,
            'valid_cost' => 0.0,
        ];
    }

    // ทะเบียนรถที่ตัดออกจากรายงานเปรียบเทียบย้อนหลัง 3 เดือน (รถสำนักงาน/ไม่มีสาขาใน ser_plans)
    $excludedCmp3mPlates = array_flip(array_map('normalizePlate', [
        'กพ5673',
        '6กข9070',
        '6กณ2443',
        '5กฮ6260',
    ]));

    $cmpOdoRawByPlate = [];
    foreach ($cmpOdoSeedRows as $sIdx => $os) {
        $pkSeed = normalizePlate(cleanStr($os['ทะเบียนรถ'] ?? ''));
        if ($pkSeed === '' || isset($excludedCmp3mPlates[$pkSeed])) {
            continue;
        }
        $dSeed = substr(cleanStr($os['วันที่ทำรายการ'] ?? ''), 0, 10);
        $cmpOdoRawByPlate[$pkSeed][] = [
            'row_key' => 'cmp_seed:' . $sIdx,
            'role' => 'seed',
            'date' => $dSeed,
            'time' => normalizeTimeForSort(cleanStr($os['เวลาที่ทำรายการ'] ?? '')),
            'id' => (int)($os['id'] ?? $sIdx),
            'month' => strlen($dSeed) >= 7 ? substr($dSeed, 0, 7) : '',
            'odo' => (int)round(toFloat($os['เลขกิโลเมตร'] ?? 0)),
            'amount' => 0.0,
            'liters' => 0.0,
        ];
    }
    foreach ($cmpFleetRows as $cIdx => $r) {
        $plRaw = cleanStr($r['ทะเบียนรถ'] ?? '');
        $pk = $plRaw !== '' ? normalizePlate($plRaw) : '__unknown__';
        if (isset($excludedCmp3mPlates[$pk])) {
            continue;
        }
        $d = substr(cleanStr($r['วันที่ทำรายการ'] ?? ''), 0, 10);
        $mk = strlen($d) >= 7 ? substr($d, 0, 7) : '';
        $cmpOdoRawByPlate[$pk][] = [
            'row_key' => 'cmp_main:' . $cIdx,
            'role' => 'main',
            'date' => $d,
            'time' => normalizeTimeForSort(cleanStr($r['เวลาที่ทำรายการ'] ?? '')),
            'id' => (int)($r['id'] ?? $cIdx),
            'month' => $mk,
            'odo' => (int)round(toFloat($r['เลขกิโลเมตร'] ?? 0)),
            'amount' => toFloat($r['จำนวนเงินรวมภาษีมูลค่'] ?? 0),
            'liters' => toFloat($r['จำนวนลิตร'] ?? 0),
        ];
    }
    foreach ($fleetNextMonthRows as $nIdx => $nr) {
        $pkNext = normalizePlate(cleanStr($nr['ทะเบียนรถ'] ?? ''));
        if ($pkNext === '' || isset($excludedCmp3mPlates[$pkNext])) {
            continue;
        }
        $dNext = substr(cleanStr($nr['วันที่ทำรายการ'] ?? ''), 0, 10);
        $cmpOdoRawByPlate[$pkNext][] = [
            'row_key' => 'cmp_next:' . $nIdx,
            'role' => 'next',
            'date' => $dNext,
            'time' => normalizeTimeForSort(cleanStr($nr['เวลาที่ทำรายการ'] ?? '')),
            'id' => (int)($nr['id'] ?? $nIdx),
            'month' => strlen($dNext) >= 7 ? substr($dNext, 0, 7) : '',
            'odo' => (int)round(toFloat($nr['เลขกิโลเมตร'] ?? 0)),
            'amount' => 0.0,
            'liters' => 0.0,
        ];
    }

    $cmpEffByPlate = [];
    foreach ($cmpOdoRawByPlate as $pkCmp => $rawList) {
        $cleanedList = cleanAndSortVehicleOdos($rawList, 5);
        $cmpEffByPlate[$pkCmp] = computeVehicleMonthlyEfficiency($cleanedList, $cmpMonthSet, $cmpEndStr);
    }

    $cmpVehMap = [];
    foreach ($cmpFleetRows as $r) {
        $d = substr(cleanStr($r['วันที่ทำรายการ'] ?? ''), 0, 10);
        $mk = strlen($d) >= 7 ? substr($d, 0, 7) : '';
        $plRaw = cleanStr($r['ทะเบียนรถ'] ?? '');
        $pk = $plRaw !== '' ? normalizePlate($plRaw) : '__unknown__';
        $plDisplay = $formatPlateDisplay($plRaw, $pk);
        if (isset($excludedCmp3mPlates[$pk])) {
            continue;
        }
        if (!isset($cmpMonthSet[$mk])) {
            continue;
        }
        $amt = toFloat($r['จำนวนเงินรวมภาษีมูลค่'] ?? 0);
        $lit = toFloat($r['จำนวนลิตร'] ?? 0);
        $lim = toFloat($r['วงเงินบัตรต่อเดือน-บา'] ?? 0);

        $cmpMonthsData[$mk]['amount'] += $amt;
        $cmpMonthsData[$mk]['liters'] += $lit;
        $cmpMonthsData[$mk]['txns']++;
        $cmpMonthsData[$mk]['vehicles_set'][$pk] = true;

        if (!isset($cmpVehMap[$pk])) {
            $metaInfo = $cmpVehMeta[$pk] ?? null;
            $brName = 'ไม่ระบุ';
            if ($metaInfo && !empty($metaInfo['branches'])) {
                arsort($metaInfo['branches']);
                $brName = (string)array_key_first($metaInfo['branches']);
            }
            $drName = '-';
            if (isset($plateOwnerNames[$pk])) {
                $drName = $plateOwnerNames[$pk];
            } elseif ($metaInfo && !empty($metaInfo['drivers'])) {
                arsort($metaInfo['drivers']);
                $drName = (string)array_key_first($metaInfo['drivers']);
            }
            $mInit = [];
            foreach ($cmpMonthKeys as $k0) {
                $mInit[$k0] = [
                    'amount' => 0.0,
                    'liters' => 0.0,
                    'txns' => 0,
                    'plans' => (int)($cmpPlansByVehMonth[$pk . '|' . $k0] ?? 0),
                    'completed_plans' => (int)($cmpCompletedByVehMonth[$pk . '|' . $k0] ?? 0),
                    'valid_km' => 0.0,
                    'valid_liters' => 0.0,
                    'valid_cost' => 0.0,
                ];
            }
            $cmpVehMap[$pk] = [
                'car_id' => ($metaInfo && $metaInfo['car_id'] !== '') ? $metaInfo['car_id'] : '-',
                'plate' => $plDisplay,
                'plate_key' => $pk,
                'branch' => $brName,
                'driver' => $drName,
                'monthly_limit' => $lim,
                'months' => $mInit,
            ];
        }
        if ($lim > 0) {
            $cmpVehMap[$pk]['monthly_limit'] = $lim;
        }
        $cmpVehMap[$pk]['months'][$mk]['amount'] += $amt;
        $cmpVehMap[$pk]['months'][$mk]['liters'] += $lit;
        $cmpVehMap[$pk]['months'][$mk]['txns']++;
    }

    // ผูกผลลัพธ์ระยะทางและอัตราสิ้นเปลืองรายเดือนเข้ากับ $cmpVehMap และ $cmpMonthsData
    $cmpMonthHasManual = [];
    foreach ($cmpVehMap as $pk => $v) {
        foreach ($cmpMonthKeys as $mk) {
            $ovKey = DistanceOverrideStore::makeCompositeKey($pk, $mk);
            $manualOv = $distanceOverrides[$ovKey] ?? null;
            $eff = $cmpEffByPlate[$pk][$mk] ?? null;

            if ($manualOv !== null && (float)$manualOv['distance_km'] > 0.0 && ($v['months'][$mk]['amount'] > 0 || $v['months'][$mk]['liters'] > 0)) {
                $mKm = (float)$manualOv['distance_km'];
                $mLit = (float)$v['months'][$mk]['liters'];
                $mCost = (float)$v['months'][$mk]['amount'];
                $cmpVehMap[$pk]['months'][$mk]['valid_km'] = $mKm;
                $cmpVehMap[$pk]['months'][$mk]['valid_liters'] = $mLit;
                $cmpVehMap[$pk]['months'][$mk]['valid_cost'] = $mCost;
                $cmpVehMap[$pk]['months'][$mk]['is_manual_distance'] = true;
                $cmpMonthsData[$mk]['valid_km'] += $mKm;
                $cmpMonthsData[$mk]['valid_liters'] += $mLit;
                $cmpMonthsData[$mk]['valid_cost'] += $mCost;
                $cmpMonthHasManual[$mk] = true;
            } elseif ($eff !== null && $eff['valid_km'] > 0) {
                $cmpVehMap[$pk]['months'][$mk]['valid_km'] = $eff['valid_km'];
                $cmpVehMap[$pk]['months'][$mk]['valid_liters'] = $eff['valid_km_liters'];
                $cmpVehMap[$pk]['months'][$mk]['valid_cost'] = $eff['valid_km_cost'];
                $cmpVehMap[$pk]['months'][$mk]['is_manual_distance'] = false;
                $cmpMonthsData[$mk]['valid_km'] += $eff['valid_km'];
                $cmpMonthsData[$mk]['valid_liters'] += $eff['valid_km_liters'];
                $cmpMonthsData[$mk]['valid_cost'] += $eff['valid_km_cost'];
            }
        }
    }

    $cmpMonthsOut = [];
    $prevMonthAmt = null;
    $prevMonthLit = null;
    foreach ($cmpMonthKeys as $mk) {
        $md = $cmpMonthsData[$mk];
        $kml = null;
        $bpk = null;
        if (!empty($cmpMonthHasManual[$mk]) && $md['valid_km'] > 0 && $md['valid_liters'] > 0) {
            $kml = round($md['valid_km'] / $md['valid_liters'], 2);
            $bpk = round($md['valid_cost'] / $md['valid_km'], 2);
        } elseif ($md['valid_km'] >= 100 && $md['valid_liters'] > 0) {
            $rawK = $md['valid_km'] / $md['valid_liters'];
            if ($rawK >= 2.0 && $rawK <= 35.0) {
                $kml = round($rawK, 2);
                $bpk = round($md['valid_cost'] / $md['valid_km'], 2);
            }
        }
        $amtMom = ($prevMonthAmt !== null && $prevMonthAmt > 0)
            ? round((($md['amount'] - $prevMonthAmt) / $prevMonthAmt) * 100, 1)
            : null;
        $litMom = ($prevMonthLit !== null && $prevMonthLit > 0)
            ? round((($md['liters'] - $prevMonthLit) / $prevMonthLit) * 100, 1)
            : null;

        $cmpMonthsOut[] = [
            'month' => $mk,
            'label' => $md['label'],
            'amount' => round($md['amount'], 2),
            'amount_mom_pct' => $amtMom,
            'liters' => round($md['liters'], 2),
            'liters_mom_pct' => $litMom,
            'avg_price' => $md['liters'] > 0 ? round($md['amount'] / $md['liters'], 2) : 0.0,
            'txns' => $md['txns'],
            'vehicles' => count($md['vehicles_set']),
            'plans' => $md['plans'],
            'completed_plans' => $md['completed_plans'],
            'cost_per_plan' => $md['completed_plans'] > 0 ? round($md['amount'] / $md['completed_plans'], 2) : null,
            'distance_km' => (int)round($md['valid_km']),
            'km_per_liter' => $kml,
            'baht_per_km' => $bpk,
            'kml_grade' => gradeKmPerLiter($kml),
            'bpk_grade' => gradeBahtPerKm($bpk),
        ];

        $prevMonthAmt = $md['amount'];
        $prevMonthLit = $md['liters'];
    }

    $cmpByVehicleOut = [];
    foreach ($cmpVehMap as $v) {
        $totAmt = 0.0;
        $totLit = 0.0;
        $totPlans = 0;
        $totCompletedPlans = 0;
        $formattedMonths = [];
        foreach ($cmpMonthKeys as $mk) {
            $m = $v['months'][$mk];
            $totAmt += $m['amount'];
            $totLit += $m['liters'];
            $totPlans += $m['plans'];
            $totCompletedPlans += $m['completed_plans'];
            $mIsManual = !empty($m['is_manual_distance']);
            $kml = null;
            $bpk = null;
            if ($mIsManual) {
                if ($m['valid_km'] > 0) {
                    if ($m['valid_liters'] > 0) {
                        $kml = round($m['valid_km'] / $m['valid_liters'], 2);
                    }
                    if ($m['valid_cost'] > 0) {
                        $bpk = round($m['valid_cost'] / $m['valid_km'], 2);
                    }
                }
            } elseif ($m['valid_km'] >= 50 && $m['valid_liters'] > 0) {
                $rawK = $m['valid_km'] / $m['valid_liters'];
                if ($rawK >= 2.0 && $rawK <= 35.0) {
                    $kml = round($rawK, 2);
                    $bpk = round($m['valid_cost'] / $m['valid_km'], 2);
                }
            }
            $formattedMonths[$mk] = [
                'amount' => round($m['amount'], 2),
                'liters' => round($m['liters'], 2),
                'avg_price' => $m['liters'] > 0 ? round($m['amount'] / $m['liters'], 2) : null,
                'txns' => $m['txns'],
                'plans' => $m['plans'],
                'completed_plans' => $m['completed_plans'],
                'cost_per_plan' => $m['completed_plans'] > 0 ? round($m['amount'] / $m['completed_plans'], 2) : null,
                'distance_km' => $formatKmVal((float)$m['valid_km']),
                'is_manual_distance' => $mIsManual,
                'km_per_liter' => $kml,
                'baht_per_km' => $bpk,
                'kml_grade' => gradeKmPerLiter($kml),
                'bpk_grade' => gradeBahtPerKm($bpk),
            ];
        }
        $m2Amt = $formattedMonths[$cmpMonthKeys[1]]['amount'] ?? 0.0;
        $m3Amt = $formattedMonths[$cmpMonthKeys[2]]['amount'] ?? 0.0;
        $latestMom = $m2Amt > 0 ? round((($m3Amt - $m2Amt) / $m2Amt) * 100, 1) : null;

        $cmpByVehicleOut[] = [
            'car_id' => $v['car_id'],
            'plate' => $v['plate'],
            'branch' => $v['branch'],
            'driver' => $v['driver'],
            'monthly_limit' => round($v['monthly_limit'], 2),
            'months' => $formattedMonths,
            'total_3m_amount' => round($totAmt, 2),
            'total_3m_liters' => round($totLit, 2),
            'total_3m_plans' => $totPlans,
            'total_3m_completed_plans' => $totCompletedPlans,
            'latest_vs_prev_pct' => $latestMom,
        ];
    }
    usort($cmpByVehicleOut, static fn(array $a, array $b): int => $b['total_3m_amount'] <=> $a['total_3m_amount']);

    $topVehiclesChart = array_map(static function (array $v): array {
        unset($v['recent_txns'], $v['recent_jobs']);
        return $v;
    }, array_slice($vehiclesOut, 0, 12));

    $jsonPayload = json_encode([
        'ok' => true,
        'meta' => [
            'tables' => ['ser_fleet_card', 'ser_plans'],
            'range' => $range,
            'range_label' => $rangeLabel,
            'start_date' => $startDate,
            'end_date' => $endDate,
            'latest_data_date' => $latestDataDateStr,
            'total_days' => $totalDays,
            'months_count' => count($monthlyMap),
            'prev_period_label' => $prevPeriodLabel,
            'single_month_key' => $singleFullMonthKey,
            'custom_period_key' => $customRangePeriodKey,
            'distance_storage' => DistanceOverrideStore::getStorageMode(),
            'vehicle_meta_storage' => VehicleMetaStore::getStorageMode(),
            'updated_at' => date('Y-m-d H:i:s'),
        ],
        'summary' => [
            'total_amount' => round($totalAmount, 2),
            'total_before_vat' => round($totalBeforeVat, 2),
            'total_vat' => round($totalVat, 2),
            'total_liters' => round($totalLiters, 2),
            'total_txns' => $totalTxns,
            'avg_price_per_liter' => $avgPricePerLiter,
            'active_vehicles' => $vehicleCount,
            'active_persons' => count($personsOut),
            'avg_cost_per_vehicle' => $avgCostPerVehicle,
            'avg_limit_util_pct' => $avgLimitUtil,
            'total_plans' => $totalPlansAll,
            'completed_plans' => $completedPlansAll,
            'cost_per_plan' => $costPerPlanAll,
            'liters_per_plan' => $litersPerPlanAll,
            'km_per_plan' => ($fleetValidKm > 0 && $completedPlansAll > 0) ? round($fleetValidKm / $completedPlansAll, 2) : null,
            'fleet_km_per_liter' => $fleetKmPerLiter,
            'fleet_baht_per_km' => $fleetBahtPerKm,
            'fleet_kml_grade' => gradeKmPerLiter($fleetKmPerLiter),
            'fleet_bpk_grade' => gradeBahtPerKm($fleetBahtPerKm),
            'fleet_valid_km' => (int)round($fleetValidKm),
            'prev_amount' => round($prevAmount, 2),
            'prev_liters' => round($prevLiters, 2),
            'amount_change_pct' => $amountChangePct,
            'liters_change_pct' => $litersChangePct,
        ],
        'alerts' => [
            'over_limit_vehicles' => $overLimitVehicles,
            'near_limit_vehicles' => $nearLimitVehicles,
            'same_day_repeat_txns' => $sameDayRepeatTxns,
            'missing_odometer_txns' => $missingOdoTxns,
            'no_plan_vehicles' => $noPlanVehicles,
            'no_plan_txns' => $noPlanTxns,
        ],
        'filters' => [
            'branches' => $branchFilterList,
            'fuel_types' => $fuelFilterList,
        ],
        'charts' => [
            'trend_mode' => $totalDays <= 45 ? 'daily' : 'monthly',
            'trend_daily' => $trendDaily,
            'trend_monthly' => $trendMonthly,
            'by_fuel_type' => $fuelTypeChart,
            'by_branch' => $branchesChart,
            'top_vehicles' => $topVehiclesChart,
            'top_stations' => array_slice($stationsChart, 0, 10),
        ],
        'comparison_3m' => [
            'month_keys' => $cmpMonthKeys,
            'months' => $cmpMonthsOut,
            'by_vehicle' => $cmpByVehicleOut,
        ],
        'vehicles' => $vehiclesOut,
        'vehicle_monthly' => $vehicleMonthlyOut,
        'persons' => $personsOut,
        'person_monthly' => $personMonthlyOut,
        'person_vehicles' => $personVehiclesOut,
        'pivots' => [
            'by_branch' => $pivotBranch,
            'by_province' => $pivotProvince,
        ],
        'rows' => array_reverse($txnsOut),
    ], JSON_UNESCAPED_UNICODE);

    if ($jsonPayload !== false) {
        $etag = FuelCache::set($cacheKey, $jsonPayload);
        header('Cache-Control: private, max-age=60');
        header('ETag: ' . $etag);
        header('X-Cache: MISS');
        echo $jsonPayload;
    }
} catch (Throwable $e) {
    http_response_code(500);
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    echo json_encode([
        'ok' => false,
        'error' => $e->getMessage(),
    ], JSON_UNESCAPED_UNICODE);
}
