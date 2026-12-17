<?php
header('Content-Type: application/json; charset=utf-8');
const LOBBIES_DIR = __DIR__ . '/../lobbies/';
const MAPS_DIR    = __DIR__ . '/../maps/';

function json_response($data, $code = 200) { http_response_code($code); echo json_encode($data, JSON_UNESCAPED_UNICODE); exit; }
function json_error($msg, $code = 400) { json_response(['error' => $msg], $code); }
function now_ms() { return (int)(microtime(true) * 1000); }
function lobby_path($id) { return LOBBIES_DIR . basename($id) . '.json'; }

function load_map($mapId) {
    $path = MAPS_DIR . basename($mapId) . '.json';
    if (!file_exists($path)) return null;
    $raw = file_get_contents($path);
    $raw = preg_replace('/^\xEF\xBB\xBF/', '', $raw);
    return json_decode($raw, true);
}

function with_lobby_lock($id, $callback) {
    $path = lobby_path($id);
    if (!file_exists($path)) json_error('Lobby not found', 404);
    $fp = fopen($path, 'c+');
    if (!$fp) json_error('Cannot open lobby', 500);
    if (!flock($fp, LOCK_EX)) { fclose($fp); json_error('Lock failed', 500); }
    $content = file_get_contents($path);
    $content = preg_replace('/^\xEF\xBB\xBF/', '', $content);
    $content = trim($content);
    $lobby = json_decode($content, true);
    if (!$lobby) { 
        flock($fp, LOCK_UN); fclose($fp); 
        json_error('Corrupt lobby', 500); 
    }
    $result = $callback($lobby);
    file_put_contents($path, json_encode($lobby, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
    flock($fp, LOCK_UN); fclose($fp);
    return $result;
}

function draw_location(&$lobby) {
    $map = load_map($lobby['mapId']);
    if (!$map || empty($map['customCoordinates'])) return null;
    $locations = $map['customCoordinates']; $indices = array_keys($locations);
    if (!empty($lobby['noRepeat'])) {
        $used = $lobby['usedLocationIndices'] ?? [];
        $available = array_values(array_diff($indices, $used));
        if (empty($available)) return null;
        $pick = $available[array_rand($available)];
    } else { $pick = $indices[array_rand($indices)]; }
    $lobby['usedLocationIndices'][] = $pick;
    $lobby['totalMapLocations'] = count($locations); // Для счетчика
    return $locations[$pick];
}

function haversine_km($lat1, $lng1, $lat2, $lng2) {
    $R = 6371.0; $dLat = deg2rad($lat2 - $lat1); $dLng = deg2rad($lng2 - $lng1);
    $a = sin($dLat/2)**2 + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLng/2)**2;
    return $R * 2 * atan2(sqrt($a), sqrt(1 - $a));
}
function score_for_distance($km) { return max(0, (int)round(5000 * exp(-$km / 2500))); }

function start_round(&$lobby) {
    $location = draw_location($lobby);
    if ($location === null) { $lobby['status'] = 'finished'; $lobby['finishedAt'] = now_ms(); return false; }
    $lobby['status'] = 'playing'; $lobby['currentRound']++;
    $lobby['roundData'] = [
        'location' => ['lat' => $location['lat'], 'lng' => $location['lng'], 'heading' => $location['heading'] ?? 0, 'pitch' => $location['pitch'] ?? 0, 'zoom' => $location['zoom'] ?? 0],
        'answers' => []
    ];
    $lobby['roundStartedAt'] = now_ms();
    $lobby['thief'] = null;
    $lobby['thief_spawned_this_round'] = false;
    $lobby['thief_should_spawn'] = (mt_rand(1, 100) <= 5); // 5% шанс
    $lobby['stolenTime'] = false;
    return true;
}

function finalize_round(&$lobby) {
    if ($lobby['status'] !== 'playing') return;
    $actual = $lobby['roundData']['location'];
    foreach ($lobby['players'] as &$p) {
        $n = $p['name'];
        if (isset($lobby['roundData']['answers'][$n])) {
            $a = &$lobby['roundData']['answers'][$n];
            if (!isset($a['distance'])) {
                $a['distance'] = round(haversine_km($a['lat'], $a['lng'], $actual['lat'], $actual['lng']), 2);
                $a['score'] = score_for_distance($a['distance']);
                $p['totalScore'] = ($p['totalScore'] ?? 0) + $a['score'];
            }
            unset($a);
        }
    }
    unset($p); $lobby['status'] = 'reveal'; $lobby['revealStartedAt'] = now_ms();
}

function advance_after_reveal(&$lobby) {
    if ($lobby['status'] !== 'reveal') return;
    if ($lobby['currentRound'] >= $lobby['totalRounds']) { $lobby['status'] = 'finished'; $lobby['finishedAt'] = now_ms(); }
    else { start_round($lobby); }
}

function maybe_auto_transition(&$lobby) {
    $now = now_ms();
    if ($lobby['status'] === 'playing') {
        $elapsed = $now - ($lobby['roundStartedAt'] ?? $now);
        $limit = (int)($lobby['timeLimit'] * 1000) + (int)($lobby['graceMs'] ?? 1000);
        
        // ЛОГИКА ЖУЛИКА
        $timeLeftMs = $limit - $elapsed;
        if ($timeLeftMs > 45000 && empty($lobby['thief']) && empty($lobby['thief_spawned_this_round']) && !empty($lobby['thief_should_spawn'])) {
            $lobby['thief'] = [
                'status' => 'appearing',
                'votes' => [],
                'startTime' => $now
            ];
            $lobby['thief_spawned_this_round'] = true; // Больше не спавним в этом раунде
        }
        
        if (!empty($lobby['thief']) && $lobby['thief']['status'] === 'appearing') {
            if ($now - $lobby['thief']['startTime'] > 4000) { // 3.5 секунды на реакцию
                $lobby['thief']['status'] = 'stolen';
                $lobby['thief']['endTime'] = $now;
                $lobby['roundStartedAt'] -= 15000; // Крадет 15 секунд
                $lobby['stolenTime'] = true;
            }
        }
        
        if (!empty($lobby['thief']) && in_array($lobby['thief']['status'], ['escaped', 'stolen'])) {
            if ($now - $lobby['thief']['endTime'] > 3000) {
                $lobby['thief'] = null;
                $lobby['stolenTime'] = false;
            }
        }

        if ($elapsed >= $limit) finalize_round($lobby);
    }
    if ($lobby['status'] === 'reveal') {
        $elapsed = $now - ($lobby['revealStartedAt'] ?? $now);
        if ($elapsed >= 15000) advance_after_reveal($lobby);
    }
}

function maybe_auto_transition_trivia(&$lobby) {
    if ($lobby['status'] !== 'waiting' || empty($lobby['gameQuestions'])) return;
    $now = now_ms();
    if (isset($lobby['triviaStatus']) && $lobby['triviaStatus'] === 'reveal') {
        if ($now - $lobby['triviaRevealedAt'] >= 3000) {
            $lobby['currentTriviaIndex']++; $lobby['triviaAnswers'] = [];
            $lobby['triviaStatus'] = 'playing'; $lobby['triviaStartedAt'] = $now;
        }
        return;
    }
    $elapsed = $now - ($lobby['triviaStartedAt'] ?? $now);
    if ($elapsed >= 15000) { $lobby['triviaStatus'] = 'reveal'; $lobby['triviaRevealedAt'] = $now; }
}

function client_state(&$lobby) {
    $s = $lobby;
    // Считаем, сколько осталось уникальных локаций
    $map = load_map($lobby['mapId']);
    $totalLocations = count($map['customCoordinates'] ?? []);
    $usedCount = count($lobby['usedLocationIndices'] ?? []);
    $s['availableLocationsCount'] = $totalLocations - $usedCount;
    
    unset($s['usedLocationIndices']);
    
    if ($lobby['status'] === 'playing') {
        $s['roundData']['answers'] = array_map(function() { return ['submitted' => true]; }, $lobby['roundData']['answers']);
    }
    return $s;
}
?>