<?php
require __DIR__ . '/helpers.php';

$id = $_POST['lobby_id'] ?? '';
$nick = $_POST['player_name'] ?? '';

$r = with_lobby_lock($id, function(&$lobby) use ($nick) {
    if ($lobby['host'] !== $nick) return ['error' => 'Только хост'];
    if ($lobby['status'] !== 'reveal') return ['error' => 'Сейчас не фаза результатов'];
    advance_after_reveal($lobby);
    return ['ok' => true];
});
json_response($r);