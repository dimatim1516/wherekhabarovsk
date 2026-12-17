<?php
require __DIR__ . '/helpers.php';
$id = $_GET['lobby_id'] ?? ''; if (!$id) json_error('Missing lobby_id');
$r = with_lobby_lock($id, function(&$lobby) { 
    maybe_auto_transition($lobby); 
    maybe_auto_transition_trivia($lobby); // <-- ДОБАВЛЕНО
    return client_state($lobby); 
});
$r['serverNowMs'] = now_ms();
json_response($r);
?>