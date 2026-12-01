<?php
declare(strict_types=1);

/**
 * Lightweight file-based cache for PHP (compatible with XAMPP Windows & Vercel /tmp).
 * Uses atomic writes and a generation token for O(1) cache invalidation on data import.
 */
final class FuelCache
{
    private const DEFAULT_TTL = 180; // 3 minutes

    private static function getDir(): string
    {
        $dir = rtrim(sys_get_temp_dir(), DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . 'dashboardoil_cache';
        if (!is_dir($dir)) {
            @mkdir($dir, 0775, true);
        }
        return $dir;
    }

    private static function getVersionFile(): string
    {
        return self::getDir() . DIRECTORY_SEPARATOR . 'version.txt';
    }

    public static function getVersion(): string
    {
        $vf = self::getVersionFile();
        if (is_file($vf) && is_readable($vf)) {
            $v = trim((string)@file_get_contents($vf));
            if ($v !== '') {
                return $v;
            }
        }
        return '1';
    }

    /**
     * Invalidate all cached API responses immediately (called after CSV import).
     */
    public static function invalidateAll(): void
    {
        $vf = self::getVersionFile();
        $newVersion = (string)(int)(microtime(true) * 1000);
        $tmp = $vf . '.' . getmypid() . '.tmp';
        if (@file_put_contents($tmp, $newVersion, LOCK_EX) !== false) {
            @rename($tmp, $vf);
        }
    }

    private static function buildPath(string $key): string
    {
        $ver = self::getVersion();
        return self::getDir() . DIRECTORY_SEPARATOR . 'fuel_' . sha1($ver . '|' . $key) . '.json';
    }

    /**
     * @return array{body: string, etag: string, mtime: int}|null
     */
    public static function get(string $key, int $ttl = self::DEFAULT_TTL): ?array
    {
        $path = self::buildPath($key);
        if (!is_file($path) || !is_readable($path)) {
            return null;
        }

        $mtime = @filemtime($path);
        if ($mtime === false || (time() - $mtime) > $ttl) {
            @unlink($path);
            return null;
        }

        $body = @file_get_contents($path);
        if ($body === false || $body === '') {
            return null;
        }

        return [
            'body' => $body,
            'etag' => '"' . md5($body) . '"',
            'mtime' => $mtime,
        ];
    }

    public static function set(string $key, string $jsonBody): string
    {
        $path = self::buildPath($key);
        $tmp = $path . '.' . getmypid() . '.' . mt_rand(1000, 9999) . '.tmp';
        if (@file_put_contents($tmp, $jsonBody, LOCK_EX) !== false) {
            if (!@rename($tmp, $path)) {
                @unlink($path);
                @rename($tmp, $path);
            }
        }
        return '"' . md5($jsonBody) . '"';
    }
}
