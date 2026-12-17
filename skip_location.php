<?php
require __DIR__ . '/helpers.php';
$id = $_POST['lobby_id'] ?? '';
$nick = $_POST['player_name'] ?? '';

$r = with_lobby_lock($id, function(&$lobby) use ($nick) {
    if ($lobby['status'] !== 'playing') return ['error' => 'Игра не идет'];
    
    $isPlayer = false;
    foreach ($lobby['players'] as $p) { if ($p['name'] === $nick) { $isPlayer = true; break; } }
    if (!$isPlayer) return ['error' => 'Ты не в лобби'];

    // Берем новую локацию
    $location = draw_location($lobby);
    if ($location === null) return ['error' => 'Локации закончились'];

    // Обновляем данные раунда
    $lobby['roundData']['location'] = [
        'lat' => $location['lat'],
        'lng' => $location['lng'],
        'heading' => $location['heading'] ?? 0,
        'pitch' => $location['pitch'] ?? 0,
        'zoom' => $location['zoom'] ?? 0,
    ];
    $lobby['roundData']['answers'] = []; // Очищаем ответы, так как локация новая
    $lobby['roundStartedAt'] = now_ms(); // Сбрасываем таймер (даем время на новую точку)
    
    return ['ok' => true];
});
json_response($r);
?>