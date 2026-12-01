<?php
declare(strict_types=1);

date_default_timezone_set('Asia/Bangkok');

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');

require_once dirname(__DIR__) . '/DatabaseClient.php';
require_once dirname(__DIR__) . '/includes/cache.php';

/**
 * แผนผังคอลัมน์จริงในตาราง ser_fleet_card และชื่อ alias ที่มักพบในไฟล์ CSV จากธนาคาร/Excel
 *
 * @return array<string, array{type: string, aliases: array<int, string>}>
 */
function getFleetCardSchema(): array
{
    return [
        'หลักฐานใบเสร็จ' => ['type' => 'str_null', 'aliases' => ['หลักฐานใบเสร็จ', 'ใบเสร็จ', 'receipt', 'receipt_url']],
        'รหัสลูกค้า' => ['type' => 'str', 'aliases' => ['account number', 'รหัสลูกค้า', 'customer_code']],
        'เลขประจำตัวผู้เสียภาษ' => ['type' => 'str', 'aliases' => ['company tax id', 'เลขประจำตัวผู้เสียภาษีของหน่วยงาน/บริษัท', 'เลขประจำตัวผู้เสียภาษ', 'เลขประจำตัวผู้เสียภาษี', 'เลขประจำตัวผู้เสียภาษีอากร', 'tax_id']],
        'ชื่อบริษัท' => ['type' => 'str', 'aliases' => ['account name', 'ชื่อบริษัท', 'company', 'company_name']],
        'สาขาที่สถานี' => ['type' => 'str', 'aliases' => ['merchant br.', 'merchant br', 'สาขาที่สถานี', 'station_branch']],
        'สาขาที่' => ['type' => 'str', 'aliases' => ['company br.', 'company br', 'สาขาที่', 'branch']],
        'วันที่เรียกเก็บเงิน' => ['type' => 'date', 'aliases' => ['settlement date', 'วันที่เรียกเก็บเงิน', 'billing_date', 'bill_date']],
        'วันที่ทำรายการ' => ['type' => 'date', 'aliases' => ['transaction date', 'วันที่ทำรายการ', 'วันที่เติม', 'วันที่', 'transaction_date', 'txn_date']],
        'เวลาที่ทำรายการ' => ['type' => 'time', 'aliases' => ['transaction time', 'เวลาที่ทำรายการ', 'เวลา', 'transaction_time', 'txn_time']],
        'ทะเบียนรถ' => ['type' => 'str', 'aliases' => ['license plate number', 'ทะเบียนรถ', 'ทะเบียนรถยนต์', 'ทะเบียน', 'plate', 'license_plate']],
        'หมายเลขบัตรฟลีทการ์ด' => ['type' => 'str', 'aliases' => ['fleet card number', 'หมายเลขบัตรฟลีทการ์ด', 'หมายเลขบัตร', 'เลขบัตร', 'card_no', 'fleet_card_no']],
        'ชื่อ-สกุลผู้ถือบัตร' => ['type' => 'str', 'aliases' => ['cardholder name', 'ชื่อ-สกุลผู้ถือบัตร', 'ชื่อผู้ถือบัตร', 'ผู้ถือบัตร', 'card_holder']],
        'วงเงินบัตรต่อเดือน-บา' => ['type' => 'float', 'aliases' => ['card credit limit - bht.', 'card credit limit - bht', 'วงเงินบัตรต่อเดือน-บา', 'วงเงินบัตรต่อเดือน-บาท', 'วงเงินบัตรต่อเดือน - บาท', 'วงเงินบัตรต่อเดือน', 'monthly_limit']],
        'วงเงินบัตรต่อเดือน-ลิ' => ['type' => 'float', 'aliases' => ['card credit limit - litre', 'วงเงินบัตรต่อเดือน-ลิ', 'วงเงินบัตรต่อเดือน-ลิตร', 'วงเงินบัตรต่อเดือน - ลิตร', 'monthly_limit_liter']],
        'รหัสแผนก' => ['type' => 'str_null', 'aliases' => ['cost centre', 'cost center', 'รหัสแผนก', 'dept_code']],
        'แผนก' => ['type' => 'str_null', 'aliases' => ['department', 'แผนก']],
        'เลขที่ใบกำกับภาษี' => ['type' => 'str', 'aliases' => ['invoice number', 'เลขที่ใบกำกับภาษี', 'ใบกำกับภาษี', 'tax_invoice', 'invoice_no']],
        'หมายเลขเครื่องรูดบัตร' => ['type' => 'str', 'aliases' => ['termial id', 'terminal id', 'หมายเลขเครื่องรูดบัตร', 'terminal_id']],
        'หมายเลขสถานีบริการน้ำ' => ['type' => 'str', 'aliases' => ['merchant id', 'หมายเลขสถานีบริการน้ำ', 'หมายเลขสถานีบริการน้ำมัน', 'station_id']],
        'เลขผู้เสียภาษีสถานี' => ['type' => 'str', 'aliases' => ['tax id of merchant', 'เลขประจำตัวผู้เสียภาษีของสถานีบริการน้ำมัน', 'เลขผู้เสียภาษีสถานี', 'station_tax_id']],
        'ชื่อสถานีบริการน้ำมัน' => ['type' => 'str', 'aliases' => ['merchant name', 'ชื่อสถานีบริการน้ำมัน', 'สถานีบริการน้ำมัน', 'สถานีบริการ', 'station']],
        'ที่อยู่จดทะเบียน' => ['type' => 'str', 'aliases' => ['register address', 'registered address', 'ที่อยู่จดทะเบียน', 'registered_address']],
        'สถานที่ตั้ง (ที่อยู่)' => ['type' => 'str', 'aliases' => ['merchant address', 'สถานที่ตั้ง (ที่อยู่)', 'สถานที่ตั้ง (ที่อยู่', 'สถานที่ตั้ง', 'ที่อยู่สถานี', 'station_address']],
        'จำนวนเงินก่อนภาษีมูลค' => ['type' => 'float', 'aliases' => ['amount before vat - bht.', 'amount before vat - bht', 'จำนวนเงินก่อนภาษีมูลค', 'จำนวนเงินก่อนภาษีมูลค่าเพิ่ม', 'จำนวนเงินก่อนภาษีมูลค่าเพิ่ม - บาท', 'จำนวนเงินก่อนภาษี', 'before_vat']],
        'ภาษีมูลค่าเพิ่ม - บาท' => ['type' => 'float', 'aliases' => ['vat - bht.', 'vat - bht', 'ภาษีมูลค่าเพิ่ม - บาท', 'ภาษีมูลค่าเพิ่ม-บาท', 'ภาษีมูลค่าเพิ่ม', 'vat']],
        'จำนวนเงินรวมภาษีมูลค่' => ['type' => 'float', 'aliases' => ['total amount-bht.', 'total amount - bht.', 'total amount-bht', 'จำนวนเงินรวมภาษีมูลค่', 'จำนวนเงินรวมภาษีมูลค่าเพิ่ม', 'จำนวนเงินรวมภาษีมูลค่าเพิ่ม - บาท', 'จำนวนเงินรวมภาษี', 'ยอดรวม', 'จำนวนเงิน', 'amount', 'total_amount']],
        'ประเภทน้ำมัน' => ['type' => 'str', 'aliases' => ['product', 'ประเภทน้ำมัน', 'ชนิดน้ำมัน', 'น้ำมัน', 'fuel_type']],
        'จำนวนลิตร' => ['type' => 'float', 'aliases' => ['liter', 'litre', 'จำนวนลิตร', 'ลิตร', 'ปริมาณลิตร', 'liters', 'quantity']],
        'เลขกิโลเมตร' => ['type' => 'int', 'aliases' => ['odometer', 'เลขกิโลเมตร', 'เลขไมล์', 'กิโลเมตร', 'mileage']],
    ];
}

function normalizeHeader(string $h): string
{
    $h = preg_replace('/^\xEF\xBB\xBF/', '', $h) ?? $h;
    $h = preg_replace('/\s+/u', ' ', trim($h)) ?? trim($h);
    return mb_strtolower($h, 'UTF-8');
}

function cleanCellValue($val): string
{
    $s = trim((string)($val ?? ''));
    // ลบรูปแบบสูตร Excel เช่น ="5043677012161447" หรือ '5043677012161447
    if (preg_match('/^="([^"]*)"$/u', $s, $m)) {
        $s = trim($m[1]);
    } elseif (strlen($s) > 1 && $s[0] === "'") {
        $s = trim(substr($s, 1));
    }
    return $s;
}

function parseFlexibleDate(string $raw): string
{
    $s = cleanCellValue($raw);
    if ($s === '' || $s === '-') {
        return '';
    }
    // ตัดเวลาออกถ้าติดมาด้วย เช่น 2026-10-28 12:33:49 หรือ 28/10/2026 12:33
    $datePart = preg_split('/[\sT]+/', $s)[0] ?? $s;

    // YYYY-MM-DD หรือ YYYY/MM/DD
    if (preg_match('/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/', $datePart, $m)) {
        $y = (int)$m[1];
        if ($y > 2400) {
            $y -= 543;
        }
        return sprintf('%04d-%02d-%02d', $y, (int)$m[2], (int)$m[3]);
    }

    // DD/MM/YYYY หรือ DD-MM-YYYY (รองรับ พ.ศ. เช่น 28/10/2569)
    if (preg_match('/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/', $datePart, $m)) {
        $d = (int)$m[1];
        $mo = (int)$m[2];
        $y = (int)$m[3];
        if ($y < 100) {
            $y += ($y >= 50 ? 2500 - 543 : 2000);
        } elseif ($y > 2400) {
            $y -= 543;
        }
        if (checkdate($mo, $d, $y)) {
            return sprintf('%04d-%02d-%02d', $y, $mo, $d);
        }
    }

    return '';
}

function parseFlexibleTime(string $raw): string
{
    $s = cleanCellValue($raw);
    if ($s === '' || $s === '-') {
        return '';
    }
    if (preg_match('/(\d{1,2}):(\d{2})(?::(\d{2}))?/', $s, $m)) {
        return sprintf('%02d:%02d:%02d', (int)$m[1], (int)$m[2], isset($m[3]) ? (int)$m[3] : 0);
    }
    return $s;
}

function parseFlexibleFloat(string $raw): float
{
    $s = str_replace([',', ' ', '฿', 'บาท'], '', cleanCellValue($raw));
    if ($s === '' || $s === '-') {
        return 0.0;
    }
    return is_numeric($s) ? round((float)$s, 3) : 0.0;
}

function makeRowSignature(array $row): string
{
    $date = substr(trim((string)($row['วันที่ทำรายการ'] ?? '')), 0, 10);
    $time = substr(trim((string)($row['เวลาที่ทำรายการ'] ?? '')), 0, 8);
    $plate = mb_strtolower(preg_replace('/[\s\-]+/u', '', trim((string)($row['ทะเบียนรถ'] ?? ''))) ?? '', 'UTF-8');
    $inv = trim((string)($row['เลขที่ใบกำกับภาษี'] ?? ''));
    $amt = number_format((float)($row['จำนวนเงินรวมภาษีมูลค่'] ?? 0), 2, '.', '');
    $lit = number_format((float)($row['จำนวนลิตร'] ?? 0), 2, '.', '');

    if ($inv !== '') {
        return "{$date}|{$time}|{$plate}|{$inv}|{$amt}";
    }
    return "{$date}|{$time}|{$plate}|{$amt}|{$lit}";
}

function ensureUtf8(string $content): string
{
    // ลบ UTF-8 BOM
    if (strncmp($content, "\xEF\xBB\xBF", 3) === 0) {
        return substr($content, 3);
    }
    if (mb_check_encoding($content, 'UTF-8')) {
        return $content;
    }
    // รองรับไฟล์ CSV ภาษาไทยจาก Excel / ธนาคาร (Windows-874 / TIS-620)
    if (function_exists('iconv')) {
        $converted = @iconv('CP874', 'UTF-8//IGNORE', $content);
        if ($converted !== false && $converted !== '') {
            return $converted;
        }
    }
    return mb_convert_encoding($content, 'UTF-8', 'TIS-620,ISO-8859-11,Windows-1252');
}

function detectDelimiter(string $sample): string
{
    // หากคัดลอกมาจาก Excel / Google Sheets จะคั่นด้วย Tab (\t) เสมอ (ตรวจจาก 4,000 ตัวอักษรแรกเพื่อรองรับหัวตาราง 2 บรรทัด)
    $head = substr($sample, 0, 4000);
    if (strpos($head, "\t") !== false) {
        return "\t";
    }
    $firstLine = strtok($head, "\n") ?: $head;
    $candidates = [',', ';'];
    $best = ',';
    $bestCount = 0;
    foreach ($candidates as $delim) {
        $cnt = substr_count($firstLine, $delim);
        if ($cnt > $bestCount) {
            $bestCount = $cnt;
            $best = $delim;
        }
    }
    return $best;
}

/**
 * จับคู่ชื่อหัวคอลัมน์ (รองรับหัวตาราง 2 บรรทัด อังกฤษ+ไทย ในเซลล์เดียวจาก Excel)
 *
 * @param array<string, string> $aliasToDb
 */
function matchHeaderToDbCol(string $rawHeader, array $aliasToDb): ?string
{
    // แยกทีละบรรทัดในเซลล์ (เช่น "Merchant Br.\nสาขาที่") เพื่อเช็กบรรทัดแรก (อังกฤษ) ก่อนป้องกันชนชื่อซ้ำ "สาขาที่"
    $subLines = preg_split('/\r?\n/', $rawHeader) ?: [$rawHeader];
    foreach ($subLines as $sub) {
        $normSub = normalizeHeader($sub);
        if ($normSub !== '' && isset($aliasToDb[$normSub])) {
            return $aliasToDb[$normSub];
        }
    }

    $normFull = normalizeHeader($rawHeader);
    if ($normFull !== '' && isset($aliasToDb[$normFull])) {
        return $aliasToDb[$normFull];
    }

    // Prefix / substring match สำหรับหัวคอลัมน์ภาษาไทยยาวๆ หรือถูกตัด
    foreach ($subLines as $sub) {
        $normSub = normalizeHeader($sub);
        if (mb_strlen($normSub, 'UTF-8') >= 10) {
            foreach ($aliasToDb as $aKey => $dbCol) {
                if (mb_strlen($aKey, 'UTF-8') >= 10 && (strpos($normSub, $aKey) === 0 || strpos($aKey, $normSub) === 0)) {
                    return $dbCol;
                }
            }
        }
    }

    return null;
}

/**
 * อ่านและแปลงไฟล์ CSV / ข้อมูลที่วางจาก Excel เป็นรายการที่พร้อมสำหรับ ser_fleet_card
 *
 * @return array{
 *   headers_raw: array<int, string>,
 *   matched_columns: array<int, string>,
 *   unmatched_columns: array<int, string>,
 *   rows: array<int, array<string, mixed>>,
 *   invalid_rows: array<int, array{line: int, reason: string}>,
 *   min_date: string,
 *   max_date: string,
 *   total_amount: float,
 *   total_liters: float
 * }
 */
function parseFleetCsv(string $rawContent): array
{
    $utf8 = ensureUtf8($rawContent);
    $utf8 = str_replace(["\r\n", "\r"], "\n", $utf8);
    $utf8 = ltrim($utf8, "\n");
    if (trim($utf8) === '') {
        throw new InvalidArgumentException('ข้อมูลว่างเปล่า ไม่มีรายการ');
    }

    $delimiter = detectDelimiter($utf8);

    $fp = fopen('php://temp', 'r+');
    if ($fp === false) {
        throw new RuntimeException('ไม่สามารถเปิดหน่วยความจำชั่วคราวสำหรับอ่านข้อมูลได้');
    }
    fwrite($fp, $utf8);
    rewind($fp);

    // ใช้ escape = '' ตามมาตรฐาน RFC 4180 เพื่อให้ fgetcsv อ่านเซลล์ที่มีขึ้นบรรทัดใหม่ใน "..." ได้สมบูรณ์
    $rawHeaders = fgetcsv($fp, 0, $delimiter, '"', '');
    if (!is_array($rawHeaders) || count($rawHeaders) === 0) {
        fclose($fp);
        throw new InvalidArgumentException('ไม่สามารถอ่านหัวตาราง (Header) ได้');
    }

    $schema = getFleetCardSchema();
    $aliasToDb = [];
    foreach ($schema as $dbCol => $meta) {
        foreach ($meta['aliases'] as $alias) {
            $aliasToDb[normalizeHeader($alias)] = $dbCol;
        }
    }

    $colIndexToDb = [];
    $matchedCols = [];
    $unmatchedCols = [];
    foreach ($rawHeaders as $i => $h) {
        $cleanH = cleanCellValue((string)$h);
        if ($cleanH === '') {
            continue;
        }
        $dbCol = matchHeaderToDbCol($cleanH, $aliasToDb);
        if ($dbCol !== null) {
            $colIndexToDb[$i] = $dbCol;
            $matchedCols[] = $dbCol;
        } else {
            $unmatchedCols[] = preg_replace('/\s+/u', ' ', $cleanH) ?? $cleanH;
        }
    }

    $matchedCols = array_values(array_unique($matchedCols));
    if (!in_array('วันที่ทำรายการ', $matchedCols, true) || !in_array('ทะเบียนรถ', $matchedCols, true)) {
        fclose($fp);
        throw new InvalidArgumentException('ไม่พบคอลัมน์จำเป็น (ต้องมีอย่างน้อย "วันที่ทำรายการ / Transaction Date" และ "ทะเบียนรถ / License Plate Number")');
    }

    $parsedRows = [];
    $invalidRows = [];
    $minDate = '';
    $maxDate = '';
    $totalAmount = 0.0;
    $totalLiters = 0.0;
    $rowNo = 1;

    while (($csvRow = fgetcsv($fp, 0, $delimiter, '"', '')) !== false) {
        $rowNo++;
        $nonEmpty = false;
        foreach ($csvRow as $cell) {
            if (trim((string)$cell) !== '') {
                $nonEmpty = true;
                break;
            }
        }
        if (!$nonEmpty) {
            continue;
        }

        $record = [];
        foreach ($colIndexToDb as $idx => $dbCol) {
            $rawVal = (string)($csvRow[$idx] ?? '');
            $type = $schema[$dbCol]['type'];

            if ($type === 'date') {
                $dVal = parseFlexibleDate($rawVal);
                $record[$dbCol] = $dVal !== '' ? $dVal : null;
            } elseif ($type === 'time') {
                $tVal = parseFlexibleTime($rawVal);
                $record[$dbCol] = $tVal !== '' ? $tVal : null;
            } elseif ($type === 'float') {
                $record[$dbCol] = parseFlexibleFloat($rawVal);
            } elseif ($type === 'int') {
                $record[$dbCol] = (int)round(parseFlexibleFloat($rawVal));
            } elseif ($type === 'str_null') {
                $sVal = cleanCellValue($rawVal);
                $record[$dbCol] = $sVal !== '' ? $sVal : null;
            } else {
                $record[$dbCol] = cleanCellValue($rawVal);
            }
        }

        $txnDate = (string)($record['วันที่ทำรายการ'] ?? '');
        $plate = (string)($record['ทะเบียนรถ'] ?? '');

        if ($txnDate === '') {
            $invalidRows[] = ['line' => $rowNo, 'reason' => 'รูปแบบ "วันที่ทำรายการ" ไม่ถูกต้องหรือว่าง'];
            continue;
        }
        if ($plate === '') {
            $invalidRows[] = ['line' => $rowNo, 'reason' => 'ไม่พบ "ทะเบียนรถ"'];
            continue;
        }

        // ถ้าไม่มีวันที่เรียกเก็บเงิน ให้ใช้วันที่ทำรายการแทน
        if (empty($record['วันที่เรียกเก็บเงิน'])) {
            $record['วันที่เรียกเก็บเงิน'] = $txnDate;
        }

        // คำนวณก่อน VAT / VAT อัตโนมัติหากไฟล์มีแค่ยอดรวม
        $amt = (float)($record['จำนวนเงินรวมภาษีมูลค่'] ?? 0);
        if ($amt > 0 && empty($record['จำนวนเงินก่อนภาษีมูลค']) && empty($record['ภาษีมูลค่าเพิ่ม - บาท'])) {
            $before = round($amt / 1.07, 2);
            $record['จำนวนเงินก่อนภาษีมูลค'] = $before;
            $record['ภาษีมูลค่าเพิ่ม - บาท'] = round($amt - $before, 2);
        }

        if ($minDate === '' || $txnDate < $minDate) {
            $minDate = $txnDate;
        }
        if ($maxDate === '' || $txnDate > $maxDate) {
            $maxDate = $txnDate;
        }

        $totalAmount += $amt;
        $totalLiters += (float)($record['จำนวนลิตร'] ?? 0);
        $parsedRows[] = $record;
    }

    fclose($fp);

    return [
        'headers_raw' => array_map('cleanCellValue', $rawHeaders),
        'matched_columns' => $matchedCols,
        'unmatched_columns' => $unmatchedCols,
        'rows' => $parsedRows,
        'invalid_rows' => $invalidRows,
        'min_date' => $minDate,
        'max_date' => $maxDate,
        'total_amount' => round($totalAmount, 2),
        'total_liters' => round($totalLiters, 2),
    ];
}

try {
    $action = (string)($_GET['action'] ?? $_POST['action'] ?? 'preview');

    // ดาวน์โหลดไฟล์ตัวอย่าง CSV (UTF-8 BOM)
    if ($action === 'template') {
        $cols = array_keys(getFleetCardSchema());
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="ser_fleet_card_template.csv"');
        echo "\xEF\xBB\xBF";
        $out = fopen('php://output', 'w');
        if ($out !== false) {
            fputcsv($out, $cols);
            fputcsv($out, [
                '',
                '2100000000034806',
                '105554055990',
                'บริษัท บั๊ก โซลูชันส์ จำกัด',
                'สำนักงานใหญ่',
                date('Y-m-d'),
                date('Y-m-d'),
                '10:30:00',
                '1ฒห5656',
                '5043677012161447',
                'บริษัท บั๊ก โซลูชันส์ จำกัด',
                '10000',
                '0',
                '',
                '',
                '2000001',
                '28230057',
                '1086010522',
                '105536080112',
                'บริษัท บางจากกรีนเนท จำกัด',
                'สาขาที่ 00305',
                '',
                '1266 ซอยลาดพร้าว 101 กรุงเทพมหานคร 10230',
                '1869.16',
                '130.84',
                '2000',
                'HI DIESEL S (BCP)',
                '45.88',
                '125400',
            ]);
            fclose($out);
        }
        exit;
    }

    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        throw new InvalidArgumentException('รองรับเฉพาะเมธอด POST สำหรับการนำเข้าข้อมูล');
    }

    $pastedText = (string)($_POST['pasted_text'] ?? '');
    if (trim($pastedText) !== '') {
        if (strlen($pastedText) > 15 * 1024 * 1024) {
            throw new InvalidArgumentException('ข้อมูลที่วางมีขนาดใหญ่เกิน 15 MB');
        }
        $rawContent = $pastedText;
    } elseif (isset($_FILES['csv_file']) && is_array($_FILES['csv_file'])) {
        $file = $_FILES['csv_file'];
        if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            throw new RuntimeException('เกิดข้อผิดพลาดในการอัปโหลดไฟล์ (รหัส ' . (int)$file['error'] . ')');
        }
        if ((int)($file['size'] ?? 0) > 15 * 1024 * 1024) {
            throw new InvalidArgumentException('ไฟล์มีขนาดใหญ่เกิน 15 MB');
        }
        $rawContent = file_get_contents((string)$file['tmp_name']);
        if ($rawContent === false) {
            throw new RuntimeException('ไม่สามารถอ่านเนื้อหาไฟล์ที่อัปโหลดได้');
        }
    } else {
        throw new InvalidArgumentException('กรุณาเลือกไฟล์ CSV หรือวางข้อมูลที่คัดลอกจาก Excel');
    }

    $parsed = parseFleetCsv($rawContent);
    $db = DatabaseClient::fromConfig(dirname(__DIR__) . '/config.php');

    // ดึงข้อมูลเดิมในช่วงวันที่เดียวกันเพื่อตรวจสอบรายการซ้ำ
    $existingSignatures = [];
    if ($parsed['min_date'] !== '' && $parsed['max_date'] !== '') {
        $txnDateCol = DatabaseClient::col('วันที่ทำรายการ');
        $existingRows = $db->selectAll('ser_fleet_card', [
            'select' => '"วันที่ทำรายการ","เวลาที่ทำรายการ","ทะเบียนรถ","เลขที่ใบกำกับภาษี","จำนวนเงินรวมภาษีมูลค่","จำนวนลิตร"',
            $txnDateCol => [
                'gte.' . $parsed['min_date'],
                'lte.' . $parsed['max_date'],
            ],
        ], 1000, 15);
        foreach ($existingRows as $er) {
            $existingSignatures[makeRowSignature($er)] = true;
        }
    }

    $newRows = [];
    $duplicateCount = 0;
    $seenInFile = [];
    $previewRows = [];
    $duplicateRowsList = [];
    $rowNum = 0;

    foreach ($parsed['rows'] as $row) {
        $rowNum++;
        $sig = makeRowSignature($row);
        $inDb = isset($existingSignatures[$sig]);
        $inFile = isset($seenInFile[$sig]);
        $isDup = $inDb || $inFile;
        $dupSource = $inDb ? 'db' : ($inFile ? 'file' : '');
        $seenInFile[$sig] = true;

        $summaryRow = [
            'row_no' => $rowNum,
            'txn_date' => $row['วันที่ทำรายการ'] ?? '',
            'txn_time' => substr((string)($row['เวลาที่ทำรายการ'] ?? ''), 0, 8),
            'plate' => $row['ทะเบียนรถ'] ?? '',
            'station' => $row['ชื่อสถานีบริการน้ำมัน'] ?? '-',
            'fuel_type' => $row['ประเภทน้ำมัน'] ?? '-',
            'liters' => (float)($row['จำนวนลิตร'] ?? 0),
            'amount' => (float)($row['จำนวนเงินรวมภาษีมูลค่'] ?? 0),
            'odometer' => (int)($row['เลขกิโลเมตร'] ?? 0),
            'tax_invoice' => $row['เลขที่ใบกำกับภาษี'] ?? '-',
            'is_duplicate' => $isDup,
            'dup_source' => $dupSource,
        ];

        if ($isDup) {
            $duplicateCount++;
            $duplicateRowsList[] = $summaryRow;
        } else {
            $newRows[] = $row;
        }

        if (count($previewRows) < 200) {
            $previewRows[] = $summaryRow;
        }
    }

    if ($action === 'preview') {
        echo json_encode([
            'ok' => true,
            'action' => 'preview',
            'summary' => [
                'total_parsed' => count($parsed['rows']),
                'new_rows' => count($newRows),
                'duplicate_rows' => $duplicateCount,
                'invalid_rows' => count($parsed['invalid_rows']),
                'min_date' => $parsed['min_date'],
                'max_date' => $parsed['max_date'],
                'total_amount' => $parsed['total_amount'],
                'total_liters' => $parsed['total_liters'],
            ],
            'columns' => [
                'matched' => $parsed['matched_columns'],
                'unmatched' => $parsed['unmatched_columns'],
            ],
            'invalid_sample' => array_slice($parsed['invalid_rows'], 0, 15),
            'preview_rows' => $previewRows,
            'duplicate_rows_list' => $duplicateRowsList,
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    if ($action === 'import') {
        $skipDuplicates = filter_var($_POST['skip_duplicates'] ?? 'true', FILTER_VALIDATE_BOOLEAN);
        $rowsToInsert = $skipDuplicates ? $newRows : $parsed['rows'];

        if (count($rowsToInsert) === 0) {
            echo json_encode([
                'ok' => true,
                'action' => 'import',
                'inserted' => 0,
                'skipped_duplicates' => $duplicateCount,
                'skipped_invalid' => count($parsed['invalid_rows']),
                'message' => 'ไม่มีรายการใหม่ให้เพิ่ม (รายการทั้งหมดซ้ำกับข้อมูลเดิมในระบบแล้ว)',
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        // แบ่งยิงทีละ 100 แถว เพื่อความเสถียรและไม่เกินขนาด payload
        $chunks = array_chunk($rowsToInsert, 100);
        $insertedTotal = 0;
        $useOverride = null;

        foreach ($chunks as $chunk) {
            try {
                $db->insert('ser_fleet_card', $chunk, false, $useOverride);
                $insertedTotal += count($chunk);
            } catch (RuntimeException $e) {
                // หากติดไฟร์วอลล์ 403 บน POST ให้ลองสลับใช้ PUT + X-HTTP-Method-Override: POST อัตโนมัติ
                if ($e->getCode() === 403 && $useOverride !== true) {
                    $useOverride = true;
                    $db->insert('ser_fleet_card', $chunk, false, true);
                    $insertedTotal += count($chunk);
                } else {
                    throw $e;
                }
            }
        }

        if ($insertedTotal > 0) {
            FuelCache::invalidateAll();
        }

        echo json_encode([
            'ok' => true,
            'action' => 'import',
            'inserted' => $insertedTotal,
            'skipped_duplicates' => $skipDuplicates ? $duplicateCount : 0,
            'skipped_invalid' => count($parsed['invalid_rows']),
            'min_date' => $parsed['min_date'],
            'max_date' => $parsed['max_date'],
            'message' => "นำเข้าข้อมูลเข้าสู่ตาราง ser_fleet_card สำเร็จจำนวน {$insertedTotal} รายการ",
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    throw new InvalidArgumentException("ไม่รู้จัก action: {$action}");
} catch (Throwable $e) {
    http_response_code(400);
    echo json_encode([
        'ok' => false,
        'error' => $e->getMessage(),
    ], JSON_UNESCAPED_UNICODE);
}
