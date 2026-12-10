<?php
declare(strict_types=1);

/**
 * จัดการข้อมูลคุณสมบัติรายรถที่ผู้ใช้กรอกเอง (เช่น อายุรถ)
 *
 * รองรับ 3 โหมดการจัดเก็บอัตโนมัติ:
 * 1. database  - หากกำหนด VEHICLE_META_TABLE ใน .env (เช่น ser_fleet_vehicle_meta)
 * 2. file      - บันทึกเป็นไฟล์ JSON ที่ data/vehicle_meta.json (ทำงานทันทีบน XAMPP / VPS)
 * 3. ephemeral - fallback ไปที่ /tmp หากระบบไฟล์หลักเป็น read-only (เช่น Vercel ที่ยังไม่ได้สร้างตาราง DB)
 */
final class VehicleMetaStore
{
    private static ?string $storageMode = null;
    private static ?string $configuredTable = null;

    public static function normalizePlateKey(string $plate): string
    {
        $p = mb_strtolower(trim($plate), 'UTF-8');
        $p = preg_replace('/[\s\-]+/u', '', $p) ?? $p;
        return $p;
    }

    /**
     * ทำความสะอาดข้อความอายุรถ:
     * - หากกรอกเป็นตัวเลขเดี่ยวๆ 0 < n <= 50 (เช่น "5", "3.5") แปลงเป็น "5 ปี", "3.5 ปี"
     * - หากกรอกข้อความเอง (เช่น "3 ปี 6 เดือน", "ปี 2021") เก็บตามที่กรอก
     */
    public static function normalizeAgeText(?string $raw): string
    {
        $s = trim((string)($raw ?? ''));
        $s = preg_replace('/\s+/u', ' ', $s) ?? $s;
        if ($s === '' || $s === '-') {
            return '';
        }
        if (mb_strlen($s, 'UTF-8') > 40) {
            $s = mb_substr($s, 0, 40, 'UTF-8');
        }
        if (is_numeric($s)) {
            $num = (float)$s;
            if ($num > 0 && $num <= 50) {
                $r = round($num, 1);
                $numStr = abs($r - round($r)) < 0.05 ? (string)(int)round($r) : rtrim(rtrim(number_format($r, 1, '.', ''), '0'), '.');
                return $numStr . ' ปี';
            }
        }
        return $s;
    }

    /**
     * แปลงข้อความอายุรถเป็นตัวเลข (หน่วยปี) สำหรับใช้เรียงลำดับในตาราง
     */
    public static function parseAgeSortValue(string $ageText): ?float
    {
        $s = trim($ageText);
        if ($s === '' || $s === '-') {
            return null;
        }
        $curYear = (int)date('Y');
        $curThaiYear = $curYear + 543;

        // รูปแบบ "X ปี Y เดือน"
        if (preg_match('/(\d+(?:\.\d+)?)\s*ปี(?:\s*(\d+(?:\.\d+)?)\s*เดือน)?/u', $s, $m)) {
            $years = (float)$m[1];
            $months = isset($m[2]) && $m[2] !== '' ? (float)$m[2] : 0.0;
            return round($years + ($months / 12.0), 2);
        }
        // รูปแบบ "X เดือน" อย่างเดียว
        if (preg_match('/(\d+(?:\.\d+)?)\s*เดือน/u', $s, $m)) {
            return round(((float)$m[1]) / 12.0, 2);
        }
        // ตัวเลขในข้อความ (รองรับทั้งอายุเป็นปี และปี ค.ศ./พ.ศ. เช่น 2020, 2563)
        if (preg_match('/(\d+(?:\.\d+)?)/', $s, $m)) {
            $num = (float)$m[1];
            if ($num >= 2500 && $num <= $curThaiYear + 1) {
                return round(max(0.0, $curThaiYear - $num), 2);
            }
            if ($num >= 1980 && $num <= $curYear + 1) {
                return round(max(0.0, $curYear - $num), 2);
            }
            return round($num, 2);
        }
        return null;
    }

    public static function getConfiguredTable(): string
    {
        if (self::$configuredTable !== null) {
            return self::$configuredTable;
        }
        $config = require dirname(__DIR__) . '/config.php';
        $table = trim((string)($config['vehicle_meta_table'] ?? getenv('VEHICLE_META_TABLE') ?: ''));
        if ($table !== '' && $table[0] !== '_') {
            return self::$configuredTable = $table;
        }
        return self::$configuredTable = '';
    }

    private static function getProjectFilePath(): string
    {
        return dirname(__DIR__) . DIRECTORY_SEPARATOR . 'data' . DIRECTORY_SEPARATOR . 'vehicle_meta.json';
    }

    private static function getTempFilePath(): string
    {
        $dir = rtrim(sys_get_temp_dir(), DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . 'dashboardoil_cache';
        if (!is_dir($dir)) {
            @mkdir($dir, 0775, true);
        }
        return $dir . DIRECTORY_SEPARATOR . 'vehicle_meta.json';
    }

    /**
     * @return array{path: string, mode: string}
     */
    private static function resolveFileTarget(): array
    {
        $projectPath = self::getProjectFilePath();
        $projectDir = dirname($projectPath);

        if (!is_dir($projectDir)) {
            @mkdir($projectDir, 0775, true);
        }

        if (is_dir($projectDir) && is_writable($projectDir)) {
            if (!is_file($projectPath) || is_writable($projectPath)) {
                return ['path' => $projectPath, 'mode' => 'file'];
            }
        }

        return ['path' => self::getTempFilePath(), 'mode' => 'ephemeral'];
    }

    public static function getStorageMode(): string
    {
        if (self::$storageMode !== null) {
            return self::$storageMode;
        }
        if (self::getConfiguredTable() !== '') {
            return self::$storageMode = 'database';
        }
        $target = self::resolveFileTarget();
        return self::$storageMode = $target['mode'];
    }

    /**
     * @return array<string, array{plate_key: string, plate: string, vehicle_age: string, updated_at: string}>
     */
    public static function loadAll(?DatabaseClient $db = null): array
    {
        $table = self::getConfiguredTable();
        if ($table !== '') {
            try {
                $client = $db ?? DatabaseClient::fromConfig(dirname(__DIR__) . '/config.php');
                $rows = $client->selectAll($table, [
                    'select' => 'plate_key,plate,vehicle_age,updated_at',
                ], 1000, 10);
                $map = [];
                foreach ($rows as $row) {
                    $pk = self::normalizePlateKey((string)($row['plate_key'] ?? ''));
                    $age = self::normalizeAgeText((string)($row['vehicle_age'] ?? ''));
                    if ($pk === '' || $age === '') {
                        continue;
                    }
                    $map[$pk] = [
                        'plate_key' => $pk,
                        'plate' => trim((string)($row['plate'] ?? $pk)),
                        'vehicle_age' => $age,
                        'updated_at' => trim((string)($row['updated_at'] ?? '')),
                    ];
                }
                self::$storageMode = 'database';
                return $map;
            } catch (Throwable $e) {
                // fallback ไปที่ไฟล์
            }
        }

        return self::loadFromFile();
    }

    /**
     * @return array<string, array{plate_key: string, plate: string, vehicle_age: string, updated_at: string}>
     */
    private static function loadFromFile(): array
    {
        $target = self::resolveFileTarget();
        self::$storageMode = $target['mode'];
        $path = $target['path'];

        $readPaths = [$path];
        $projectPath = self::getProjectFilePath();
        if ($projectPath !== $path && is_file($projectPath) && is_readable($projectPath)) {
            array_unshift($readPaths, $projectPath);
        }

        $map = [];
        foreach ($readPaths as $rp) {
            if (!is_file($rp) || !is_readable($rp)) {
                continue;
            }
            $raw = @file_get_contents($rp);
            if ($raw === false || trim($raw) === '') {
                continue;
            }
            $decoded = json_decode($raw, true);
            if (!is_array($decoded)) {
                continue;
            }
            $items = isset($decoded['items']) && is_array($decoded['items'])
                ? $decoded['items']
                : $decoded;

            foreach ($items as $item) {
                if (!is_array($item)) {
                    continue;
                }
                $pk = self::normalizePlateKey((string)($item['plate_key'] ?? ''));
                $age = self::normalizeAgeText((string)($item['vehicle_age'] ?? ''));
                if ($pk === '' || $age === '') {
                    continue;
                }
                $map[$pk] = [
                    'plate_key' => $pk,
                    'plate' => trim((string)($item['plate'] ?? $pk)),
                    'vehicle_age' => $age,
                    'updated_at' => trim((string)($item['updated_at'] ?? '')),
                ];
            }
        }

        return $map;
    }

    /**
     * บันทึกหรือลบอายุรถสำหรับ 1 ทะเบียน
     *
     * @return array{storage: string, plate_key: string, plate: string, vehicle_age: string, vehicle_age_sort: ?float}
     */
    public static function saveVehicleAge(string $plateKey, string $plate, ?string $rawAge, ?DatabaseClient $db = null): array
    {
        $pk = self::normalizePlateKey($plateKey);
        if ($pk === '') {
            throw new InvalidArgumentException('ไม่พบข้อมูลทะเบียนรถ (plate_key)');
        }
        $plateClean = trim($plate) !== '' ? trim($plate) : $pk;
        $age = self::normalizeAgeText($rawAge);
        $now = date('Y-m-d H:i:s');

        $table = self::getConfiguredTable();
        if ($table !== '') {
            try {
                $client = $db ?? DatabaseClient::fromConfig(dirname(__DIR__) . '/config.php');
                if ($age === '') {
                    $client->delete($table, ['plate_key' => 'eq.' . $pk], false);
                } else {
                    $row = [
                        'plate_key' => $pk,
                        'plate' => $plateClean,
                        'vehicle_age' => $age,
                        'updated_at' => $now,
                    ];
                    try {
                        $client->upsert($table, [$row], false, false);
                    } catch (RuntimeException $e) {
                        if ($e->getCode() === 403) {
                            $client->upsert($table, [$row], false, false, true);
                        } else {
                            throw $e;
                        }
                    }
                }
                self::$storageMode = 'database';
                return [
                    'storage' => 'database',
                    'plate_key' => $pk,
                    'plate' => $plateClean,
                    'vehicle_age' => $age,
                    'vehicle_age_sort' => self::parseAgeSortValue($age),
                ];
            } catch (Throwable $e) {
                // fallback ไปที่ไฟล์
            }
        }

        $map = self::loadFromFile();
        if ($age === '') {
            unset($map[$pk]);
        } else {
            $map[$pk] = [
                'plate_key' => $pk,
                'plate' => $plateClean,
                'vehicle_age' => $age,
                'updated_at' => $now,
            ];
        }

        $target = self::resolveFileTarget();
        self::$storageMode = $target['mode'];
        $path = $target['path'];

        $payload = json_encode([
            'version' => 1,
            'updated_at' => $now,
            'items' => $map,
        ], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);

        if ($payload === false) {
            throw new RuntimeException('ไม่สามารถแปลงข้อมูลอายุรถเป็น JSON ได้');
        }

        $tmp = $path . '.' . getmypid() . '.' . mt_rand(1000, 9999) . '.tmp';
        if (@file_put_contents($tmp, $payload, LOCK_EX) === false) {
            throw new RuntimeException('ไม่สามารถบันทึกไฟล์ข้อมูลอายุรถได้ กรุณาตรวจสอบสิทธิ์โฟลเดอร์ data/');
        }
        if (!@rename($tmp, $path)) {
            @unlink($path);
            if (!@rename($tmp, $path)) {
                @unlink($tmp);
                throw new RuntimeException('ไม่สามารถแทนที่ไฟล์ข้อมูลอายุรถได้');
            }
        }

        return [
            'storage' => $target['mode'],
            'plate_key' => $pk,
            'plate' => $plateClean,
            'vehicle_age' => $age,
            'vehicle_age_sort' => self::parseAgeSortValue($age),
        ];
    }
}
