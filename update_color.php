<?php
require __DIR__ . '/helpers.php';
$id = $_POST['lobby_id'] ?? '';
$nick = $_POST['player_name'] ?? '';
$color = $_POST['color'] ?? '';

$r = with_lobby_lock($id, function(&$lobby) use ($nick, $color) {
    foreach ($lobby['players'] as &$p) {
        if ($p['name'] === $nick) {
            $p['color'] = $color;
            break;
        }
    }
    return ['ok' => true];
});
json_response($r);
?>