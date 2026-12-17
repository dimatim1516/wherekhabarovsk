<?php
require __DIR__ . '/helpers.php';
$id = $_POST['lobby_id'] ?? ''; $nick = $_POST['player_name'] ?? ''; if (!$id || !$nick) json_error('Missing params');

$r = with_lobby_lock($id, function(&$lobby) use ($nick) {
    if ($lobby['host'] !== $nick) return ['error' => 'Только хост'];
    if ($lobby['status'] !== 'waiting') return ['error' => 'Игра уже началась'];
    
    if (isset($_POST['mapId']) && load_map($_POST['mapId'])) {
        // Если карта действительно изменилась, сбрасываем историю и раунды
        if ($lobby['mapId'] !== $_POST['mapId']) {
            $lobby['mapId'] = $_POST['mapId'];
            $lobby['usedLocationIndices'] = []; // СБРОС ИСТОРИИ
            $lobby['totalRounds'] = 5;          // СБРОС РАУНДОВ НА 5
        }
    }
    
    if (isset($_POST['totalRounds'])) { $v = (int)$_POST['totalRounds']; if ($v >= 1) $lobby['totalRounds'] = $v; }
    if (isset($_POST['timeLimit'])) { $v = (int)$_POST['timeLimit']; if (in_array($v, [30, 60, 120], true)) $lobby['timeLimit'] = $v; }
    if (isset($_POST['noRepeat'])) $lobby['noRepeat'] = $_POST['noRepeat'] === '1';
    
    return ['ok' => true];
});
json_response($r);
?>