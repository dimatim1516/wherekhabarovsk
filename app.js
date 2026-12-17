window.addEventListener('load', () => {
'use strict';

L.Icon.Default.imagePath = 'https://unpkg.com/leaflet@1.9.4/dist/images/';

const thiefPreload = new Image();
thiefPreload.src = '/zhylikresp.webp';

let lobbyId = null;
const params = new URLSearchParams(location.search);
if (params.has('lobby')) {
    lobbyId = params.get('lobby');
} else {
    const match = location.pathname.match(/^\/([a-zA-Z0-9_-]+)\/(lobby[0-9]+)\/?$/);
    if (match) lobbyId = match[1] + '-' + match[2];
}

if (!lobbyId) return;

let playerName = localStorage.getItem('playerName');
if (!playerName) {
  // Автогенерация ника, если человек зашёл сразу по ссылке в лобби
  playerName = 'Гость_' + Math.floor(1000 + Math.random() * 9000);
  localStorage.setItem('playerName', playerName);
}

const $ = id => document.getElementById(id);
const show = id => $(id).classList.remove('hidden');
const hide = id => $(id).classList.add('hidden');
const triviaToggle = $('trivia-toggle');
const triviaSwitch = $('trivia-switch');
const triviaLayout = document.querySelector('#waiting-view .lobby-layout');

if (triviaToggle && triviaSwitch && triviaLayout) {
    const updateTriviaVisibility = () => {
        const isHidden = localStorage.getItem('triviaHidden') === '1';

        triviaLayout.classList.toggle('trivia-collapsed', isHidden);

        triviaToggle.textContent = 'Скрыть разминку';

        triviaSwitch.title = isHidden
            ? 'Показать разминку'
            : 'Скрыть разминку';

        triviaSwitch.setAttribute('aria-label', triviaSwitch.title);
    };

    const toggleTrivia = () => {
        const isHidden = localStorage.getItem('triviaHidden') !== '1';
        localStorage.setItem('triviaHidden', isHidden ? '1' : '0');
        updateTriviaVisibility();
    };

    triviaToggle.addEventListener('click', toggleTrivia);
    triviaSwitch.addEventListener('click', toggleTrivia);

    updateTriviaVisibility();
}

let state = null, currentStatus = null;
let lastRoundKey = null, myGuess = null, guessMarker = null;
let miniMap = null, timerTick = null;
let serverTimeOffset = 0;
let panoState = {};
// МЕЛОДИЯ ПОСЛЕДНИХ 20 СЕКУНД РАУНДА
const roundWarningAudio = new Audio('/over.mp3');
roundWarningAudio.volume = 0.05;
roundWarningAudio.preload = 'auto';
let warningPlayedRoundKey = null;
let warningActive = false;
let warningAttempts = 0;
let revealMap = null, drawnRevealRound = null;
let chatSeeded = false;   // первый показ чата не считаем "новыми сообщениями"
let lastChatTime = 0;
let lastTriviaIndex = -1;
let editingPlayer = null; 
let isColorPickerOpen = false;

// МУЗЫКА
let tracks = []; 
let audio = new Audio();
audio.preload = 'auto';
let musicStarted = false;
let musicVolume = 0.1;
let isMusicPlaying = false;
let musicTrackLoading = false;
// ==========================================
// ПРОГРЕВ GOOGLE STREET VIEW В ЛОББИ (WARM-UP)
// ==========================================
// Создаём скрытую панораму, чтобы прогрелись соединения с Google и Street View
// tile-серверами до старта первого раунда. Пользователь ничего не видит.
let panoWarmedUp = false;
let panoWarmupContainer = null;
let panoWarmupInstance = null;
let warmupPollingStarted = false;

function startPanoWarmup() {
    if (panoWarmedUp) return;
    if (!window.google || !window.google.maps || !window.google.maps.StreetViewPanorama) return;
    if (window.gmAuthFailed) return; // ключ/авторизация сломаны — не тратим запросы

    panoWarmedUp = true;
    console.log('[Warm-up] Прогрев Google Street View...');

    // Скрытый контейнер: имеет размеры (нужно для инициализации панорамы),
    // но не виден и не перехватывает клики
    panoWarmupContainer = document.createElement('div');
    panoWarmupContainer.id = 'pano-warmup-container';
    panoWarmupContainer.style.cssText = [
        'position:fixed',
        'left:-9999px',
        'top:-9999px',
        'width:300px',
        'height:200px',
        'pointer-events:none',
        'visibility:hidden',
        'z-index:-1'
    ].join(';');
    document.body.appendChild(panoWarmupContainer);

    try {
        // Москва — гарантированно есть Street View, нужен только для прогрева
        // соединений и метаданных, конкретные тайлы не важны.
        panoWarmupInstance = new google.maps.StreetViewPanorama(panoWarmupContainer, {
            position: { lat: 55.7539, lng: 37.6208 },
            pov: { heading: 0, pitch: 0 },
            zoom: 1,
            disableDefaultUI: true,
            addressControl: false,
            showRoadLabels: false,
            linksControl: false,
            enableCloseButton: false,
            motionTracking: false,
            motionTrackingControl: false,
            fullscreenControl: false,
            zoomControl: false,
            panControl: false
        });

        panoWarmupInstance.addListener('status_changed', () => {
            try {
                const status = panoWarmupInstance.getStatus();
                console.log('[Warm-up] Статус панорамы:', status);
                if (status === 'OK') {
                    // Даём 8 секунд на загрузку первых тайлов, потом чистим
                    setTimeout(cleanupPanoWarmup, 8000);
                }
            } catch (e) {}
        });

        // Страховка: если статус не пришёл — всё равно чистим через 12 сек
        setTimeout(cleanupPanoWarmup, 12000);
    } catch (e) {
        console.warn('[Warm-up] Ошибка создания панорамы:', e);
        cleanupPanoWarmup();
    }
}

function cleanupPanoWarmup() {
    try {
        if (panoWarmupInstance) {
            panoWarmupInstance.setVisible(false);
            panoWarmupInstance = null;
        }
    } catch (e) {}
    try {
        if (panoWarmupContainer && panoWarmupContainer.parentNode) {
            panoWarmupContainer.parentNode.removeChild(panoWarmupContainer);
        }
    } catch (e) {}
    panoWarmupContainer = null;
}

// Ждём загрузки Google Maps JS API, затем греем
function waitForGoogleMapsAndWarmup(maxAttempts = 40) {
    if (panoWarmedUp || warmupPollingStarted) return;

    if (window.google && window.google.maps && window.google.maps.StreetViewPanorama) {
        startPanoWarmup();
        return;
    }

    warmupPollingStarted = true;
    let attempts = 0;

    const check = () => {
        if (window.google && window.google.maps && window.google.maps.StreetViewPanorama) {
            startPanoWarmup();
            return;
        }
        attempts++;
        if (attempts < maxAttempts) {
            setTimeout(check, 500);
        } else {
            warmupPollingStarted = false; // разрешаем повторную попытку позже
            console.log('[Warm-up] Google Maps API не загрузился, прогрев пропущен');
        }
    };
    check();
}
// Управление предупреждением и основной музыкой
// ==========================================
// АУДИО: предупреждение последних 20 секунд + музыка
// ==========================================
function safePlay(el) {
    try {
        const p = el.play();
        if (p && typeof p.catch === 'function') {
            return p.catch(e => {
                if (e && e.name === 'AbortError') return;
                console.warn('play() отклонён:', e);
            });
        }
    } catch (e) {
        console.warn('play() исключение:', e);
    }
    return Promise.resolve();
}

function pauseMusicForWarning() {
    if (!audio.paused) {
        try { audio.pause(); } catch (e) {}
    }
}

function resumeMusicAfterWarning() {
    if (!isMusicPlaying) return;
    if (warningActive) return;

    if (audio.ended || !audio.getAttribute('src') || audio.src === 'about:blank') {
        if (!musicTrackLoading) {
            playNextMusicTrack().catch(e => console.warn('Ошибка запуска трека:', e));
        }
        return;
    }
    if (audio.paused && !musicTrackLoading) {
        safePlay(audio);
    }
}

function resumeMainMusic() {
    resumeMusicAfterWarning();
}

function stopRoundWarning() {
    const wasActive = warningActive || !roundWarningAudio.paused;

    try {
        roundWarningAudio.pause();
        roundWarningAudio.currentTime = 0;
    } catch (e) {}

    if (wasActive) {
        warningActive = false;
        resumeMusicAfterWarning();
    }
}

function startRoundWarning(roundKey) {
    if (!roundKey) return;
    if (warningPlayedRoundKey === roundKey) return;
    if (warningActive) return;
    if (warningAttempts >= 3) return;

    warningAttempts++;
    warningPlayedRoundKey = roundKey;
    warningActive = true;

    pauseMusicForWarning();

    try { roundWarningAudio.currentTime = 0; } catch (e) {}

    const p = roundWarningAudio.play();
    if (p && typeof p.then === 'function') {
        p.then(() => {
            warningAttempts = 0;
        }).catch(e => {
            console.warn('Не удалось запустить предупреждение:', e);
            warningActive = false;

            if (!e || e.name !== 'NotAllowedError') {
                warningPlayedRoundKey = null;
            }

            resumeMusicAfterWarning();
        });
    } else {
        warningAttempts = 0;
    }
}

roundWarningAudio.addEventListener('ended', () => {
    warningActive = false;
    resumeMusicAfterWarning();
});

roundWarningAudio.addEventListener('error', () => {
    warningActive = false;
    resumeMusicAfterWarning();
});

let musicHideTimeout = null;
let trackQueue = [];
let lastPlayedTrack = null;

function shuffleTracks() {
    trackQueue = [...tracks];

    for (let i = trackQueue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [trackQueue[i], trackQueue[j]] = [trackQueue[j], trackQueue[i]];
    }

    if (trackQueue.length > 1 && trackQueue[0] === lastPlayedTrack) {
        [trackQueue[0], trackQueue[1]] = [trackQueue[1], trackQueue[0]];
    }
}

async function playNextMusicTrack() {
    if (warningActive) return;
    if (musicTrackLoading) return;
    musicTrackLoading = true;

    try {
        if (trackQueue.length === 0) {
            shuffleTracks();
        }

        const track = trackQueue.shift();
        if (!track) return;

        lastPlayedTrack = track;

        audio.src = '/' + track;
        audio.loop = false;
        audio.volume = musicVolume;

        await safePlay(audio);

        console.log('Сейчас играет:', track);
    } finally {
        musicTrackLoading = false;
    }
}

audio.addEventListener('ended', () => {
    if (!isMusicPlaying) return;
    if (warningActive) return;
    if (musicTrackLoading) return;

    playNextMusicTrack().catch(e => {
        console.error('Ошибка переключения трека:', e);
    });
});
// СМАЙЛЫ
const stickerPacks = {
    smail: Array.from({length: 24}, (_, i) => `smail${i + 1}.png`),
    gachi: Array.from({length: 17}, (_, i) => `gachi${i + 1}.png`),
    deko:  Array.from({length: 12}, (_, i) => `deko${i + 1}.png`),
    smeh:   Array.from({length: 14}, (_, i) => `smeh${i + 1}.png`),
    tachki: Array.from({length: 16}, (_, i) => `tachki${i + 1}.png`)
};
let currentPack = 'smail';

let votedThief = false;
let myColor = '#ffffff';
let altMapClickedThisRound = false;

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

async function api(path, body) {
  const res = await fetch('/' + path, { method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams(body) });
  return res.json();
}

async function join() {
  const data = await api('api/join_lobby.php', { lobby_id: lobbyId, player_name: playerName });
  if (data.error) { alert(data.error); location.href = '/'; return; }
  poll();
}

async function poll() {
  try {
    const res = await fetch(`/api/get_state.php?lobby_id=${encodeURIComponent(lobbyId)}`);
    if (!res.ok) throw new Error('not ok');
    state = await res.json();
    serverTimeOffset = state.serverNowMs - Date.now();
    
    if (state.players && !state.players.find(p => p.name === playerName)) {
        alert('Вы были исключены из лобби');
        location.href = '/';
        return;
    }

    const me = state.players.find(p => p.name === playerName);
    if (me && me.color) myColor = me.color;

    render();
  } catch (e) { console.warn('poll failed', e); }
  setTimeout(poll, 1500);
}

function render() {
  if (!state) return;
  
  if (state.status !== currentStatus) {
    ['waiting-view','playing-view','reveal-view','finished-view'].forEach(hide);
    if (state.status === 'waiting') show('waiting-view');
    else if (state.status === 'playing') show('playing-view');
    else if (state.status === 'reveal') show('reveal-view');
    else if (state.status === 'finished') show('finished-view');
    
    if (state.status !== 'playing' && miniMap) {
        try { miniMap.remove(); } catch(e) {}
        miniMap = null; guessMarker = null; $('minimap').innerHTML = '';
    }
    if (state.status !== 'reveal' && revealMap) {
        try { revealMap.remove(); } catch(e) {}
        revealMap = null; $('reveal-map').innerHTML = '';
    }
    currentStatus = state.status;
  }
  
  if (state.status === 'waiting') renderWaiting();
  else if (state.status === 'playing') renderPlaying();
  else if (state.status === 'reveal') renderReveal();
  else if (state.status === 'finished') renderFinished();
}


async function renderWaiting() {
    // Прогрев Street View, чтобы первый раунд не грузился «на холодную»
waitForGoogleMapsAndWarmup();
  $('share-link').textContent =
      `${location.origin}/lobby.html?lobby=${encodeURIComponent(state.lobbyId)}`;
  
  if (!editingPlayer && !isColorPickerOpen) {
      const list = $('player-list');
      list.innerHTML = '';
      
      state.players.forEach(p => {
        const li = document.createElement('li');
        
        let actionsHtml = '';
        if (p.name === playerName && p.name !== state.host) {
            actionsHtml += `<button class="action-btn" onclick="window.startEditName('${escapeHtml(p.name)}')" title="Сменить ник">✍️</button>`;
        }
        if (state.host === playerName && p.name !== playerName) {
            actionsHtml += `<button class="action-btn" onclick="window.kickPlayer('${escapeHtml(p.name)}')" title="Выгнать">❌</button>`;
        }
        
        let colorDot = '';
        if (p.name === playerName) {
            colorDot = `<div class="color-dot" style="background: ${p.color || '#ffffff'}" onclick="window.openColorPicker(this)">
                            <input type="color" value="${p.color || '#ffffff'}" onchange="window.changeColor(this.value)">
                        </div>`;
        } else {
            colorDot = `<div class="color-dot" style="background: ${p.color || '#ffffff'}"></div>`;
        }

        li.innerHTML = `
            <div class="player-name">${colorDot} ${escapeHtml(p.name)}${p.name === state.host ? ' <b>(хост)</b>' : ''}</div>
            <div class="player-actions">${actionsHtml}</div>
        `;
        list.appendChild(li);
      });
  }

  if (state.host === playerName) {
    show('host-controls'); hide('waiting-hint');
    await loadMapsOnce();
    
    if (document.activeElement !== $('map-select')) {
        $('map-select').value = state.mapId;
        const selectedOption = $('map-select').querySelector(`option[value="${state.mapId}"]`);
        if (selectedOption) {
            $('custom-select-trigger').textContent = selectedOption.textContent;
            document.querySelectorAll('.custom-option').forEach(el => {
                el.classList.toggle('selected', el.dataset.value === state.mapId);
            });
        }
    }

    // Логика ограничения раундов
    if (state.noRepeat) {
        let maxRounds = state.availableLocationsCount;
        if (maxRounds <= 0) maxRounds = 1;
        
        if (state.totalRounds > maxRounds) {
            state.totalRounds = maxRounds;
            api('api/update_settings.php', { lobby_id: lobbyId, player_name: playerName, totalRounds: maxRounds }).then(() => poll());
        }
        $('waiting-hint').textContent = `Доступно уникальных локаций: ${maxRounds}.`;
    } else {
        $('waiting-hint').textContent = '';
    }

    if (document.activeElement !== $('rounds-input')) $('rounds-input').value = state.totalRounds;
    if (document.activeElement !== $('time-select')) $('time-select').value = String(state.timeLimit);
    if (document.activeElement !== $('norepeat-check')) $('norepeat-check').checked = !!state.noRepeat;
    
  } else {
    hide('host-controls'); $('waiting-hint').textContent = 'Ждём, пока хост начнёт игру…';
  }

  if (state.gameQuestions && state.gameQuestions.length > 0) {
      const qIndex = state.currentTriviaIndex % state.gameQuestions.length;
      if (lastTriviaIndex !== state.currentTriviaIndex) {
          lastTriviaIndex = state.currentTriviaIndex;
          renderTriviaQuestion(state.gameQuestions[qIndex]);
      }
      updateTriviaTimer(state.triviaStartedAt);
      updateTriviaUI(state.gameQuestions[qIndex]);
  }
}

window.openColorPicker = (element) => {
    isColorPickerOpen = true;
    const input = element.querySelector('input[type="color"]');
    if (input) {
        input.click();
        input.addEventListener('change', () => { isColorPickerOpen = false; }, { once: true });
        input.addEventListener('blur', () => { isColorPickerOpen = false; }, { once: true });
    }
};

window.changeColor = async (newColor) => {
    isColorPickerOpen = false;
    await api('api/update_color.php', { lobby_id: lobbyId, player_name: playerName, color: newColor });
    poll();
};

window.startEditName = (name) => {
    editingPlayer = name;
    const list = $('player-list');
    list.innerHTML = '';
    const li = document.createElement('li');
    li.innerHTML = `
        <input type="text" id="edit-name-input" value="${escapeHtml(name)}" maxlength="20" style="flex:1; margin-right: 5px;">
        <div class="player-actions">
            <button class="action-btn" id="save-name-btn" title="Сохранить">✅</button>
            <button class="action-btn" id="cancel-name-btn" title="Отмена">❌</button>
        </div>
    `;
    list.appendChild(li);
    
    const input = document.getElementById('edit-name-input');
    input.focus();
    
    document.getElementById('save-name-btn').onclick = async () => {
        const newName = input.value.trim();
        if (!newName || !/^[a-zA-Zа-яА-ЯёЁ0-9_-]{1,20}$/.test(newName)) return alert('Некорректный ник');
        if (newName === name) { editingPlayer = null; poll(); return; }
        
        const res = await api('api/change_name.php', { lobby_id: lobbyId, old_name: name, new_name: newName });
        if (res.error) return alert(res.error);
        
        if (name === playerName) {
            playerName = newName;
            localStorage.setItem('playerName', newName);
        }
        editingPlayer = null;
        poll();
    };
    
    document.getElementById('cancel-name-btn').onclick = () => {
        editingPlayer = null;
        poll();
    };
};

window.kickPlayer = async (targetName) => {
    if (!confirm(`Выгнать игрока ${targetName}?`)) return;
    const res = await api('api/kick_player.php', { lobby_id: lobbyId, host_name: playerName, target_name: targetName });
    if (res.error) alert(res.error);
    poll();
};

let mapsLoaded = false;

async function loadMapsOnce() {
    if (mapsLoaded) return;
    
    const sel = document.getElementById('map-select');
    const trigger = document.getElementById('custom-select-trigger');
    const optionsContainer = document.getElementById('custom-select-options');

    if (!sel || !trigger || !optionsContainer) return;

    try {
        const res = await fetch('/api/list_maps.php');
        const data = await res.json();
        
        if (!data.maps || data.maps.length === 0) {
            trigger.textContent = 'Нет карт';
            return;
        }
        
        sel.innerHTML = data.maps.map(m => `<option value="${m.id}">${escapeHtml(m.name)} (${m.count} точек)</option>`).join('');
        
        trigger.textContent = `${data.maps[0].name} (${data.maps[0].count} точек)`;
        optionsContainer.innerHTML = '';
        
        data.maps.forEach((m, index) => {
            const div = document.createElement('div');
            div.className = 'custom-option' + (index === 0 ? ' selected' : '');
            div.textContent = `${m.name} (${m.count} точек)`;
            div.dataset.value = m.id;
            div.onclick = (e) => {
                e.stopPropagation();
                sel.value = m.id;
                trigger.textContent = div.textContent;
                optionsContainer.querySelectorAll('.custom-option').forEach(el => el.classList.remove('selected'));
                div.classList.add('selected');
                optionsContainer.classList.remove('open');
                sel.dispatchEvent(new Event('change'));
            };
            optionsContainer.appendChild(div);
        });
        
        mapsLoaded = true;
    } catch (err) {
        console.error('Ошибка загрузки карт:', err);
        trigger.textContent = 'Ошибка сервера';
    }
}

async function openPanoramax(lat, lng) {
    try {
        const res = await fetch(`https://api.panoramax.xyz/api/search?place_position=${lng},${lat}&place_distance=0-200&limit=5`);
        const data = await res.json();
        if (data.features && data.features.length > 0) {
            const picId = data.features[0].id;
            window.open(`https://api.panoramax.xyz/#focus=pic&map=18/${lat}/${lng}&pic=${picId}`, '_blank');
        } else {
            alert('Панорама Panoramax не найдена.');
        }
    } catch (e) {
        console.error(e);
        alert('Ошибка при поиске панорамы Panoramax.');
    }
}

// ==========================================
// GOOGLE MAPS JS API И РЕЗЕРВНЫЙ IFRAME
// ==========================================

function showJsPano(loc) {
    document.body.classList.remove('use-fallback');
    $('pano-fallback-iframe').style.display = 'none';
    $('pano-fallback-iframe').src = 'about:blank';
    const panoContainer = document.getElementById('pano-container');
    panoContainer.style.display = 'block';
    if (window.currentPano) window.currentPano.setVisible(false);
    
    window.currentPano = new google.maps.StreetViewPanorama(panoContainer, {
        position: { lat: loc.lat, lng: loc.lng },
        pov: { heading: loc.heading || 0, pitch: loc.pitch || 0 },
        zoom: loc.zoom || 1,
        disableDefaultUI: true,
        addressControl: false,     
        showRoadLabels: false,     
        linksControl: false,
        enableCloseButton: false,
        motionTracking: false,
        motionTrackingControl: false,
        fullscreenControl: false,
        zoomControl: false,
        panControl: false
    });
    trackPano(window.currentPano);
}


function trackPano(pano) {
    pano.addListener('pano_changed', () => {
        try { const id = pano.getPano(); if (id) panoState.pano = id; } catch (e) {}
    });
    pano.addListener('position_changed', () => {
        try { const ps = pano.getPosition(); if (ps) panoState.pos = { lat: ps.lat(), lng: ps.lng() }; } catch (e) {}
    });
    pano.addListener('pov_changed', () => {
        try {
            const v = pano.getPov();
            if (v && isFinite(v.heading) && isFinite(v.pitch) && isFinite(v.zoom)) {
                panoState.pov = { heading: v.heading, pitch: v.pitch, zoom: v.zoom };
            }
        } catch (e) {}
    });
}

let rebuildLog = [];
function rebuildPano() {
    const c = document.getElementById('pano-container');
    if (!c || !window.google || !google.maps || !window.currentPano) return true;
    if (c.offsetWidth < 50 || c.offsetHeight < 50) return false;      
    const now = Date.now();
    rebuildLog = rebuildLog.filter(t => now - t < 8000);
    if (rebuildLog.length >= 3) return true;                           
    rebuildLog.push(now);

    const num = (v, d) => { const n = Number(v); return isFinite(n) ? n : d; };
    const loc = (state && state.roundData && state.roundData.location) || {};
    const pov = panoState.pov || { heading: num(loc.heading, 0), pitch: num(loc.pitch, 0), zoom: num(loc.zoom, 1) || 1 };
    const opts = {
        pov: { heading: pov.heading, pitch: pov.pitch }, zoom: pov.zoom,
        disableDefaultUI: true, addressControl: false, showRoadLabels: false, linksControl: false,
        enableCloseButton: false, motionTracking: false, motionTrackingControl: false,
        fullscreenControl: false, zoomControl: false, panControl: false
    };
    if (panoState.pano) opts.pano = panoState.pano;                    
    else if (panoState.pos) opts.position = panoState.pos;
    else opts.position = { lat: num(loc.lat, 0), lng: num(loc.lng, 0) }; 

    try { window.currentPano.setVisible(false); } catch (e) {}
    c.innerHTML = '';                                                  
    window.currentPano = new google.maps.StreetViewPanorama(c, opts);
    trackPano(window.currentPano);
    return true;
}

// Сколько пикселей скрывать у iframe, чтобы спрятать UI Google.
const FALLBACK_TOP_HIDDEN   = 110; // верхняя шапка Google
const FALLBACK_BOTTOM_PANEL = 45;  // нижняя строка «Быстрые клавиши / © Google»
const FALLBACK_CROP_RIGHT   = 65;  // иконки гироскопа/компаса/зума справа
const FALLBACK_CROP_BOTTOM  = 0;   // доп. обрезка снизу (0 — только панель)

let fallbackFrameBase = null;
let fallbackResizeObserver = null;
let fallbackResizeTimer = null;

function fitFallbackPanoFrame() {
    const wrap = document.getElementById('pano-wrap');
    const frame = document.getElementById('pano-fallback-iframe');
    if (!wrap || !frame || frame.style.display === 'none') return;

    const w = Math.max(1, wrap.clientWidth);
    const h = Math.max(1, wrap.clientHeight);

    const frameW = w + FALLBACK_CROP_RIGHT;
    const frameH = h + FALLBACK_TOP_HIDDEN + FALLBACK_BOTTOM_PANEL + FALLBACK_CROP_BOTTOM;

    // Не трогаем iframe, если размер почти не изменился — иначе панорама
    // будет перезагружаться на каждый пиксель при перетаскивании карты.
    if (!fallbackFrameBase ||
        Math.abs(fallbackFrameBase.width - frameW) > 3 ||
        Math.abs(fallbackFrameBase.height - frameH) > 3) {
        fallbackFrameBase = { width: frameW, height: frameH };
        frame.style.width = frameW + 'px';
        frame.style.height = frameH + 'px';
    }

    // Никакого transform: рендер 1:1, лишнее просто уходит за границы #pano-wrap.
    frame.style.transform = 'none';
    frame.style.transformOrigin = 'top left';
    frame.style.left = '0px';
    frame.style.top = (-FALLBACK_TOP_HIDDEN) + 'px';
}




function scheduleFallbackPanoFit() {
    clearTimeout(fallbackResizeTimer);
    fallbackResizeTimer = setTimeout(() => {
        fitFallbackPanoFrame();
    }, 120);
}

window.addEventListener('resize', scheduleFallbackPanoFit);
window.addEventListener('orientationchange', scheduleFallbackPanoFit);

if (window.ResizeObserver) {
    const initPanoResizeObserver = () => {
        const wrap = document.getElementById('pano-wrap');
        if (!wrap) return;

        fallbackResizeObserver = new ResizeObserver(() => {
            if (document.body.classList.contains('use-fallback')) {
                fallbackFrameBase = null;
                scheduleFallbackPanoFit();
            } else {
                schedulePanoRefresh(200);
            }
        });
        fallbackResizeObserver.observe(wrap);
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initPanoResizeObserver, { once: true });
    } else {
        initPanoResizeObserver();
    }
}

// Страховка: если transition у #pano-wrap остался
const panoWrapEl = document.getElementById('pano-wrap');
if (panoWrapEl) {
    panoWrapEl.addEventListener('transitionend', (e) => {
        if (e.propertyName === 'bottom' || e.propertyName === 'right') {
            refreshPanoAfterResize();
        }
    });
}

function refreshPano() {
    scheduleFallbackPanoFit();
}

function refreshPanoAfterResize() {
    if (!state || state.status !== 'playing') return;

    const wrap = document.getElementById('pano-wrap');
    const container = document.getElementById('pano-container');
    if (!wrap || !container) return;
    if (wrap.clientWidth < 50 || wrap.clientHeight < 50) return;

    const usingFallback =
        document.body.classList.contains('use-fallback') ||
        !(window.google && window.google.maps && !window.gmAuthFailed);

    if (usingFallback) {
        fitFallbackPanoFrame();
    } else {
        rebuildPano();              // пересоздать StreetViewPanorama под новый размер
    }
}

let panoResizeTimer = null;
function schedulePanoRefresh(delay = 60) {
    clearTimeout(panoResizeTimer);
    panoResizeTimer = setTimeout(refreshPanoAfterResize, delay);
}

function showFallbackPano(loc) {
    document.body.classList.add('use-fallback');
    const panoContainer = document.getElementById('pano-container');
    if (window.currentPano) { try { window.currentPano.setVisible(false); } catch (e) {} }
    panoContainer.style.display = 'none';

    const frame = $('pano-fallback-iframe');
    frame.style.display = 'block';
    fallbackFrameBase = null;
    fitFallbackPanoFrame();                 // сначала выставляем финальный размер и масштаб...
    frame.src = buildStreetViewUrl(loc);    // ...и только потом грузим панораму: размер iframe больше не меняется во время загрузки

    requestAnimationFrame(() => requestAnimationFrame(scheduleFallbackPanoFit));
}
requestAnimationFrame(() => requestAnimationFrame(() => {
    fallbackFrameBase = null;
    scheduleFallbackPanoFit();
}));

setTimeout(() => {
    if (document.body.classList.contains('use-fallback')) {
        fallbackFrameBase = null;
        fitFallbackPanoFrame();
    }
}, 350);
window.gm_authFailure = function () {
    window.gmAuthFailed = true;
    try {
        if (state && state.roundData && state.roundData.location) showFallbackPano(state.roundData.location);
    } catch (e) {}
};

function renderPlaying() {
  const rd = state.roundData;
  const roundKey = `${state.currentRound}-${rd.location.lat}-${rd.location.lng}`;
  
   if (lastRoundKey !== roundKey) {
    lastRoundKey = roundKey;
    warningPlayedRoundKey = null;
    warningAttempts = 0;
    
    stopRoundWarning();
    
    myGuess = null;
    $('submit-btn').disabled = true;
    
   requestAnimationFrame(() => {
    if (window.google && window.google.maps && !window.gmAuthFailed) {
        showJsPano(rd.location);
    } else {
        showFallbackPano(rd.location);
    }
});
    
    $('google-pano-btn').onclick = () => {
        window.open(`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${rd.location.lat},${rd.location.lng}`, '_blank');
        if (!altMapClickedThisRound) {
            altMapClickedThisRound = true;
            sendChatMessage("[altmap]Google Карты");
        }
    };
    $('yandex-pano-btn').onclick = () => {
        window.open(`https://yandex.ru/maps/?panorama[point]=${rd.location.lng},${rd.location.lat}`, '_blank');
        if (!altMapClickedThisRound) {
            altMapClickedThisRound = true;
            sendChatMessage("[altmap]Яндекс Карты");
        }
    };
    $('panoramax-btn').onclick = () => {
        openPanoramax(rd.location.lat, rd.location.lng);
        if (!altMapClickedThisRound) {
            altMapClickedThisRound = true;
            sendChatMessage("[altmap]Panoramax");
        }
    };
    $('alt-pano-btn').onclick = () => {
        window.open(`https://www.mapillary.com/app/?lat=${rd.location.lat}&lng=${rd.location.lng}&z=17&panos=true`, '_blank');
        if (!altMapClickedThisRound) {
            altMapClickedThisRound = true;
            sendChatMessage("[altmap]Mapillary");
        }
    };

    delete $('alarm-btn').dataset.lateDisabled;
    $('alarm-btn').disabled = false;
    $('alarm-btn').textContent = "🚨 Alarm!! (Скип)";
    $('fifty-btn').disabled = false;
    $('fifty-btn').textContent = "50 на 50";
    syncHelpBtn();   // «Помощь друга»: новая локация - кнопка снова доступна (если не нажата в этом раунде)

    setMapCollapsed(mapStartCollapsed);

           if (!miniMap) { 
        setTimeout(() => { initMinimap(); }, 200); 
    } else {
        if (guessMarker) guessMarker.remove();
        guessMarker = null;
        miniMap.jumpTo({ center: [20, 0], zoom: 2 });
        setTimeout(() => { if(miniMap) miniMap.resize(); }, 200);
    }
    
    votedThief = false;
    altMapClickedThisRound = false;
    hideThief();
    hide('stolen-time-msg');
  }
  
  $('round-num').textContent = state.currentRound;
  $('round-total').textContent = state.totalRounds;
  
  if (timerTick) clearInterval(timerTick);
  updateTimer(); timerTick = setInterval(updateTimer, 200);
  
    const mine = rd.answers[playerName];
  
  if (mine) {
      // Если сервер уже принял наш ответ, блокируем кнопку намертво
      $('submit-btn').disabled = true;
      $('submit-btn').textContent = "Ответ принят";
  } else {
      $('submit-btn').textContent = "Ответить";
      // Если мы еще не кликнули по карте, кнопка неактивна. 
      // Если кликнули (myGuess есть), мы НЕ ТРОГАЕМ её состояние, 
      // чтобы poll не сбивал её обратно в disabled.
      if (!myGuess) {
          $('submit-btn').disabled = true; 
      }
  }
  
  renderSideScoreboard();
  renderChat();
  renderThief();
}

function updateAlarmButtonByTime(remaining) {
    const btn = $('alarm-btn');
    if (!btn || !state || state.status !== 'playing') return;

    if (remaining <= 20) {
        if (btn.dataset.lateDisabled !== '1') {
            btn.dataset.lateDisabled = '1';
            btn.disabled = true;
            btn.textContent = "🚨 Alarm недоступен";
        }
    } else {
        if (btn.dataset.lateDisabled === '1') {
            delete btn.dataset.lateDisabled;
            if (btn.textContent === "🚨 Alarm недоступен") {
                btn.disabled = false;
                btn.textContent = "🚨 Alarm!! (Скип)";
            }
        }
    }
}

function updateTimer() {
  if (!state || state.status !== 'playing') { if (timerTick) { clearInterval(timerTick); timerTick = null; } return; }
  const elapsedMs = (Date.now() + serverTimeOffset) - state.roundStartedAt;
  const remaining = Math.max(0, state.timeLimit - Math.floor(elapsedMs / 1000));
  $('timer').textContent = remaining;
  updateAlarmButtonByTime(remaining);
  
 if (remaining <= 21) {
    $('timer').classList.add('low');

    const roundKey = `${state.currentRound}-${state.roundData.location.lat}-${state.roundData.location.lng}`;

    if (remaining > 0) {
        startRoundWarning(roundKey);
    }
} else {
    $('timer').classList.remove('low');
}

if (state.stolenTime) {
    show('stolen-time-msg');
} else {
    hide('stolen-time-msg');
}

if (remaining === 0) {
    if (timerTick) {
        clearInterval(timerTick);
        timerTick = null;
    }
}
}


function initMinimap() {
    if (miniMap) return;

    const container = document.getElementById('minimap');
    if (!container || container.offsetWidth === 0 || container.offsetHeight === 0) {
        setTimeout(initMinimap, 100);
        return;
    }

    // === ОПТИМИЗАЦИЯ MAPPILRE ===
    maplibregl.setMaxParallelImageRequests(32);
    maplibregl.setWorkerCount(4);
    maplibregl.prewarm(); 

    miniMap = new maplibregl.Map({
        container: 'minimap',
        style: 'https://tiles.openfreemap.org/styles/bright',
        center: [20, 0],
        zoom: 2,
        attributionControl: false
    });
    
    // Ускоряем зум колёсиком и тачпадом
    miniMap.scrollZoom.setWheelZoomRate(1 / 200);
    miniMap.scrollZoom.setZoomRate(1 / 40);

        miniMap.on('load', () => {
        // 1. Расширяем зум для городов, чтобы они появлялись раньше
        if (miniMap.getLayer('place_city_capital')) {
            miniMap.setLayerZoomRange('place_city_capital', 2.5, 24);
        }
        if (miniMap.getLayer('place_city')) {
            miniMap.setLayerZoomRange('place_city', 3.5, 24);
        }
        if (miniMap.getLayer('place_town')) {
            miniMap.setLayerZoomRange('place_town', 6, 24);
        }

        // 2. Принудительно включаем английский язык для ВСЕХ подписей
        // Это встроенная функция MapLibre, которая ищет поля name:en
        if (typeof miniMap.setLanguage === 'function') {
            miniMap.setLanguage('en');
        } else {
            // Если версия старая, делаем жесткий перебор всех текстовых слоев
            const layers = miniMap.getStyle().layers;
            layers.forEach(layer => {
                if (layer.type === 'symbol' && layer.layout && layer.layout['text-field']) {
                    // Оставляем только английское название
                    miniMap.setLayoutProperty(layer.id, 'text-field', [
                        'coalesce',
                        ['get', 'name:en'],
                        ['get', 'name:latin'],
                        ['get', 'name'] // если английского нет, берем оригинал
                    ]);
                }
            });
        }
    });
    
    
    // Обработка клика (постановка маркера)
    miniMap.on('click', (e) => {
        if (!state || state.status !== 'playing' || state.roundData.answers[playerName]) return;

        const lngLat = e.lngLat;
        myGuess = { lat: lngLat.lat, lng: lngLat.lng };

        if (guessMarker) guessMarker.remove();

        const el = document.createElement('div');
        el.style.backgroundColor = myColor;
        el.style.width = '16px';
        el.style.height = '16px';
        el.style.borderRadius = '50%';
        el.style.border = '2px solid white';
        el.style.boxShadow = '0 0 6px black';
        el.style.cursor = 'pointer';

        guessMarker = new maplibregl.Marker({ element: el })
          .setLngLat([lngLat.lng, lngLat.lat])
          .addTo(miniMap);

        $('submit-btn').disabled = false;
    });
}

// МИНИ-КАРТА: СВОРАЧИВАНИЕ И ИЗМЕНЕНИЕ ВЫСОТЫ
let mapStartCollapsed = true;
try { mapStartCollapsed = localStorage.getItem('minimapCollapsed') === '1'; } catch (e) {}

let mapCollapsed = false;
let mapHeight = null;

const MINIMAP_MIN_HEIGHT = 120;

function getDefaultMapHeight() {
    return Math.min(Math.max(250, window.innerHeight * 0.45), 550);
}

function getMaxMapHeight() {
    // сверху оставляем место под панораму и верхнюю панель
    return Math.max(MINIMAP_MIN_HEIGHT, Math.min(window.innerHeight * 0.8, window.innerHeight - 160));
}

function clampMapHeight(h) {
    return Math.round(Math.max(MINIMAP_MIN_HEIGHT, Math.min(getMaxMapHeight(), h)));
}

let mapResizeRaf = null;
function scheduleMiniMapResize() {
    if (mapResizeRaf) return;
    mapResizeRaf = requestAnimationFrame(() => {
        mapResizeRaf = null;
        if (miniMap) miniMap.resize();
    });
}

function applyMapHeight(h, persist = true) {
    mapHeight = clampMapHeight(h);

    if (!mapCollapsed) {
        const pv = $('playing-view');
        if (pv) pv.style.setProperty('--minimap-height', mapHeight + 'px');
    }

    if (persist) {
        try { localStorage.setItem('minimapHeight', String(mapHeight)); } catch (e) {}
    }

    scheduleMiniMapResize();
}

function initMapHeight() {
    if (mapHeight !== null) return;

    let saved = null;
    try { saved = parseInt(localStorage.getItem('minimapHeight'), 10); } catch (e) {}

    mapHeight = (saved && isFinite(saved))
        ? clampMapHeight(saved)
        : clampMapHeight(getDefaultMapHeight());

    applyMapHeight(mapHeight, false);
}

function setMapCollapsed(collapsed) {
    mapCollapsed = collapsed;
    $('minimap-container').classList.toggle('collapsed', collapsed);

    initMapHeight();

    const pv = $('playing-view');
    if (pv) pv.style.setProperty('--minimap-height', collapsed ? '0px' : mapHeight + 'px');

    setTimeout(() => {
        if (miniMap) miniMap.resize();
        if (typeof refreshPanoAfterResize === 'function') refreshPanoAfterResize();
    }, 320);
}

// Клик по свёрнутой карте — развернуть только на текущий раунд.
// mapStartCollapsed не трогаем: в следующем раунде карта снова свернётся сама.
$('minimap-container').addEventListener('click', (e) => {
    if (!mapCollapsed) return;
    e.stopPropagation();
    setMapCollapsed(false);
});

// Кнопка «Свернуть карту»
$('toggle-map-btn').addEventListener('click', (e) => {
    e.stopPropagation();

    setMapCollapsed(true);

    mapStartCollapsed = true;
    try { localStorage.setItem('minimapCollapsed', '1'); } catch (err) {}
});

// === Перетаскивание верхней грани мини-карты ===
const minimapContainer = $('minimap-container');

if (minimapContainer) {
    let dragActive = false;
    let dragStartY = 0;
    let dragStartHeight = 0;
    let panoRefreshTimer = null;

    const onPointerDown = (e) => {
        if (mapCollapsed) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target.closest && e.target.closest('#toggle-map-btn')) return;

        const rect = minimapContainer.getBoundingClientRect();
        const offsetFromTop = e.clientY - rect.top;

        // Зона захвата: 4px выше контейнера + 12px внутрь
        if (offsetFromTop < -8 || offsetFromTop > 12) return;

        dragActive = true;
        dragStartY = e.clientY;
        dragStartHeight = rect.height;

        minimapContainer.classList.add('resizing');
        $('playing-view').classList.add('resizing-minimap');

        try { minimapContainer.setPointerCapture(e.pointerId); } catch (err) {}

        e.preventDefault();
        e.stopPropagation();
    };

    const onPointerMove = (e) => {
        if (!dragActive) return;

        const dy = dragStartY - e.clientY; // тянем вверх — высота растёт
        applyMapHeight(dragStartHeight + dy, false);

        clearTimeout(panoRefreshTimer);
        panoRefreshTimer = setTimeout(() => {
            if (typeof refreshPanoAfterResize === 'function') refreshPanoAfterResize();
        }, 150);
    };

    const endDrag = (e) => {
        if (!dragActive) return;
        dragActive = false;

        try { minimapContainer.releasePointerCapture(e.pointerId); } catch (err) {}

        minimapContainer.classList.remove('resizing');
        $('playing-view').classList.remove('resizing-minimap');

        applyMapHeight(mapHeight, true);

        clearTimeout(panoRefreshTimer);
        if (typeof refreshPanoAfterResize === 'function') refreshPanoAfterResize();
    };

    // capture: true — перехватываем pointerdown раньше MapLibre
    minimapContainer.addEventListener('pointerdown', onPointerDown, true);
    minimapContainer.addEventListener('pointermove', onPointerMove);
    minimapContainer.addEventListener('pointerup', endDrag);
    minimapContainer.addEventListener('pointercancel', endDrag);
}
function renderSideScoreboard() {
  const sorted = [...state.players].sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0));
  $('score-list').innerHTML = sorted.map(p => {
      const color = p.color || '#fff';
      return `<div class="sb-row ${p.name === playerName ? 'me' : ''}">
          <div style="background:${color}; width:12px; height:12px; border-radius:50%; border:1px solid #fff;"></div>
          ${escapeHtml(p.name)}: <b>${p.totalScore || 0}</b>
      </div>`;
  }).join('');
}

function renderChat() {
    const chatBox = $('chat-box');
    if (!state.chat || state.chat.length === 0) return;
    
    const lastMsgTime = state.chat[state.chat.length - 1].time;
       if (lastMsgTime !== lastChatTime) {
        // Уведомление о новых сообщениях, пока панель скрыта (свои сообщения не считаем)
        if (chatSeeded && isSidebarHidden()) {
            const fresh = state.chat.filter(m => m.time > lastChatTime && m.name !== playerName).length;
            if (fresh > 0) { unreadChat += fresh; updateChatBadge(); }
        }
        chatSeeded = true;
        lastChatTime = lastMsgTime;
        chatBox.innerHTML = state.chat.map(msg => {
            if (msg.text === "ЗАПРОС_ПОМОЩИ") {
                return `<div class="chat-msg help-req"><b>${escapeHtml(msg.name)}</b> просит помощи!</div>`;
            } else if (msg.text === "ЗАПРОС_50_50") {
                return `<div class="chat-msg fifty-req"><b>${escapeHtml(msg.name)}</b> использует 50 на 50!</div>`;
            } else if (msg.text === "ЗАПРОС_АЛАРМ") {
                return `<div class="chat-msg alarm-req"><b>${escapeHtml(msg.name)}</b> пропускает локацию!</div>`;
            } else if (msg.text.startsWith('[altmap]')) {
                const mapName = msg.text.replace('[altmap]', '');
                return `<div class="chat-msg altmap-req"><b>${escapeHtml(msg.name)}</b> открывает ${mapName}!</div>`;
            } else if (msg.text.startsWith('[smile]')) {
                const filename = msg.text.replace('[smile]', '');
                return `<div class="chat-msg"><b>${escapeHtml(msg.name)}:</b><br><img src="/${filename}" class="chat-emoji"></div>`;
            } else {
                return `<div class="chat-msg"><b>${escapeHtml(msg.name)}:</b> ${escapeHtml(msg.text)}</div>`;
            }
        }).join('');
        chatBox.scrollTop = chatBox.scrollHeight;
    }
}

function hideThief() {
    hide('thief-overlay');
    $('thief-gif').removeAttribute('src');
}

function renderThief() {
    const thief = state.thief;
    const overlay = $('thief-overlay');
    const gif = $('thief-gif');
    const btn = $('thief-btn');

    if (!thief || thief.status === 'escaped' && Date.now() - thief.endTime > 2000) {
        hideThief();
        return;
    }
    
    show('thief-overlay');
    if (!gif.getAttribute('src')) gif.src = '/zhylikresp.webp';
    gif.style.display = 'block';

    if (thief.status === 'appearing') {
        btn.style.display = 'block';
        btn.style.visibility = 'visible';
        btn.textContent = `ЖУЛИК, НЕ ВОРУЙ! (${thief.votes.length}/${state.players.length})`;
        
        if (votedThief) {
            btn.style.opacity = '0.5';
            btn.style.pointerEvents = 'none';
        } else {
            btn.style.opacity = '1';
            btn.style.pointerEvents = 'auto';
        }
    } else {
        btn.style.visibility = 'hidden';
    }
}

$('thief-btn').addEventListener('click', async () => {
    if (votedThief) return;
    votedThief = true;
    $('thief-btn').style.opacity = '0.5';
    $('thief-btn').style.pointerEvents = 'none';
    await api('api/vote_thief.php', { lobby_id: lobbyId, player_name: playerName });
    poll();
});

function renderReveal() {
  if (timerTick) { clearInterval(timerTick); timerTick = null; }
  stopRoundWarning();
  
  const rd = state.roundData;
  
  if (String(drawnRevealRound) !== String(state.currentRound)) {
    drawnRevealRound = state.currentRound;
    $('reveal-round').textContent = state.currentRound;
    $('reveal-results').innerHTML = `<div class="correct-answer">Правильно: <b>${rd.location.lat.toFixed(4)}, ${rd.location.lng.toFixed(4)}</b></div>` + state.players.map(p => {
      const a = rd.answers[p.name];
      const color = p.color || '#fff';
      return a ? `<div class="player-result"><div style="background:${color}; width:12px; height:12px; border-radius:50%; border:1px solid #fff;"></div> <b>${escapeHtml(p.name)}</b> — ${a.distance} км · +${a.score} $GEO</div>` : `<div class="player-result missed"><div style="background:${color}; width:12px; height:12px; border-radius:50%; border:1px solid #fff;"></div> <b>${escapeHtml(p.name)}</b> — не ответил (0)</div>`;
    }).join('');
    const sorted = [...state.players].sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0));
    $('reveal-scoreboard').innerHTML = sorted.map((p, i) => `<div>${i + 1}. ${escapeHtml(p.name)} — ${p.totalScore || 0} $GEO</div>`).join('');

    setTimeout(() => {
        const container = document.getElementById('reveal-map');
        if (!container) return;
        
        if (revealMap) { revealMap.remove(); revealMap = null; }

        revealMap = L.map('reveal-map', { 
            zoomControl: true, fadeAnimation: true, zoomAnimation: true, markerZoomAnimation: true, wheelDebounceTime: 150,
            minZoom: 2, maxBounds: [[-85, -180], [85, 180]], maxBoundsViscosity: 1.0
        }).setView([20, 0], 2);
        
        L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
            attribution: 'Tiles &copy; Esri', maxZoom: 18, noWrap: true, keepBuffer: 4, updateWhenIdle: false, updateWhenZooming: true
        }).addTo(revealMap);
        
        revealMap.invalidateSize();

        const correctIcon = L.divIcon({
    className: 'correct-answer-cross',
    html: '<div style="color:#ff3030; font-size:30px; font-weight:900; line-height:30px; text-shadow:0 0 3px white, 0 0 5px black;">✖</div>',
    iconSize: [30, 30],
    iconAnchor: [15, 15]
});
L.marker([rd.location.lat, rd.location.lng], { icon: correctIcon }).addTo(revealMap);

        const bounds = [[rd.location.lat, rd.location.lng]];
        
        state.players.forEach((p, index) => {
            const a = rd.answers[p.name];
            if (a && a.lat && a.lng) {
                const color = p.color || '#ffffff'; 
                
                const pIcon = L.divIcon({ 
                    className: 'custom-player-marker', 
                    html: `<div style="background-color:${color}; width:14px; height:14px; border-radius:50%; border:2px solid white; box-shadow: 0 0 6px black;"></div>`, 
                    iconSize: [14, 14], iconAnchor: [7, 7] 
                });
                
                const marker = L.marker([a.lat, a.lng], { icon: pIcon }).addTo(revealMap);
                marker.bindTooltip(p.name, { permanent: true, direction: 'right', className: 'player-tooltip', offset: [5, 0] });

                L.polyline([[rd.location.lat, rd.location.lng], [a.lat, a.lng]], { color: color, dashArray: '5,5', weight: 2 }).addTo(revealMap);
                bounds.push([a.lat, a.lng]);
            }
        });
        
        if (bounds.length > 1) {
            revealMap.fitBounds(bounds, { padding: [50, 50], maxZoom: 7, animate: false });
        } else {
            revealMap.setView(bounds[0], 5);
        }
    }, 300); 
  }

  if (state.host === playerName) {
    show('next-round-btn');
    $('next-round-btn').textContent = state.currentRound >= state.totalRounds ? 'Завершить игру' : 'Следующий раунд →';
  } else { hide('next-round-btn'); }
}

function renderFinished() {
  isMusicPlaying = false;
  stopRoundWarning();
  try { audio.pause(); } catch (e) {}
  $('music-btn').textContent = '🔇';
  $('music-play-btn').textContent = '▶️';

  const sorted = [...state.players].sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0));
  $('final-scoreboard').innerHTML = sorted.map((p, i) => {
      const color = p.color || '#fff';
      return `<div class="final-row ${i === 0 ? 'winner' : ''}"><div style="background:${color}; width:12px; height:12px; border-radius:50%; border:1px solid #000;"></div> ${i + 1}. ${escapeHtml(p.name)} — ${p.totalScore || 0} $GEO</div>`;
  }).join('');
  
  if (state.host === playerName) {
      show('play-again-btn');
      hide('wait-host-msg');
  } else {
      hide('play-again-btn');
      show('wait-host-msg');
  }
}

function buildStreetViewUrl(loc) {
  return `https://maps.google.com/maps?q=&layer=c&cbll=${loc.lat},${loc.lng}&cbp=2,${loc.zoom||0},${loc.heading||0},${loc.pitch||0},0,0&output=svembed`;
}

// МУЗЫКА
function resetMusicTimeout() {
    clearTimeout(musicHideTimeout);
    musicHideTimeout = setTimeout(() => {
        $('music-volume-container').classList.add('hidden');
    }, 2000);
}

async function toggleMusic() {
    if (!musicStarted) {
        $('music-btn').textContent = '⏳';

        try {
            if (tracks.length === 0) {
                const res = await fetch('/api/list_music.php');
                const data = await res.json();
                tracks = data.tracks;
            }

            if (!tracks || tracks.length === 0) {
                alert('На сервере не найдено MP3 файлов!');
                $('music-btn').textContent = '🔇';
                return;
            }

            shuffleTracks();

            isMusicPlaying = true;
            await playNextMusicTrack();

            musicStarted = true;

            $('music-btn').textContent = '🔊';
            $('music-play-btn').textContent = '⏸️';

        } catch (error) {
            isMusicPlaying = false;
            console.error('Ошибка запуска музыки:', error);
            $('music-btn').textContent = '🔇';
        }

    } else {
        if (isMusicPlaying) {
            audio.pause();

            $('music-btn').textContent = '🔇';
            $('music-play-btn').textContent = '▶️';

            isMusicPlaying = false;

        } else {
            isMusicPlaying = true;

            if (!warningActive && !musicTrackLoading) {
                if (audio.ended || !audio.getAttribute('src') || audio.src === 'about:blank') {
                    playNextMusicTrack().catch(e => console.warn(e));
                } else if (audio.paused) {
                    safePlay(audio);
                }
            }

            $('music-btn').textContent = '🔊';
            $('music-play-btn').textContent = '⏸️';
        }
    }

    resetMusicTimeout();
}

// ЭМОДЗИ
function renderEmojiList() {
    const list = document.getElementById('emoji-list');
    if (!list) return;
    
    // Переключаем класс сетки в зависимости от пака
    if (currentPack === 'smail') {
        list.className = 'emoji-list grid-4'; // 4 колонки
    } else {
        list.className = 'emoji-list grid-3'; // 3 колонки для gachi и deko
    }

    list.innerHTML = '';
    stickerPacks[currentPack].forEach(emoji => {
        const img = document.createElement('img');
        img.src = '/' + emoji;
        img.className = 'emoji-item';
        img.loading = 'lazy';
        img.onclick = () => {
            sendChatMessage(`[smile]${emoji}`);
            document.getElementById('emoji-picker').classList.add('hidden');
        };
        list.appendChild(img);
    });
}

$('emoji-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    const picker = $('emoji-picker');
    if (picker.classList.contains('hidden')) {
        renderEmojiList();
        picker.classList.remove('hidden');
    } else {
        picker.classList.add('hidden');
    }
});

document.querySelectorAll('.emoji-tab').forEach(tab => {
    tab.addEventListener('click', (e) => {
        e.stopPropagation();
        document.querySelectorAll('.emoji-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        currentPack = tab.dataset.pack;
        renderEmojiList();
    });
});

// ОБРАБОТЧИКИ КЛИКОВ
$('music-volume-container').addEventListener('mouseenter', () => { clearTimeout(musicHideTimeout); });
$('music-volume-container').addEventListener('mouseleave', () => { resetMusicTimeout(); });

$('music-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    const container = $('music-volume-container');
    if (container.classList.contains('hidden')) {
        container.classList.remove('hidden');
        resetMusicTimeout();
    } else {
        container.classList.add('hidden');
    }
});

$('music-play-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMusic();
});

$('music-volume').addEventListener('input', (e) => {
    musicVolume = e.target.value / 100;
    audio.volume = musicVolume;
    if (musicVolume === 0) { $('music-btn').textContent = '🔇'; }
    else if (isMusicPlaying) { $('music-btn').textContent = '🔊'; }
    resetMusicTimeout();
});

document.addEventListener('click', (e) => {
    const picker = $('emoji-picker');
    if (!picker.classList.contains('hidden') && !picker.contains(e.target) && e.target.id !== 'emoji-btn') {
        picker.classList.add('hidden');
    }
    const volumeContainer = $('music-volume-container');
    if (!volumeContainer.classList.contains('hidden') && !volumeContainer.contains(e.target) && e.target.id !== 'music-btn') {
        volumeContainer.classList.add('hidden');
    }
});

$('custom-select-trigger').addEventListener('click', (e) => {
    e.stopPropagation();
    $('custom-select-options').classList.toggle('open');
});

document.addEventListener('click', (e) => {
    const options = $('custom-select-options');
    if (options && options.classList.contains('open') && !e.target.closest('.custom-select-wrapper')) {
        options.classList.remove('open');
    }
});

$('copy-link').addEventListener('click', () => {
    const textToCopy = $('share-link').textContent;
    const textArea = document.createElement("textarea");
    textArea.value = textToCopy;
    textArea.style.position = "fixed";
    textArea.style.top = "0";
    textArea.style.left = "0";
    textArea.style.opacity = "0";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
        document.execCommand('copy');
        $('copy-link').textContent = 'Скопировано!';
    } catch (err) {
        console.error('Ошибка копирования', err);
        $('copy-link').textContent = 'Ошибка';
    }
    document.body.removeChild(textArea);
    setTimeout(() => $('copy-link').textContent = 'Копировать', 1500);
});

// ===== Боковая панель: сворачивание (ПК) / выезд (телефон) + уведомления о чате =====
const toggleBtn = document.getElementById('toggle-sidebar-btn');
const isDesktop = () => window.matchMedia('(min-width: 851px)').matches;
const isSidebarHidden = () => isDesktop()
    ? $('playing-view').classList.contains('sb-collapsed')
    : !$('side-scoreboard').classList.contains('open');

let unreadChat = 0;
function updateChatBadge() {
    const badge = $('chat-badge');
    if (!badge) return;
    badge.textContent = unreadChat > 9 ? '9+' : String(unreadChat);
    badge.classList.toggle('hidden', unreadChat === 0);
    toggleBtn.classList.toggle('has-unread', unreadChat > 0);
}
function syncSidebarBtn() {
    const hidden = isSidebarHidden();
    $('sb-icon').textContent = isDesktop() ? (hidden ? '«' : '»') : '☰';
    toggleBtn.title = isDesktop() ? (hidden ? 'Показать панель' : 'Скрыть панель') : 'Меню';
}
function markChatRead() {
    unreadChat = 0;
    updateChatBadge();
    $('chat-box').scrollTop = $('chat-box').scrollHeight;
}
function setSidebarCollapsed(collapsed) {
    $('playing-view').classList.toggle('sb-collapsed', collapsed);
    try { localStorage.setItem('sbCollapsed', collapsed ? '1' : '0'); } catch (e) {}
    if (!collapsed) markChatRead();
    syncSidebarBtn();

    setTimeout(() => {
        if (miniMap) miniMap.resize();
        refreshPanoAfterResize();
    }, 320);
}
if (toggleBtn) {
    toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isDesktop()) {
            setSidebarCollapsed(!$('playing-view').classList.contains('sb-collapsed'));
        } else {
            const open = $('side-scoreboard').classList.toggle('open');
            if (open) markChatRead();
            syncSidebarBtn();
        }
    });
    // запоминаем выбор игрока (только для ПК)
    try { if (isDesktop() && localStorage.getItem('sbCollapsed') === '1') $('playing-view').classList.add('sb-collapsed'); } catch (e) {}
    syncSidebarBtn();
    window.addEventListener('resize', syncSidebarBtn);
} else {
    console.error("Кнопка меню не найдена в HTML!");
}

// ОБРАБОТЧИКИ КНОПОК
$('start-btn').addEventListener('click', async () => { await api('api/start_game.php', { lobby_id: lobbyId, player_name: playerName }); poll(); });
$('submit-btn').addEventListener('click', async () => { if (!myGuess) return; $('submit-btn').disabled = true; await api('api/submit_answer.php', { lobby_id: lobbyId, player_name: playerName, lat: myGuess.lat, lng: myGuess.lng }); poll(); });
$('next-round-btn').addEventListener('click', async () => { await api('api/next_round.php', { lobby_id: lobbyId, player_name: playerName }); poll(); });
$('play-again-btn').addEventListener('click', async () => { await api('api/restart_game.php', { lobby_id: lobbyId, player_name: playerName }); poll(); });
$('leave-game-btn').addEventListener('click', () => { location.replace('/');; });

$('alarm-btn').addEventListener('click', async () => {
    if (!state || state.status !== 'playing') return;

    const elapsedMs = (Date.now() + serverTimeOffset) - state.roundStartedAt;
    const remaining = Math.max(0, state.timeLimit - Math.floor(elapsedMs / 1000));
    if (remaining <= 20) {
        updateAlarmButtonByTime(remaining);
        return;
    }

    $('alarm-btn').disabled = true;
    $('alarm-btn').textContent = "⏳ Загрузка...";

    await api('api/send_chat.php', { lobby_id: lobbyId, player_name: playerName, text: "ЗАПРОС_АЛАРМ" });
    const data = await api('api/skip_location.php', { lobby_id: lobbyId, player_name: playerName });

    if (data.error) {
        alert(data.error);

        const elapsedMs2 = (Date.now() + serverTimeOffset) - state.roundStartedAt;
        const remaining2 = Math.max(0, state.timeLimit - Math.floor(elapsedMs2 / 1000));

        if (remaining2 > 20) {
            $('alarm-btn').disabled = false;
            $('alarm-btn').textContent = "🚨 Alarm!! (Скип)";
        } else {
            $('alarm-btn').dataset.lateDisabled = '1';
            $('alarm-btn').disabled = true;
            $('alarm-btn').textContent = "🚨 Alarm недоступен";
        }
        return;
    }

    poll();
});

$('fifty-btn').addEventListener('click', async () => {
    if (!state || !state.roundData || !state.roundData.location) return;
    await api('api/send_chat.php', { lobby_id: lobbyId, player_name: playerName, text: "ЗАПРОС_50_50" });
    
    const loc = state.roundData.location;
    const isLat = Math.random() > 0.5;
    
    if (isLat) {
        const dir = loc.lat > 0 ? 'С.Ш.' : 'Ю.Ш.';
        $('fifty-btn').textContent = `Широта: ${Math.abs(loc.lat).toFixed(2)}° ${dir}`;
    } else {
        const dir = loc.lng > 0 ? 'В.Д.' : 'З.Д.';
        $('fifty-btn').textContent = `Долгота: ${Math.abs(loc.lng).toFixed(2)}° ${dir}`;
    }
    $('fifty-btn').disabled = true;
    poll();
});

async function sendChatMessage(text) {
    if (!text || text.trim() === '') return;
    await api('api/send_chat.php', { lobby_id: lobbyId, player_name: playerName, text: text });
    poll();
}

// «Помощь друга»: одно нажатие на игрока за раунд. Запоминаем в sessionStorage, чтобы перезагрузка страницы не сбрасывала.
function helpUsedNow() {
    try { return sessionStorage.getItem('helpUsed:' + lobbyId) === lastRoundKey; } catch (e) { return false; }
}
function syncHelpBtn() {
    $('help-btn').disabled = helpUsedNow();
}
$('help-btn').addEventListener('click', async () => {
    if (!state || state.status !== 'playing' || helpUsedNow()) return;
    try { sessionStorage.setItem('helpUsed:' + lobbyId, lastRoundKey); } catch (e) {}
    syncHelpBtn();
    await sendChatMessage("ЗАПРОС_ПОМОЩИ");
});

$('chat-send-btn').addEventListener('click', () => {
    const text = $('chat-input').value;
    $('chat-input').value = '';
    sendChatMessage(text);
});

$('chat-input').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        const text = $('chat-input').value;
        $('chat-input').value = '';
        sendChatMessage(text);
    }
});

// ВВОД НАСТРОЕК
function bindSetting(id, key, parse) { 
  $(id).addEventListener('change', async () => {
    const val = parse ? parse($(id)) : $(id).value;
    if (key === 'totalRounds') state.totalRounds = parseInt(val);
    if (key === 'timeLimit') state.timeLimit = parseInt(val);
    if (key === 'mapId') state.mapId = val;
    await api('api/update_settings.php', { lobby_id: lobbyId, player_name: playerName, [key]: val });
    poll();
  }); 
}

bindSetting('map-select', 'mapId'); 
$('rounds-input').addEventListener('change', async (e) => {
    let val = parseInt(e.target.value) || 1;
    
    if (state.noRepeat && val > state.availableLocationsCount) {
        // Уведомление только если локации полностью закончились
        if (state.availableLocationsCount <= 0) {
            alert('На этой карте больше нет уникальных локаций. Выберите другую карту.');
        }
        // Плавно корректируем значение в поле (без выскакивающего окна)
        val = state.availableLocationsCount > 0 ? state.availableLocationsCount : 1;
    }
    
    if (val < 1) val = 1;
    e.target.value = val; 
    
    state.totalRounds = val;
    await api('api/update_settings.php', { lobby_id: lobbyId, player_name: playerName, totalRounds: val });
    poll();
});
bindSetting('time-select', 'timeLimit', el => el.value);

$('norepeat-check').addEventListener('change', async () => { 
    state.noRepeat = $('norepeat-check').checked;
    await api('api/update_settings.php', { lobby_id: lobbyId, player_name: playerName, noRepeat: $('norepeat-check').checked ? '1' : '0' }); 
    poll(); 
});

// ВИКТОРИНА (ЛОББИ)
function renderTriviaQuestion(question) {
    const qText = document.getElementById('trivia-question');
    const flagsContainer = document.getElementById('flags-container');
    const msg = document.getElementById('results-msg');
    
    qText.textContent = question.q; 
    msg.textContent = ""; 
    flagsContainer.innerHTML = "";
    
question.options.forEach(countryCode => {
    const btn = document.createElement('div');
    btn.className = 'flag-btn';

    btn.innerHTML = `<img src="/${countryCode}.png" alt="${countryCode}">`;

    btn.onclick = () => submitTriviaAnswer(countryCode);
    flagsContainer.appendChild(btn);
});
}

function submitTriviaAnswer(countryCode) {
    if (!state || state.status !== 'waiting') return;
    if (state.triviaStatus === 'reveal') return; 
    if (state.triviaAnswers && state.triviaAnswers[playerName]) return; 

    api('api/submit_trivia.php', { lobby_id: lobbyId, player_name: playerName, answer: countryCode })
        .then(() => poll());
}

function updateTriviaTimer(startedAt) {
    const timerEl = document.getElementById('trivia-timer');
    if (!timerEl) return;
    
    if (state.triviaStatus === 'reveal') {
        timerEl.querySelector('span').textContent = "0";
        timerEl.style.background = `conic-gradient(#ffd166 0%, transparent 0)`;
        return;
    }

    const elapsedMs = Date.now() - startedAt;
    const remaining = Math.max(0, 15 - Math.floor(elapsedMs / 1000));
    
    timerEl.querySelector('span').textContent = remaining;
    const percentage = (remaining / 15) * 100;
    const color = remaining > 5 ? '#e94560' : '#ffd166';
    timerEl.style.background = `conic-gradient(${color} ${percentage}%, transparent 0)`;
}

function updateTriviaUI(currentQuestion) {
    const flagsContainer = document.getElementById('flags-container');
    const btns = flagsContainer.querySelectorAll('.flag-btn');
    if (btns.length === 0) return;

    const myAnswer = state.triviaAnswers ? state.triviaAnswers[playerName] : null;
    const msg = document.getElementById('results-msg');
    const isReveal = state.triviaStatus === 'reveal';

    if (myAnswer || isReveal) {
        btns.forEach(btn => {
            btn.style.pointerEvents = 'none';
            const code = btn.querySelector('img').src.split('/').pop().split('.')[0];
            if (code === currentQuestion.correct) {
                btn.classList.add('correct');
            } else if (code === myAnswer) {
                btn.classList.add('wrong');
            }
        });
        
        if (isReveal) {
            if (!myAnswer) {
                msg.textContent = "Время вышло! ⏰";
                msg.style.color = "#ffd166";
            } else if (myAnswer === currentQuestion.correct) {
                msg.textContent = "Верно! 🎉";
                msg.style.color = "#2ecc71";
            } else {
                msg.textContent = "Не угадал! 😢";
                msg.style.color = "#e94560";
            }
        } else {
            if (myAnswer === currentQuestion.correct) {
                msg.textContent = "Верно! Ждем остальных... 🎉";
                msg.style.color = "#2ecc71";
            } else {
                msg.textContent = "Не угадал! Ждем остальных... 😢";
                msg.style.color = "#e94560";
            }
        }
    } else {
        btns.forEach(btn => {
            btn.style.pointerEvents = 'auto';
            btn.classList.remove('correct', 'wrong');
        });
        msg.textContent = "";
    }
}

setInterval(() => {
    if (state && state.status === 'waiting' && state.triviaStartedAt) {
        updateTriviaTimer(state.triviaStartedAt);
    }
}, 200);

$('close-sidebar-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    $('side-scoreboard').classList.remove('open');
});

window.addEventListener('resize', () => {
    if (miniMap) {
        setTimeout(() => { miniMap.resize(); }, 200);
    }
});

join();
});