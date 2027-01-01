/* Vibe-Foco /tv-ancient — Pure ES5 TV Client (Chrome 63 / Tizen 5.0 / webOS 4+ compatible)
 * Strict ES5 syntax only (zero optional chaining, nullish coalescing, or modern ES2020 operators).
 */
(function () {
  'use strict';

  var TV_SESSION_KEY = 'vibe_foco_tv_session_v1';
  var CLIENT_VERSION = '3.1.0';

  function getActiveTeams(snap) {
    if (snap && snap.activeTeamIds && snap.activeTeamIds.length >= 2) {
      return snap.activeTeamIds;
    }
    return ['A', 'B'];
  }

  function getRoundTeamWords(r, tid) {
    if (!r) return [];
    if (r.wordsByTeam && r.wordsByTeam[tid]) return r.wordsByTeam[tid];
    if (tid === 'A') return r.wordsA || [];
    if (tid === 'B') return r.wordsB || [];
    return [];
  }

  function getRoundTeamWordCount(r, tid) {
    if (!r) return 0;
    if (r.wordCountsByTeam && typeof r.wordCountsByTeam[tid] === 'number') {
      return r.wordCountsByTeam[tid];
    }
    if (tid === 'A') return r.wordCountA || 0;
    if (tid === 'B') return r.wordCountB || 0;
    return 0;
  }

  var TEAM_COLORS = {
    teal: { primary: '#0EA5B7', secondary: '#06B6D4', textOnPrimary: '#FFFFFF' },
    tangerine: { primary: '#F97316', secondary: '#FB923C', textOnPrimary: '#FFFFFF' },
    magenta: { primary: '#EC4899', secondary: '#F472B6', textOnPrimary: '#FFFFFF' },
    cobalt: { primary: '#3B82F6', secondary: '#60A5FA', textOnPrimary: '#FFFFFF' },
    emerald: { primary: '#10B981', secondary: '#34D399', textOnPrimary: '#FFFFFF' },
    crimson: { primary: '#EF4444', secondary: '#F87171', textOnPrimary: '#FFFFFF' },
    violet: { primary: '#8B5CF6', secondary: '#A78BFA', textOnPrimary: '#FFFFFF' },
    amber: { primary: '#D97706', secondary: '#F59E0B', textOnPrimary: '#FFFFFF' }
  };

  var DEVICE_EMOJIS = {
    fox: '🦊',
    octopus: '🐙',
    rocket: '🚀',
    pizza: '🍕',
    cactus: '🌵',
    unicorn: '🦄',
    robot: '🤖',
    frog: '🐸',
    taco: '🌮',
    dino: '🦖',
    ghost: '👻',
    owl: '🦉',
    lightning: '⚡',
    cat: '🐱',
    dog: '🐶',
    penguin: '🐧',
    donut: '🍩',
    alien: '👽',
    monkey: '🐵',
    butterfly: '🦋',
    pineapple: '🍍',
    guitar: '🎸',
    shark: '🦈',
    star: '🌟'
  };

  var VARIANT_LABELS = {
    thumb: 'Miniatura',
    eco: 'Econômico 720p',
    hd: 'Full HD 1080p',
    uhd: 'Ultra 4K',
    original: 'Original'
  };

  var ALL_SFX = [
    'countdown-tick',
    'countdown-go',
    'round-end-buzzer',
    'word-approved',
    'word-blocked',
    'word-corrected',
    'antimatter-clash',
    'point-pop',
    'roulette-tick',
    'emote-pop',
    'victory-fanfare'
  ];

  var rootEl = document.getElementById('ancient-root');
  var emotesLayer = document.getElementById('ancient-emotes-layer');
  var audioPill = document.getElementById('ancient-audio-pill');
  var fsBtn = document.getElementById('ancient-fs-btn');

  var state = {
    code: null,
    snapshot: null,
    statusError: null,
    socket: null,
    timerInterval: null,
    awardsTimer: null,
    awardsPage: 0,
    awardsResetKey: '',
    emoteCount: 0,
    preloadCache: {},
    preloadStatus: null,
    preloadRunId: 0,
    lastPreloadKey: '',
    lastPreloadEmittedKey: '',
    lastFanfareKey: '',
    renderedPlayingKey: '',
    clockOffsetMs: 0,
    dismissedVersion: null
  };

  function showUpdateBanner(serverVersion) {
    if (!serverVersion || serverVersion === CLIENT_VERSION || state.dismissedVersion === serverVersion) {
      return;
    }
    var existing = document.getElementById('ancient-update-banner');
    if (existing) return;
    var bar = document.createElement('div');
    bar.id = 'ancient-update-banner';
    bar.className = 'update-banner';
    bar.setAttribute('data-testid', 'ancient-update-banner');
    bar.innerHTML =
      '<span>🔄 Nova versão disponível (v' +
      escapeHtml(serverVersion) +
      ') — esta TV está na v' +
      escapeHtml(CLIENT_VERSION) +
      '.</span>' +
      '<button id="btn-ancient-reload" type="button" class="update-banner-btn">Atualizar agora</button>';
    document.body.appendChild(bar);
    var reloadBtn = document.getElementById('btn-ancient-reload');
    if (reloadBtn) {
      reloadBtn.addEventListener('click', function () {
        window.location.reload();
      });
    }
  }

  function checkServerVersion() {
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', '/health?_=' + Date.now(), true);
      xhr.onload = function () {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            var data = JSON.parse(xhr.responseText);
            if (data && data.version) showUpdateBanner(String(data.version));
          } catch (_e) { /* ignore */ }
        }
      };
      xhr.send();
    } catch (_e) { /* ignore */ }
  }

  function serverNowMs() {
    return Date.now() + state.clockOffsetMs;
  }

  /* ===== PROPORTIONAL DPI-INDEPENDENT ROOT SCALING ===== */
  function syncRootScale() {
    var vw = window.innerWidth || 1280;
    var vh = window.innerHeight || 720;
    var px = Math.min(vw * 0.0125, vh * 0.02222);
    if (px < 13) px = 13;
    if (px > 48) px = 48;
    document.documentElement.style.fontSize = px.toFixed(2) + 'px';
  }
  syncRootScale();
  window.addEventListener('resize', syncRootScale);

  /* ===== UTILITIES ===== */
  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeCode(val) {
    return String(val || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6);
  }

  function getColor(colorId) {
    return TEAM_COLORS[colorId] || TEAM_COLORS.teal;
  }

  function getEmoji(iconId) {
    return DEVICE_EMOJIS[iconId] || '🦊';
  }

  function loadTvSession() {
    try {
      var raw = window.localStorage.getItem(TV_SESSION_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (parsed && parsed.code && parsed.tvToken) return parsed;
    } catch (_e) {
      // Ignore storage errors
    }
    return null;
  }

  function saveTvSession(sess) {
    try {
      window.localStorage.setItem(TV_SESSION_KEY, JSON.stringify(sess));
    } catch (_e) {
      // Ignore storage errors
    }
  }

  function clearTvSession() {
    try {
      window.localStorage.removeItem(TV_SESSION_KEY);
    } catch (_e) {
      // Ignore storage errors
    }
  }

  function buildVariantUrl(baseUrl, variant) {
    var clean = String(baseUrl || '').split('?')[0];
    return clean + '?variant=' + encodeURIComponent(variant);
  }

  /* Viewport-only automatic resolution (respects manual Host override) */
  function resolveVariant(qualitySetting) {
    if (qualitySetting && qualitySetting !== 'auto') {
      return qualitySetting;
    }
    var sw = (window.screen && window.screen.width) || 0;
    var iw = window.innerWidth || 1280;
    var dpr = window.devicePixelRatio || 1;
    if (dpr < 1) dpr = 1;
    if (dpr > 2) dpr = 2;
    var effW = Math.max(sw, iw) * dpr;
    if (effW <= 1366) return 'eco';
    if (effW <= 2200) return 'hd';
    return 'uhd';
  }

  function formatClock(sec) {
    if (sec < 0) sec = 0;
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return m + ':' + (s < 10 ? '0' + s : String(s));
  }

  function parseRoomCodeFromPath() {
    var p = (window.location.pathname || '').replace(/\/+$/, '');
    var m = /^\/tv-ancient\/([a-zA-Z0-9]{6})$/.exec(p);
    return m ? m[1].toUpperCase() : null;
  }

  /* ===== ES5 AUDIO ENGINE (Web Audio SFX Cache + Persistent BGM) ===== */
  var audio = (function () {
    var SILENT_WAV =
      'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
    var unlocked = false;
    var blocked = false;
    var currentMode = 'none';
    var pausedForGame = false;
    var currentUrl = null;
    var bgmEl = null;
    var audioCtx = null;
    var sfxBuffers = {};
    var sfxLoaded = false;
    var playlistsReady = false;
    var playlists = {
      lobby: ['/audio/bgm-lobby.mp3'],
      round: ['/audio/bgm-round.mp3']
    };
    var queues = { lobby: [], round: [] };
    var lastPlayed = { lobby: null, round: null };
    var retries = 0;

    function updatePill() {
      if (!audioPill) return;
      if (blocked) {
        audioPill.className = 'audio-pill';
      } else {
        audioPill.className = 'audio-pill hidden';
      }
    }

    function shuffle(arr, avoid) {
      var copy = arr.slice();
      for (var i = copy.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = copy[i];
        copy[i] = copy[j];
        copy[j] = tmp;
      }
      if (copy.length > 1 && avoid && copy[0] === avoid) {
        var k = 1 + Math.floor(Math.random() * (copy.length - 1));
        var t2 = copy[0];
        copy[0] = copy[k];
        copy[k] = t2;
      }
      return copy;
    }

    function ensureCtx() {
      if (audioCtx) {
        if (audioCtx.state === 'suspended' && audioCtx.resume) {
          try {
            audioCtx.resume();
          } catch (_e) { /* ignore */ }
        }
        return audioCtx;
      }
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      try {
        audioCtx = new Ctx();
      } catch (_e) {
        audioCtx = null;
      }
      return audioCtx;
    }

    function preloadSfx() {
      if (sfxLoaded) return;
      var ctx = ensureCtx();
      if (!ctx || !ctx.decodeAudioData) return;
      sfxLoaded = true;
      for (var i = 0; i < ALL_SFX.length; i++) {
        (function (name) {
          var xhr = new XMLHttpRequest();
          xhr.open('GET', '/audio/' + name + '.mp3', true);
          xhr.responseType = 'arraybuffer';
          xhr.onload = function () {
            if (xhr.status >= 200 && xhr.status < 300 && xhr.response && audioCtx) {
              try {
                audioCtx.decodeAudioData(
                  xhr.response.slice(0),
                  function (buf) {
                    sfxBuffers[name] = buf;
                  },
                  function () {}
                );
              } catch (_e) { /* ignore */ }
            }
          };
          try {
            xhr.send();
          } catch (_e) { /* ignore */ }
        })(ALL_SFX[i]);
      }
    }

    function ensureBgm() {
      if (bgmEl) return bgmEl;
      try {
        bgmEl = new Audio();
        bgmEl.preload = 'auto';
        bgmEl.onended = function () {
          if (currentMode !== 'none' && playlists[currentMode].length > 1) {
            retries = 0;
            playNext(currentMode);
          }
        };
        bgmEl.onerror = function () {
          if (currentMode === 'none' || !currentUrl) return;
          if (retries < 2 && playlists[currentMode].length > 1) {
            retries += 1;
            playNext(currentMode);
          }
        };
        bgmEl.onplaying = function () {
          blocked = false;
          updatePill();
        };
      } catch (_e) {
        bgmEl = null;
      }
      return bgmEl;
    }

    function nextTrack(scene) {
      var list = playlists[scene];
      if (!list || list.length === 0) return '/audio/bgm-' + scene + '.mp3';
      if (list.length === 1) return list[0];
      if (queues[scene].length === 0) {
        queues[scene] = shuffle(list, lastPlayed[scene]);
      }
      var url = queues[scene].shift();
      lastPlayed[scene] = url;
      return url;
    }

    function isAutoplayErr(err) {
      if (!err) return false;
      if (err.name === 'NotAllowedError') return true;
      return /NotAllowedError|not allowed|user gesture|autoplay/i.test(String(err));
    }

    function playNext(scene) {
      if (currentMode !== scene || pausedForGame) return;
      var el = ensureBgm();
      if (!el) return;
      var url = nextTrack(scene);
      currentUrl = url;
      function attempt(allowRetry) {
        if (currentMode !== scene || currentUrl !== url || pausedForGame) return;
        try {
          var p = el.play();
          if (p && typeof p.then === 'function') {
            p.then(function () {
              blocked = false;
              updatePill();
            }).catch(function (err) {
              if (isAutoplayErr(err)) {
                blocked = true;
                updatePill();
                return;
              }
              if (allowRetry && currentMode === scene && currentUrl === url && !pausedForGame) {
                var onReady = function () {
                  el.removeEventListener('canplay', onReady);
                  attempt(false);
                };
                el.addEventListener('canplay', onReady);
              }
            });
          }
        } catch (_e) { /* ignore */ }
      }
      try {
        el.loop = playlists[scene].length <= 1;
        el.volume = scene === 'lobby' ? 0.34 : 0.42;
        el.src = url;
        if (el.load) el.load();
      } catch (_e) { /* ignore */ }
      attempt(true);
    }

    function loadPlaylists() {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', '/api/audio/tracks', true);
      xhr.onload = function () {
        playlistsReady = true;
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            var data = JSON.parse(xhr.responseText);
            if (data && data.lobby && data.lobby.length) {
              playlists.lobby = [];
              for (var i = 0; i < data.lobby.length; i++) {
                if (data.lobby[i].url) playlists.lobby.push(data.lobby[i].url);
              }
              queues.lobby = [];
            }
            if (data && data.round && data.round.length) {
              playlists.round = [];
              for (var j = 0; j < data.round.length; j++) {
                if (data.round[j].url) playlists.round.push(data.round[j].url);
              }
              queues.round = [];
            }
          } catch (_e) { /* ignore */ }
        }
        if (currentMode !== 'none' && (!currentUrl || currentUrl.indexOf('/audio/bgm-') === 0)) {
          retries = 0;
          playNext(currentMode);
        }
      };
      xhr.onerror = function () {
        playlistsReady = true;
        if (currentMode !== 'none' && !currentUrl && !pausedForGame) {
          retries = 0;
          playNext(currentMode);
        }
      };
      try {
        xhr.send();
      } catch (_e) {
        playlistsReady = true;
        if (currentMode !== 'none' && !currentUrl && !pausedForGame) {
          retries = 0;
          playNext(currentMode);
        }
      }
    }

    function unlock() {
      unlocked = true;
      blocked = false;
      updatePill();
      ensureCtx();
      preloadSfx();
      var el = ensureBgm();
      if (currentMode !== 'none' && !pausedForGame) {
        if (currentUrl && el && el.paused) {
          try {
            var p = el.play();
            if (p && typeof p.catch === 'function') {
              p.catch(function (err) {
                if (isAutoplayErr(err)) {
                  blocked = true;
                  updatePill();
                }
              });
            }
          } catch (_e) { /* ignore */ }
        } else if (!currentUrl && playlistsReady) {
          playNext(currentMode);
        }
        return;
      }
      // Bless persistent <audio> element synchronously during initial TV click gesture
      if (el && !currentUrl && !el.src) {
        try {
          el.src = SILENT_WAV;
          el.volume = 0;
          var prime = el.play();
          if (prime && typeof prime.then === 'function') {
            prime.then(function () {
              if (currentMode === 'none' && !currentUrl) {
                el.pause();
              }
            }).catch(function () { /* ignore */ });
          }
        } catch (_e) { /* ignore */ }
      }
    }

    function pauseBgm() {
      pausedForGame = true;
      if (bgmEl) {
        try {
          bgmEl.pause();
        } catch (_e) { /* ignore */ }
      }
    }

    function setBgm(mode) {
      var wasPaused = pausedForGame;
      if (mode === 'none') {
        pausedForGame = false;
        currentMode = 'none';
        currentUrl = null;
        if (bgmEl) {
          try {
            bgmEl.pause();
          } catch (_e) { /* ignore */ }
        }
        return;
      }
      if (currentMode === mode) {
        if (wasPaused) {
          pausedForGame = false;
          if (bgmEl && currentUrl) {
            try {
              bgmEl.volume = mode === 'lobby' ? 0.34 : 0.42;
              var rp = bgmEl.play();
              if (rp && typeof rp.catch === 'function') {
                rp.catch(function (err) {
                  if (isAutoplayErr(err)) {
                    blocked = true;
                    updatePill();
                  } else {
                    playNext(mode);
                  }
                });
              }
            } catch (_e) {
              playNext(mode);
            }
          } else if (playlistsReady) {
            playNext(mode);
          }
        }
        return;
      }
      pausedForGame = false;
      currentMode = mode;
      if (playlistsReady) {
        retries = 0;
        playNext(mode);
      }
    }

    function playSfx(name) {
      if (!unlocked) return;
      var vol = name === 'round-end-buzzer' ? 0.95 : 0.72;
      if (sfxBuffers[name] && audioCtx) {
        try {
          var src = audioCtx.createBufferSource();
          var gain = audioCtx.createGain();
          src.buffer = sfxBuffers[name];
          gain.gain.setValueAtTime(vol, audioCtx.currentTime);
          src.connect(gain);
          gain.connect(audioCtx.destination);
          src.start(0);
          return;
        } catch (_e) { /* ignore */ }
      }
      try {
        var el = new Audio('/audio/' + name + '.mp3');
        el.volume = vol;
        var p = el.play();
        if (p && typeof p.catch === 'function') {
          p.catch(function () {});
        }
      } catch (_e) { /* ignore */ }
    }

    loadPlaylists();

    return {
      unlock: unlock,
      pauseBgm: pauseBgm,
      setBgm: setBgm,
      playSfx: playSfx
    };
  })();

  function onFirstGesture() {
    audio.unlock();
  }
  window.addEventListener('click', onFirstGesture);
  window.addEventListener('keydown', onFirstGesture);
  if (audioPill) {
    audioPill.addEventListener('click', function () {
      audio.unlock();
    });
  }

  /* ===== FULLSCREEN BUTTON ===== */
  function isAncientFullscreenSupported() {
    var ua = (navigator && navigator.userAgent) || '';
    if (/iPhone|iPod/i.test(ua)) return false;
    var el = document.documentElement;
    var hasMethod =
      Boolean(el && (typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function'));
    if (!hasMethod) return false;
    var hasStd = typeof document.fullscreenEnabled === 'boolean';
    var hasWebkit = typeof document.webkitFullscreenEnabled === 'boolean';
    if (hasStd || hasWebkit) {
      return document.fullscreenEnabled === true || document.webkitFullscreenEnabled === true;
    }
    return true;
  }

  if (fsBtn) {
    if (!isAncientFullscreenSupported()) {
      fsBtn.style.display = 'none';
    } else {
      fsBtn.addEventListener('click', function () {
        var doc = document;
        var el = doc.documentElement;
        if (doc.fullscreenElement || doc.webkitFullscreenElement) {
          if (doc.exitFullscreen) doc.exitFullscreen();
          else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen();
        } else {
          if (el.requestFullscreen) el.requestFullscreen();
          else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
        }
      });
    }
  }

  /* ===== LOW-MEMORY IMAGE PRELOADER (ACTIVE + MAX 2 UPCOMING) ===== */
  function publishPreloadStatus(snap, variant) {
    if (!snap || snap.phase === 'LOBBY' || snap.phase === 'GAME_OVER') return;
    var selected = snap.settings.selectedImageIds || [];
    var activeId = snap.currentRound ? snap.currentRound.imageId : null;
    var preloaded = 0;
    for (var i = 0; i < selected.length; i++) {
      var entry = state.preloadCache[selected[i]];
      if (entry && entry.variant === variant && entry.ready) preloaded += 1;
    }
    var activeEntry = activeId ? state.preloadCache[activeId] : null;
    var activeReady = !activeId || Boolean(activeEntry && activeEntry.variant === variant && activeEntry.ready);
    var status = {
      activeImageId: activeId,
      activePercent: activeReady ? 100 : (activeEntry && activeEntry.variant === variant ? activeEntry.percent : 15),
      activeReady: activeReady,
      preloadedCount: preloaded,
      totalSelectedCount: selected.length,
      resolvedVariant: variant
    };
    state.preloadStatus = status;
    var emittedKey =
      String(status.activeImageId) +
      ':' +
      status.activePercent +
      ':' +
      status.activeReady +
      ':' +
      status.preloadedCount +
      ':' +
      status.totalSelectedCount +
      ':' +
      status.resolvedVariant;
    if (emittedKey !== state.lastPreloadEmittedKey) {
      state.lastPreloadEmittedKey = emittedKey;
      if (state.socket && state.socket.connected) {
        state.socket.emit('tv:preloadStatus', status);
      }
    }
    var barText = document.getElementById('ancient-preload-text');
    var barFill = document.getElementById('ancient-preload-fill');
    if (barText && barFill) {
      barText.textContent = status.activeReady
        ? 'Cena pronta • ' + (VARIANT_LABELS[variant] || variant)
        : 'Pré-carregando cena... ' + status.activePercent + '%';
      barFill.style.width = Math.max(8, status.activePercent) + '%';
    }
  }

  function runPreloader(snap) {
    if (!snap || snap.phase === 'LOBBY' || snap.phase === 'GAME_OVER') {
      state.preloadCache = {};
      state.preloadStatus = null;
      state.lastPreloadKey = '';
      state.lastPreloadEmittedKey = '';
      return;
    }
    var variant = resolveVariant(snap.settings.tvImageQuality);
    var activeId = snap.currentRound ? snap.currentRound.imageId : null;
    var preloadKey =
      snap.code +
      '|' +
      variant +
      '|' +
      (activeId || '') +
      '|' +
      (snap.settings.selectedImageIds || []).join(',') +
      '|' +
      (snap.usedImageIds || []).join(',');
    if (preloadKey === state.lastPreloadKey) {
      return;
    }
    state.lastPreloadKey = preloadKey;

    var assetMap = {};
    for (var i = 0; i < snap.availableImages.length; i++) {
      assetMap[snap.availableImages[i].id] = snap.availableImages[i];
    }
    var usedMap = {};
    for (var u = 0; u < snap.usedImageIds.length; u++) {
      usedMap[snap.usedImageIds[u]] = true;
    }

    var queue = [];
    var seen = {};
    if (activeId && assetMap[activeId]) {
      queue.push(assetMap[activeId]);
      seen[activeId] = true;
    }
    var upcoming = 0;
    for (var s = 0; s < snap.settings.selectedImageIds.length; s++) {
      var id = snap.settings.selectedImageIds[s];
      if (seen[id] || usedMap[id]) continue;
      if (upcoming >= 2) break;
      if (assetMap[id]) {
        queue.push(assetMap[id]);
        seen[id] = true;
        upcoming += 1;
      }
    }

    var runId = ++state.preloadRunId;
    publishPreloadStatus(snap, variant);

    function nextInQueue(idx) {
      if (runId !== state.preloadRunId || idx >= queue.length) return;
      var asset = queue[idx];
      var existing = state.preloadCache[asset.id];
      if (existing && existing.variant === variant && existing.ready) {
        nextInQueue(idx + 1);
        return;
      }
      state.preloadCache[asset.id] = { variant: variant, ready: false, percent: 25 };
      publishPreloadStatus(snap, variant);
      var img = new Image();
      img.onload = img.onerror = function () {
        if (runId !== state.preloadRunId) return;
        state.preloadCache[asset.id] = { variant: variant, ready: true, percent: 100 };
        publishPreloadStatus(snap, variant);
        nextInQueue(idx + 1);
      };
      img.src = buildVariantUrl(asset.url, variant);
    }
    nextInQueue(0);
  }

  /* ===== PURE X/Y FLOATING EMOTE BURST ===== */
  function spawnEmote(emote) {
    if (!emotesLayer) return;
    while (emotesLayer.children.length >= 8) {
      emotesLayer.removeChild(emotesLayer.firstChild);
    }
    var el = document.createElement('div');
    el.className = 'ancient-emote';
    el.setAttribute('data-testid', 'ancient-floating-emote');
    el.setAttribute('aria-label', emote.label || '');
    el.style.left = Math.round(8 + Math.random() * 80) + '%';
    var dx = Math.round((Math.random() - 0.5) * 70);
    el.style.setProperty('--emote-dx', dx + 'px');
    var dur = (2.8 + Math.random() * 0.6).toFixed(2);
    el.style.animationDuration = dur + 's';
    el.textContent = emote.emoji || '🔥';
    emotesLayer.appendChild(el);
    window.setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, Math.round(parseFloat(dur) * 1000) + 250);
  }

  /* ===== TIMER HELPERS ===== */
  function clearTimers() {
    if (state.timerInterval) {
      window.clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
    if (state.awardsTimer) {
      window.clearInterval(state.awardsTimer);
      state.awardsTimer = null;
    }
  }

  function startIsolatedTimer(round, isGrace, isCountdown) {
    if (state.timerInterval) {
      window.clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
    function tick() {
      var ms = round.phaseEndsAt ? Math.max(0, round.phaseEndsAt - serverNowMs()) : round.remainingMs;
      var sec = Math.ceil(ms / 1000);
      if (isCountdown) {
        var cEl = document.getElementById('ancient-countdown-val');
        if (cEl) cEl.textContent = sec > 0 ? String(sec) : 'JÁ!';
        return;
      }
      var tEl = document.getElementById('ancient-timer-val');
      if (tEl) {
        tEl.textContent = isGrace ? sec + 's' : formatClock(sec);
        if (isGrace || sec <= 10) {
          tEl.className = 'timer-box timer-danger';
        } else if (sec <= 30) {
          tEl.className = 'timer-box timer-warn';
        } else {
          tEl.className = 'timer-box';
        }
      }
      var gEl = document.getElementById('ancient-grace-sec');
      if (gEl) gEl.textContent = sec + 's';
    }
    tick();
    state.timerInterval = window.setInterval(tick, 200);
  }

  /* ===== RENDERERS FOR ALL PHASES ===== */
  function renderHome(errorMsg) {
    clearTimers();
    audio.setBgm('none');
    var saved = loadTvSession();
    var html =
      '<div class="center-screen">' +
      '<div class="card center-card">' +
      '<img src="/brand/logo.svg" alt="Vibe-Foco" class="brand-logo" />' +
      '<span class="badge badge-teal">Modo TV Clássico • Smart TVs Antigas</span>' +
      '<h1 class="title-lg" style="margin-top:0.5rem;">Tela Principal na TV</h1>' +
      '<p class="muted-text">Versão leve compatível com navegadores antigos (Tizen / Chrome 63). Todo o controle vai para o celular do anfitrião.</p>' +
      (errorMsg ? '<div class="error-box">' + escapeHtml(errorMsg) + '</div>' : '') +
      '<button id="btn-ancient-create" type="button" class="btn" data-testid="ancient-start-tv">📺 Criar Nova Sala na TV</button>' +
      (saved
        ? '<button id="btn-ancient-reconnect" type="button" class="btn btn-secondary">↻ Reconectar à sala ' +
          escapeHtml(saved.code) +
          '</button>'
        : '') +
      '<form id="form-ancient-recover" class="recover-row">' +
      '<input id="input-ancient-code" class="input-code" type="text" maxlength="6" placeholder="CÓDIGO (6 CARACTERES)" />' +
      '<button type="submit" class="btn btn-gold">Abrir</button>' +
      '</form>' +
      '<p class="muted-text" style="font-size:0.78rem;margin-top:1rem;">Idealizado por Augusto Massini Pinto • Músicas: Kevin MacLeod (CC BY 4.0, normalizadas -16 LUFS) • Créditos completos em /credits • versão ' + escapeHtml(CLIENT_VERSION) + '</p>' +
      '</div></div>';

    rootEl.innerHTML = html;

    var createBtn = document.getElementById('btn-ancient-create');
    if (createBtn) {
      createBtn.focus();
      createBtn.addEventListener('click', function () {
        audio.unlock();
        createBtn.disabled = true;
        createBtn.textContent = 'Abrindo sala...';
        var xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/rooms', true);
        xhr.onload = function () {
          try {
            var data = JSON.parse(xhr.responseText);
            if (xhr.status >= 200 && xhr.status < 300 && data.code) {
              saveTvSession({ code: data.code, tvToken: data.tvToken });
              navigateToRoom(data.code);
              return;
            }
            renderHome((data && data.message) || 'Não foi possível criar a sala.');
          } catch (_e) {
            renderHome('Erro ao ler resposta do servidor.');
          }
        };
        xhr.onerror = function () {
          renderHome('Falha ao conectar ao servidor.');
        };
        xhr.send();
      });
    }

    var reconnBtn = document.getElementById('btn-ancient-reconnect');
    if (reconnBtn && saved) {
      reconnBtn.addEventListener('click', function () {
        audio.unlock();
        navigateToRoom(saved.code);
      });
    }

    var recoverForm = document.getElementById('form-ancient-recover');
    if (recoverForm) {
      recoverForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        audio.unlock();
        var inp = document.getElementById('input-ancient-code');
        var clean = normalizeCode(inp ? inp.value : '');
        if (clean.length !== 6) {
          renderHome('Digite o código válido de 6 caracteres da sala.');
          return;
        }
        navigateToRoom(clean);
      });
    }
  }

  function renderError(message) {
    clearTimers();
    audio.setBgm('none');
    rootEl.innerHTML =
      '<div class="center-screen">' +
      '<div class="card center-card">' +
      '<div style="font-size:3rem;">📺</div>' +
      '<h1 class="title-lg" style="margin-top:0.5rem;">Sessão da TV Desconectada</h1>' +
      '<p class="muted-text">' + escapeHtml(message) + '</p>' +
      '<form id="form-ancient-recover" class="recover-row">' +
      '<input id="input-ancient-code" class="input-code" type="text" maxlength="6" placeholder="CÓDIGO DA SALA" />' +
      '<button type="submit" class="btn btn-gold">Abrir</button>' +
      '</form>' +
      '<button id="btn-ancient-home" type="button" class="btn btn-secondary">Voltar ao Início</button>' +
      '</div></div>';

    var homeBtn = document.getElementById('btn-ancient-home');
    if (homeBtn) {
      homeBtn.addEventListener('click', function () {
        disconnectSocket();
        window.history.pushState(null, '', '/tv-ancient');
        state.code = null;
        renderHome();
      });
    }
    var form = document.getElementById('form-ancient-recover');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        audio.unlock();
        var inp = document.getElementById('input-ancient-code');
        var clean = normalizeCode(inp ? inp.value : '');
        if (clean.length === 6) navigateToRoom(clean);
      });
    }
  }

  function renderTeamDevicesHtml(snap, teamId) {
    var html = '';
    var count = 0;
    for (var i = 0; i < snap.devices.length; i++) {
      var d = snap.devices[i];
      if (d.teamId !== teamId) continue;
      count += 1;
      var isHost = snap.hostDeviceId === d.id;
      html +=
        '<div class="device-row">' +
        '<div class="device-left">' +
        '<span class="device-emoji">' + getEmoji(d.iconId) + '</span>' +
        '<span class="device-names">' +
        escapeHtml(d.playerNames.join(' & ')) +
        (isHost ? ' ⭐' : '') +
        '</span>' +
        '</div>' +
        '<span class="muted-text" style="font-size:0.78rem;margin:0;">' +
        (d.connected ? '● online' : '○ offline') +
        '</span>' +
        '</div>';
    }
    if (count === 0) {
      return '<p class="muted-text" style="text-align:center;margin-top:2rem;">Aguardando jogadores...</p>';
    }
    return html;
  }

  function renderLobby(snap) {
    clearTimers();
    var isRoundWins = snap.settings.scoringMode === 'round_wins';
    var joinHost = window.location.host || 'foco.zx.zone';

    var activeTeams = getActiveTeams(snap);
    var peopleByTeam = {};
    for (var ti = 0; ti < activeTeams.length; ti++) {
      peopleByTeam[activeTeams[ti]] = 0;
    }
    for (var i = 0; i < snap.devices.length; i++) {
      var devTid = snap.devices[i].teamId;
      peopleByTeam[devTid] = (peopleByTeam[devTid] || 0) + snap.devices[i].playerNames.length;
    }

    var rawRules =
      snap.settings.houseRulesText === undefined
        ? 'Plural, diminutivo/aumentativo e gírias são combinados entre vocês\nAcentos e hífens são normalizados automaticamente\nPalavras iguais entre equipes entram em colisão!'
        : String(snap.settings.houseRulesText);
    var ruleParts = rawRules.replace(/\r\n/g, '\n').split('\n');
    var cleanRules = [];
    for (var ri = 0; ri < ruleParts.length; ri++) {
      var trimmedRule = ruleParts[ri].replace(/^[•\-*]\s*/, '').trim();
      if (trimmedRule) cleanRules.push(escapeHtml(trimmedRule));
    }

    var teamsHtml = '';
    for (var tIdx = 0; tIdx < activeTeams.length; tIdx++) {
      var tid = activeTeams[tIdx];
      var tObj = snap.teams[tid];
      if (!tObj) continue;
      var tCol = getColor(tObj.colorId);
      var pCount = peopleByTeam[tid] || 0;
      teamsHtml +=
        '<div class="team-card" style="border-color:' + tCol.primary + ';' + (activeTeams.length >= 3 ? 'padding:0.75rem;' : '') + '">' +
        '<div class="team-header">' +
        '<h2 class="title-md" style="' + (activeTeams.length >= 3 ? 'font-size:1.1rem;' : '') + '">' + escapeHtml(tObj.name) + '</h2>' +
        '<span class="team-pill" style="background-color:' + tCol.primary + ';">' + pCount + (pCount === 1 ? ' jogador' : ' jogadores') + '</span>' +
        '</div>' +
        '<div class="device-list">' + renderTeamDevicesHtml(snap, tid) + '</div>' +
        '</div>';
    }

    var teamsGridCls =
      activeTeams.length === 4
        ? 'lobby-teams-grid lobby-teams-4'
        : activeTeams.length === 3
          ? 'lobby-teams-grid lobby-teams-3'
          : 'lobby-teams-grid lobby-teams-2';

    var html =
      '<div class="viewport-screen">' +
      '<div class="lobby-header">' +
      '<img src="/brand/logo.svg" alt="Vibe-Foco" class="brand-logo-sm" />' +
      '<div>' +
      '<span class="badge">⏱ ' + snap.settings.roundDurationSeconds + 's</span>' +
      '<span class="badge">🖼 ' + snap.settings.selectedImageIds.length + ' cenas</span>' +
      '<span class="badge badge-gold">🏆 ' + (isRoundWins ? 'Vitórias' : 'Pontos') + '</span>' +
      '<span class="badge badge-teal">Modo Clássico</span>' +
      '</div>' +
      '</div>' +
      '<div class="lobby-grid-multi">' +
      '<div class="card qr-panel">' +
      '<div class="muted-text" style="margin:0;text-transform:uppercase;font-size:0.8rem;">Escaneie com o celular</div>' +
      '<div class="qr-frame"><img class="qr-img" src="/api/rooms/' + encodeURIComponent(snap.code) + '/qr.svg" alt="QR Code da sala" /></div>' +
      '<div class="muted-text" style="margin:0;font-size:0.8rem;">CÓDIGO DA SALA</div>' +
      '<div class="room-code-big" data-testid="ancient-room-code">' + escapeHtml(snap.code) + '</div>' +
      '<div class="join-url">' + escapeHtml(joinHost + '/join/' + snap.code) + '</div>' +
      '</div>' +
      '<div class="' + teamsGridCls + '">' + teamsHtml + '</div>' +
      '</div>' +
      (snap.settings.showRulesReminder && cleanRules.length > 0
        ? '<div class="card rules-bar">📋 Combinado da Sala: ' + cleanRules.join(' • ') + '</div>'
        : '') +
      '</div>';

    rootEl.innerHTML = html;
  }

  function renderRoundPrep(snap) {
    clearTimers();
    var r = snap.currentRound;
    if (!r) return;
    var activeTeams = getActiveTeams(snap);
    var isRoundWins = snap.settings.scoringMode === 'round_wins';
    var imgAsset = null;
    for (var i = 0; i < snap.availableImages.length; i++) {
      if (snap.availableImages[i].id === r.imageId) {
        imgAsset = snap.availableImages[i];
        break;
      }
    }
    var variant = resolveVariant(snap.settings.tvImageQuality);
    var st = state.preloadStatus;
    var pct = st ? st.activePercent : 100;
    var ready = !st || st.activeReady;

    var scoreTilesHtml = '';
    for (var ti = 0; ti < activeTeams.length; ti++) {
      var tid = activeTeams[ti];
      var tObj = snap.teams[tid];
      if (!tObj) continue;
      var tCol = getColor(tObj.colorId);
      scoreTilesHtml +=
        '<div class="score-tile" style="border-color:' + tCol.primary + ';padding:0.55rem 0.85rem;min-width:0;margin:0 0.375rem;">' +
        '<div class="title-md" style="font-size:' + (activeTeams.length >= 3 ? '0.95rem' : '1.15rem') + ';">' + escapeHtml(tObj.name) + '</div>' +
        '<div class="score-big" style="font-size:' + (activeTeams.length >= 3 ? '2rem' : '2.6rem') + ';">' + tObj.score + '</div>' +
        (isRoundWins ? '<div class="muted-text" style="margin:0;font-size:0.72rem;">' + (tObj.score === 1 ? 'vitória' : 'vitórias') + '</div>' : '') +
        '</div>';
    }

    rootEl.innerHTML =
      '<div class="viewport-screen">' +
      '<div style="display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-bottom:0.5rem;">' +
      scoreTilesHtml +
      '</div>' +
      '<div style="text-align:center;flex-shrink:0;margin-bottom:0.35rem;">' +
      '<span class="badge badge-gold">✨ Rodada ' + r.roundNumber + '</span>' +
      '<span class="muted-text" style="font-size:0.82rem;margin-left:0.5rem;">Aguardando anfitrião iniciar</span>' +
      '</div>' +
      '<div class="prep-stage">' +
      '<div class="prep-box">' +
      '<div class="muted-text" style="text-transform:uppercase;letter-spacing:0.12em;">🎲 Letra da Rodada</div>' +
      '<div class="letter-mega" data-testid="ancient-prep-letter">' + escapeHtml(r.letter) + '</div>' +
      '</div>' +
      '<div class="prep-box">' +
      '<div class="muted-text" style="text-transform:uppercase;letter-spacing:0.12em;">🖼 Cena Sorteada</div>' +
      '<div class="card scene-card">' +
      '<div style="font-size:2.5rem;margin-bottom:0.4rem;">🔍</div>' +
      (imgAsset && imgAsset.collectionName ? '<span class="badge">' + escapeHtml(imgAsset.collectionName) + '</span>' : '') +
      '<div class="title-lg" style="margin-top:0.35rem;">' + escapeHtml(imgAsset ? imgAsset.label : 'Cena Secreta') + '</div>' +
      '<div id="ancient-preload-text" class="muted-text" style="margin-top:0.75rem;font-size:0.82rem;">' +
      (ready ? 'Cena pronta • ' + (VARIANT_LABELS[variant] || variant) : 'Pré-carregando cena... ' + pct + '%') +
      '</div>' +
      '<div class="progress-track"><div id="ancient-preload-fill" class="progress-fill" style="width:' + Math.max(8, pct) + '%;"></div></div>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div class="muted-text" style="text-align:center;">Tempo: ' + Math.round(r.durationMs / 1000) + 's • Restantes no pool: ' + snap.remainingImagesCount + '</div>' +
      '</div>';
  }

  function renderCountdown(snap) {
    clearTimers();
    var r = snap.currentRound;
    if (!r) return;
    rootEl.innerHTML =
      '<div class="center-screen" style="text-align:center;">' +
      '<span class="badge badge-gold">Prepare os dedos! • Letra ' + escapeHtml(r.letter) + '</span>' +
      '<div id="ancient-countdown-val" class="countdown-num">3</div>' +
      '<div class="muted-text">A imagem vai aparecer em instantes!</div>' +
      '</div>';
    startIsolatedTimer(r, false, true);
  }

  function renderPlaying(snap) {
    var r = snap.currentRound;
    if (!r) return;

    if (snap.phase === 'PAUSED') {
      state.renderedPlayingKey = '';
      clearTimers();
      var isVotingPause = r.pausedFromPhase === 'REVIEW';
      rootEl.innerHTML =
        '<div class="center-screen" data-testid="ancient-paused-overlay" style="text-align:center;">' +
        '<div style="font-size:4.5rem;">⏸</div>' +
        '<h1 class="title-xl">' + (isVotingPause ? 'VOTAÇÃO PAUSADA' : 'JOGO PAUSADO') + '</h1>' +
        '<p class="muted-text">' +
        (isVotingPause
          ? 'A imagem, a palavra e os apontamentos estão ocultos até o anfitrião retomar a votação.'
          : 'A imagem e todos os celulares estão ocultos até o anfitrião retomar a rodada.') +
        '</p>' +
        (isVotingPause
          ? ''
          : '<div class="card gold-text" style="font-size:1.5rem;font-weight:800;margin-top:1rem;">Tempo restante: ' + Math.ceil(r.remainingMs / 1000) + 's</div>') +
        '</div>';
      return;
    }

    var activeTeams = getActiveTeams(snap);
    var isGrace = snap.phase === 'GRACE_PERIOD';
    var isRoundWins = snap.settings.scoringMode === 'round_wins';
    var variant = resolveVariant(snap.settings.tvImageQuality);
    var imgSrc = !isGrace && r.imageUrl ? buildVariantUrl(r.imageUrl, variant) : null;
    var playKey = snap.phase + ':' + r.roundNumber + ':' + activeTeams.join(',') + ':' + (imgSrc || 'grace');

    // Fast in-place update when only word counts changed so the 4K image never flickers!
    if (state.renderedPlayingKey === playKey && document.getElementById('ancient-wordcount-A')) {
      for (var wci = 0; wci < activeTeams.length; wci++) {
        var wcTid = activeTeams[wci];
        var wcEl = document.getElementById('ancient-wordcount-' + wcTid);
        var wcVal = getRoundTeamWordCount(r, wcTid);
        if (wcEl) wcEl.textContent = '💬 ' + wcVal + (wcVal === 1 ? ' palavra' : ' palavras');
      }
      startIsolatedTimer(r, isGrace, false);
      return;
    }

    clearTimers();
    state.renderedPlayingKey = playKey;
    var compactRoster = activeTeams.length >= 3;

    function rosterHtml(teamId) {
      var team = snap.teams[teamId];
      if (!team) return '';
      var col = getColor(team.colorId);
      var count = getRoundTeamWordCount(r, teamId);
      var chips = '';
      if (!compactRoster) {
        for (var i = 0; i < snap.devices.length; i++) {
          var d = snap.devices[i];
          if (d.teamId !== teamId) continue;
          var hostMark = snap.hostDeviceId === d.id ? ' ⭐' : '';
          for (var j = 0; j < d.playerNames.length; j++) {
            chips +=
              '<span class="player-chip">' +
              getEmoji(d.iconId) +
              ' ' +
              escapeHtml(d.playerNames[j]) +
              hostMark +
              '</span>';
          }
        }
      }
      return (
        '<div class="roster-card" style="border-color:' + col.primary + ';' + (compactRoster ? 'padding:0.45rem 0.65rem;margin-bottom:0.45rem;' : '') + '">' +
        '<div class="roster-top">' +
        '<div class="title-md" style="font-size:' + (compactRoster ? '0.92rem' : '1.05rem') + ';">' + escapeHtml(team.name) + '</div>' +
        '<div class="roster-score" style="background-color:' + col.primary + ';' + (compactRoster ? 'font-size:1rem;padding:0.1rem 0.45rem;' : '') + '">' +
        (isRoundWins ? '🏆 ' + team.score : team.score) +
        '</div>' +
        '</div>' +
        '<div id="ancient-wordcount-' + teamId + '" class="muted-text" style="margin:0' + (compactRoster ? '' : ' 0 0.35rem 0') + ';font-size:' + (compactRoster ? '0.78rem' : '0.88rem') + ';color:#fff7e6;">💬 ' +
        count +
        (count === 1 ? ' palavra' : ' palavras') +
        '</div>' +
        (chips ? '<div>' + chips + '</div>' : '') +
        '</div>'
      );
    }

    var allRostersHtml = '';
    for (var ri2 = 0; ri2 < activeTeams.length; ri2++) {
      allRostersHtml += rosterHtml(activeTeams[ri2]);
    }

    var leftPane = imgSrc
      ? '<img class="round-img" data-testid="ancient-round-image" src="' + escapeHtml(imgSrc) + '" alt="Imagem da rodada" />'
      : '<div style="text-align:center;padding:2rem;">' +
        '<div style="font-size:4rem;">⏰</div>' +
        '<h2 class="title-xl gold-text">TEMPO ESGOTADO!</h2>' +
        '<p class="muted-text" style="font-size:1.1rem;">Quem já estava digitando tem <strong id="ancient-grace-sec">5s</strong> para enviar a palavra!</p>' +
        '</div>';

    rootEl.innerHTML =
      '<div class="playing-layout">' +
      '<div class="playing-image-pane">' + leftPane + '</div>' +
      '<aside class="playing-sidebar">' +
      '<div class="card timer-card">' +
      '<div class="muted-text" style="margin:0;text-transform:uppercase;font-size:0.78rem;">Rodada ' + r.roundNumber + '</div>' +
      '<div class="letter-timer-row">' +
      '<div class="letter-tile">' + escapeHtml(r.letter) + '</div>' +
      '<div id="ancient-timer-val" class="timer-box">' + (isGrace ? '5s' : formatClock(Math.ceil(r.remainingMs / 1000))) + '</div>' +
      '</div>' +
      '</div>' +
      '<div>' + allRostersHtml + '</div>' +
      '</aside>' +
      '</div>';

    startIsolatedTimer(r, isGrace, false);
  }

  function renderReview(snap) {
    clearTimers();
    var r = snap.currentRound;
    if (!r) return;

    var variant = resolveVariant(snap.settings.tvImageQuality);

    if (snap.phase === 'REVIEW' && r.voting) {
      var v = r.voting;
      var imgUrl = r.imageUrl ? buildVariantUrl(r.imageUrl, variant) : '';
      var pinsLayerHtml = '';
      var pinsToRender = [];
      if (v.subPhase !== 'LOCATING' && v.revealedPins && v.revealedPins.length > 0 && imgUrl) {
        pinsToRender = v.revealedPins;
        pinsLayerHtml = '<div id="ancient-voting-pins-layer" class="pins-overlay"></div>';
      }

      function selectNonOverlappingAncientPins(pins, imageAspect) {
        var safeAspect = imageAspect && imageAspect > 0 ? imageAspect : 4 / 3;
        var minDim = Math.min(safeAspect, 1);
        var gap = 0.008 * minDim;
        var authors = [];
        var guesses = [];
        for (var i = 0; i < pins.length; i++) {
          if (pins[i].kind === 'author') authors.push(pins[i]);
          else guesses.push(pins[i]);
        }
        var ordered = authors.concat(guesses);
        var accepted = [];
        for (var j = 0; j < ordered.length; j++) {
          var p = ordered[j];
          var isAuthor = p.kind === 'author';
          var dRatio = isAuthor ? 0.18 : 0.14;
          var radius = (dRatio * minDim) / 2;
          var overlaps = false;
          for (var k = 0; k < accepted.length; k++) {
            var other = accepted[k];
            var oRadius = (other.diameterRatio * minDim) / 2;
            var dx = (p.x - other.pin.x) * safeAspect;
            var dy = p.y - other.pin.y;
            var dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < radius + oRadius + gap) {
              overlaps = true;
              break;
            }
          }
          if (!overlaps) {
            accepted.push({ pin: p, diameterRatio: dRatio, isAuthor: isAuthor });
          }
        }
        return accepted;
      }

      function renderAncientVotingLenses(w, h) {
        var layer = document.getElementById('ancient-voting-pins-layer');
        if (!layer || !pinsToRender.length || !imgUrl || w <= 0 || h <= 0) return;
        var zoom = 2.5;
        var placed = selectNonOverlappingAncientPins(pinsToRender, w / h);
        var minPx = Math.min(w, h);
        var html = '';
        var hasAuth = false;
        var hasGuess = false;
        for (var pi = 0; pi < placed.length; pi++) {
          var item = placed[pi];
          var pin = item.pin;
          var diam = minPx * item.diameterRatio;
          var scaledW = w * zoom;
          var scaledH = h * zoom;
          var imgLeft = diam / 2 - pin.x * scaledW;
          var imgTop = diam / 2 - pin.y * scaledH;
          var leftPx = pin.x * w - diam / 2;
          var topPx = pin.y * h - diam / 2;
          var cls = item.isAuthor ? 'pin-author' : 'pin-guess';
          if (item.isAuthor) hasAuth = true;
          else hasGuess = true;
          html +=
            '<div class="' + cls + '" style="left:' + leftPx.toFixed(1) + 'px;top:' + topPx.toFixed(1) +
            'px;width:' + diam.toFixed(1) + 'px;height:' + diam.toFixed(1) + 'px;">' +
            '<img class="pin-lens-img" src="' + escapeHtml(imgUrl) + '" alt="" style="width:' +
            scaledW.toFixed(1) + 'px;height:' + scaledH.toFixed(1) + 'px;left:' +
            imgLeft.toFixed(1) + 'px;top:' + imgTop.toFixed(1) + 'px;" />' +
            '</div>';
        }
        var legend = '';
        if (hasAuth) legend += '<span style="color:#facc15;margin-right:0.8rem;">◯ Autor (anônimo)</span>';
        if (hasGuess) legend += '<span style="color:#fff7e6;">● Aro preto: chutes da sala</span>';
        if (legend) html += '<div class="pin-legend">' + legend + '</div>';
        layer.innerHTML = html;
      }

      var overlayBanner = '';
      if (v.subPhase === 'LOCATING') {
        var locSec = v.subPhaseEndsAt
          ? Math.max(0, Math.ceil((v.subPhaseEndsAt - serverNowMs()) / 1000))
          : 15;
        overlayBanner =
          '<div class="voting-locate-banner">📍 Onde você acha que está? Marquem no celular! (<span id="ancient-voting-loc-sec">' +
          locSec +
          's</span>)</div>';
      } else if (v.authorTimedOut) {
        overlayBanner =
          '<div class="voting-timeout-banner">⏰ O autor não apontou a tempo!</div>';
      }

      var statusBody = '';
      if (v.subPhase === 'VERDICT' && v.lastVerdict) {
        var ok = v.lastVerdict.status === 'APPROVED';
        var tieNote =
          v.lastVerdict.approveCount === v.lastVerdict.rejectCount ? ' (empate aprova)' : '';
        statusBody =
          '<div class="' + (ok ? 'voting-verdict-ok' : 'voting-verdict-no') + '">' +
          '<div style="font-size:1.85rem;font-weight:900;">' +
          (ok ? '✓ APROVADA!' : '✕ REPROVADA!') +
          '</div>' +
          '<div style="font-size:1.05rem;font-weight:800;margin-top:0.2rem;">✔️ ' +
          v.lastVerdict.approveCount +
          ' × ' +
          v.lastVerdict.rejectCount +
          ' ❌' +
          tieNote +
          '</div>' +
          '</div>';
      } else if (v.subPhase === 'LOCATING') {
        statusBody =
          '<div class="voting-locate-card">' +
          '<div class="gold-text" style="font-size:1.15rem;font-weight:900;">📍 Onde você acha que está?</div>' +
          '<div class="muted-text" style="margin:0.25rem 0 0 0;font-size:0.9rem;">Votação pausada — apontem na imagem pelo celular!</div>' +
          '</div>';
      } else {
        var elapsed =
          !v.hostEditing && v.votingResumedAt
            ? v.elapsedVotingMs + Math.max(0, serverNowMs() - v.votingResumedAt)
            : v.elapsedVotingMs;
        var remSec = Math.max(0, Math.ceil((v.hardTimeoutMs - elapsed) / 1000));
        var pct = Math.min(100, Math.max(0, Math.round((elapsed / Math.max(1, v.hardTimeoutMs)) * 100)));
        var earlyPct = Math.min(
          95,
          Math.max(5, Math.round((v.earlyMajorityDelayMs / Math.max(1, v.hardTimeoutMs)) * 100))
        );
        statusBody =
          '<div style="margin-top:0.5rem;">' +
          '<span class="voting-stat-pill">🗳 ' + v.votedCount + ' / ' + v.eligibleCount + ' votaram</span>' +
          (!v.whereIsUsed
            ? '<span class="voting-stat-pill">❔ ' + v.whereIsCount + '/' + v.whereIsThreshold + '</span>'
            : '') +
          '<span id="ancient-voting-sec" class="voting-stat-pill" style="color:#facc15;">⏱ ' +
          (v.hostEditing ? 'Pausado' : remSec + 's') +
          '</span>' +
          '</div>' +
          '<div class="voting-progress-track">' +
          '<div id="ancient-voting-bar" class="voting-progress-fill" style="width:' + pct + '%;"></div>' +
          '<div class="voting-early-mark" style="left:' + earlyPct + '%;"></div>' +
          '</div>';
      }

      var decidedHtml = '';
      if (!v.decidedWords || v.decidedWords.length === 0) {
        decidedHtml =
          '<p class="muted-text" style="text-align:center;margin-top:1.2rem;font-size:0.88rem;">Equipes reveladas somente na contagem de pontos!</p>';
      } else {
        for (var di = v.decidedWords.length - 1; di >= 0; di--) {
          var item = v.decidedWords[di];
          var cls = item.status === 'BLOCKED' ? 'word-row word-row-blocked' : 'word-row';
          var stIcon =
            item.status === 'BLOCKED'
              ? '<span class="status-dot st-blocked">✕</span>'
              : item.status === 'CORRECTED'
                ? '<span class="status-dot st-corrected">✨</span>'
                : '<span class="status-dot st-approved">✓</span>';
          decidedHtml +=
            '<div class="' + cls + '">' +
            '<span class="word-text' + (item.status === 'BLOCKED' ? ' word-blocked-text' : '') + '">' +
            escapeHtml(item.text) +
            '</span>' +
            stIcon +
            '</div>';
        }
      }

      rootEl.innerHTML =
        '<div class="viewport-screen" data-testid="ancient-voting-view">' +
        '<header class="review-header">' +
        '<div class="review-title-wrap">' +
        '<div class="letter-small">' + escapeHtml(r.letter) + '</div>' +
        '<div>' +
        '<h1 class="title-lg">🗳 Votação Coletiva — Rodada ' + r.roundNumber + '</h1>' +
        '<div class="muted-text" style="margin:0;font-size:0.85rem;">Palavras embaralhadas e anônimas • Palavra ' +
        (v.currentIndex + 1) + ' de ' + v.totalWords + '</div>' +
        '</div>' +
        '</div>' +
        '</header>' +
        '<div class="voting-layout">' +
        '<div class="voting-image-col">' +
        '<div id="ancient-voting-image-wrap" class="voting-image-wrap">' +
        (imgUrl ? '<img id="ancient-voting-img" class="voting-img" src="' + escapeHtml(imgUrl) + '" alt="Prova" />' : '') +
        overlayBanner +
        pinsLayerHtml +
        '</div>' +
        '</div>' +
        '<div class="voting-right-col">' +
        '<div class="card" style="text-align:center;border-color:#facc15;margin-bottom:0.85rem;">' +
        '<div class="gold-text" style="font-size:0.78rem;font-weight:800;text-transform:uppercase;">' +
        (v.hostEditing ? '✏ Anfitrião corrigindo texto...' : 'Em Votação Anônima') +
        (v.wasCorrected ? ' • ✨ Corrigida' : '') +
        '</div>' +
        '<div class="active-word-text" style="font-size:2.4rem;margin:0.35rem 0;">' +
        escapeHtml(v.currentWordText) +
        '</div>' +
        statusBody +
        '</div>' +
        '<div class="card" style="flex:1;min-height:0;display:flex;flex-direction:column;">' +
        '<div class="muted-text" style="margin:0 0 0.5rem 0;font-size:0.78rem;text-transform:uppercase;">Já julgadas (' +
        (v.decidedWords ? v.decidedWords.length : 0) + ')</div>' +
        '<div class="word-list-scroll">' + decidedHtml + '</div>' +
        '</div>' +
        '</div>' +
        '</div>' +
        '</div>';

      var vImg = document.getElementById('ancient-voting-img');
      var vWrap = document.getElementById('ancient-voting-image-wrap');
      if (vImg && vWrap) {
        var fitVotingWrap = function () {
          var col = vWrap.parentNode;
          if (!col || !vImg.naturalWidth || !vImg.naturalHeight) return;
          var cw = col.clientWidth || 1;
          var ch = col.clientHeight || 1;
          var ratio = vImg.naturalWidth / vImg.naturalHeight;
          var w = cw;
          var h = w / ratio;
          if (h > ch) {
            h = ch;
            w = h * ratio;
          }
          var fw = Math.floor(w);
          var fh = Math.floor(h);
          vWrap.style.width = fw + 'px';
          vWrap.style.height = fh + 'px';
          renderAncientVotingLenses(fw, fh);
        };
        if (vImg.complete && vImg.naturalWidth) {
          fitVotingWrap();
        } else {
          vImg.onload = fitVotingWrap;
        }
      }

      if (v.subPhase === 'VOTING' && !v.hostEditing && v.votingResumedAt) {
        state.timerInterval = window.setInterval(function () {
          var elNow = v.elapsedVotingMs + Math.max(0, serverNowMs() - v.votingResumedAt);
          var s = Math.max(0, Math.ceil((v.hardTimeoutMs - elNow) / 1000));
          var p = Math.min(100, Math.max(0, Math.round((elNow / Math.max(1, v.hardTimeoutMs)) * 100)));
          var secEl = document.getElementById('ancient-voting-sec');
          var barEl = document.getElementById('ancient-voting-bar');
          if (secEl) secEl.textContent = '⏱ ' + s + 's';
          if (barEl) barEl.style.width = p + '%';
        }, 250);
      } else if (v.subPhase === 'LOCATING' && v.subPhaseEndsAt) {
        state.timerInterval = window.setInterval(function () {
          var s = Math.max(0, Math.ceil((v.subPhaseEndsAt - serverNowMs()) / 1000));
          var locEl = document.getElementById('ancient-voting-loc-sec');
          if (locEl) locEl.textContent = s + 's';
        }, 250);
      }
      return;
    }

    var activeTeams = getActiveTeams(snap);
    var isTriage = snap.phase === 'TRIAGE';
    var isFinal = snap.phase === 'FINAL_TOUCHES';
    var isVotingMode = Boolean(snap.settings && snap.settings.votingModeEnabled);
    var triagePair = isTriage ? r.triagePair : null;
    var cursor = r.reviewCursor;
    var activeTeam = cursor ? cursor.teamOrder[cursor.teamIndex] : null;
    var activeList = activeTeam ? getRoundTeamWords(r, activeTeam) : [];
    var activeWord = cursor && activeList[cursor.wordIndex] ? activeList[cursor.wordIndex] : null;

    var allWords = [];
    for (var at = 0; at < activeTeams.length; at++) {
      allWords = allWords.concat(getRoundTeamWords(r, activeTeams[at]));
    }
    var triageWordA = null;
    var triageWordB = null;
    if (triagePair) {
      for (var k = 0; k < allWords.length; k++) {
        if (allWords[k].id === triagePair.wordAId) triageWordA = allWords[k];
        if (allWords[k].id === triagePair.wordBId) triageWordB = allWords[k];
      }
    }

    var devMap = {};
    for (var i = 0; i < snap.devices.length; i++) {
      devMap[snap.devices[i].id] = snap.devices[i];
    }

    function statusIcon(w) {
      if (w.status === 'APPROVED' && w.autoConfirmedMatch) {
        return '<span class="status-dot st-auto" title="Auto-confirmada">🔗</span>';
      }
      if (w.status === 'APPROVED') {
        return '<span class="status-dot st-approved" title="Aprovada">✓</span>';
      }
      if (w.status === 'BLOCKED') {
        return '<span class="status-dot st-blocked" title="Bloqueada">✕</span>';
      }
      if (w.status === 'CORRECTED') {
        return '<span class="status-dot st-corrected" title="Corrigida">✨</span>';
      }
      return '<span class="status-dot st-pending" title="Aguardando">⏱</span>';
    }

    function listHtml(teamId) {
      var team = snap.teams[teamId];
      if (!team) return '';
      var col = getColor(team.colorId);
      var words = getRoundTeamWords(r, teamId);
      var hasActiveTeam = Boolean(activeTeam) && !isFinal && !isTriage;
      var dense = activeTeams.length >= 3;
      var stackCls = hasActiveTeam
        ? activeTeam === teamId
          ? ' team-stack-expanded'
          : ' team-stack-collapsed'
        : ' team-stack-equal';
      var rows = '';
      if (words.length === 0) {
        rows = '<p class="muted-text" style="text-align:center;margin-top:0.5rem;font-size:0.75rem;">Nenhuma palavra enviada.</p>';
      } else {
        for (var j = 0; j < words.length; j++) {
          var w = words[j];
          var isCur =
            (activeWord && activeWord.id === w.id) ||
            (triageWordA && triageWordA.id === w.id) ||
            (triageWordB && triageWordB.id === w.id);
          var rowCls = 'word-row';
          if (isCur) rowCls += ' word-row-active';
          else if (w.status === 'BLOCKED') rowCls += ' word-row-blocked';
          else if (w.autoConfirmedMatch && w.status === 'APPROVED') rowCls += ' word-row-auto';
          var dev = devMap[w.deviceId];
          rows +=
            '<div id="word-item-' + escapeHtml(w.id) + '" class="' + rowCls + '"' + (dense ? ' style="padding:0.18rem 0.4rem;margin-bottom:0.2rem;"' : '') + '>' +
            '<div style="display:flex;align-items:center;min-width:0;">' +
            (dev ? '<span style="font-size:' + (dense ? '0.78rem' : '0.9rem') + ';margin-right:0.3rem;">' + getEmoji(dev.iconId) + '</span>' : '') +
            '<span class="word-text' + (w.status === 'BLOCKED' ? ' word-blocked-text' : '') + '"' + (dense ? ' style="font-size:0.76rem;"' : '') + '>' +
            escapeHtml(w.displayText) +
            '</span>' +
            '</div>' +
            statusIcon(w) +
            '</div>';
        }
      }
      return (
        '<div class="team-card' + stackCls + '" style="border-color:' + col.primary + ';padding:' + (dense ? '0.35rem 0.5rem' : '0.55rem 0.7rem') + ';">' +
        '<div class="team-header" style="margin-bottom:0.25rem;">' +
        '<h3 class="title-md" style="font-size:' + (dense ? '0.88rem' : '1rem') + ';">' + escapeHtml(team.name) + '</h3>' +
        '<span class="team-pill" style="background-color:' + col.primary + ';font-size:0.7rem;padding:0.12rem 0.45rem;">' + words.length + '</span>' +
        '</div>' +
        '<div class="word-list-scroll">' + rows + '</div>' +
        '</div>'
      );
    }

    var allListsHtml = '';
    for (var li = 0; li < activeTeams.length; li++) {
      allListsHtml += listHtml(activeTeams[li]);
    }

    var highlightBox = '';
    if (isTriage && triagePair && triageWordA && triageWordB) {
      var tObjA = snap.teams[triagePair.teamA] || snap.teams.A;
      var tObjB = snap.teams[triagePair.teamB] || snap.teams.B;
      var colTA = isVotingMode ? '#4c1d95' : getColor(tObjA.colorId).primary;
      var colTB = isVotingMode ? '#4c1d95' : getColor(tObjB.colorId).primary;
      var swapCross =
        isVotingMode &&
        triagePair.kind === 'CROSS_TEAM' &&
        triagePair.id &&
        triagePair.id.charCodeAt(triagePair.id.length - 1) % 2 === 1;
      var firstDisp = swapCross ? triageWordB : triageWordA;
      var secondDisp = swapCross ? triageWordA : triageWordB;
      highlightBox =
        '<div class="active-word-box">' +
        '<div class="gold-text" style="font-size:0.75rem;font-weight:800;text-transform:uppercase;">' +
        escapeHtml(triagePair.reasonLabel || 'Triagem') +
        '</div>' +
        '<div style="margin-top:0.35rem;">' +
        '<span class="team-pill" style="background-color:' + colTA + ';font-size:1.2rem;">' + escapeHtml(firstDisp.displayText) + '</span>' +
        ' <span class="gold-text" style="font-weight:900;">⚡</span> ' +
        '<span class="team-pill" style="background-color:' + colTB + ';font-size:1.2rem;">' + escapeHtml(secondDisp.displayText) + '</span>' +
        '</div></div>';
    } else if (activeWord) {
      highlightBox =
        '<div class="active-word-box">' +
        '<div class="gold-text" style="font-size:0.72rem;font-weight:800;text-transform:uppercase;">Em Conferência</div>' +
        '<div class="active-word-text">' + escapeHtml(activeWord.displayText) + '</div>' +
        '</div>';
    }

    var proofImg = r.imageUrl
      ? '<img class="round-img" src="' + escapeHtml(buildVariantUrl(r.imageUrl, variant)) + '" alt="Prova" />'
      : '';

    var heading = isTriage
      ? '⚖ Triagem — Palavras Parecidas'
      : isFinal
        ? '🎛 Ajustes Finais do Anfitrião'
        : 'Apuração — Rodada ' + r.roundNumber;

    var rightPane =
      isTriage && isVotingMode
        ? '<div class="card" style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;">' +
          '<div style="font-size:3rem;">🗳</div>' +
          '<h2 class="title-lg gold-text" style="margin-top:0.5rem;">Triagem antes da Votação Anônima</h2>' +
          '<p class="muted-text" style="max-width:28rem;">O Anfitrião está removendo duplicatas sem revelar as equipes. Em seguida começa a votação coletiva!</p>' +
          '</div>'
        : '<div class="review-lists-stack">' + allListsHtml + '</div>';

    rootEl.innerHTML =
      '<div class="viewport-screen">' +
      '<header class="review-header">' +
      '<div class="review-title-wrap">' +
      '<div class="letter-small">' + escapeHtml(r.letter) + '</div>' +
      '<div>' +
      '<h1 class="title-lg">' + escapeHtml(heading) + '</h1>' +
      '<div class="muted-text" style="margin:0;font-size:0.85rem;">Jogadores podem mandar reações pelo celular!</div>' +
      '</div>' +
      '</div>' +
      highlightBox +
      '</header>' +
      '<div class="review-body">' +
      '<div class="review-image-col">' + proofImg + '</div>' +
      rightPane +
      '</div>' +
      '</div>';

    var scrollId = triageWordA ? triageWordA.id : activeWord ? activeWord.id : null;
    if (scrollId) {
      var targetEl = document.getElementById('word-item-' + scrollId);
      if (targetEl && targetEl.scrollIntoView) {
        try {
          targetEl.scrollIntoView(false);
        } catch (_e) { /* ignore */ }
      }
    }
  }

  function renderScoring(snap) {
    clearTimers();
    var r = snap.currentRound;
    var sc = r ? r.scoring : null;
    if (!sc) return;

    var activeTeams = getActiveTeams(snap);
    var groups =
      sc.collisionGroups && sc.collisionGroups.length > 0
        ? sc.collisionGroups
        : [];
    if (groups.length === 0 && sc.annihilatedPairs && sc.annihilatedPairs.length > 0) {
      for (var pi = 0; pi < sc.annihilatedPairs.length; pi++) {
        groups.push({
          normalizedKey: sc.annihilatedPairs[pi].normalizedKey,
          words: [sc.annihilatedPairs[pi].wordA, sc.annihilatedPairs[pi].wordB]
        });
      }
    }

    var clashesHtml = '';
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      var seen = {};
      var texts = [];
      for (var gi = 0; gi < g.words.length; gi++) {
        var lw = g.words[gi].displayText.toLowerCase();
        if (!seen[lw]) {
          seen[lw] = true;
          texts.push(g.words[gi].displayText);
        }
      }
      clashesHtml += '<span class="clash-pill">💥 ' + escapeHtml(texts.join(' ↔ ')) + '</span>';
    }

    function uniqueList(words) {
      if (!words || !words.length) return '<p class="muted-text" style="text-align:center;">Nenhum ponto único.</p>';
      var dense = words.length >= 20 || activeTeams.length >= 3 ? 'font-size:0.75rem;padding:0.2rem 0.5rem;' : '';
      var out = '';
      for (var j = 0; j < words.length; j++) {
        out += '<span class="badge" style="' + dense + '">' + escapeHtml(words[j].displayText) + '</span>';
      }
      return out;
    }

    var colPts =
      typeof sc.collisionWordPoints === 'number'
        ? sc.collisionWordPoints
        : snap.settings && snap.settings.wordScoringMode === 'classic_5_1'
          ? 1
          : 0;
    var clashHeading =
      colPts > 0
        ? 'Palavras em colisão (+' + colPts + ' pt cada • ' + groups.length + ')'
        : 'Palavras em colisão (0 pt • ' + groups.length + ')';

    var boxesHtml = '';
    for (var ti = 0; ti < activeTeams.length; ti++) {
      var tid = activeTeams[ti];
      var tObj = snap.teams[tid];
      if (!tObj) continue;
      var tCol = getColor(tObj.colorId);
      var pts =
        sc.roundPointsByTeam && typeof sc.roundPointsByTeam[tid] === 'number'
          ? sc.roundPointsByTeam[tid]
          : tid === 'A'
            ? sc.roundPointsA
            : tid === 'B'
              ? sc.roundPointsB
              : 0;
      var uWords =
        sc.uniqueWordsByTeam && sc.uniqueWordsByTeam[tid]
          ? sc.uniqueWordsByTeam[tid]
          : tid === 'A'
            ? sc.uniqueWordsA
            : tid === 'B'
              ? sc.uniqueWordsB
              : [];
      boxesHtml +=
        '<div class="scoring-team-box" style="border-color:' + tCol.primary + ';">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;flex-shrink:0;">' +
        '<div class="title-md" style="font-size:' + (activeTeams.length >= 3 ? '1rem' : '1.25rem') + ';">' + escapeHtml(tObj.name) + '</div>' +
        '<div class="score-big" style="font-size:' + (activeTeams.length >= 3 ? '1.85rem' : '2.4rem') + ';">+' + pts + '</div>' +
        '</div>' +
        '<div class="scoring-words-box">' + uniqueList(uWords) + '</div>' +
        '</div>';
    }

    var gridCls =
      activeTeams.length === 4
        ? 'scoring-grid scoring-grid-4'
        : activeTeams.length === 3
          ? 'scoring-grid scoring-grid-3'
          : 'scoring-grid';

    rootEl.innerHTML =
      '<div class="viewport-screen" style="align-items:center;justify-content:space-between;">' +
      '<div style="text-align:center;flex-shrink:0;margin-bottom:0.5rem;">' +
      '<span class="badge badge-gold">✨ Contagem da Rodada ' + r.roundNumber + '</span>' +
      '<h1 class="title-lg" style="margin-top:0.25rem;">Resultado da Rodada</h1>' +
      '</div>' +
      (groups.length > 0
        ? '<div class="card scoring-clashes-box" style="padding:0.5rem 0.9rem;">' +
          '<div class="muted-text" style="margin:0 0 0.2rem 0;font-size:0.8rem;">' + clashHeading + '</div>' +
          '<div>' + clashesHtml + '</div></div>'
        : '') +
      '<div class="' + gridCls + '">' + boxesHtml + '</div>' +
      '</div>';
  }

  function renderPaginatedAwards(containerId, awards, visibleSlots, heading, teams) {
    var container = document.getElementById(containerId);
    if (!container || !awards || awards.length === 0) return;

    var totalPages = Math.max(1, Math.ceil(awards.length / visibleSlots));
    var page = state.awardsPage % totalPages;
    var slice = awards.slice(page * visibleSlots, page * visibleSlots + visibleSlots);

    var cards = '';
    for (var i = 0; i < slice.length; i++) {
      var a = slice[i];
      var isTeamGrouped = a.id === 'round_mvps';
      var maxW = isTeamGrouped ? Math.min(4, a.winners.length) : Math.min(2, a.winners.length);
      var winnersHtml = '';
      for (var j = 0; j < maxW; j++) {
        var w = a.winners[j];
        var tObj = teams && w.teamId ? teams[w.teamId] : null;
        var tCol = tObj ? getColor(tObj.colorId) : null;
        var rowStyle =
          isTeamGrouped && tCol
            ? ' style="border:1px solid ' + tCol.primary + ';display:flex;align-items:center;justify-content:space-between;"'
            : '';
        if (w.partner) {
          winnersHtml +=
            '<div class="award-winner">' +
            getEmoji(w.iconId) + ' ' + escapeHtml(w.playerNames.join(' & ')) +
            ' 🤝 ' +
            getEmoji(w.partner.iconId) + ' ' + escapeHtml(w.partner.playerNames.join(' & ')) +
            '</div>';
        } else {
          winnersHtml +=
            '<div class="award-winner"' + rowStyle + '>' +
            '<span>' + getEmoji(w.iconId) + ' ' + escapeHtml(w.playerNames.join(' & ')) + '</span>' +
            (w.metricLabel && tCol
              ? '<span class="team-pill" style="background-color:' + tCol.primary + ';font-size:0.72rem;padding:0.1rem 0.45rem;">' + escapeHtml(w.metricLabel) + '</span>'
              : '') +
            '</div>';
        }
      }
      if (a.winners.length > maxW) {
        winnersHtml +=
          '<div class="muted-text" style="text-align:center;font-size:0.72rem;margin:0.2rem 0 0 0;">+' +
          (a.winners.length - maxW) + ' empatado(s)</div>';
      }
      cards +=
        '<div class="award-card">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;">' +
        '<div class="title-md" style="font-size:1.05rem;">' + escapeHtml(a.emoji + ' ' + a.title) + '</div>' +
        '<span class="badge badge-gold" style="font-size:0.75rem;">' + escapeHtml(a.metricLabel) + '</span>' +
        '</div>' +
        '<div class="muted-text" style="font-size:0.76rem;margin:0.15rem 0 0.3rem 0;">' + escapeHtml(a.subtitle) + '</div>' +
        (a.highlightText ? '<div class="gold-text" style="font-weight:800;text-align:center;margin:0.2rem 0;font-size:0.88rem;">“' + escapeHtml(a.highlightText) + '”</div>' : '') +
        winnersHtml +
        '</div>';
    }

    container.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;max-width:' + (visibleSlots === 3 ? '68rem' : '62rem') + ';width:100%;margin:0 auto 0.4rem auto;">' +
      '<div class="gold-text" style="font-weight:800;font-size:1rem;">🏅 ' + escapeHtml(heading) + ' (' + awards.length + ')</div>' +
      (totalPages > 1 ? '<span class="badge" style="font-size:0.75rem;">Página ' + (page + 1) + '/' + totalPages + '</span>' : '') +
      '</div>' +
      '<div class="' + (visibleSlots === 3 && slice.length >= 3 ? 'awards-grid-3' : 'awards-grid-2') + '">' +
      cards +
      '</div>';
  }

  function renderInterRound(snap) {
    clearTimers();
    var sum = snap.lastRoundSummary;
    var activeTeams = getActiveTeams(snap);
    var isRoundWins = snap.settings.scoringMode === 'round_wins';

    function getGained(tid) {
      if (!sum) return 0;
      if (sum.pointsByTeam && typeof sum.pointsByTeam[tid] === 'number') {
        return sum.pointsByTeam[tid];
      }
      if (tid === 'A') return sum.pointsA || 0;
      if (tid === 'B') return sum.pointsB || 0;
      return 0;
    }

    var maxGained = 0;
    for (var mi = 0; mi < activeTeams.length; mi++) {
      var gVal = getGained(activeTeams[mi]);
      if (gVal > maxGained) maxGained = gVal;
    }
    var leaders = [];
    for (var li = 0; li < activeTeams.length; li++) {
      if (getGained(activeTeams[li]) === maxGained) leaders.push(activeTeams[li]);
    }
    var isAllTied = leaders.length >= activeTeams.length;

    var tilesHtml = '';
    for (var ti = 0; ti < activeTeams.length; ti++) {
      var tid = activeTeams[ti];
      var tObj = snap.teams[tid];
      if (!tObj) continue;
      var tCol = getColor(tObj.colorId);
      var gained = getGained(tid);
      var won = isRoundWins && !isAllTied && leaders.indexOf(tid) >= 0;
      var bText = !isRoundWins
        ? '+' + gained + (gained === 1 ? ' pt' : ' pts') + ' na rodada'
        : won
          ? '🏆 +1 vitória (' + gained + ' pts)'
          : isAllTied
            ? 'Empate (' + gained + ' pts)'
            : gained + ' pts na rodada';
      tilesHtml +=
        '<div class="score-tile" style="border-color:' + tCol.primary + ';padding:0.65rem 0.85rem;">' +
        '<div class="title-md" style="font-size:' + (activeTeams.length >= 3 ? '1rem' : '1.25rem') + ';">' + escapeHtml(tObj.name) + '</div>' +
        '<div class="score-big" style="font-size:' + (activeTeams.length >= 3 ? '2.35rem' : '3rem') + ';">' + tObj.score + '</div>' +
        '<div style="margin-top:0.2rem;"><span class="badge" style="background-color:' + (isRoundWins && !won ? 'rgba(255,255,255,0.14)' : tCol.primary) + ';font-size:0.78rem;">' + bText + '</span></div>' +
        '</div>';
    }

    var gridCls =
      activeTeams.length === 4
        ? 'multi-col-grid-4'
        : activeTeams.length === 3
          ? 'multi-col-grid-3'
          : 'two-col-grid';

    rootEl.innerHTML =
      '<div class="viewport-screen" style="align-items:center;justify-content:space-between;">' +
      '<div style="text-align:center;flex-shrink:0;">' +
      '<span class="badge badge-gold">🏆 Resumo da Rodada ' + (sum ? sum.roundNumber : '') + '</span>' +
      '<h1 class="title-lg" style="margin-top:0.2rem;">' + (isRoundWins ? 'Placar de Vitórias' : 'Placar Acumulado') + '</h1>' +
      '</div>' +
      '<div class="' + gridCls + '" style="flex-shrink:0;">' + tilesHtml + '</div>' +
      '<div id="ancient-awards-slot" style="width:100%;flex-shrink:0;"></div>' +
      '<div class="card muted-text" style="padding:0.55rem 1rem;margin:0;flex-shrink:0;font-size:0.85rem;">Restam ' + snap.remainingImagesCount + ' cenas no pool • Aguardando o anfitrião avançar ou encerrar o jogo.</div>' +
      '</div>';

    var awards = sum && sum.awards ? sum.awards : [];
    var resetKey = 'ir-' + (sum ? sum.roundNumber : 0);
    if (state.awardsResetKey !== resetKey) {
      state.awardsResetKey = resetKey;
      state.awardsPage = 0;
    }
    renderPaginatedAwards('ancient-awards-slot', awards, 2, 'Destaques da Rodada', snap.teams);
    if (awards.length > 2) {
      state.awardsTimer = window.setInterval(function () {
        state.awardsPage += 1;
        renderPaginatedAwards('ancient-awards-slot', awards, 2, 'Destaques da Rodada', snap.teams);
      }, 5500);
    }
  }

  function renderGameOver(snap) {
    clearTimers();
    var fanfareKey = snap.code + ':' + (snap.history ? snap.history.length : 0);
    if (state.lastFanfareKey !== fanfareKey) {
      state.lastFanfareKey = fanfareKey;
      audio.playSfx('victory-fanfare');
    }
    var activeTeams = getActiveTeams(snap);
    var ranked = [];
    for (var ri = 0; ri < activeTeams.length; ri++) {
      var tObj = snap.teams[activeTeams[ri]];
      if (tObj) ranked.push(tObj);
    }
    ranked.sort(function (a, b) { return b.score - a.score; });
    var topScore = ranked.length > 0 ? ranked[0].score : 0;
    var leaders = [];
    for (var li = 0; li < ranked.length; li++) {
      if (ranked[li].score === topScore) leaders.push(ranked[li]);
    }
    var isTie = leaders.length > 1;
    var winner = leaders[0] || snap.teams.A;
    var winCol = getColor(winner.colorId);
    var isRoundWins = snap.settings.scoringMode === 'round_wins';

    var headingHtml = '';
    if (isTie) {
      if (leaders.length >= ranked.length) {
        headingHtml = 'EMPATE ÉPICO!';
      } else {
        var names = [];
        for (var ni = 0; ni < leaders.length; ni++) names.push(escapeHtml(leaders[ni].name));
        headingHtml = 'Empate no 1º lugar: <span class="gold-text">' + names.join(' & ') + '</span>!';
      }
    } else {
      headingHtml = 'Vitória de <span style="color:' + winCol.secondary + ';">' + escapeHtml(winner.name) + '</span>!';
    }

    var podiumHtml = '';
    for (var pi = 0; pi < ranked.length; pi++) {
      var tm = ranked[pi];
      var tmCol = getColor(tm.colorId);
      var rankNum = pi + 1;
      for (var prev = 0; prev < pi; prev++) {
        if (ranked[prev].score === tm.score) {
          rankNum = prev + 1;
          break;
        }
      }
      podiumHtml +=
        '<div class="card" style="text-align:center;min-width:9.5rem;margin:0 0.4rem;padding:0.5rem 0.85rem;border:2px solid ' +
        (tm.score === topScore ? tmCol.primary : 'rgba(255,255,255,0.16)') + ';">' +
        '<div class="muted-text" style="margin:0;font-size:0.78rem;">' +
        (ranked.length > 2 ? '<strong class="gold-text">' + rankNum + 'º</strong> ' : '') +
        escapeHtml(tm.name) + '</div>' +
        '<div class="score-big" style="font-size:2.2rem;">' + tm.score + '</div>' +
        '<div class="muted-text" style="margin:0;font-size:0.7rem;">' +
        (isRoundWins ? (tm.score === 1 ? 'vitória' : 'vitórias') : (tm.score === 1 ? 'ponto' : 'pontos')) +
        '</div>' +
        '</div>';
    }

    rootEl.innerHTML =
      '<div class="viewport-screen" style="align-items:center;justify-content:space-between;">' +
      '<div style="text-align:center;flex-shrink:0;">' +
      '<span class="badge badge-gold">🏆 Fim de Jogo!</span>' +
      '<h1 class="title-lg" style="margin:0.2rem 0 0.5rem 0;">' + headingHtml + '</h1>' +
      '<div style="display:flex;align-items:center;justify-content:center;flex-wrap:wrap;">' + podiumHtml + '</div>' +
      '</div>' +
      '<div id="ancient-awards-slot" style="width:100%;flex-shrink:0;"></div>' +
      '<div class="muted-text" style="margin:0;flex-shrink:0;font-size:0.85rem;">O anfitrião pode clicar em <strong>Reiniciar Sala</strong> no celular para jogar novamente!</div>' +
      '</div>';

    var awards = snap.mvpStats && snap.mvpStats.awards ? snap.mvpStats.awards : [];
    if (state.awardsResetKey !== 'gameover') {
      state.awardsResetKey = 'gameover';
      state.awardsPage = 0;
    }
    renderPaginatedAwards('ancient-awards-slot', awards, 3, 'Prêmios & MVPs da Partida', snap.teams);
    if (awards.length > 3) {
      state.awardsTimer = window.setInterval(function () {
        state.awardsPage += 1;
        renderPaginatedAwards('ancient-awards-slot', awards, 3, 'Prêmios & MVPs da Partida', snap.teams);
      }, 6000);
    }
  }

  function syncAudioWithPhase(phase) {
    if (phase === 'PAUSED') {
      audio.pauseBgm();
    } else if (
      phase === 'LOBBY' ||
      phase === 'ROUND_PREP' ||
      phase === 'TRIAGE' ||
      phase === 'REVIEW' ||
      phase === 'FINAL_TOUCHES' ||
      phase === 'INTER_ROUND'
    ) {
      audio.setBgm('lobby');
    } else if (phase === 'PLAYING') {
      audio.setBgm('round');
    } else {
      audio.setBgm('none');
    }
  }

  function renderSnapshot(snap) {
    syncAudioWithPhase(snap.phase);
    runPreloader(snap);
    if (snap.phase !== 'PLAYING' && snap.phase !== 'GRACE_PERIOD') {
      state.renderedPlayingKey = '';
    }
    if (snap.phase !== 'GAME_OVER') {
      state.lastFanfareKey = '';
    }
    switch (snap.phase) {
      case 'LOBBY':
        renderLobby(snap);
        break;
      case 'ROUND_PREP':
        renderRoundPrep(snap);
        break;
      case 'COUNTDOWN':
        renderCountdown(snap);
        break;
      case 'PLAYING':
      case 'PAUSED':
      case 'GRACE_PERIOD':
        renderPlaying(snap);
        break;
      case 'TRIAGE':
      case 'REVIEW':
      case 'FINAL_TOUCHES':
        renderReview(snap);
        break;
      case 'SCORING':
        renderScoring(snap);
        break;
      case 'INTER_ROUND':
        renderInterRound(snap);
        break;
      case 'GAME_OVER':
        renderGameOver(snap);
        break;
      default:
        break;
    }
  }

  /* ===== SOCKET.IO CONNECTION ===== */
  function disconnectSocket() {
    clearTimers();
    if (state.socket) {
      try {
        state.socket.disconnect();
      } catch (_e) { /* ignore */ }
      state.socket = null;
    }
  }

  function connectRoom(code) {
    disconnectSocket();
    state.code = code;
    rootEl.innerHTML =
      '<div class="center-screen"><div class="card center-card"><h1 class="title-lg">Conectando à sala ' +
      escapeHtml(code) +
      '...</h1></div></div>';

    if (typeof window.io !== 'function') {
      renderError('Não foi possível carregar o cliente Socket.IO.');
      return;
    }

    var socket = window.io({
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000
    });
    state.socket = socket;

    function attach() {
      var saved = loadTvSession();
      var payload = {
        code: code,
        isSmartTv: true
      };
      if (saved && saved.code === code && saved.tvToken) {
        payload.tvToken = saved.tvToken;
      }
      socket.emit('tv:attach', payload, function (res) {
        if (!res || !res.ok) {
          disconnectSocket();
          renderError((res && res.message) || 'Sala não encontrada.');
          return;
        }
        saveTvSession({ code: res.code, tvToken: res.tvToken });
      });
    }

    socket.on('connect', attach);
    socket.on('room:state', function (snap) {
      if (snap && typeof snap.serverNow === 'number') {
        state.clockOffsetMs = snap.serverNow - Date.now();
      }
      if (snap && snap.serverVersion) {
        showUpdateBanner(String(snap.serverVersion));
      }
      state.snapshot = snap;
      renderSnapshot(snap);
    });
    socket.on('room:closed', function (data) {
      clearTvSession();
      disconnectSocket();
      renderError((data && data.reason) || 'Sala encerrada.');
    });
    socket.on('session:replaced', function (data) {
      disconnectSocket();
      renderError((data && data.reason) || 'A tela da TV foi assumida em outro navegador.');
    });
    socket.on('review:emoteBurst', function (em) {
      audio.playSfx('emote-pop');
      spawnEmote(em);
    });
    socket.on('sfx:cue', function (data) {
      var cueMap = {
        round_end: 'round-end-buzzer',
        countdown_tick: 'countdown-tick',
        countdown_go: 'countdown-go',
        word_approved: 'word-approved',
        word_blocked: 'word-blocked',
        word_corrected: 'word-corrected',
        word_duplicate_removed: 'word-blocked',
        roulette_spin: 'roulette-tick'
      };
      if (data && cueMap[data.cue]) {
        audio.playSfx(cueMap[data.cue]);
      }
    });

    if (socket.connected) attach();
  }

  function navigateToRoom(code) {
    window.history.pushState(null, '', '/tv-ancient/' + code);
    connectRoom(code);
  }

  window.addEventListener('popstate', function () {
    var code = parseRoomCodeFromPath();
    if (code) connectRoom(code);
    else {
      disconnectSocket();
      renderHome();
    }
  });

  /* ===== BOOTSTRAP ===== */
  checkServerVersion();
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') checkServerVersion();
  });
  var initialCode = parseRoomCodeFromPath();
  if (initialCode) {
    connectRoom(initialCode);
  } else {
    renderHome();
  }
})();
