<?php
require __DIR__ . '/helpers.php';
$id = trim($_POST['lobby_id'] ?? ''); $nick = trim($_POST['player_name'] ?? '');
if (!$id || !$nick || !preg_match('/^[a-zA-Zа-яА-ЯёЁ0-9_-]{1,20}$/u', $nick)) json_error('Некорректные данные');

$colors = ['#e74c3c', '#3498db', '#2ecc71', '#f1c40f', '#9b59b6', '#1abc9c', '#e67e22', '#34495e', '#e84393', '#00cec9'];

$r = with_lobby_lock($id, function(&$lobby) use ($nick, $colors) {
    if ($lobby['status'] === 'finished') return ['error' => 'Игра уже завершена'];
    $found = false;
    foreach ($lobby['players'] as &$p) { 
        if ($p['name'] === $nick) { $p['lastSeen'] = now_ms(); $found = true; break; } 
    }
    unset($p);
    if (!$found) {
        $lobby['players'][] = [
            'name' => $nick, 
            'totalScore' => 0, 
            'joinedAt' => now_ms(),
            'color' => $colors[array_rand($colors)]
        ];
    }
    return ['ok' => true, 'isHost' => $lobby['host'] === $nick];
});
json_response($r);
?>