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

const FALLBACK_BGM_URLS: Record<ActiveBgmScene, string> = {
  lobby: '/audio/bgm-lobby.mp3',
  round: '/audio/bgm-round.mp3',
};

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

/**
 * TV-only audio manager.
 * Zero in-app volume controls (100% controlled via TV remote).
 * Supports dynamic shuffled playlists served from /data/audio/{lobby,round}
 * with automatic fallback to bundled default tracks.
 */
class TvSoundManager {
  private unlocked = false;
  private currentBgmMode: BgmMode = 'none';
  private bgmEl: HTMLAudioElement | null = null;
  private currentTrackUrl: string | null = null;
  private audioCtx: AudioContext | null = null;

  private playlists: Record<ActiveBgmScene, string[]> = {
    lobby: [FALLBACK_BGM_URLS.lobby],
    round: [FALLBACK_BGM_URLS.round],
  };
  private hasCustomPlaylist: Record<ActiveBgmScene, boolean> = {
    lobby: false,
    round: false,
  };
  private queues: Record<ActiveBgmScene, string[]> = {
    lobby: [],
    round: [],
  };
  private lastPlayed: Record<ActiveBgmScene, string | null> = {
    lobby: null,
    round: null,
  };
  private playlistLoadPromise: Promise<void> | null = null;

  unlock(): void {
    if (!this.unlocked) {
      this.unlocked = true;
      try {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (Ctx) {
          this.audioCtx = new Ctx();
          if (this.audioCtx.state === 'suspended') {
            void this.audioCtx.resume();
          }
        }
      } catch {
        // Ignore in non-audio/headless environments
      }
      // If a BGM mode was requested before unlock, start it now
      if (this.currentBgmMode !== 'none' && !this.bgmEl) {
        this.startNextTrack(this.currentBgmMode);
      }
    }
    void this.loadPlaylists();
  }

  loadPlaylists(): Promise<void> {
    if (this.playlistLoadPromise) return this.playlistLoadPromise;
    if (typeof fetch !== 'function') {
      this.playlistLoadPromise = Promise.resolve();
      return this.playlistLoadPromise;
    }

    this.playlistLoadPromise = fetch('/api/audio/tracks')
      .then((res) => (res.ok ? (res.json() as Promise<AudioTracksResponse>) : null))
      .then((data) => {
        if (!data) return;
        this.setPlaylists({
          lobby: (data.lobby ?? []).map((t) => t.url).filter(Boolean),
          round: (data.round ?? []).map((t) => t.url).filter(Boolean),
        });
      })
      .catch(() => {
        // Keep bundled fallback playlists silently
      });
    return this.playlistLoadPromise;
  }

  setPlaylists(next: Partial<Record<ActiveBgmScene, string[]>>): void {
    for (const scene of ['lobby', 'round'] as const) {
      const urls = next[scene];
      if (!urls) continue;
      if (urls.length > 0) {
        this.playlists[scene] = [...urls];
        this.hasCustomPlaylist[scene] = true;
        this.queues[scene] = [];
        // If this scene is currently playing the fallback track, switch cleanly to custom shuffled track
        if (
          this.currentBgmMode === scene &&
          this.unlocked &&
          this.currentTrackUrl === FALLBACK_BGM_URLS[scene]
        ) {
          this.startNextTrack(scene);
        }
      } else {
        this.playlists[scene] = [FALLBACK_BGM_URLS[scene]];
        this.hasCustomPlaylist[scene] = false;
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

  private stopCurrentBgmElement(): void {
    if (!this.bgmEl) return;
    this.bgmEl.onended = null;
    this.bgmEl.onerror = null;
    try {
      this.bgmEl.pause();
      this.bgmEl.currentTime = 0;
    } catch {
      // Ignore in test/jsdom
    }
    this.bgmEl = null;
    this.currentTrackUrl = null;
  }

  private startNextTrack(scene: ActiveBgmScene, retryCount = 0): void {
    this.stopCurrentBgmElement();
    if (!this.unlocked || this.currentBgmMode !== scene) return;

    const url = this.dequeueNextTrack(scene);
    const isSingleTrack = this.playlists[scene].length <= 1;

    try {
      const audio = new Audio(url);
      audio.loop = isSingleTrack;
      audio.volume = scene === 'lobby' ? 0.34 : 0.42;
      this.bgmEl = audio;
      this.currentTrackUrl = url;

      if (!isSingleTrack) {
        audio.onended = () => {
          if (this.bgmEl === audio && this.currentBgmMode === scene) {
            this.startNextTrack(scene);
          }
        };
      }

      audio.onerror = () => {
        if (this.bgmEl !== audio || this.currentBgmMode !== scene) return;
        if (retryCount < 2 && !isSingleTrack) {
          this.startNextTrack(scene, retryCount + 1);
        } else if (url !== FALLBACK_BGM_URLS[scene]) {
          // Last-resort fallback to bundled track
          this.playlists[scene] = [FALLBACK_BGM_URLS[scene]];
          this.queues[scene] = [];
          this.startNextTrack(scene, retryCount + 1);
        }
      };

      void audio.play().catch(() => {
        // Browser autoplay policy blocked before user gesture
      });
    } catch {
      // Ignore in test/jsdom
    }
  }

  setBgm(mode: BgmMode): void {
    if (this.currentBgmMode === mode) return;
    this.currentBgmMode = mode;

    if (mode === 'none') {
      this.stopCurrentBgmElement();
      return;
    }

    if (!this.unlocked) {
      this.stopCurrentBgmElement();
      return;
    }

    this.startNextTrack(mode);
  }

  playSfx(name: SfxName): void {
    if (!this.unlocked) return;
    try {
      const audio = new Audio(`/audio/${name}.mp3`);
      audio.volume = name === 'round-end-buzzer' ? 0.95 : 0.72;
      void audio.play().catch(() => {
        this.playFallbackBeep(name);
      });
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
