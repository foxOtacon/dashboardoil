<?php
declare(strict_types=1);

/**
 * Entry router สำหรับรันหน้า PHP บน Vercel Serverless Functions (vercel-php)
 * โดยยังคงรันบน XAMPP localhost ได้เหมือนเดิมโดยไม่ต้องแก้ลิงก์
 */
$allowedPages = [
    'index' => 'index.php',
    'vehicles' => 'vehicles.php',
    'fuel_estimate' => 'fuel_estimate.php',
    'persons' => 'persons.php',
    'transactions' => 'transactions.php',
    'audit' => 'audit.php',
    'mtd' => 'mtd.php',
    'unified' => 'unified.php',
    'import' => 'import.php',
    'duplicates' => 'duplicates.php',
];

$page = (string)($_GET['page'] ?? 'index');
if (!isset($allowedPages[$page])) {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    echo '404 Not Found';
    exit;
}

require dirname(__DIR__) . '/pages/' . $allowedPages[$page];
