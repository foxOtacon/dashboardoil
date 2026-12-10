<?php
declare(strict_types=1);

date_default_timezone_set('Asia/Bangkok');

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');

require_once dirname(__DIR__) . '/DatabaseClient.php';
require_once dirname(__DIR__) . '/includes/cache.php';

function dupCleanStr($val): string
{
    if ($val === null) {
        return '';
    }
    return trim((string)$val);
}

function dupToFloat($val): float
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

function dupNormalizePlate(string $plate): string
{
    $p = mb_strtolower(trim($plate), 'UTF-8');
    // ตัดช่องว่าง, ขีด และขีดล่าง เพื่อให้ _ถอ999 จับคู่ตรวจซ้ำกับ ถอ999 ได้ด้วย
    $p = preg_replace('/[\s\-_]+/u', '', $p) ?? $p;
    return $p;
}

function dupNormalizeTime(string $raw): string
{
    $s = trim($raw);
    if ($s === '' || $s === '-') {
        return '';
    }
    if (preg_match('/(\d{1,2}):(\d{2})(?::(\d{2}))?/', $s, $m)) {
        return sprintf('%02d:%02d:%02d', (int)$m[1], (int)$m[2], isset($m[3]) && $m[3] !== '' ? (int)$m[3] : 0);
    }
    return $s;
}

function dupNormalizeTimeMinute(string $normTime): string
{
    return strlen($normTime) >= 5 ? substr($normTime, 0, 5) : $normTime;
}

function dupNormalizeInvoice(string $raw): string
{
    $s = preg_replace('/[\s\-]+/u', '', trim($raw)) ?? trim($raw);
    if ($s === '' || $s === '-') {
        return '';
    }
    if (ctype_digit($s)) {
        $trimmed = ltrim($s, '0');
        return $trimmed !== '' ? $trimmed : '0';
    }
    return mb_strtolower($s, 'UTF-8');
}

function dupThaiMonthShort(int $m): string
{
    $months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    return $months[max(1, min(12, $m)) - 1];
}

/**
 * ตัดสินเลือก "แถวต้นฉบับ (เก็บไว้)" ภายในกลุ่มซ้ำ:
 * ให้ความสำคัญกับแถวที่ข้อมูลสมบูรณ์กว่า (ไม่มี _ นำหน้าทะเบียน, มีเลขไมล์, มีเลขใบกำกับ) และ id น้อยสุด
 *
 * @param array<int, array<string, mixed>> $rows
 */
function pickKeepRowId(array $rows): int
{
    $bestId = (int)$rows[0]['id'];
    $bestScore = -999999;

    foreach ($rows as $r) {
        $score = 0;
        $plateRaw = (string)$r['plate'];
        if ($plateRaw !== '' && strpos($plateRaw, '_') === false) {
            $score += 20;
        }
        if ((int)$r['odometer'] > 0) {
            $score += 10;
        }
        if ((string)$r['tax_invoice'] !== '') {
            $score += 6;
        }
        if ((string)$r['receipt_url'] !== '') {
            $score += 4;
        }
        if ((string)$r['txn_time'] !== '') {
            $score += 2;
        }

        $id = (int)$r['id'];
        if ($score > $bestScore || ($score === $bestScore && $id < $bestId)) {
            $bestScore = $score;
            $bestId = $id;
        }
    }

    return $bestId;
}

try {
    $method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
    $db = DatabaseClient::fromConfig(dirname(__DIR__) . '/config.php');

    // =========================================================================
    // POST: ลบรายการซ้ำตาม ID ที่ผู้ใช้เลือก
    // =========================================================================
    if ($method === 'POST') {
        $rawBody = file_get_contents('php://input');
        $input = [];
        if ($rawBody !== false && trim($rawBody) !== '') {
            $decoded = json_decode($rawBody, true);
            if (is_array($decoded)) {
                $input = $decoded;
            }
        }
        if ($input === [] && !empty($_POST)) {
            $input = $_POST;
        }

        $action = strtolower(trim((string)($input['action'] ?? 'delete')));
        if ($action !== 'delete') {
            throw new InvalidArgumentException("ไม่รู้จัก action: {$action}");
        }

        $rawIds = $input['ids'] ?? [];
        if (!is_array($rawIds) || $rawIds === []) {
            throw new InvalidArgumentException('กรุณาเลือกรายการที่ต้องการลบอย่างน้อย 1 รายการ');
        }

        $ids = [];
        foreach ($rawIds as $rid) {
            $idInt = (int)$rid;
            if ($idInt > 0) {
                $ids[$idInt] = $idInt;
            }
        }
        $ids = array_values($ids);

        if ($ids === []) {
            throw new InvalidArgumentException('ไม่พบรหัส ID ที่ถูกต้องสำหรับลบ');
        }
        if (count($ids) > 500) {
            throw new InvalidArgumentException('ลบได้สูงสุดครั้งละ 500 รายการ เพื่อความปลอดภัย');
        }

        $deletedIds = [];
        $failedIds = [];
        $lastError = '';

        foreach ($ids as $idInt) {
            try {
                $db->delete('ser_fleet_card', ['id' => 'eq.' . $idInt], false);
                $deletedIds[] = $idInt;
            } catch (Throwable $e) {
                $failedIds[] = $idInt;
                $lastError = $e->getMessage();
            }
        }

        if ($deletedIds !== []) {
            FuelCache::invalidateAll();
        }

        if ($deletedIds === [] && $failedIds !== []) {
            throw new RuntimeException('ไม่สามารถลบข้อมูลผ่าน API ได้: ' . $lastError);
        }

        echo json_encode([
            'ok' => true,
            'deleted_count' => count($deletedIds),
            'deleted_ids' => $deletedIds,
            'failed_count' => count($failedIds),
            'failed_ids' => $failedIds,
            'error_detail' => $lastError,
            'message' => 'ลบรายการซ้ำสำเร็จจำนวน ' . count($deletedIds) . ' รายการ',
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    if ($method !== 'GET') {
        http_response_code(405);
        echo json_encode(['ok' => false, 'error' => 'รองรับเฉพาะเมธอด GET และ POST'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // =========================================================================
    // GET: สแกนหารายการซ้ำในตาราง ser_fleet_card ตามช่วงเวลา
    // =========================================================================
    $tz = new DateTimeZone('Asia/Bangkok');
    $range = (string)($_GET['range'] ?? 'latest_month');
    if (!in_array($range, ['latest_month', 'month', '3m', '6m', 'ytd', 'custom', 'all'], true)) {
        $range = 'latest_month';
    }

    $txnDateCol = DatabaseClient::col('วันที่ทำรายการ');
    $latestRow = $db->select('ser_fleet_card', [
        'select' => 'id,' . $txnDateCol,
        'order' => $txnDateCol . '.desc,id.desc',
        'limit' => 1,
    ]);

    $today = new DateTimeImmutable('today', $tz);
    $latestDataDateStr = !empty($latestRow[0]['วันที่ทำรายการ'])
        ? substr(dupCleanStr($latestRow[0]['วันที่ทำรายการ']), 0, 10)
        : $today->format('Y-m-d');

    $latestDt = DateTimeImmutable::createFromFormat('!Y-m-d', $latestDataDateStr, $tz) ?: $today;
    $latestMonthStart = $latestDt->modify('first day of this month');
    $latestMonthEnd = $latestDt->modify('last day of this month');

    $startDate = '';
    $endDate = '';
    $rangeLabel = '';

    if ($range === 'all') {
        $rangeLabel = 'ทุกช่วงเวลาทั้งหมด';
    } elseif ($range === 'custom') {
        $rawStart = trim((string)($_GET['start'] ?? ''));
        $rawEnd = trim((string)($_GET['end'] ?? $rawStart));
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
        $startDate = $parsedStart->format('Y-m-d');
        $endDate = $parsedEnd->format('Y-m-d');
        $rangeLabel = 'กำหนดช่วงวันเอง';
    } elseif ($range === 'month') {
        $rawMonth = trim((string)($_GET['month'] ?? ''));
        $parsedMonth = preg_match('/^\d{4}-\d{2}$/', $rawMonth)
            ? DateTimeImmutable::createFromFormat('!Y-m-d', $rawMonth . '-01', $tz)
            : false;
        if (!$parsedMonth) {
            throw new InvalidArgumentException('รูปแบบเดือนไม่ถูกต้อง');
        }
        $startDate = $parsedMonth->modify('first day of this month')->format('Y-m-d');
        $endDate = $parsedMonth->modify('last day of this month')->format('Y-m-d');
        $rangeLabel = 'ประจำเดือน ' . dupThaiMonthShort((int)$parsedMonth->format('n')) . ' ' . ((int)$parsedMonth->format('Y') + 543);
    } elseif ($range === '3m') {
        $startDate = $latestMonthStart->modify('-2 months')->format('Y-m-d');
        $endDate = $latestMonthEnd->format('Y-m-d');
        $rangeLabel = '3 เดือนล่าสุด';
    } elseif ($range === '6m') {
        $startDate = $latestMonthStart->modify('-5 months')->format('Y-m-d');
        $endDate = $latestMonthEnd->format('Y-m-d');
        $rangeLabel = '6 เดือนล่าสุด';
    } elseif ($range === 'ytd') {
        $year = (int)$latestDt->format('Y');
        $startDate = "{$year}-01-01";
        $endDate = $latestMonthEnd->format('Y-m-d');
        $rangeLabel = 'ปี ' . ($year + 543) . ' (YTD)';
    } else {
        $startDate = $latestMonthStart->format('Y-m-d');
        $endDate = $latestMonthEnd->format('Y-m-d');
        $rangeLabel = 'เดือนล่าสุด (' . dupThaiMonthShort((int)$latestDt->format('n')) . ' ' . ((int)$latestDt->format('Y') + 543) . ')';
    }

    $selectCols = implode(',', [
        'id',
        '"วันที่ทำรายการ"',
        '"เวลาที่ทำรายการ"',
        '"วันที่เรียกเก็บเงิน"',
        '"ทะเบียนรถ"',
        '"หมายเลขบัตรฟลีทการ์ด"',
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

    $query = [
        'select' => $selectCols,
        'order' => $txnDateCol . '.desc,"เวลาที่ทำรายการ".desc,id.asc',
    ];
    if ($startDate !== '' && $endDate !== '') {
        $query[$txnDateCol] = [
            'gte.' . $startDate,
            'lte.' . $endDate,
        ];
    }

    $rawRows = $db->selectAll('ser_fleet_card', $query, 1000, 25);

    $normalizedRows = [];
    $minDateSeen = '';
    $maxDateSeen = '';

    foreach ($rawRows as $r) {
        $id = (int)($r['id'] ?? 0);
        if ($id <= 0) {
            continue;
        }
        $txnDate = substr(dupCleanStr($r['วันที่ทำรายการ'] ?? ''), 0, 10);
        if ($txnDate !== '') {
            if ($minDateSeen === '' || $txnDate < $minDateSeen) {
                $minDateSeen = $txnDate;
            }
            if ($maxDateSeen === '' || $txnDate > $maxDateSeen) {
                $maxDateSeen = $txnDate;
            }
        }
        $txnTimeRaw = dupCleanStr($r['เวลาที่ทำรายการ'] ?? '');
        $normTime = dupNormalizeTime($txnTimeRaw);
        $plateRaw = dupCleanStr($r['ทะเบียนรถ'] ?? '');
        $plateKey = dupNormalizePlate($plateRaw);
        $taxInvRaw = dupCleanStr($r['เลขที่ใบกำกับภาษี'] ?? '');
        $normInv = dupNormalizeInvoice($taxInvRaw);
        $amount = round(dupToFloat($r['จำนวนเงินรวมภาษีมูลค่'] ?? 0), 2);
        $liters = round(dupToFloat($r['จำนวนลิตร'] ?? 0), 3);

        $normalizedRows[$id] = [
            'id' => $id,
            'txn_date' => $txnDate,
            'txn_time' => $txnTimeRaw,
            'norm_time' => $normTime,
            'norm_time_min' => dupNormalizeTimeMinute($normTime),
            'bill_date' => substr(dupCleanStr($r['วันที่เรียกเก็บเงิน'] ?? ''), 0, 10),
            'plate' => $plateRaw !== '' ? $plateRaw : 'ไม่ระบุทะเบียน',
            'plate_key' => $plateKey !== '' ? $plateKey : '__unknown__',
            'card_no' => dupCleanStr($r['หมายเลขบัตรฟลีทการ์ด'] ?? ''),
            'tax_invoice' => $taxInvRaw,
            'norm_inv' => $normInv,
            'station' => dupCleanStr($r['ชื่อสถานีบริการน้ำมัน'] ?? '') ?: 'ไม่ระบุสถานี',
            'station_branch' => dupCleanStr($r['สาขาที่สถานี'] ?? ''),
            'fuel_type' => dupCleanStr($r['ประเภทน้ำมัน'] ?? '') ?: 'ไม่ระบุ',
            'before_vat' => round(dupToFloat($r['จำนวนเงินก่อนภาษีมูลค'] ?? 0), 2),
            'vat' => round(dupToFloat($r['ภาษีมูลค่าเพิ่ม - บาท'] ?? 0), 2),
            'amount' => $amount,
            'amount_key' => number_format($amount, 2, '.', ''),
            'liters' => $liters,
            'liters_key' => number_format($liters, 2, '.', ''),
            'odometer' => (int)round(dupToFloat($r['เลขกิโลเมตร'] ?? 0)),
            'receipt_url' => dupCleanStr($r['หลักฐานใบเสร็จ'] ?? ''),
        ];
    }

    // จัดกลุ่มรายการซ้ำเป็น 4 ระดับความมั่นใจ โดยไม่ให้แถวเดียวซ้อนกันหลายกลุ่ม
    $claimedIds = [];
    $groups = [];

    $registerGroups = static function (
        array $buckets,
        string $matchType,
        string $matchLabel,
        string $reason,
        bool $autoRecommendDelete
    ) use (&$claimedIds, &$groups): void {
        foreach ($buckets as $bKey => $rowsInBucket) {
            $unclaimed = [];
            foreach ($rowsInBucket as $row) {
                if (!isset($claimedIds[$row['id']])) {
                    $unclaimed[] = $row;
                }
            }
            if (count($unclaimed) < 2) {
                continue;
            }

            usort($unclaimed, static fn(array $a, array $b): int => $a['id'] <=> $b['id']);
            $keepId = pickKeepRowId($unclaimed);

            $rowsOut = [];
            $excessAmount = 0.0;
            $excessLiters = 0.0;
            $platesInGroup = [];
            $hasPlateVariant = false;

            foreach ($unclaimed as $row) {
                $claimedIds[$row['id']] = true;
                $isKeep = ($row['id'] === $keepId);
                $platesInGroup[$row['plate']] = true;
                if (!$isKeep) {
                    $excessAmount += $row['amount'];
                    $excessLiters += $row['liters'];
                }
                $rowsOut[] = [
                    'id' => $row['id'],
                    'txn_date' => $row['txn_date'],
                    'txn_time' => $row['txn_time'],
                    'norm_time' => $row['norm_time'],
                    'bill_date' => $row['bill_date'],
                    'plate' => $row['plate'],
                    'plate_key' => $row['plate_key'],
                    'card_no' => $row['card_no'],
                    'tax_invoice' => $row['tax_invoice'],
                    'station' => $row['station'],
                    'station_branch' => $row['station_branch'],
                    'fuel_type' => $row['fuel_type'],
                    'before_vat' => $row['before_vat'],
                    'vat' => $row['vat'],
                    'amount' => $row['amount'],
                    'liters' => round($row['liters'], 2),
                    'odometer' => $row['odometer'],
                    'receipt_url' => $row['receipt_url'],
                    'recommended_keep' => $isKeep,
                    'recommended_delete' => (!$isKeep && $autoRecommendDelete),
                ];
            }

            $hasPlateVariant = count($platesInGroup) > 1;
            $keepRow = $rowsOut[0];
            foreach ($rowsOut as $ro) {
                if ($ro['recommended_keep']) {
                    $keepRow = $ro;
                    break;
                }
            }

            $groups[] = [
                'group_key' => $matchType . '|' . $bKey,
                'match_type' => $matchType,
                'match_label' => $matchLabel,
                'reason' => $reason . ($hasPlateVariant ? ' (พบทะเบียนรถเขียนต่างกัน เช่น มี _ นำหน้า)' : ''),
                'has_plate_variant' => $hasPlateVariant,
                'auto_recommend_delete' => $autoRecommendDelete,
                'txn_date' => $keepRow['txn_date'],
                'plate' => $keepRow['plate'],
                'plate_key' => $keepRow['plate_key'],
                'amount' => $keepRow['amount'],
                'row_count' => count($rowsOut),
                'extra_count' => count($rowsOut) - 1,
                'excess_amount' => round($excessAmount, 2),
                'excess_liters' => round($excessLiters, 2),
                'rows' => $rowsOut,
            ];
        }
    };

    // ระดับ 1: ซ้ำแน่นอน (วัน + เวลา(ชั่วโมง:นาที) + ทะเบียน + ยอดเงิน + ลิตร)
    $exactBuckets = [];
    foreach ($normalizedRows as $row) {
        if ($row['txn_date'] === '' || $row['norm_time_min'] === '') {
            continue;
        }
        $k = $row['txn_date'] . '|' . $row['norm_time_min'] . '|' . $row['plate_key'] . '|' . $row['amount_key'] . '|' . $row['liters_key'];
        $exactBuckets[$k][] = $row;
    }
    $registerGroups(
        $exactBuckets,
        'exact',
        'ซ้ำแน่นอน',
        'วัน-เวลา ทะเบียน ยอดเงิน และจำนวนลิตรตรงกันทุกจุด',
        true
    );

    // ระดับ 2: เลขที่ใบกำกับภาษีซ้ำ (วัน + ทะเบียน + เลขใบกำกับ + ยอดเงิน ตรงกัน แม้เวลาต่างหรือไม่มีเวลา)
    $invBuckets = [];
    foreach ($normalizedRows as $row) {
        if (isset($claimedIds[$row['id']]) || $row['txn_date'] === '' || $row['norm_inv'] === '') {
            continue;
        }
        $k = $row['txn_date'] . '|' . $row['plate_key'] . '|' . $row['norm_inv'] . '|' . $row['amount_key'];
        $invBuckets[$k][] = $row;
    }
    $registerGroups(
        $invBuckets,
        'same_invoice',
        'เลขใบกำกับซ้ำ',
        'วันที่ ทะเบียน เลขที่ใบกำกับภาษี และยอดเงินตรงกัน',
        true
    );

    // ระดับ 3: น่าสงสัยสูง (วัน + ทะเบียน + ยอดเงิน + ลิตร เท่ากันเป๊ะ แต่เวลาต่างกันหรือว่าง)
    $litersBuckets = [];
    foreach ($normalizedRows as $row) {
        if (isset($claimedIds[$row['id']]) || $row['txn_date'] === '' || $row['liters'] <= 0) {
            continue;
        }
        $k = $row['txn_date'] . '|' . $row['plate_key'] . '|' . $row['amount_key'] . '|' . $row['liters_key'];
        $litersBuckets[$k][] = $row;
    }
    $registerGroups(
        $litersBuckets,
        'same_liters',
        'น่าสงสัยสูง',
        'วันที่ ทะเบียน ยอดเงิน และจำนวนลิตรเท่ากันเป๊ะ (เวลาหรือใบกำกับต่างกัน)',
        true
    );

    // ระดับ 4: เติมวันเดียว ทะเบียนเดียว ยอดเงินเท่ากัน (ให้คนตรวจสอบเอง ไม่เลือกอัตโนมัติ)
    $dayAmtBuckets = [];
    foreach ($normalizedRows as $row) {
        if (isset($claimedIds[$row['id']]) || $row['txn_date'] === '' || $row['amount'] <= 0) {
            continue;
        }
        $k = $row['txn_date'] . '|' . $row['plate_key'] . '|' . $row['amount_key'];
        $dayAmtBuckets[$k][] = $row;
    }
    $registerGroups(
        $dayAmtBuckets,
        'same_day_amount',
        'วัน/ยอดเท่ากัน',
        'เติมวันเดียวกัน ทะเบียนเดียวกัน และยอดเงินเท่ากัน (ลิตร/เวลาต่างกัน — ควรตรวจก่อนลบ)',
        false
    );

    // เรียงกลุ่ม: ความสำคัญ (exact -> same_invoice -> same_liters -> same_day_amount) แล้วตามยอดเงินเกินมากไปน้อย
    $typeOrder = [
        'exact' => 1,
        'same_invoice' => 2,
        'same_liters' => 3,
        'same_day_amount' => 4,
    ];
    usort($groups, static function (array $a, array $b) use ($typeOrder): int {
        $oa = $typeOrder[$a['match_type']] ?? 9;
        $ob = $typeOrder[$b['match_type']] ?? 9;
        if ($oa !== $ob) {
            return $oa <=> $ob;
        }
        $c = strcmp($b['txn_date'], $a['txn_date']);
        if ($c !== 0) {
            return $c;
        }
        return $b['excess_amount'] <=> $a['excess_amount'];
    });

    $exactGroups = 0;
    $suspectGroups = 0;
    $sameDayGroups = 0;
    $recommendedDeleteRows = 0;
    $recommendedExcessAmount = 0.0;
    $recommendedExcessLiters = 0.0;
    $totalExtraRowsAll = 0;
    $affectedVehicles = [];

    foreach ($groups as $g) {
        $affectedVehicles[$g['plate_key']] = true;
        $totalExtraRowsAll += $g['extra_count'];
        if ($g['match_type'] === 'exact' || $g['match_type'] === 'same_invoice') {
            $exactGroups++;
            $recommendedDeleteRows += $g['extra_count'];
            $recommendedExcessAmount += $g['excess_amount'];
            $recommendedExcessLiters += $g['excess_liters'];
        } elseif ($g['match_type'] === 'same_liters') {
            $suspectGroups++;
            $recommendedDeleteRows += $g['extra_count'];
            $recommendedExcessAmount += $g['excess_amount'];
            $recommendedExcessLiters += $g['excess_liters'];
        } else {
            $sameDayGroups++;
        }
    }

    echo json_encode([
        'ok' => true,
        'meta' => [
            'range' => $range,
            'range_label' => $rangeLabel,
            'start_date' => $startDate !== '' ? $startDate : $minDateSeen,
            'end_date' => $endDate !== '' ? $endDate : $maxDateSeen,
            'latest_data_date' => $latestDataDateStr,
            'total_rows_scanned' => count($normalizedRows),
            'updated_at' => date('Y-m-d H:i:s'),
        ],
        'summary' => [
            'total_groups' => count($groups),
            'exact_groups' => $exactGroups,
            'suspect_groups' => $suspectGroups,
            'same_day_groups' => $sameDayGroups,
            'recommended_delete_rows' => $recommendedDeleteRows,
            'total_extra_rows' => $totalExtraRowsAll,
            'excess_amount' => round($recommendedExcessAmount, 2),
            'excess_liters' => round($recommendedExcessLiters, 2),
            'affected_vehicles' => count($affectedVehicles),
        ],
        'groups' => $groups,
    ], JSON_UNESCAPED_UNICODE);
} catch (InvalidArgumentException $e) {
    http_response_code(400);
    echo json_encode(['ok' => false, 'error' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
}
