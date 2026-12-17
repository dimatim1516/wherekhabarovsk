<?php
require __DIR__ . '/helpers.php';
$nick = trim($_POST['player_name'] ?? '');
if (!$nick || !preg_match('/^[a-zA-Zа-яА-ЯёЁ0-9_-]{1,20}$/u', $nick)) {
    json_error('Некорректный ник');
}

// Транслитерация только для ID лобби
$translit = [
    'а'=>'a','б'=>'b','в'=>'v','г'=>'g','д'=>'d','е'=>'e','ё'=>'yo',
    'ж'=>'zh','з'=>'z','и'=>'i','й'=>'y','к'=>'k','л'=>'l','м'=>'m',
    'н'=>'n','о'=>'o','п'=>'p','р'=>'r','с'=>'s','т'=>'t','у'=>'u',
    'ф'=>'f','х'=>'kh','ц'=>'ts','ч'=>'ch','ш'=>'sh','щ'=>'shch',
    'ъ'=>'','ы'=>'y','ь'=>'','э'=>'e','ю'=>'yu','я'=>'ya'
];

$upperTranslit = [
    'А'=>'a','Б'=>'b','В'=>'v','Г'=>'g','Д'=>'d','Е'=>'e','Ё'=>'yo',
    'Ж'=>'zh','З'=>'z','И'=>'i','Й'=>'y','К'=>'k','Л'=>'l','М'=>'m',
    'Н'=>'n','О'=>'o','П'=>'p','Р'=>'r','С'=>'s','Т'=>'t','У'=>'u',
    'Ф'=>'f','Х'=>'kh','Ц'=>'ts','Ч'=>'ch','Ш'=>'sh','Щ'=>'shch',
    'Ъ'=>'','Ы'=>'y','Ь'=>'','Э'=>'e','Ю'=>'yu','Я'=>'ya'
];

$slug = strtolower(strtr($nick, $translit + $upperTranslit));

foreach (glob(LOBBIES_DIR . '*.json') as $f) { if (filemtime($f) < time() - 86400) @unlink($f); }

$maxN = 0;
foreach (glob(LOBBIES_DIR . $slug . '-lobby*.json') as $f) {
    if (preg_match('/lobby(\d+)\.json$/', $f, $m)) $maxN = max($maxN, (int)$m[1]);
}
$num = $maxN + 1; $lobbyId = $slug . '-lobby' . $num;

$maps = glob(MAPS_DIR . '*.json'); $defaultMap = $maps ? basename($maps[0], '.json') : null;
if (!$defaultMap) json_error('В папке /maps нет карт');

// === ЗДЕСЬ СОЗДАЕМ ЦВЕТА ДЛЯ ХОСТА ===
$colors = ['#e74c3c', '#3498db', '#2ecc71', '#f1c40f', '#9b59b6', '#1abc9c', '#e67e22', '#34495e', '#e84393', '#00cec9'];
$hostColor = $colors[array_rand($colors)];

$allQuestions = [
    ["q" => "Родина футбола", "options" => ["fr", "gb", "de"], "correct" => "gb"],
    ["q" => "В какой из этих стран самый низкий индекс преступности", "options" => ["kr", "uz", "il"], "correct" => "uz"],
    ["q" => "Какая страна меньше экспортирует рис", "options" => ["th", "ph", "jp"], "correct" => "jp"],
    ["q" => "Какая страна больше", "options" => ["cn", "br", "ca"], "correct" => "ca"],
    ["q" => "Лидер по добыче урана", "options" => ["kz", "ca", "ru"], "correct" => "kz"],
    ["q" => "Какую страну называют страной утренней свежести", "options" => ["kr", "cn", "jp"], "correct" => "kr"],
    ["q" => "Какую страну называют страной тысячи улыбок", "options" => ["cn", "th", "ru"], "correct" => "th"],
    ["q" => "В каком из этих стран наибольшее употребление алкоголя на человека", "options" => ["ru", "cz", "ge"], "correct" => "ge"],
    ["q" => "Какая страна занимает первое место в мире по числу часовых поясов", "options" => ["ru", "fr", "us"], "correct" => "fr"],
    ["q" => "В какой стране находится самый высокий водопад мира Анхель", "options" => ["br", "au", "ve"], "correct" => "ve"],
    ["q" => "В какой стране больше всего действующих вулканов", "options" => ["jp", "id", "us"], "correct" => "id"],
    ["q" => "У какой страны самая длинная береговая линия в мире", "options" => ["ca", "ru", "ph"], "correct" => "ca"],
    ["q" => "Страна с самой северной столицей", "options" => ["no", "is", "ru"], "correct" => "is"],
    ["q" => "Лидер по выращиванию бананов", "options" => ["ph", "ru", "in"], "correct" => "in"],
    ["q" => "Лидер по количеству кошек на человека", "options" => ["tr", "ru", "jp"], "correct" => "ru"],
    ["q" => "Лидер по потреблению картофеля на человека", "options" => ["br", "by", "ru"], "correct" => "by"],
    ["q" => "Родина тетриса", "options" => ["jp", "us", "ru"], "correct" => "ru"],
    ["q" => "В какой стране наибольшая численность капибар", "options" => ["br", "ru", "au"], "correct" => "br"],
    ["q" => "В какой стране наибольшая численность капибар", "options" => ["br", "ru", "au"], "correct" => "br"],
    ["q" => "Какая страна первой признала независимость США", "options" => ["ma", "fr", "gb"], "correct" => "ma"],
    ["q" => "Какая страна имеет военно-морской флот, хотя не имеет выхода к морю", "options" => ["bo", "mn", "zm"], "correct" => "bo"],
    ["q" => "В какой стране больше всего озёр", "options" => ["ru", "ca", "us"], "correct" => "ca"],
    ["q" => "В какой стране официально запрещена продажа жевательной резинки", "options" => ["br", "pk", "sg"], "correct" => "sg"],
    ["q" => "В какой стране нет железных дорог", "options" => ["np", "is", "at"], "correct" => "is"],
    ["q" => "Какая страна считается родиной кофе", "options" => ["br", "et", "co"], "correct" => "et"],
    ["q" => "В какой стране больше всего пирамид", "options" => ["sd", "mx", "eg"], "correct" => "sd"],
    ["q" => "Где появился круассан", "options" => ["at", "fr", "be"], "correct" => "at"]
];

shuffle($allQuestions);

$lobby = [
    'lobbyId' => $lobbyId, 'host' => $nick, 'mapId' => $defaultMap, 'totalRounds' => 5, 'timeLimit' => 120, 'graceMs' => 1000, 'noRepeat' => true,
    'currentRound' => 0, 'status' => 'waiting', 'usedLocationIndices' => [], 'players' => [['name' => $nick, 'totalScore' => 0, 'joinedAt' => now_ms(),'color' => $hostColor]], 'roundData' => null, 'createdAt' => now_ms(),
    'gameQuestions' => $allQuestions,
    'currentTriviaIndex' => 0,
    'triviaStartedAt' => now_ms(),
    'triviaAnswers' => [],
    'triviaStatus' => 'playing' // <-- НОВОЕ ПОЛЕ
];

$json = json_encode($lobby, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
if ($json === false) json_error('Ошибка кодирования JSON');
if (file_put_contents(lobby_path($lobbyId), $json) === false) json_error('Не удалось записать файл');

json_response(['lobbyId' => $lobbyId, 'url' => '/lobby.html?lobby=' . $lobbyId, 'host' => $nick]);
?>