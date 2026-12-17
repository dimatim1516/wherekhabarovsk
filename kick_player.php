<?php
require __DIR__ . '/helpers.php';
$id = $_POST['lobby_id'] ?? '';
$host_name = $_POST['host_name'] ?? '';
$target_name = $_POST['target_name'] ?? '';

$r = with_lobby_lock($id, function(&$lobby) use ($host_name, $target_name) {
    if ($lobby['host'] !== $host_name) return ['error' => 'Только хост может выгонять'];
    if ($host_name === $target_name) return ['error' => 'Себя выгнать нельзя'];

    $new_players = [];
    foreach ($lobby['players'] as $p) {
        if ($p['name'] !== $target_name) {
            $new_players[] = $p;
        }
    }
    $lobby['players'] = $new_players;
    
    // Удаляем ответы викторины
    if (isset($lobby['triviaAnswers'][$target_name])) {
        unset($lobby['triviaAnswers'][$target_name]);
    }

    // Если после кика все ответили, переключаем вопрос
    if ($lobby['status'] === 'waiting' && $lobby['triviaStatus'] === 'playing') {
        if (count($lobby['triviaAnswers']) >= count($lobby['players']) && count($lobby['players']) > 0) {
            $lobby['triviaStatus'] = 'reveal';
            $lobby['triviaRevealedAt'] = now_ms();
        }
    }

    return ['ok' => true];
});
json_response($r);
?>