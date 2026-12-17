<?php
require __DIR__ . '/helpers.php';
$id = $_POST['lobby_id'] ?? '';
$nick = $_POST['player_name'] ?? '';

$r = with_lobby_lock($id, function(&$lobby) use ($nick) {
    if ($lobby['host'] !== $nick) return ['error' => 'Только хост может перезапустить'];
    
    $lobby['status'] = 'waiting';
    $lobby['currentRound'] = 0;
    // usedLocationIndices НЕ СБРАСЫВАЕМ, чтобы локации не повторялись
    foreach ($lobby['players'] as &$p) $p['totalScore'] = 0; unset($p);
    
    $lobby['currentTriviaIndex'] = 0;
    $lobby['triviaStatus'] = 'playing';
    $lobby['triviaStartedAt'] = now_ms();
    $lobby['triviaAnswers'] = [];
    shuffle($lobby['gameQuestions']);
    
    return ['ok' => true];
});
json_response($r);
?>