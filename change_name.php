<?php
require __DIR__ . '/helpers.php';
$id = $_POST['lobby_id'] ?? '';
$old_name = $_POST['old_name'] ?? '';
$new_name = trim($_POST['new_name'] ?? '');

if (!$new_name || !preg_match('/^[a-zA-Zа-яА-ЯёЁ0-9_-]{1,20}$/u', $new_name)) json_error('Некорректный ник');

$r = with_lobby_lock($id, function(&$lobby) use ($old_name, $new_name) {
    // Проверяем, не занят ли ник
    foreach ($lobby['players'] as $p) {
        if ($p['name'] === $new_name) return ['error' => 'Этот ник уже занят'];
    }

    $found = false;
    foreach ($lobby['players'] as &$p) {
        if ($p['name'] === $old_name) {
            $p['name'] = $new_name;
            $found = true;
            break;
        }
    }
    unset($p);

    if (!$found) return ['error' => 'Игрок не найден'];

    // Переносим ответы викторины на новый ник
    if (isset($lobby['triviaAnswers'][$old_name])) {
        $lobby['triviaAnswers'][$new_name] = $lobby['triviaAnswers'][$old_name];
        unset($lobby['triviaAnswers'][$old_name]);
    }

    // Если это был хост, меняем хоста
    if ($lobby['host'] === $old_name) {
        $lobby['host'] = $new_name;
    }

    return ['ok' => true];
});
json_response($r);
?>