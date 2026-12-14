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

function mtdCleanStr($val): string
{
    if ($val === null) {
        return '';
    }
    return trim((string)$val);
}

function mtdToFloat($val): float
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

function mtdNormalizePlate(string $plate): string
{
    $p = mb_strtolower(trim($plate), 'UTF-8');
    $p = preg_replace('/[\s\-]+/u', '', $p) ?? $p;
    return $p;
}

function mtdNormalizePerson(string $raw): string
{
    $s = preg_replace('/\s+/u', ' ', trim($raw)) ?? trim($raw);
    return ($s === '' || $s === '-') ? '' : $s;
}

function mtdFormatCarId(string $raw): string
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

function mtdThaiMonthShort(int $m): string
{
    $months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    return $months[max(1, min(12, $m)) - 1];
}

function mtdThaiMonthFull(int $m): string
{
    $months = [
        'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
        'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
    ];
    return $months[max(1, min(12, $m)) - 1];
}

function mtdFormatMonthLabel(string $ym, bool $full = false): string
{
    if (strlen($ym) < 7) {
        return $ym;
    }
    $y = (int)substr($ym, 0, 4);
    $m = (int)substr($ym, 5, 2);
    if ($full) {
        return mtdThaiMonthFull($m) . ' ' . ($y + 543);
    }
    return mtdThaiMonthShort($m) . ' ' . substr((string)($y + 543), -2);
}

function mtdGradeKml(?float $kml): string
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

function mtdDaysBetween(string $d1, string $d2): int
{
    $dt1 = DateTimeImmutable::createFromFormat('!Y-m-d', $d1);
    $dt2 = DateTimeImmutable::createFromFormat('!Y-m-d', $d2);
    if (!$dt1 || !$dt2) {
        return 1;
    }
    return max(1, (int)$dt1->diff($dt2)->days);
}

const MTD_MAX_DAILY_KM = 1500.0;
const MTD_FALLBACK_MAX_GAP_DAYS = 7;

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
        ? ('mtd_v3|range|' . $rawStart . '|' . $rawEnd)
        : ('mtd_v3|month|' . ($rawMonth !== '' ? $rawMonth : 'latest'));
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

    $mtDateCol = DatabaseClient::col('ประจำวันที่');
    $txnDateCol = DatabaseClient::col('วันที่ทำรายการ');
    $planStartCol = DatabaseClient::col('วันที่แพลนงาน (เริ่ม)');

    // ดึงรายการวันที่ทั้งหมดของ ser_morning_talk เพื่อสร้างรายการเดือนที่มีข้อมูลจริงและหาเดือนล่าสุด
    $mtDateRows = $db->selectAll('ser_morning_talk', [
        'select' => $mtDateCol,
        'order' => $mtDateCol . '.desc',
    ], 1000, 10);

    $availableMonthSet = [];
    $latestMtDate = '';
    foreach ($mtDateRows as $dr) {
        $d = substr(mtdCleanStr($dr['ประจำวันที่'] ?? ''), 0, 10);
        if (strlen($d) === 10) {
            if ($latestMtDate === '' || $d > $latestMtDate) {
                $latestMtDate = $d;
            }
            $ym = substr($d, 0, 7);
            $availableMonthSet[$ym] = ($availableMonthSet[$ym] ?? 0) + 1;
        }
    }
    krsort($availableMonthSet);
    $availableMonths = [];
    foreach ($availableMonthSet as $ym => $cnt) {
        $availableMonths[] = [
            'ym' => $ym,
            'label' => mtdFormatMonthLabel($ym, true),
            'short_label' => mtdFormatMonthLabel($ym, false),
            'rows' => $cnt,
        ];
    }

    $today = new DateTimeImmutable('today', $tz);
    $selectedMonth = '';
    if ($isCustomRange) {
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
        $spanDays = (int)$parsedStart->diff($parsedEnd)->days + 1;
        if ($spanDays > 366) {
            throw new InvalidArgumentException('เลือกช่วงวันที่ได้สูงสุดไม่เกิน 366 วันต่อครั้ง');
        }
        $startDt = $parsedStart;
        $endDt = $parsedEnd;
        $selectedMonth = $startDt->format('Y-m');
    } else {
        if (preg_match('/^\d{4}-\d{2}$/', $rawMonth)) {
            $selectedMonth = $rawMonth;
        } elseif ($latestMtDate !== '') {
            $selectedMonth = substr($latestMtDate, 0, 7);
        } else {
            $selectedMonth = $today->format('Y-m');
        }
        $startDt = DateTimeImmutable::createFromFormat('!Y-m-d', $selectedMonth . '-01', $tz) ?: $today->modify('first day of this month');
        $endDt = $startDt->modify('last day of this month');
    }

    $startDate = $startDt->format('Y-m-d');
    $endDate = $endDt->format('Y-m-d');
    $totalDays = (int)$startDt->diff($endDt)->days + 1;
    $lookaheadEnd = $endDt->modify('+' . MTD_FALLBACK_MAX_GAP_DAYS . ' days')->format('Y-m-d');

    // ดึงข้อมูล 3 ตารางพร้อมกันแบบ Parallel
    $fetched = $db->selectAllParallel([
        'morning_talk' => [
            'table' => 'ser_morning_talk',
            'query' => [
                'select' => 'id,"ประจำวันที่","ทะเบียนรถยนต์","เลขไมล์รถเริ่ม","เลขไมล์สิ้นสุด","สาขา","เวลาที่รถออกวิ่งงาน","เวลาที่รถกลับมาถึง"',
                $mtDateCol => [
                    'gte.' . $startDate,
                    'lte.' . $lookaheadEnd,
                ],
                'order' => $mtDateCol . '.asc,id.asc',
            ],
            'pageSize' => 1000,
            'maxPages' => 10,
        ],
        'fleet_card' => [
            'table' => 'ser_fleet_card',
            'query' => [
                'select' => 'id,"วันที่ทำรายการ","เวลาที่ทำรายการ","ทะเบียนรถ","หมายเลขบัตรฟลีทการ์ด","จำนวนลิตร","จำนวนเงินรวมภาษีมูลค่","ประเภทน้ำมัน","ชื่อสถานีบริการน้ำมัน","เลขกิโลเมตร"',
                $txnDateCol => [
                    'gte.' . $startDate,
                    'lte.' . $endDate,
                ],
                'order' => $txnDateCol . '.asc,"เวลาที่ทำรายการ".asc,id.asc',
            ],
            'pageSize' => 1000,
            'maxPages' => 10,
        ],
        'plans' => [
            'table' => 'ser_plans',
            'query' => [
                'select' => '"ทะเบียนรถยนต์","CAR ID","สาขา","พนักงานบริการ1","พนักงานบริการ2"',
                $planStartCol => [
                    'gte.' . $startDate . 'T00:00:00',
                    'lte.' . $endDate . 'T23:59:59',
                ],
            ],
            'pageSize' => 1000,
            'maxPages' => 15,
        ],
    ], 3);

    $mtRawRows = $fetched['morning_talk'] ?? [];
    $fleetRows = mergeFleetCardSessions($fetched['fleet_card'] ?? [], 10);
    $planRows = $fetched['plans'] ?? [];

    // 1) สร้างข้อมูลรถ (สาขา / คนขับ / CAR ID) จาก ser_plans + VehicleMetaOverrides
    $planMetaByPlate = [];
    foreach ($planRows as $pr) {
        $plateRaw = mtdCleanStr($pr['ทะเบียนรถยนต์'] ?? '');
        $pKey = mtdNormalizePlate($plateRaw);
        if ($pKey === '') {
            continue;
        }
        if (!isset($planMetaByPlate[$pKey])) {
            $planMetaByPlate[$pKey] = [
                'car_id' => '',
                'branches' => [],
                'drivers' => [],
            ];
        }
        $carId = mtdFormatCarId(mtdCleanStr($pr['CAR ID'] ?? ''));
        if ($carId !== '-' && $planMetaByPlate[$pKey]['car_id'] === '') {
            $planMetaByPlate[$pKey]['car_id'] = $carId;
        }
        $branch = mtdCleanStr($pr['สาขา'] ?? '');
        if ($branch !== '' && $branch !== '-') {
            $planMetaByPlate[$pKey]['branches'][$branch] = ($planMetaByPlate[$pKey]['branches'][$branch] ?? 0) + 1;
        }
        $drv = mtdNormalizePerson(mtdCleanStr($pr['พนักงานบริการ1'] ?? ''));
        if ($drv === '') {
            $drv = mtdNormalizePerson(mtdCleanStr($pr['พนักงานบริการ2'] ?? ''));
        }
        if ($drv !== '') {
            $planMetaByPlate[$pKey]['drivers'][$drv] = ($planMetaByPlate[$pKey]['drivers'][$drv] ?? 0) + 1;
        }
    }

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
                $carId = mtdFormatCarId((string)$override['car_id']);
            }
        }
        return [
            'car_id' => $carId,
            'branch' => $branch,
            'driver' => $driver,
        ];
    };

    // 2) จัดกลุ่มและกรองซ้ำ ser_morning_talk ต่อ (plate_key, date)
    //    หากวันเดียวกันรถคันเดียวกันมีหลายแถว ให้เลือกแถวที่มี (start, end) สมบูรณ์และสมเหตุสมผลก่อน
    $mtByPlateDate = [];
    $plateDisplayMap = [];
    $matchedPlatesInMonth = [];

    foreach ($mtRawRows as $r) {
        $d = substr(mtdCleanStr($r['ประจำวันที่'] ?? ''), 0, 10);
        $plateRaw = mtdCleanStr($r['ทะเบียนรถยนต์'] ?? '');
        $pKey = mtdNormalizePlate($plateRaw);
        if ($d === '' || $pKey === '') {
            continue;
        }
        if (!isset($plateDisplayMap[$pKey])) {
            $plateDisplayMap[$pKey] = $plateRaw;
        }
        if ($d >= $startDate && $d <= $endDate) {
            $matchedPlatesInMonth[$pKey] = true;
        }

        $startOdo = mtdToFloat($r['เลขไมล์รถเริ่ม'] ?? null);
        $endOdo = mtdToFloat($r['เลขไมล์สิ้นสุด'] ?? null);
        $hasValidDirect = ($startOdo > 0 && $endOdo > $startOdo && ($endOdo - $startOdo) <= MTD_MAX_DAILY_KM);

        $candidate = [
            'id' => (int)($r['id'] ?? 0),
            'date' => $d,
            'plate' => $plateRaw,
            'start_odo' => $startOdo > 0 ? $startOdo : null,
            'end_odo' => $endOdo > 0 ? $endOdo : null,
            'valid_direct' => $hasValidDirect,
        ];

        if (!isset($mtByPlateDate[$pKey][$d])) {
            $mtByPlateDate[$pKey][$d] = $candidate;
        } else {
            $existing = $mtByPlateDate[$pKey][$d];
            // เลือกแถวที่มี valid_direct ก่อน; ถ้าเท่ากันเลือก start_odo มากกว่า (กันแถวทดสอบเลข 1234)
            if ($candidate['valid_direct'] && !$existing['valid_direct']) {
                $mtByPlateDate[$pKey][$d] = $candidate;
            } elseif ($candidate['valid_direct'] === $existing['valid_direct']) {
                if (($candidate['start_odo'] ?? 0) > ($existing['start_odo'] ?? 0)) {
                    $mtByPlateDate[$pKey][$d] = $candidate;
                }
            }
        }
    }

    // 3) คำนวณระยะทางรายวันของแต่ละรถในเดือนที่เลือก
    //    Primary: end_odo - start_odo (เมื่อ 0 < diff <= 1500)
    //    Fallback: next_day_start_odo - start_odo (เมื่อไม่มี end_odo หรือ end_odo ผิดปกติ และห่างไม่เกิน 7 วัน)
    $vehicleDailyMap = []; // [pKey|date] => record
    $vehicleStats = [];    // [pKey] => summary

    foreach (array_keys($matchedPlatesInMonth) as $pKey) {
        $datesMap = $mtByPlateDate[$pKey] ?? [];
        ksort($datesMap);
        $entries = array_values($datesMap);
        $count = count($entries);

        $meta = $resolveVehicleMeta($pKey);
        $vehicleStats[$pKey] = [
            'plate_key' => $pKey,
            'plate' => $plateDisplayMap[$pKey] ?? $pKey,
            'car_id' => $meta['car_id'],
            'branch' => $meta['branch'],
            'driver' => $meta['driver'],
            'total_km' => 0.0,
            'total_liters' => 0.0,
            'total_amount' => 0.0,
            'txns' => 0,
            'days_logged' => 0,
            'direct_days' => 0,
            'fallback_days' => 0,
            'pending_days' => 0,
            'invalid_days' => 0,
        ];

        for ($i = 0; $i < $count; $i++) {
            $cur = $entries[$i];
            $d = $cur['date'];
            if ($d < $startDate || $d > $endDate) {
                continue;
            }

            $s = $cur['start_odo'];
            $e = $cur['end_odo'];
            $dist = 0.0;
            $source = 'invalid_odo';
            $usedNextOdo = null;
            $usedNextDate = null;

            if ($cur['valid_direct'] && $s !== null && $e !== null) {
                $dist = round($e - $s, 2);
                $source = 'direct';
                $vehicleStats[$pKey]['direct_days']++;
            } elseif ($s !== null && $s > 0) {
                // พยายาม Fallback ด้วยเลขไมล์เริ่มของวันถัดไปของรถคันเดิม
                $foundFallback = false;
                for ($j = $i + 1; $j < $count; $j++) {
                    $nxt = $entries[$j];
                    $gap = mtdDaysBetween($d, $nxt['date']);
                    if ($gap > MTD_FALLBACK_MAX_GAP_DAYS) {
                        break;
                    }
                    $ns = $nxt['start_odo'];
                    if ($ns !== null && $ns > $s) {
                        $delta = $ns - $s;
                        $maxAllowed = MTD_MAX_DAILY_KM * $gap;
                        if ($delta > 0 && $delta <= $maxAllowed) {
                            $dist = round($delta, 2);
                            $source = 'next_start';
                            $usedNextOdo = $ns;
                            $usedNextDate = $nxt['date'];
                            $foundFallback = true;
                            $vehicleStats[$pKey]['fallback_days']++;
                            break;
                        }
                    }
                }

                if (!$foundFallback) {
                    if ($e === null) {
                        $source = 'pending_end';
                        $vehicleStats[$pKey]['pending_days']++;
                    } else {
                        $source = 'invalid_odo';
                        $vehicleStats[$pKey]['invalid_days']++;
                    }
                }
            } else {
                $source = 'invalid_odo';
                $vehicleStats[$pKey]['invalid_days']++;
            }

            $vehicleStats[$pKey]['days_logged']++;
            $vehicleStats[$pKey]['total_km'] += $dist;

            $vdKey = $pKey . '|' . $d;
            $vehicleDailyMap[$vdKey] = [
                'plate_key' => $pKey,
                'plate' => $vehicleStats[$pKey]['plate'],
                'branch' => $meta['branch'],
                'driver' => $meta['driver'],
                'date' => $d,
                'mt_id' => $cur['id'],
                'start_odo' => $s,
                'end_odo' => $e,
                'next_start_odo' => $usedNextOdo,
                'next_start_date' => $usedNextDate,
                'distance_km' => $dist,
                'source' => $source,
                'liters' => 0.0,
                'amount' => 0.0,
                'txns' => 0,
            ];
        }
    }

    // 4) จับคู่ลิตรและค่าน้ำมันจาก ser_fleet_card เฉพาะรถที่มีข้อมูลใน ser_morning_talk ของเดือนนั้น
    $unmatchedFleetPlates = [];
    $unmatchedFleetLiters = 0.0;
    $unmatchedFleetAmount = 0.0;
    $unmatchedFleetTxns = 0;

    foreach ($fleetRows as $fr) {
        $d = substr(mtdCleanStr($fr['วันที่ทำรายการ'] ?? ''), 0, 10);
        $plateRaw = mtdCleanStr($fr['ทะเบียนรถ'] ?? '');
        $pKey = mtdNormalizePlate($plateRaw);
        $liters = mtdToFloat($fr['จำนวนลิตร'] ?? 0);
        $amount = mtdToFloat($fr['จำนวนเงินรวมภาษีมูลค่'] ?? 0);

        if ($d === '' || $pKey === '') {
            continue;
        }

        if (!isset($matchedPlatesInMonth[$pKey])) {
            $unmatchedFleetPlates[$pKey] = $plateRaw;
            $unmatchedFleetLiters += $liters;
            $unmatchedFleetAmount += $amount;
            $unmatchedFleetTxns++;
            continue;
        }

        $vehicleStats[$pKey]['total_liters'] += $liters;
        $vehicleStats[$pKey]['total_amount'] += $amount;
        $vehicleStats[$pKey]['txns']++;

        $vdKey = $pKey . '|' . $d;
        if (!isset($vehicleDailyMap[$vdKey])) {
            $vehicleDailyMap[$vdKey] = [
                'plate_key' => $pKey,
                'plate' => $vehicleStats[$pKey]['plate'],
                'branch' => $vehicleStats[$pKey]['branch'],
                'driver' => $vehicleStats[$pKey]['driver'],
                'date' => $d,
                'mt_id' => null,
                'start_odo' => null,
                'end_odo' => null,
                'next_start_odo' => null,
                'next_start_date' => null,
                'distance_km' => 0.0,
                'source' => 'fuel_only',
                'liters' => 0.0,
                'amount' => 0.0,
                'txns' => 0,
            ];
        }
        $vehicleDailyMap[$vdKey]['liters'] = round($vehicleDailyMap[$vdKey]['liters'] + $liters, 3);
        $vehicleDailyMap[$vdKey]['amount'] = round($vehicleDailyMap[$vdKey]['amount'] + $amount, 2);
        $vehicleDailyMap[$vdKey]['txns']++;
    }

    // 5) สรุปรายคันและเรียงลำดับ
    $vehiclesOut = [];
    $branchSet = [];
    $pairedPlateSet = [];
    $noFuelPlates = [];
    $noFuelKm = 0.0;

    foreach ($vehicleStats as $v) {
        $vKm = round($v['total_km'], 2);
        $vLiters = round($v['total_liters'], 3);
        $vAmount = round($v['total_amount'], 2);
        $hasBoth = ($vKm > 0 && $vLiters > 0);
        $vKml = $hasBoth ? round($vKm / $vLiters, 2) : null;
        $vBpk = ($vKm > 0 && $vAmount > 0) ? round($vAmount / $vKm, 2) : null;

        if ($hasBoth) {
            $pairedPlateSet[$v['plate_key']] = true;
        } elseif ($vKm > 0 && $vLiters <= 0) {
            $noFuelPlates[] = $v['plate'];
            $noFuelKm += $vKm;
        }

        if ($v['branch'] !== '') {
            $branchSet[$v['branch']] = true;
        }

        $vehiclesOut[] = [
            'plate_key' => $v['plate_key'],
            'plate' => $v['plate'],
            'car_id' => $v['car_id'],
            'branch' => $v['branch'],
            'driver' => $v['driver'],
            'has_both' => $hasBoth,
            'total_km' => $vKm,
            'total_liters' => $vLiters,
            'total_amount' => $vAmount,
            'txns' => $v['txns'],
            'mtd_kml' => $vKml,
            'kml_grade' => mtdGradeKml($vKml),
            'mtd_bpk' => $vBpk,
            'days_logged' => $v['days_logged'],
            'direct_days' => $v['direct_days'],
            'fallback_days' => $v['fallback_days'],
            'pending_days' => $v['pending_days'],
            'invalid_days' => $v['invalid_days'],
        ];
    }

    usort($vehiclesOut, static function (array $a, array $b): int {
        return $b['total_km'] <=> $a['total_km'];
    });

    $branchesList = array_keys($branchSet);
    sort($branchesList);

    // 6) สร้างตาราง Rolling / Cumulative MTD รายวันระดับฟลีท (วันที่ 1 ถึงสิ้นเดือน)
    $dailyTotals = [];
    $cursor = $startDt;
    while ($cursor <= $endDt) {
        $dKey = $cursor->format('Y-m-d');
        $dailyTotals[$dKey] = [
            'date' => $dKey,
            'day' => (int)$cursor->format('j'),
            'label' => $cursor->format('d/m'),
            'daily_km' => 0.0,
            'daily_liters' => 0.0,
            'daily_amount' => 0.0,
            'daily_txns' => 0,
            'active_vehicles' => 0,
            'direct_count' => 0,
            'fallback_count' => 0,
            'pending_count' => 0,
            'invalid_count' => 0,
        ];
        $cursor = $cursor->modify('+1 day');
    }

    foreach ($vehicleDailyMap as $rec) {
        if (!isset($pairedPlateSet[$rec['plate_key']])) {
            continue;
        }
        $d = $rec['date'];
        if (!isset($dailyTotals[$d])) {
            continue;
        }
        $dailyTotals[$d]['daily_km'] += $rec['distance_km'];
        $dailyTotals[$d]['daily_liters'] += $rec['liters'];
        $dailyTotals[$d]['daily_amount'] += $rec['amount'];
        $dailyTotals[$d]['daily_txns'] += $rec['txns'];
        if ($rec['mt_id'] !== null) {
            $dailyTotals[$d]['active_vehicles']++;
        }
        if ($rec['source'] === 'direct') {
            $dailyTotals[$d]['direct_count']++;
        } elseif ($rec['source'] === 'next_start') {
            $dailyTotals[$d]['fallback_count']++;
        } elseif ($rec['source'] === 'pending_end') {
            $dailyTotals[$d]['pending_count']++;
        } elseif ($rec['source'] === 'invalid_odo') {
            $dailyTotals[$d]['invalid_count']++;
        }
    }

    $dailyMtd = [];
    $cumKm = 0.0;
    $cumLiters = 0.0;
    $cumAmount = 0.0;
    $cumTxns = 0;

    foreach ($dailyTotals as $dKey => $dt) {
        $cumKm += $dt['daily_km'];
        $cumLiters += $dt['daily_liters'];
        $cumAmount += $dt['daily_amount'];
        $cumTxns += $dt['daily_txns'];

        $mtdKml = ($cumKm > 0 && $cumLiters > 0) ? round($cumKm / $cumLiters, 2) : null;
        $mtdBpk = ($cumKm > 0 && $cumAmount > 0) ? round($cumAmount / $cumKm, 2) : null;

        $dailyMtd[] = [
            'date' => $dKey,
            'day' => $dt['day'],
            'label' => $dt['label'],
            'daily_km' => round($dt['daily_km'], 2),
            'daily_liters' => round($dt['daily_liters'], 3),
            'daily_amount' => round($dt['daily_amount'], 2),
            'daily_txns' => $dt['daily_txns'],
            'active_vehicles' => $dt['active_vehicles'],
            'direct_count' => $dt['direct_count'],
            'fallback_count' => $dt['fallback_count'],
            'pending_count' => $dt['pending_count'],
            'invalid_count' => $dt['invalid_count'],
            'cum_km' => round($cumKm, 2),
            'cum_liters' => round($cumLiters, 3),
            'cum_amount' => round($cumAmount, 2),
            'cum_txns' => $cumTxns,
            'mtd_kml' => $mtdKml,
            'kml_grade' => mtdGradeKml($mtdKml),
            'mtd_bpk' => $mtdBpk,
        ];
    }

    // เรียง vehicle_daily ตามวันที่และทะเบียนรถ
    $vehicleDailyList = array_values($vehicleDailyMap);
    usort($vehicleDailyList, static function (array $a, array $b): int {
        $c = strcmp($a['date'], $b['date']);
        if ($c !== 0) {
            return $c;
        }
        return strcmp($a['plate'], $b['plate']);
    });

    $finalKml = ($cumKm > 0 && $cumLiters > 0) ? round($cumKm / $cumLiters, 2) : null;
    $finalBpk = ($cumKm > 0 && $cumAmount > 0) ? round($cumAmount / $cumKm, 2) : null;

    $response = [
        'ok' => true,
        'meta' => [
            'month' => $selectedMonth,
            'month_label' => mtdFormatMonthLabel($selectedMonth, true),
            'is_custom_range' => $isCustomRange,
            'start_date' => $startDate,
            'end_date' => $endDate,
            'days_in_month' => $totalDays,
            'total_days' => $totalDays,
            'latest_mt_date' => $latestMtDate,
            'updated_at' => (new DateTimeImmutable('now', $tz))->format('Y-m-d H:i:s'),
            'available_months' => $availableMonths,
            'branches' => $branchesList,
            'matched_vehicle_count' => count($vehiclesOut),
            'paired_vehicle_count' => count($pairedPlateSet),
            'no_fuel_vehicle_count' => count($noFuelPlates),
            'no_fuel_plates' => $noFuelPlates,
            'no_fuel_km' => round($noFuelKm, 2),
            'unmatched_fleet_vehicle_count' => count($unmatchedFleetPlates),
            'unmatched_fleet_plates' => array_values($unmatchedFleetPlates),
            'unmatched_fleet_liters' => round($unmatchedFleetLiters, 2),
            'unmatched_fleet_amount' => round($unmatchedFleetAmount, 2),
            'unmatched_fleet_txns' => $unmatchedFleetTxns,
        ],
        'summary' => [
            'cum_km' => round($cumKm, 2),
            'cum_liters' => round($cumLiters, 3),
            'cum_amount' => round($cumAmount, 2),
            'cum_txns' => $cumTxns,
            'mtd_kml' => $finalKml,
            'kml_grade' => mtdGradeKml($finalKml),
            'mtd_bpk' => $finalBpk,
        ],
        'daily_mtd' => $dailyMtd,
        'vehicles' => $vehiclesOut,
        'vehicle_daily' => $vehicleDailyList,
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
