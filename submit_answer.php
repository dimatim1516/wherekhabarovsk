<?php
require __DIR__ . '/helpers.php';
$id = $_POST['lobby_id'] ?? ''; $nick = $_POST['player_name'] ?? ''; $lat = (float)($_POST['lat'] ?? 0); $lng = (float)($_POST['lng'] ?? 0);

$r = with_lobby_lock($id, function(&$lobby) use ($nick, $lat, $lng) {
    if ($lobby['status'] !== 'playing') return ['error' => 'Раунд не активен'];
    
    $elapsed = now_ms() - $lobby['roundStartedAt']; 
    $limit = (int)($lobby['timeLimit'] * 1000) + (int)($lobby['graceMs'] ?? 1000);
    if ($elapsed > $limit) return ['error' => 'Время вышло'];
    
    $isPlayer = false;
    foreach ($lobby['players'] as $p) { if ($p['name'] === $nick) { $isPlayer = true; break; } }
    if (!$isPlayer) return ['error' => 'Ты не в этом лобби'];
    
    if (isset($lobby['roundData']['answers'][$nick])) return ['ok' => true];
    
    $lobby['roundData']['answers'][$nick] = ['lat' => $lat, 'lng' => $lng, 'submittedAt' => now_ms()];

    // Если жулик вылез, при ответе он мгновенно исчезает
    if (!empty($lobby['thief']) && $lobby['thief']['status'] === 'appearing') {
        $lobby['thief']['status'] = 'escaped';
        $lobby['thief']['endTime'] = now_ms();
    }

    $totalMs = $lobby['timeLimit'] * 1000;
    $remaining = $totalMs - $elapsed;
    
    if ($remaining > 20000) {
        $lobby['roundStartedAt'] = now_ms() - ($totalMs - 20000);
    }

    if (count($lobby['roundData']['answers']) >= count($lobby['players'])) {
        finalize_round($lobby);
    }
    return ['ok' => true];
});
json_response($r);
?>