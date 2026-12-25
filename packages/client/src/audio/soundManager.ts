export type BgmMode = 'none' | 'lobby' | 'round';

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

const BGM_URLS: Record<Exclude<BgmMode, 'none'>, string> = {
  lobby: '/audio/bgm-lobby.mp3',
  round: '/audio/bgm-round.mp3',
};

/**
 * TV-only audio manager.
 * Zero in-app volume controls (100% controlled via TV remote).
 * Unlocks automatically on the initial "Modo Televisão" click.
 */
class TvSoundManager {
  private unlocked = false;
  private currentBgmMode: BgmMode = 'none';
  private bgmEl: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;

  unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        this.audioCtx = new Ctx();
        if (this.audioCtx.state === 'suspended') {
          void this.audioCtx.resume();
        }
      }
    } catch {
      // Ignore in non-audio/headless environments
    }
  }

  setBgm(mode: BgmMode): void {
    if (this.currentBgmMode === mode) return;
    this.currentBgmMode = mode;

    if (this.bgmEl) {
      this.bgmEl.pause();
      this.bgmEl.currentTime = 0;
      this.bgmEl = null;
    }

    if (mode === 'none' || !this.unlocked) return;

    try {
      const audio = new Audio(BGM_URLS[mode]);
      audio.loop = true;
      audio.volume = mode === 'lobby' ? 0.35 : 0.42;
      this.bgmEl = audio;
      void audio.play().catch(() => {
        // Browser autoplay policy blocked before user gesture
      });
    } catch {
      // Ignore in test/jsdom
    }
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
