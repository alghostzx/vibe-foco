export type BgmMode = 'none' | 'lobby' | 'round';
type ActiveBgmScene = Exclude<BgmMode, 'none'>;

export type SfxName =
  | 'countdown-tick'
  | 'countdown-go'
  | 'round-end-buzzer'
  | 'word-approved'
  | 'word-blocked'
  | 'word-corrected'
  | 'antimatter-clash'
  | 'point-pop'
  | 'roulette-tick'
  | 'emote-pop'
  | 'victory-fanfare';

const ALL_SFX_NAMES: readonly SfxName[] = [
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
  'victory-fanfare',
];

const FALLBACK_BGM_URLS: Record<ActiveBgmScene, string> = {
  lobby: '/audio/bgm-lobby.mp3',
  round: '/audio/bgm-round.mp3',
};

const BGM_TARGET_VOLUME: Record<ActiveBgmScene, number> = {
  lobby: 0.34,
  round: 0.42,
};

/** 1-sample silent WAV used to bless the persistent BGM <audio> element during a user gesture */
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

const FADE_IN_MS = 380;
const FADE_OUT_MS = 260;
const PLAYLIST_WAIT_TIMEOUT_MS = 1500;
const STALL_RECOVERY_MS = 6000;

interface AudioTracksResponse {
  lobby?: Array<{ url: string; title?: string }>;
  round?: Array<{ url: string; title?: string }>;
}

function shuffleStrings(items: readonly string[], avoidFirst?: string | null): string[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  // Avoid playing the exact same track twice in a row across reshuffles
  if (arr.length > 1 && avoidFirst && arr[0] === avoidFirst) {
    const swapIdx = 1 + Math.floor(Math.random() * (arr.length - 1));
    [arr[0], arr[swapIdx]] = [arr[swapIdx]!, arr[0]!];
  }
  return arr;
}

function isAutoplayRejection(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: unknown }).name ?? '');
    if (name === 'NotAllowedError') return true;
  }
  const msg = String(err);
  return /NotAllowedError|not allowed|user gesture|autoplay/i.test(msg);
}

/**
 * TV-only audio manager.
 * - Zero in-app volume controls (100% controlled via TV remote).
 * - SFX: preloaded & decoded once into Web Audio API AudioBuffers (<5ms latency,
 *   unlimited polyphony, zero decoder pool exhaustion).
 * - BGM: single persistent pre-blessed HTMLAudioElement reused across scenes and
 *   track changes so Safari, Chrome, and Smart TVs never reject track switches.
 * - Exposes autoplayBlocked state so TvPage can show a discreet unlock prompt
 *   after direct F5 reloads when the browser blocks sound.
 */
class TvSoundManager {
  private unlocked = false;
  private autoplayBlocked = false;
  private autoplayListeners = new Set<(blocked: boolean) => void>();

  private currentBgmMode: BgmMode = 'none';
  private pausedForGamePause = false;
  private bgmEl: HTMLAudioElement | null = null;
  private currentTrackUrl: string | null = null;
  private bgmTransitionToken = 0;
  private fadeTimerId: number | null = null;
  private stallTimerId: number | null = null;
  private retryCount = 0;

  private audioCtx: AudioContext | null = null;
  private sfxBuffers = new Map<SfxName, AudioBuffer>();
  private sfxPreloadStarted = false;

  private playlists: Record<ActiveBgmScene, string[]> = {
    lobby: [FALLBACK_BGM_URLS.lobby],
    round: [FALLBACK_BGM_URLS.round],
  };
  private playlistsReady = false;
  private queues: Record<ActiveBgmScene, string[]> = {
    lobby: [],
    round: [],
  };
  private lastPlayed: Record<ActiveBgmScene, string | null> = {
    lobby: null,
    round: null,
  };
  private playlistLoadPromise: Promise<void> | null = null;

  private setAutoplayBlocked(next: boolean): void {
    if (this.autoplayBlocked === next) return;
    this.autoplayBlocked = next;
    for (const listener of this.autoplayListeners) {
      listener(next);
    }
  }

  isAutoplayBlocked(): boolean {
    return this.autoplayBlocked;
  }

  subscribeAutoplayBlocked(listener: (blocked: boolean) => void): () => void {
    this.autoplayListeners.add(listener);
    return () => {
      this.autoplayListeners.delete(listener);
    };
  }

  private ensureAudioContext(): AudioContext | null {
    if (this.audioCtx) {
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
      return this.audioCtx;
    }
    if (typeof window === 'undefined') return null;
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.audioCtx = new Ctx();
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
      return this.audioCtx;
    } catch {
      return null;
    }
  }

  private preloadSfxBuffers(): void {
    if (this.sfxPreloadStarted) return;
    if (typeof fetch !== 'function') return;
    const ctx = this.ensureAudioContext();
    if (!ctx || typeof ctx.decodeAudioData !== 'function') return;
    this.sfxPreloadStarted = true;

    for (const name of ALL_SFX_NAMES) {
      void fetch(`/audio/${name}.mp3`)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((buf) => (buf && this.audioCtx ? this.audioCtx.decodeAudioData(buf.slice(0)) : null))
        .then((decoded) => {
          if (decoded) {
            this.sfxBuffers.set(name, decoded);
          }
        })
        .catch(() => {
          // Keep individual SFX failure non-fatal; playSfx will gracefully fallback
        });
    }
  }

  private ensureBgmElement(): HTMLAudioElement | null {
    if (this.bgmEl) return this.bgmEl;
    if (typeof Audio === 'undefined') return null;
    try {
      const audio = new Audio();
      audio.preload = 'auto';

      audio.onended = () => {
        if (this.bgmEl !== audio || this.currentBgmMode === 'none') return;
        const scene = this.currentBgmMode;
        if (this.playlists[scene].length > 1) {
          this.retryCount = 0;
          this.playTrackInPersistentElement(scene);
        }
      };

      audio.onerror = () => {
        if (this.bgmEl !== audio || this.currentBgmMode === 'none') return;
        // Ignore error events triggered while resetting src to empty/silent
        if (!this.currentTrackUrl) return;
        const scene = this.currentBgmMode;
        const isSingleTrack = this.playlists[scene].length <= 1;
        if (this.retryCount < 2 && !isSingleTrack) {
          this.retryCount += 1;
          this.playTrackInPersistentElement(scene);
        } else if (this.currentTrackUrl !== FALLBACK_BGM_URLS[scene]) {
          this.playlists[scene] = [FALLBACK_BGM_URLS[scene]];
          this.queues[scene] = [];
          this.retryCount += 1;
          this.playTrackInPersistentElement(scene);
        }
      };

      audio.onstalled = () => {
        if (this.bgmEl !== audio || this.currentBgmMode === 'none' || !this.currentTrackUrl) return;
        this.scheduleStallRecovery(this.currentBgmMode, this.currentTrackUrl);
      };

      audio.onplaying = () => {
        this.clearStallTimer();
        if (this.currentTrackUrl) {
          this.unlocked = true;
          this.preloadSfxBuffers();
          this.setAutoplayBlocked(false);
        }
      };

      this.bgmEl = audio;
      return audio;
    } catch {
      return null;
    }
  }

  private clearFadeTimer(): void {
    if (this.fadeTimerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.fadeTimerId);
    }
    this.fadeTimerId = null;
  }

  private clearStallTimer(): void {
    if (this.stallTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.stallTimerId);
    }
    this.stallTimerId = null;
  }

  private scheduleStallRecovery(scene: ActiveBgmScene, stalledUrl: string): void {
    this.clearStallTimer();
    if (typeof window === 'undefined') return;
    this.stallTimerId = window.setTimeout(() => {
      this.stallTimerId = null;
      if (
        this.currentBgmMode === scene &&
        this.currentTrackUrl === stalledUrl &&
        this.bgmEl &&
        !this.bgmEl.paused &&
        this.bgmEl.readyState < 3
      ) {
        this.playTrackInPersistentElement(scene);
      }
    }, STALL_RECOVERY_MS);
  }

  private fadeVolume(
    audio: HTMLAudioElement,
    toVolume: number,
    durationMs: number,
    onDone?: () => void,
  ): void {
    this.clearFadeTimer();
    const clampedTarget = Math.max(0, Math.min(1, toVolume));
    if (durationMs <= 0 || typeof window === 'undefined') {
      try {
        audio.volume = clampedTarget;
      } catch {
        // Ignore
      }
      onDone?.();
      return;
    }

    const startVol = Number.isFinite(audio.volume) ? audio.volume : 0;
    const stepMs = 35;
    const totalSteps = Math.max(1, Math.round(durationMs / stepMs));
    let step = 0;

    this.fadeTimerId = window.setInterval(() => {
      step += 1;
      const ratio = Math.min(1, step / totalSteps);
      const nextVol = startVol + (clampedTarget - startVol) * ratio;
      try {
        audio.volume = Math.max(0, Math.min(1, nextVol));
      } catch {
        // Ignore
      }
      if (ratio >= 1) {
        this.clearFadeTimer();
        onDone?.();
      }
    }, stepMs);
  }

  unlock(): void {
    const wasBlocked = this.autoplayBlocked;
    this.unlocked = true;
    this.setAutoplayBlocked(false);

    this.ensureAudioContext();
    this.preloadSfxBuffers();
    void this.loadPlaylists();

    const audio = this.ensureBgmElement();
    // Bless the persistent <audio> element synchronously during the user gesture
    // when nothing is currently playing so future async scene switches stay authorized.
    if (audio && !this.currentTrackUrl && !audio.src) {
      try {
        audio.src = SILENT_WAV_DATA_URI;
        audio.volume = 0;
        const p = audio.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            if (this.currentBgmMode === 'none' && !this.currentTrackUrl) {
              audio.pause();
            }
          }).catch(() => {
            // Ignore silent prime failures
          });
        }
      } catch {
        // Ignore in headless/jsdom
      }
    }

    if (this.currentBgmMode !== 'none' && !this.pausedForGamePause) {
      const shouldStartOrResume =
        !this.currentTrackUrl || wasBlocked || Boolean(audio?.paused);
      if (shouldStartOrResume) {
        if (this.currentTrackUrl && audio && audio.paused) {
          const targetVol = BGM_TARGET_VOLUME[this.currentBgmMode];
          try {
            audio.volume = Math.min(audio.volume || 0.08, targetVol);
            const p = audio.play();
            if (p && typeof p.then === 'function') {
              p.then(() => this.fadeVolume(audio, targetVol, FADE_IN_MS)).catch((err) => {
                if (isAutoplayRejection(err)) this.setAutoplayBlocked(true);
              });
            }
          } catch {
            // Ignore in headless/jsdom
          }
        } else {
          this.beginScenePlayback(this.currentBgmMode, ++this.bgmTransitionToken);
        }
      }
      return;
    }
  }

  loadPlaylists(): Promise<void> {
    if (this.playlistLoadPromise) return this.playlistLoadPromise;
    if (typeof fetch !== 'function') {
      this.playlistsReady = true;
      this.playlistLoadPromise = Promise.resolve();
      return this.playlistLoadPromise;
    }

    this.playlistLoadPromise = fetch('/api/audio/tracks')
      .then((res) => (res.ok ? (res.json() as Promise<AudioTracksResponse>) : null))
      .then((data) => {
        this.playlistsReady = true;
        if (!data) return;
        this.setPlaylists({
          lobby: (data.lobby ?? []).map((t) => t.url).filter(Boolean),
          round: (data.round ?? []).map((t) => t.url).filter(Boolean),
        });
      })
      .catch(() => {
        this.playlistsReady = true;
        // Keep bundled fallback playlists silently
      });
    return this.playlistLoadPromise;
  }

  setPlaylists(next: Partial<Record<ActiveBgmScene, string[]>>): void {
    this.playlistsReady = true;
    for (const scene of ['lobby', 'round'] as const) {
      const urls = next[scene];
      if (!urls) continue;
      if (urls.length > 0) {
        this.playlists[scene] = [...urls];
        this.queues[scene] = [];
        // If this scene is currently playing the fallback track, transition smoothly to custom shuffled track
        if (
          this.currentBgmMode === scene &&
          this.currentTrackUrl === FALLBACK_BGM_URLS[scene]
        ) {
          this.retryCount = 0;
          this.playTrackInPersistentElement(scene);
        }
      } else {
        this.playlists[scene] = [FALLBACK_BGM_URLS[scene]];
        this.queues[scene] = [];
      }
    }
  }

  getPlaylist(scene: ActiveBgmScene): readonly string[] {
    return this.playlists[scene];
  }

  private dequeueNextTrack(scene: ActiveBgmScene): string {
    const list = this.playlists[scene];
    if (list.length === 0) return FALLBACK_BGM_URLS[scene];
    if (list.length === 1) return list[0]!;

    if (this.queues[scene].length === 0) {
      this.queues[scene] = shuffleStrings(list, this.lastPlayed[scene]);
    }
    const next = this.queues[scene].shift() ?? list[0]!;
    this.lastPlayed[scene] = next;
    return next;
  }

  private pausePersistentBgm(immediate = true): void {
    this.clearFadeTimer();
    this.clearStallTimer();
    this.currentTrackUrl = null;
    if (!this.bgmEl) return;
    if (immediate) {
      try {
        this.bgmEl.pause();
        this.bgmEl.currentTime = 0;
      } catch {
        // Ignore in test/jsdom
      }
      return;
    }
    const audio = this.bgmEl;
    this.fadeVolume(audio, 0, FADE_OUT_MS, () => {
      if (this.currentBgmMode === 'none') {
        try {
          audio.pause();
          audio.currentTime = 0;
        } catch {
          // Ignore
        }
      }
    });
  }

  private playTrackInPersistentElement(scene: ActiveBgmScene): void {
    if (this.currentBgmMode !== scene || this.pausedForGamePause) return;
    const audio = this.ensureBgmElement();
    if (!audio) return;

    const url = this.dequeueNextTrack(scene);
    const isSingleTrack = this.playlists[scene].length <= 1;
    const targetVolume = BGM_TARGET_VOLUME[scene];

    this.clearFadeTimer();
    this.clearStallTimer();
    this.currentTrackUrl = url;

    const attemptPlay = (allowCanPlayRetry: boolean) => {
      if (this.currentBgmMode !== scene || this.currentTrackUrl !== url || this.pausedForGamePause) {
        return;
      }
      try {
        const playPromise = audio.play();
        if (playPromise && typeof playPromise.then === 'function') {
          playPromise
            .then(() => {
              if (
                this.currentBgmMode === scene &&
                this.currentTrackUrl === url &&
                !this.pausedForGamePause
              ) {
                this.unlocked = true;
                this.preloadSfxBuffers();
                this.setAutoplayBlocked(false);
                this.fadeVolume(audio, targetVolume, FADE_IN_MS);
              } else {
                try {
                  audio.pause();
                } catch {
                  // Ignore
                }
              }
            })
            .catch((err) => {
              if (isAutoplayRejection(err)) {
                this.setAutoplayBlocked(true);
                return;
              }
              // Retry once when media finishes buffering if play() was interrupted by src reload (AbortError)
              if (
                allowCanPlayRetry &&
                this.currentBgmMode === scene &&
                this.currentTrackUrl === url &&
                !this.pausedForGamePause
              ) {
                const onCanPlay = () => {
                  audio.removeEventListener('canplay', onCanPlay);
                  attemptPlay(false);
                };
                audio.addEventListener('canplay', onCanPlay, { once: true });
              }
            });
        } else {
          audio.volume = targetVolume;
        }
      } catch {
        // Ignore in test/jsdom
      }
    };

    try {
      audio.loop = isSingleTrack;
      audio.src = url;
      if (typeof audio.load === 'function') {
        audio.load();
      }
      audio.volume = Math.min(0.06, targetVolume);
    } catch {
      // Ignore in test/jsdom
    }

    attemptPlay(true);
  }

  /**
   * Pauses the current BGM track in place (keeping src and playback position)
   * so resuming after PAUSED -> PLAYING continues smoothly without reloading.
   */
  pauseBgm(): void {
    this.pausedForGamePause = true;
    this.clearFadeTimer();
    this.clearStallTimer();
    if (!this.bgmEl) return;
    try {
      this.bgmEl.pause();
    } catch {
      // Ignore in test/jsdom
    }
  }

  private resumePausedBgm(scene: ActiveBgmScene): void {
    const audio = this.bgmEl;
    if (!audio || !this.currentTrackUrl) {
      this.beginScenePlayback(scene, ++this.bgmTransitionToken);
      return;
    }
    const targetVolume = BGM_TARGET_VOLUME[scene];
    const url = this.currentTrackUrl;
    this.clearFadeTimer();
    this.clearStallTimer();
    try {
      audio.volume = Math.min(0.08, targetVolume);
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (
            this.currentBgmMode === scene &&
            this.currentTrackUrl === url &&
            !this.pausedForGamePause
          ) {
            this.unlocked = true;
            this.preloadSfxBuffers();
            this.setAutoplayBlocked(false);
            this.fadeVolume(audio, targetVolume, FADE_IN_MS);
          } else {
            try {
              audio.pause();
            } catch {
              // Ignore
            }
          }
        }).catch((err) => {
          if (isAutoplayRejection(err)) {
            this.setAutoplayBlocked(true);
          } else if (this.currentBgmMode === scene && !this.pausedForGamePause) {
            // Fallback to a clean track start if the paused element could not resume
            this.playTrackInPersistentElement(scene);
          }
        });
      } else {
        audio.volume = targetVolume;
      }
    } catch {
      this.playTrackInPersistentElement(scene);
    }
  }

  private beginScenePlayback(scene: ActiveBgmScene, token: number): void {
    const startNow = () => {
      if (this.bgmTransitionToken !== token || this.currentBgmMode !== scene) return;
      this.retryCount = 0;

      // If another track is currently audible, fade it out smoothly before swapping src
      if (this.bgmEl && this.currentTrackUrl && !this.bgmEl.paused && this.bgmEl.volume > 0.04) {
        const audio = this.bgmEl;
        this.currentTrackUrl = null;
        this.fadeVolume(audio, 0, FADE_OUT_MS, () => {
          if (this.bgmTransitionToken === token && this.currentBgmMode === scene) {
            this.playTrackInPersistentElement(scene);
          }
        });
      } else {
        this.playTrackInPersistentElement(scene);
      }
    };

    if (this.playlistsReady) {
      startNow();
      return;
    }

    // Wait briefly for /api/audio/tracks so Lobby never starts with the bundled fallback
    // only to abruptly jump into the jazz playlist 50ms later.
    const waitPromise = Promise.race([
      this.loadPlaylists(),
      new Promise<void>((resolve) => {
        if (typeof window !== 'undefined') {
          window.setTimeout(resolve, PLAYLIST_WAIT_TIMEOUT_MS);
        } else {
          resolve();
        }
      }),
    ]);
    void waitPromise.then(startNow);
  }

  setBgm(mode: BgmMode): void {
    const wasPausedForGame = this.pausedForGamePause;
    if (mode === 'none') {
      this.pausedForGamePause = false;
      if (this.currentBgmMode === 'none') return;
      this.currentBgmMode = 'none';
      this.bgmTransitionToken += 1;
      this.pausePersistentBgm(true);
      return;
    }

    // Resume exact same track right where it left off after PAUSED -> PLAYING!
    if (this.currentBgmMode === mode) {
      if (wasPausedForGame) {
        this.pausedForGamePause = false;
        this.resumePausedBgm(mode);
      }
      return;
    }

    this.pausedForGamePause = false;
    this.currentBgmMode = mode;
    const token = ++this.bgmTransitionToken;
    this.beginScenePlayback(mode, token);
  }

  playSfx(name: SfxName): void {
    if (!this.unlocked) return;
    const volume = name === 'round-end-buzzer' ? 0.95 : 0.72;

    // Primary path: Web Audio API decoded AudioBuffer (<5ms latency, unlimited polyphony)
    const buffer = this.sfxBuffers.get(name);
    if (buffer) {
      const ctx = this.ensureAudioContext();
      if (ctx) {
        try {
          const source = ctx.createBufferSource();
          const gain = ctx.createGain();
          source.buffer = buffer;
          gain.gain.setValueAtTime(volume, ctx.currentTime);
          source.connect(gain);
          gain.connect(ctx.destination);
          source.start(0);
          return;
        } catch {
          // Fall through to lightweight fallback
        }
      }
    }

    // Fallback while buffers are still decoding or when Web Audio API is unavailable
    try {
      const audio = new Audio(`/audio/${name}.mp3`);
      audio.volume = volume;
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        void p.catch(() => {
          this.playFallbackBeep(name);
        });
      }
    } catch {
      this.playFallbackBeep(name);
    }
  }

  private playFallbackBeep(name: SfxName): void {
    if (!this.audioCtx) return;
    try {
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      const now = this.audioCtx.currentTime;
      osc.frequency.setValueAtTime(
        name === 'word-blocked' || name === 'round-end-buzzer' ? 220 : 660,
        now,
      );
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.start(now);
      osc.stop(now + 0.26);
    } catch {
      // Ignore
    }
  }

  stopAll(): void {
    this.setBgm('none');
  }
}

export const soundManager = new TvSoundManager();
