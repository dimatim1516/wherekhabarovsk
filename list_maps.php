<?php
require __DIR__ . '/helpers.php';
$maps = [];
foreach (glob(MAPS_DIR . '*.json') as $f) {
    $data = json_decode(file_get_contents($f), true);
    $maps[] = [
        'id' => basename($f, '.json'), 
        'name' => basename($f, '.json'), 
        'count' => count($data['customCoordinates'] ?? [])
    ];
}
json_response(['maps' => $maps]);
?>