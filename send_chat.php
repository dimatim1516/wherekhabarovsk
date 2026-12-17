<?php
require __DIR__ . '/helpers.php';
$id = $_POST['lobby_id'] ?? '';
$nick = $_POST['player_name'] ?? '';
$text = $_POST['text'] ?? '';

if (!$id || !$nick || $text === '') json_error('Недостаточно данных');

$r = with_lobby_lock($id, function(&$lobby) use ($nick, $text) {
    if (!isset($lobby['chat'])) $lobby['chat'] = [];
    
    // Ограничиваем длину обычным substr (без mbstring)
    $safeText = strlen($text) > 100 ? substr($text, 0, 100) . '...' : $text;
    
    $lobby['chat'][] = [
        'name' => $nick,
        'text' => $safeText,
        'time' => now_ms()
    ];
    
    if (count($lobby['chat']) > 5) {
        array_shift($lobby['chat']);
    }
    return ['ok' => true];
});
json_response($r);
?>