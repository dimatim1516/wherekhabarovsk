<?php
header('Content-Type: text/html; charset=utf-8');
$lobbyId = $_GET['id'] ?? 'dimatttt-lobby1';
$path = __DIR__ . '/../lobbies/' . basename($lobbyId) . '.json';

echo "<h1>Диагностика лобби</h1>";
echo "<p>Путь к файлу: <b>$path</b></p>";

if (file_exists($path)) {
    echo "<p style='color:green'>Файл существует!</p>";
    $content = file_get_contents($path);
    
    // Очистка от BOM
    $content = preg_replace('/^\xEF\xBB\xBF/', '', $content);
    
    echo "<h3>Сырое содержимое файла:</h3>";
    echo "<pre style='background:#eee; padding:10px;'>" . htmlspecialchars($content) . "</pre>";
    
    $json = json_decode($content, true);
    if ($json === null) {
        echo "<h3 style='color:red'>ОШИБКА JSON: " . json_last_error_msg() . "</h3>";
    } else {
        echo "<h3 style='color:green'>JSON валиден!</h3>";
    }
} else {
    echo "<h3 style='color:red'>ФАЙЛ НЕ НАЙДЕН!</h3>";
}
?>