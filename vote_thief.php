<?php
require __DIR__ . '/helpers.php';
$id = $_POST['lobby_id'] ?? '';
$nick = $_POST['player_name'] ?? '';

$r = with_lobby_lock($id, function(&$lobby) use ($nick) {
    if ($lobby['status'] !== 'playing' || empty($lobby['thief']) || $lobby['thief']['status'] !== 'appearing') {
        return ['ok' => true];
    }
    
    if (!in_array($nick, $lobby['thief']['votes'])) {
        $lobby['thief']['votes'][] = $nick;
    }
    
    // Если проголосовали все, жулик убегает
    if (count($lobby['thief']['votes']) >= count($lobby['players'])) {
        $lobby['thief']['status'] = 'escaped';
        $lobby['thief']['endTime'] = now_ms();
    }
    
    return ['ok' => true];
});
json_response($r);
?>