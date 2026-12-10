<?php
declare(strict_types=1);

date_default_timezone_set('Asia/Bangkok');

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');

require_once dirname(__DIR__) . '/DatabaseClient.php';
require_once dirname(__DIR__) . '/includes/cache.php';
require_once dirname(__DIR__) . '/includes/distance_overrides.php';

try {
    $method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));

    if ($method === 'GET') {
        $overrides = DistanceOverrideStore::loadAll();
        echo json_encode([
            'ok' => true,
            'storage' => DistanceOverrideStore::getStorageMode(),
            'overrides' => $overrides,
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    if ($method !== 'POST') {
        http_response_code(405);
        echo json_encode([
            'ok' => false,
            'error' => 'รองรับเฉพาะเมธอด GET และ POST เท่านั้น',
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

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

    $action = strtolower(trim((string)($input['action'] ?? 'set')));
    $changes = [];

    if ($action === 'batch') {
        $items = $input['items'] ?? null;
        if (!is_array($items) || $items === []) {
            throw new InvalidArgumentException('ไม่พบรายการระยะทางที่ต้องการบันทึก');
        }
        foreach ($items as $item) {
            if (!is_array($item)) {
                continue;
            }
            $changes[] = [
                'plate_key' => (string)($item['plate_key'] ?? ''),
                'plate' => (string)($item['plate'] ?? ''),
                'period_key' => (string)($item['period_key'] ?? ''),
                'distance_km' => array_key_exists('distance_km', $item) ? $item['distance_km'] : null,
            ];
        }
    } elseif ($action === 'delete' || $action === 'reset') {
        $changes[] = [
            'plate_key' => (string)($input['plate_key'] ?? ''),
            'plate' => (string)($input['plate'] ?? ''),
            'period_key' => (string)($input['period_key'] ?? ''),
            'distance_km' => null,
        ];
    } elseif ($action === 'set') {
        $changes[] = [
            'plate_key' => (string)($input['plate_key'] ?? ''),
            'plate' => (string)($input['plate'] ?? ''),
            'period_key' => (string)($input['period_key'] ?? ''),
            'distance_km' => array_key_exists('distance_km', $input) ? $input['distance_km'] : null,
        ];
    } else {
        throw new InvalidArgumentException("ไม่รู้จัก action: {$action}");
    }

    $result = DistanceOverrideStore::applyChanges($changes);
    FuelCache::invalidateAll();

    echo json_encode([
        'ok' => true,
        'storage' => $result['storage'],
        'saved' => $result['saved'],
        'deleted' => $result['deleted'],
    ], JSON_UNESCAPED_UNICODE);
} catch (InvalidArgumentException $e) {
    http_response_code(400);
    echo json_encode([
        'ok' => false,
        'error' => $e->getMessage(),
    ], JSON_UNESCAPED_UNICODE);
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode([
        'ok' => false,
        'error' => $e->getMessage(),
    ], JSON_UNESCAPED_UNICODE);
}
