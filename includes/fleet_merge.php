<?php
declare(strict_types=1);

/**
 * รวมรายการเติมน้ำมันของบัตรฟลีทการ์ดใบเดียวกันที่ทำรายการห่างกันไม่เกิน $windowMinutes นาที
 * ให้เป็นการเติมครั้งเดียวกัน (Session) เพื่อป้องกันเคสรูดแยกบิล (เช่น 100฿ + 1,900฿ ห่างกัน 3-5 นาที)
 * ทำให้จำนวนครั้งเติม, อัตราสิ้นเปลือง กม./ลิตร และแจ้งเตือนเติมซ้ำผิดเพี้ยน
 */
if (!function_exists('fleetMergeCleanStr')) {
    function fleetMergeCleanStr($val): string
    {
        if ($val === null) {
            return '';
        }
        return trim((string)$val);
    }
}

if (!function_exists('fleetMergeToFloat')) {
    function fleetMergeToFloat($val): float
    {
        if (is_int($val) || is_float($val)) {
            return (float)$val;
        }
        $s = str_replace([',', ' '], '', trim((string)$val));
        if ($s === '' || $s === '-') {
            return 0.0;
        }
        return is_numeric($s) ? (float)$s : 0.0;
    }
}

if (!function_exists('fleetMergeNormalizePlate')) {
    function fleetMergeNormalizePlate(string $plate): string
    {
        $p = preg_replace('/\s+/u', '', trim($plate));
        $p = ltrim((string)$p, '_');
        return mb_strtolower($p, 'UTF-8');
    }
}

if (!function_exists('fleetMergeNormalizeTime')) {
    function fleetMergeNormalizeTime(string $rawTime): string
    {
        $t = trim($rawTime);
        if ($t === '') {
            return '';
        }
        if (preg_match('/^(\d{1,2}):(\d{2})(?::(\d{2}))?/', $t, $m)) {
            return sprintf('%02d:%02d:%02d', (int)$m[1], (int)$m[2], isset($m[3]) ? (int)$m[3] : 0);
        }
        return '';
    }
}

if (!function_exists('mergeFleetCardSessions')) {
    /**
     * @param array<int, array<string, mixed>> $rows
     * @param int $windowMinutes ช่วงเวลาสูงสุดที่ถือว่าเป็นการเติมครั้งเดียวกัน (ค่าเริ่มต้น 10 นาที)
     * @return array<int, array<string, mixed>>
     */
    function mergeFleetCardSessions(array $rows, int $windowMinutes = 10): array
    {
        if (count($rows) <= 1 || $windowMinutes <= 0) {
            return array_values($rows);
        }

        $windowSeconds = $windowMinutes * 60;
        $groups = [];

        foreach ($rows as $idx => $r) {
            if (!is_array($r)) {
                continue;
            }
            $cardNo = fleetMergeCleanStr($r['หมายเลขบัตรฟลีทการ์ด'] ?? '');
            $plateRaw = fleetMergeCleanStr($r['ทะเบียนรถ'] ?? '');
            $plateKey = $plateRaw !== '' ? fleetMergeNormalizePlate($plateRaw) : '';

            if ($cardNo !== '') {
                $groupKey = 'card:' . $cardNo;
            } elseif ($plateKey !== '') {
                $groupKey = 'plate:' . $plateKey;
            } else {
                $groupKey = 'row:' . $idx;
            }

            $date = substr(fleetMergeCleanStr($r['วันที่ทำรายการ'] ?? ''), 0, 10);
            $normTime = fleetMergeNormalizeTime(fleetMergeCleanStr($r['เวลาที่ทำรายการ'] ?? ''));
            $hasTime = ($date !== '' && $normTime !== '');
            $ts = $hasTime ? (strtotime($date . ' ' . $normTime) ?: 0) : 0;

            $groups[$groupKey][] = [
                'row' => $r,
                'idx' => $idx,
                'id' => (int)($r['id'] ?? $idx),
                'date' => $date,
                'time' => $normTime !== '' ? $normTime : '00:00:00',
                'has_time' => $hasTime,
                'ts' => $ts,
            ];
        }

        $mergedAll = [];

        foreach ($groups as $items) {
            usort($items, static function (array $a, array $b): int {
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

            $sessions = [];
            foreach ($items as $item) {
                $sessCount = count($sessions);
                $canMerge = false;
                if ($sessCount > 0 && $item['has_time'] && $item['ts'] > 0) {
                    $lastSess = $sessions[$sessCount - 1];
                    $lastItem = $lastSess[count($lastSess) - 1];
                    if ($lastItem['has_time'] && $lastItem['ts'] > 0) {
                        $diffSec = $item['ts'] - $lastItem['ts'];
                        if ($diffSec >= 0 && $diffSec <= $windowSeconds) {
                            $canMerge = true;
                        }
                    }
                }

                if ($canMerge) {
                    $sessions[$sessCount - 1][] = $item;
                } else {
                    $sessions[] = [$item];
                }
            }

            foreach ($sessions as $sess) {
                if (count($sess) === 1) {
                    $single = $sess[0]['row'];
                    $single['_merged_count'] = 1;
                    $single['_merged_ids'] = [$sess[0]['id']];
                    $single['_merged_span_minutes'] = 0.0;
                    $single['_merged_time_range'] = '';
                    $single['_merged_bills'] = [];
                    $mergedAll[] = [
                        'date' => $sess[0]['date'],
                        'time' => $sess[0]['time'],
                        'id' => $sess[0]['id'],
                        'row' => $single,
                    ];
                    continue;
                }

                // หาบิลหลัก (ยอดเงินมากที่สุด หรือลิตรมากที่สุด) เพื่อดึงชื่อสถานี/ประเภทน้ำมัน/ใบเสร็จที่สมบูรณ์กว่า
                $primaryIdx = 0;
                $bestScore = -1.0;
                foreach ($sess as $sIdx => $it) {
                    $amt = fleetMergeToFloat($it['row']['จำนวนเงินรวมภาษีมูลค่'] ?? 0);
                    $lit = fleetMergeToFloat($it['row']['จำนวนลิตร'] ?? 0);
                    $score = $amt > 0 ? $amt : $lit;
                    if ($score > $bestScore) {
                        $bestScore = $score;
                        $primaryIdx = $sIdx;
                    }
                }

                $first = $sess[0];
                $last = $sess[count($sess) - 1];
                $primaryRow = $sess[$primaryIdx]['row'];
                $merged = $primaryRow;

                // ใช้ id และวันเวลาเริ่มต้นของบิลแรกในรอบการเติมนั้น
                $merged['id'] = $first['row']['id'] ?? $first['id'];
                if (array_key_exists('วันที่ทำรายการ', $first['row'])) {
                    $merged['วันที่ทำรายการ'] = $first['row']['วันที่ทำรายการ'];
                }
                if (array_key_exists('เวลาที่ทำรายการ', $first['row'])) {
                    $merged['เวลาที่ทำรายการ'] = $first['row']['เวลาที่ทำรายการ'];
                }

                $sumLiters = 0.0;
                $sumAmount = 0.0;
                $sumBeforeVat = 0.0;
                $sumVat = 0.0;
                $hasLiters = false;
                $hasAmount = false;
                $hasBeforeVat = false;
                $hasVat = false;

                $latestPositiveOdo = 0;
                $maxMonthlyLimit = 0.0;
                $invoices = [];
                $mergedIds = [];
                $mergedBills = [];
                $receiptUrl = fleetMergeCleanStr($primaryRow['หลักฐานใบเสร็จ'] ?? '');

                foreach ($sess as $it) {
                    $r = $it['row'];
                    $idVal = (int)($r['id'] ?? $it['id']);
                    $mergedIds[] = $idVal;

                    $lit = fleetMergeToFloat($r['จำนวนลิตร'] ?? 0);
                    $amt = fleetMergeToFloat($r['จำนวนเงินรวมภาษีมูลค่'] ?? 0);
                    $bv = fleetMergeToFloat($r['จำนวนเงินก่อนภาษีมูลค'] ?? 0);
                    $vat = fleetMergeToFloat($r['ภาษีมูลค่าเพิ่ม - บาท'] ?? 0);
                    $odo = (int)round(fleetMergeToFloat($r['เลขกิโลเมตร'] ?? 0));
                    $ml = fleetMergeToFloat($r['วงเงินบัตรต่อเดือน-บา'] ?? 0);
                    $inv = fleetMergeCleanStr($r['เลขที่ใบกำกับภาษี'] ?? '');
                    $rcpt = fleetMergeCleanStr($r['หลักฐานใบเสร็จ'] ?? '');

                    if (array_key_exists('จำนวนลิตร', $r)) {
                        $hasLiters = true;
                        $sumLiters += $lit;
                    }
                    if (array_key_exists('จำนวนเงินรวมภาษีมูลค่', $r)) {
                        $hasAmount = true;
                        $sumAmount += $amt;
                    }
                    if (array_key_exists('จำนวนเงินก่อนภาษีมูลค', $r)) {
                        $hasBeforeVat = true;
                        $sumBeforeVat += $bv;
                    }
                    if (array_key_exists('ภาษีมูลค่าเพิ่ม - บาท', $r)) {
                        $hasVat = true;
                        $sumVat += $vat;
                    }
                    if ($odo > 0) {
                        $latestPositiveOdo = $odo;
                    }
                    if ($ml > $maxMonthlyLimit) {
                        $maxMonthlyLimit = $ml;
                    }
                    if ($inv !== '' && !in_array($inv, $invoices, true)) {
                        $invoices[] = $inv;
                    }
                    if ($receiptUrl === '' && $rcpt !== '') {
                        $receiptUrl = $rcpt;
                    }

                    $mergedBills[] = [
                        'id' => $idVal,
                        'time' => substr($it['time'], 0, 8),
                        'liters' => round($lit, 3),
                        'amount' => round($amt, 2),
                        'odometer' => $odo,
                        'tax_invoice' => $inv,
                        'receipt_url' => $rcpt,
                    ];
                }

                if ($hasLiters) {
                    $merged['จำนวนลิตร'] = round($sumLiters, 3);
                }
                if ($hasAmount) {
                    $merged['จำนวนเงินรวมภาษีมูลค่'] = round($sumAmount, 2);
                }
                if ($hasBeforeVat) {
                    $merged['จำนวนเงินก่อนภาษีมูลค'] = round($sumBeforeVat, 2);
                }
                if ($hasVat) {
                    $merged['ภาษีมูลค่าเพิ่ม - บาท'] = round($sumVat, 2);
                }
                if (array_key_exists('เลขกิโลเมตร', $merged)) {
                    $merged['เลขกิโลเมตร'] = $latestPositiveOdo;
                }
                if ($maxMonthlyLimit > 0 && array_key_exists('วงเงินบัตรต่อเดือน-บา', $merged)) {
                    $merged['วงเงินบัตรต่อเดือน-บา'] = $maxMonthlyLimit;
                }
                if (array_key_exists('เลขที่ใบกำกับภาษี', $merged) && !empty($invoices)) {
                    $merged['เลขที่ใบกำกับภาษี'] = implode(', ', $invoices);
                }
                if (array_key_exists('หลักฐานใบเสร็จ', $merged) && $receiptUrl !== '') {
                    $merged['หลักฐานใบเสร็จ'] = $receiptUrl;
                }

                $spanMin = ($first['ts'] > 0 && $last['ts'] >= $first['ts'])
                    ? round(($last['ts'] - $first['ts']) / 60.0, 1)
                    : 0.0;
                $timeRange = substr($first['time'], 0, 5) . '–' . substr($last['time'], 0, 5);

                $merged['_merged_count'] = count($sess);
                $merged['_merged_ids'] = $mergedIds;
                $merged['_merged_span_minutes'] = $spanMin;
                $merged['_merged_time_range'] = $timeRange;
                $merged['_merged_bills'] = $mergedBills;

                $mergedAll[] = [
                    'date' => $first['date'],
                    'time' => $first['time'],
                    'id' => (int)$merged['id'],
                    'row' => $merged,
                ];
            }
        }

        usort($mergedAll, static function (array $a, array $b): int {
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

        $result = [];
        foreach ($mergedAll as $m) {
            $result[] = $m['row'];
        }
        return $result;
    }
}
