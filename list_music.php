<?php
require __DIR__ . '/helpers.php';
$music = [];
// Если файлы в папке assets/music/:
$dir = __DIR__ . '/../'; 
// Если файлы в корне сайта, используй: $dir = __DIR__ . '/../'; 

if (is_dir($dir)) {
    // Ищем только mp3 файлы
    foreach (glob($dir . "*.mp3") as $file) {
    $name = basename($file);

    if ($name === 'over.mp3') continue;

    $music[] = $name;
}
}
json_response(['tracks' => $music]);
?>