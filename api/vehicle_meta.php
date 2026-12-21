<?php
declare(strict_types=1);

date_default_timezone_set('Asia/Bangkok');

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');

require_once dirname(__DIR__) . '/DatabaseClient.php';
require_once dirname(__DIR__) . '/includes/cache.php';
require_once dirname(__DIR__) . '/includes/vehicle_meta_overrides.php';

try {
    $method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));

    if ($method === 'GET') {
        $items = VehicleMetaStore::loadAll();
        echo json_encode([
            'ok' => true,
            'storage' => VehicleMetaStore::getStorageMode(),
            'items' => $items,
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
    $plateKey = (string)($input['plate_key'] ?? '');
    $plate = (string)($input['plate'] ?? '');

    if ($action === 'delete' || $action === 'clear') {
        $result = VehicleMetaStore::saveVehicleAge($plateKey, $plate, null);
        FuelCache::invalidateAll();
        echo json_encode([
            'ok' => true,
            'storage' => $result['storage'],
            'plate_key' => $result['plate_key'],
            'plate' => $result['plate'],
            'vehicle_age' => $result['vehicle_age'],
            'vehicle_age_sort' => $result['vehicle_age_sort'],
            'std_km_per_liter' => $result['std_km_per_liter'],
        ], JSON_UNESCAPED_UNICODE);
    } elseif ($action === 'set') {
        $rawAge = isset($input['vehicle_age']) ? (string)$input['vehicle_age'] : '';
        $result = VehicleMetaStore::saveVehicleAge($plateKey, $plate, $rawAge);
        FuelCache::invalidateAll();
        echo json_encode([
            'ok' => true,
            'storage' => $result['storage'],
            'plate_key' => $result['plate_key'],
            'plate' => $result['plate'],
            'vehicle_age' => $result['vehicle_age'],
            'vehicle_age_sort' => $result['vehicle_age_sort'],
            'std_km_per_liter' => $result['std_km_per_liter'],
        ], JSON_UNESCAPED_UNICODE);
    } elseif ($action === 'set_std_kml' || $action === 'clear_std_kml') {
        $rawStdKml = $action === 'clear_std_kml' ? null : ($input['std_km_per_liter'] ?? null);
        $result = VehicleMetaStore::saveStdKml($plateKey, $plate, $rawStdKml);
        FuelCache::invalidateAll();
        echo json_encode([
            'ok' => true,
            'storage' => $result['storage'],
            'plate_key' => $result['plate_key'],
            'plate' => $result['plate'],
            'vehicle_age' => $result['vehicle_age'],
            'std_km_per_liter' => $result['std_km_per_liter'],
        ], JSON_UNESCAPED_UNICODE);
    } elseif ($action === 'bulk_set_std_kml') {
        $entries = isset($input['entries']) && is_array($input['entries']) ? $input['entries'] : [];
        $result = VehicleMetaStore::bulkSaveStdKml($entries);
        FuelCache::invalidateAll();
        echo json_encode([
            'ok' => true,
            'storage' => $result['storage'],
            'updated' => $result['updated'],
            'items' => $result['items'],
        ], JSON_UNESCAPED_UNICODE);
    } else {
        throw new InvalidArgumentException("ไม่รู้จัก action: {$action}");
    }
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
