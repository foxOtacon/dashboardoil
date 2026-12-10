<?php
declare(strict_types=1);

/**
 * โหลดค่าตัวแปรจากไฟล์ .env (ถ้ามี)
 */
if (!function_exists('loadEnv')) {
    function loadEnv(string $path): void
    {
        if (!is_file($path) || !is_readable($path)) {
            return;
        }

        $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        if ($lines === false) {
            return;
        }

        foreach ($lines as $line) {
            $line = trim($line);
            if ($line === '' || $line[0] === '#') {
                continue;
            }

            $pos = strpos($line, '=');
            if ($pos === false) {
                continue;
            }

            $key = trim(substr($line, 0, $pos));
            $value = trim(substr($line, $pos + 1));

            $len = strlen($value);
            if (
                $len >= 2 &&
                (
                    ($value[0] === '"' && $value[$len - 1] === '"') ||
                    ($value[0] === "'" && $value[$len - 1] === "'")
                )
            ) {
                $value = substr($value, 1, -1);
            }

            if ($key !== '' && getenv($key) === false) {
                putenv("{$key}={$value}");
                $_ENV[$key] = $value;
            }
        }
    }
}

loadEnv(__DIR__ . '/.env');

return [
    'api_url' => rtrim((string)(getenv('API_URL') ?: 'https://appsscript-api.bugsolutions.co.th'), '/'),
    'api_key' => (string)(getenv('API_KEY') ?: 'sb_publishable_6_SV9CIlanRCWNb8tCv2GA_VE9gfRG4'),
    'use_post_override' => filter_var(getenv('API_USE_POST_OVERRIDE') ?: 'false', FILTER_VALIDATE_BOOLEAN),
    'distance_override_table' => trim((string)(getenv('DISTANCE_OVERRIDE_TABLE') ?: '')),
    'vehicle_meta_table' => trim((string)(getenv('VEHICLE_META_TABLE') ?: '')),
    'timeout' => 30,
];
