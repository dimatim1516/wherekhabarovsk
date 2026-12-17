<?php
require __DIR__ . '/helpers.php';
$id = $_POST['lobby_id'] ?? ''; 
$nick = $_POST['player_name'] ?? '';

$r = with_lobby_lock($id, function(&$lobby) use ($nick) {
    if ($lobby['host'] !== $nick) return ['error' => 'Только хост'];
    if ($lobby['status'] !== 'waiting') return ['error' => 'Уже начата'];
    if (empty($lobby['mapId'])) return ['error' => 'Не выбрана карта'];
    
    // --- НОВАЯ ЛОГИКА: ПЕРЕМЕШИВАЕМ ВОПРОСЫ ---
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


    shuffle($allQuestions); // Перемешиваем один раз при старте
    
    $lobby['gameQuestions'] = $allQuestions;
    $lobby['currentTriviaIndex'] = 0;
    // --- КОНЕЦ НОВОЙ ЛОГИКИ ---
    
        // ПРОВЕРКА: Хватает ли неиспользованных локаций на все раунды?
    $map = load_map($lobby['mapId']);
    $allLocations = $map['customCoordinates'] ?? [];
    $usedCount = count($lobby['usedLocationIndices'] ?? []);
    $availableCount = count($allLocations) - $usedCount;

    if ($availableCount < $lobby['totalRounds']) {
        return ['error' => "Недостаточно новых локаций! Осталось всего {$availableCount}, а выбран {$lobby['totalRounds']} раунд(ов). Уменьшите количество раундов или выберите другую карту."];
    }

    $lobby['currentRound'] = 0; 
    // Строчку $lobby['usedLocationIndices'] = []; МЫ УДАЛИЛИ
    foreach ($lobby['players'] as &$p) $p['totalScore'] = 0; 
    unset($p);
    
    start_round($lobby);
    if ($lobby['status'] !== 'playing') return ['error' => 'Не удалось выбрать локацию'];
    return ['ok' => true];
});
json_response($r);
?>