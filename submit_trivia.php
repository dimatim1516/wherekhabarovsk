<?php
require __DIR__ . '/helpers.php';
$id = $_POST['lobby_id'] ?? '';
$nick = $_POST['player_name'] ?? '';
$answer = $_POST['answer'] ?? '';

$r = with_lobby_lock($id, function(&$lobby) use ($nick, $answer) {
    if ($lobby['status'] !== 'waiting') return ['error' => 'Игра уже идет'];
    if (isset($lobby['triviaStatus']) && $lobby['triviaStatus'] === 'reveal') return ['ok' => true];
    
    if (!isset($lobby['triviaAnswers'][$nick])) {
        $lobby['triviaAnswers'][$nick] = $answer;
    }

    // Если ответили все, переводим в режим показа ответа
    if (count($lobby['triviaAnswers']) >= count($lobby['players'])) {
        $lobby['triviaStatus'] = 'reveal';
        $lobby['triviaRevealedAt'] = now_ms();
    }
    
    return ['ok' => true];
});
json_response($r);
?>