<?php
declare(strict_types=1);

/**
 * จัดการข้อมูลระยะทางที่ผู้ใช้แก้ไขกรอกเอง (Manual Distance Overrides)
 *
 * รองรับ 3 โหมดการจัดเก็บอัตโนมัติ:
 * 1. database  - หากกำหนด DISTANCE_OVERRIDE_TABLE ใน .env (เช่น ser_fleet_distance_overrides)
 *                จะอ่าน/เขียนผ่าน appsscript-api (เหมาะสำหรับใช้งานร่วมกันหลายคนและบน Vercel)
 * 2. file      - บันทึกเป็นไฟล์ JSON ที่ data/distance_overrides.json (ทำงานทันทีบน XAMPP / VPS)
 * 3. ephemeral - fallback ไปที่ /tmp หากระบบไฟล์หลักเป็น read-only (เช่น Vercel ที่ยังไม่ได้สร้างตาราง DB)
 */
final class DistanceOverrideStore
{
    private static ?string $storageMode = null;
    private static ?string $configuredTable = null;

    /**
     * คีย์มาตรฐานของทะเบียนรถ (ให้ตรงกับ normalizePlate ใน api/fuel.php)
     */
    public static function normalizePlateKey(string $plate): string
    {
        $p = mb_strtolower(trim($plate), 'UTF-8');
        $p = preg_replace('/[\s\-]+/u', '', $p) ?? $p;
        return $p;
    }

    /**
     * ตรวจสอบรูปแบบ period_key:
     * - YYYY-MM (รายเดือน เช่น 2026-11)
     * - range:YYYY-MM-DD..YYYY-MM-DD (ช่วงวันกำหนดเองที่ไม่เต็มเดือน)
     */
    public static function isValidPeriodKey(string $periodKey): bool
    {
        if (preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $periodKey) === 1) {
            return true;
        }
        if (preg_match('/^range:\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}$/', $periodKey) === 1) {
            return true;
        }
        return false;
    }

    public static function makeCompositeKey(string $plateKey, string $periodKey): string
    {
        return $plateKey . '|' . $periodKey;
    }

    public static function getConfiguredTable(): string
    {
        if (self::$configuredTable !== null) {
            return self::$configuredTable;
        }
        $config = require dirname(__DIR__) . '/config.php';
        $table = trim((string)($config['distance_override_table'] ?? getenv('DISTANCE_OVERRIDE_TABLE') ?: ''));
        if ($table !== '' && $table[0] !== '_') {
            return self::$configuredTable = $table;
        }
        return self::$configuredTable = '';
    }

    private static function getProjectFilePath(): string
    {
        return dirname(__DIR__) . DIRECTORY_SEPARATOR . 'data' . DIRECTORY_SEPARATOR . 'distance_overrides.json';
    }

    private static function getTempFilePath(): string
    {
        $dir = rtrim(sys_get_temp_dir(), DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . 'dashboardoil_cache';
        if (!is_dir($dir)) {
            @mkdir($dir, 0775, true);
        }
        return $dir . DIRECTORY_SEPARATOR . 'distance_overrides.json';
    }

    /**
     * หา path ไฟล์ที่เขียนได้ พร้อมระบุโหมด storage ('file' หรือ 'ephemeral')
     *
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
     * โหลดรายการระยะทางที่แก้ไขทั้งหมด
     *
     * @param DatabaseClient|null $db
     * @return array<string, array{plate_key: string, plate: string, period_key: string, distance_km: float, updated_at: string}>
     */
    public static function loadAll(?DatabaseClient $db = null): array
    {
        $table = self::getConfiguredTable();
        if ($table !== '') {
            try {
                $client = $db ?? DatabaseClient::fromConfig(dirname(__DIR__) . '/config.php');
                $rows = $client->selectAll($table, [
                    'select' => 'plate_key,plate,period_key,distance_km,updated_at',
                ], 1000, 10);
                $map = [];
                foreach ($rows as $row) {
                    $pk = self::normalizePlateKey((string)($row['plate_key'] ?? ''));
                    $period = trim((string)($row['period_key'] ?? ''));
                    $km = round((float)($row['distance_km'] ?? 0), 2);
                    if ($pk === '' || !self::isValidPeriodKey($period) || $km <= 0.0) {
                        continue;
                    }
                    $map[self::makeCompositeKey($pk, $period)] = [
                        'plate_key' => $pk,
                        'plate' => trim((string)($row['plate'] ?? $pk)),
                        'period_key' => $period,
                        'distance_km' => $km,
                        'updated_at' => trim((string)($row['updated_at'] ?? '')),
                    ];
                }
                self::$storageMode = 'database';
                return $map;
            } catch (Throwable $e) {
                // หากตารางยังไม่ถูกสร้างหรือเชื่อมต่อไม่ได้ ให้ fallback มาที่ไฟล์แทนไม่ให้หน้าเว็บพัง
            }
        }

        return self::loadFromFile();
    }

    /**
     * @return array<string, array{plate_key: string, plate: string, period_key: string, distance_km: float, updated_at: string}>
     */
    private static function loadFromFile(): array
    {
        $target = self::resolveFileTarget();
        self::$storageMode = $target['mode'];
        $path = $target['path'];

        // กรณีอยู่ในโหมด ephemeral แต่มีไฟล์ติดมากับโปรเจกต์แบบ read-only ให้ลองอ่านมาด้วย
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
            $items = isset($decoded['overrides']) && is_array($decoded['overrides'])
                ? $decoded['overrides']
                : $decoded;

            foreach ($items as $item) {
                if (!is_array($item)) {
                    continue;
                }
                $pk = self::normalizePlateKey((string)($item['plate_key'] ?? ''));
                $period = trim((string)($item['period_key'] ?? ''));
                $km = round((float)($item['distance_km'] ?? 0), 2);
                if ($pk === '' || !self::isValidPeriodKey($period) || $km <= 0.0) {
                    continue;
                }
                $map[self::makeCompositeKey($pk, $period)] = [
                    'plate_key' => $pk,
                    'plate' => trim((string)($item['plate'] ?? $pk)),
                    'period_key' => $period,
                    'distance_km' => $km,
                    'updated_at' => trim((string)($item['updated_at'] ?? '')),
                ];
            }
        }

        return $map;
    }

    /**
     * บันทึกหรือลบรายการแก้ไขระยะทางแบบ batch
     *
     * @param array<int, array{plate_key: string, plate?: string, period_key: string, distance_km: float|null}> $changes
     * @param DatabaseClient|null $db
     * @return array{storage: string, saved: array<int, array<string, mixed>>, deleted: array<int, array{plate_key: string, period_key: string}>}
     */
    public static function applyChanges(array $changes, ?DatabaseClient $db = null): array
    {
        $now = date('Y-m-d H:i:s');
        $saved = [];
        $deleted = [];

        $normalized = [];
        foreach ($changes as $ch) {
            $pk = self::normalizePlateKey((string)($ch['plate_key'] ?? ''));
            $period = trim((string)($ch['period_key'] ?? ''));
            $plate = trim((string)($ch['plate'] ?? $pk));
            if ($pk === '') {
                throw new InvalidArgumentException('ไม่พบข้อมูลทะเบียนรถ (plate_key)');
            }
            if (!self::isValidPeriodKey($period)) {
                throw new InvalidArgumentException("รูปแบบช่วงเวลาไม่ถูกต้อง ({$period})");
            }

            $rawKm = $ch['distance_km'] ?? null;
            if ($rawKm === null || $rawKm === '') {
                $normalized[self::makeCompositeKey($pk, $period)] = [
                    'op' => 'delete',
                    'plate_key' => $pk,
                    'plate' => $plate !== '' ? $plate : $pk,
                    'period_key' => $period,
                    'distance_km' => null,
                ];
                continue;
            }

            if (!is_numeric($rawKm)) {
                throw new InvalidArgumentException('ระยะทางต้องเป็นตัวเลขเท่านั้น');
            }
            $km = round((float)$rawKm, 2);
            if ($km <= 0.0) {
                throw new InvalidArgumentException('ระยะทางต้องมากกว่า 0 กม. (หากต้องการคืนค่าอัตโนมัติให้กดปุ่มคืนค่าเดิม)');
            }
            if ($km > 500000.0) {
                throw new InvalidArgumentException('ระยะทางสูงผิดปกติ (ต้องไม่เกิน 500,000 กม.)');
            }

            $normalized[self::makeCompositeKey($pk, $period)] = [
                'op' => 'set',
                'plate_key' => $pk,
                'plate' => $plate !== '' ? $plate : $pk,
                'period_key' => $period,
                'distance_km' => $km,
            ];
        }

        if ($normalized === []) {
            return [
                'storage' => self::getStorageMode(),
                'saved' => [],
                'deleted' => [],
            ];
        }

        $table = self::getConfiguredTable();
        if ($table !== '') {
            try {
                $client = $db ?? DatabaseClient::fromConfig(dirname(__DIR__) . '/config.php');
                $toUpsert = [];
                foreach ($normalized as $item) {
                    if ($item['op'] === 'delete') {
                        $client->delete($table, [
                            'plate_key' => 'eq.' . $item['plate_key'],
                            'period_key' => 'eq.' . $item['period_key'],
                        ], false);
                        $deleted[] = [
                            'plate_key' => $item['plate_key'],
                            'period_key' => $item['period_key'],
                        ];
                    } else {
                        $row = [
                            'plate_key' => $item['plate_key'],
                            'plate' => $item['plate'],
                            'period_key' => $item['period_key'],
                            'distance_km' => $item['distance_km'],
                            'updated_at' => $now,
                        ];
                        $toUpsert[] = $row;
                        $saved[] = $row;
                    }
                }
                if ($toUpsert !== []) {
                    try {
                        $client->upsert($table, $toUpsert, false, false);
                    } catch (RuntimeException $e) {
                        if ($e->getCode() === 403) {
                            $client->upsert($table, $toUpsert, false, false, true);
                        } else {
                            throw $e;
                        }
                    }
                }
                self::$storageMode = 'database';
                return [
                    'storage' => 'database',
                    'saved' => $saved,
                    'deleted' => $deleted,
                ];
            } catch (Throwable $e) {
                // fallback ไปที่ไฟล์หาก DB มีปัญหา
                $saved = [];
                $deleted = [];
            }
        }

        $map = self::loadFromFile();
        foreach ($normalized as $cKey => $item) {
            if ($item['op'] === 'delete') {
                unset($map[$cKey]);
                $deleted[] = [
                    'plate_key' => $item['plate_key'],
                    'period_key' => $item['period_key'],
                ];
            } else {
                $entry = [
                    'plate_key' => $item['plate_key'],
                    'plate' => $item['plate'],
                    'period_key' => $item['period_key'],
                    'distance_km' => $item['distance_km'],
                    'updated_at' => $now,
                ];
                $map[$cKey] = $entry;
                $saved[] = $entry;
            }
        }

        $target = self::resolveFileTarget();
        self::$storageMode = $target['mode'];
        $path = $target['path'];

        $payload = json_encode([
            'version' => 1,
            'updated_at' => $now,
            'overrides' => $map,
        ], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);

        if ($payload === false) {
            throw new RuntimeException('ไม่สามารถแปลงข้อมูลระยะทางเป็น JSON ได้');
        }

        $tmp = $path . '.' . getmypid() . '.' . mt_rand(1000, 9999) . '.tmp';
        if (@file_put_contents($tmp, $payload, LOCK_EX) === false) {
            throw new RuntimeException('ไม่สามารถบันทึกไฟล์ข้อมูลระยะทางได้ กรุณาตรวจสอบสิทธิ์โฟลเดอร์ data/');
        }
        if (!@rename($tmp, $path)) {
            @unlink($path);
            if (!@rename($tmp, $path)) {
                @unlink($tmp);
                throw new RuntimeException('ไม่สามารถแทนที่ไฟล์ข้อมูลระยะทางได้');
            }
        }

        return [
            'storage' => $target['mode'],
            'saved' => $saved,
            'deleted' => $deleted,
        ];
    }
}
