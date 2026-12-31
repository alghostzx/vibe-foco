import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { RotateCcw, Home, VolumeX } from 'lucide-react';
import {
  normalizeRoomCode,
  type ClientRoomSnapshot,
} from '@vibe-foco/shared';
import { soundManager } from '../audio/soundManager.js';
import { FullscreenButton } from '../components/common/FullscreenButton.js';
import { TvCountdown } from '../components/tv/TvCountdown.js';
import { TvGameOver } from '../components/tv/TvGameOver.js';
import { TvInterRound } from '../components/tv/TvInterRound.js';
import { TvLobby } from '../components/tv/TvLobby.js';
import { TvPlaying } from '../components/tv/TvPlaying.js';
import { TvReview, type FloatingEmoteInstance } from '../components/tv/TvReview.js';
import { TvRoundPrep } from '../components/tv/TvRoundPrep.js';
import { TvScoring } from '../components/tv/TvScoring.js';
import {
  detectSmartTvBrowser,
  useTvImagePreloader,
} from '../hooks/useTvImagePreloader.js';
import { useWakeLock } from '../hooks/useWakeLock.js';
import {
  clearTvSession,
  createAppSocket,
  loadTvSession,
  saveTvSession,
  type TypedClientSocket,
} from '../lib/socket.js';
import { reportServerVersion } from '../lib/version.js';

export const TvPage: React.FC = () => {
  const { code: routeCode } = useParams<{ code?: string }>();
  const navigate = useNavigate();
  const socketRef = useRef<TypedClientSocket | null>(null);

  const [snapshot, setSnapshot] = useState<ClientRoomSnapshot | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [emotes, setEmotes] = useState<FloatingEmoteInstance[]>([]);
  const [recoverInput, setRecoverInput] = useState('');
  const [autoplayBlocked, setAutoplayBlocked] = useState(() =>
    soundManager.isAutoplayBlocked(),
  );

  const localIsSmartTv = useMemo(() => detectSmartTvBrowser(), []);
  const performanceMode =
    snapshot?.settings.tvPerformanceMode ??
    Boolean(snapshot?.tvAutoPerformanceMode || localIsSmartTv);

  // Enable proportional DPI-independent root scaling while TV screen is mounted
  useEffect(() => {
    document.documentElement.classList.add('tv-scale-root');
    return () => {
      document.documentElement.classList.remove('tv-scale-root');
      document.documentElement.classList.remove('tv-perf-mode');
    };
  }, []);

  // Toggle lightweight CSS performance mode when active (auto on Smart TVs or Host switch)
  useEffect(() => {
    document.documentElement.classList.toggle('tv-perf-mode', performanceMode);
  }, [performanceMode]);

  // Keep TV / mirrored display awake during active room session
  useWakeLock(Boolean(snapshot));

  // Progressive high-resolution image preloader (active round first, rest in background)
  const preloader = useTvImagePreloader(snapshot, (preloadStatus) => {
    socketRef.current?.emit('tv:preloadStatus', preloadStatus);
  });

  // Load dynamic BGM playlists, track autoplay-blocked status, and keep unlock listeners active until unblocked
  useEffect(() => {
    void soundManager.loadPlaylists();
    let listenersRemoved = false;
    const removeUnlockListeners = () => {
      if (listenersRemoved) return;
      listenersRemoved = true;
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
    };
    const unlockOnGesture = () => {
      soundManager.unlock();
      if (!soundManager.isAutoplayBlocked()) {
        removeUnlockListeners();
      }
    };
    const unsubscribe = soundManager.subscribeAutoplayBlocked((blocked) => {
      setAutoplayBlocked(blocked);
      if (blocked && listenersRemoved) {
        listenersRemoved = false;
        window.addEventListener('pointerdown', unlockOnGesture);
        window.addEventListener('keydown', unlockOnGesture);
      } else if (!blocked) {
        removeUnlockListeners();
      }
    });
    window.addEventListener('pointerdown', unlockOnGesture);
    window.addEventListener('keydown', unlockOnGesture);
    return () => {
      unsubscribe();
      removeUnlockListeners();
      soundManager.stopAll();
    };
  }, []);

  // Sync dynamic BGM with game phase
  useEffect(() => {
    if (!snapshot) {
      soundManager.setBgm('none');
      return;
    }
    if (snapshot.phase === 'PAUSED') {
      soundManager.pauseBgm();
    } else if (
      snapshot.phase === 'LOBBY' ||
      snapshot.phase === 'ROUND_PREP' ||
      snapshot.phase === 'TRIAGE' ||
      snapshot.phase === 'REVIEW' ||
      snapshot.phase === 'FINAL_TOUCHES' ||
      snapshot.phase === 'INTER_ROUND'
    ) {
      soundManager.setBgm('lobby');
    } else if (snapshot.phase === 'PLAYING') {
      soundManager.setBgm('round');
    } else {
      soundManager.setBgm('none');
    }
  }, [snapshot?.phase]);

  useEffect(() => {
    const saved = loadTvSession();
    const targetCode = routeCode ? normalizeRoomCode(routeCode) : saved?.code ?? '';
    if (!targetCode) {
      navigate('/', { replace: true });
      return;
    }

    const socket = createAppSocket();
    socketRef.current = socket;

    const attach = () => {
      const currentSaved = loadTvSession();
      socket.emit(
        'tv:attach',
        {
          code: targetCode,
          tvToken: currentSaved?.code === targetCode ? currentSaved.tvToken : undefined,
          isSmartTv: localIsSmartTv,
        },
        (res) => {
          if (!res.ok) {
            setStatusError(res.message);
            return;
          }
          setStatusError(null);
          saveTvSession({ code: res.code, tvToken: res.tvToken });
        },
      );
    };

    socket.on('connect', attach);
    socket.on('room:state', (next) => {
      reportServerVersion(next.serverVersion);
      setSnapshot(next);
      setStatusError(null);
    });
    socket.on('room:closed', ({ reason }) => {
      clearTvSession();
      setSnapshot(null);
      setStatusError(reason);
    });
    socket.on('session:replaced', ({ reason }) => {
      setSnapshot(null);
      setStatusError(reason);
    });
    socket.on('review:emoteBurst', (emote) => {
      soundManager.playSfx('emote-pop');
      const durationSec = 2.8 + Math.random() * 0.7;
      const instance: FloatingEmoteInstance = {
        ...emote,
        leftPct: 8 + Math.random() * 80,
        driftX: (Math.random() - 0.5) * 70,
        peakScale: 1.05 + Math.random() * 0.25,
        durationSec,
      };
      setEmotes((prev) => [...prev.slice(-24), instance]);
      window.setTimeout(() => {
        setEmotes((prev) => prev.filter((e) => e.id !== instance.id));
      }, Math.round(durationSec * 1000) + 250);
    });
    socket.on('sfx:cue', ({ cue }) => {
      const map: Record<typeof cue, Parameters<typeof soundManager.playSfx>[0]> = {
        round_end: 'round-end-buzzer',
        countdown_tick: 'countdown-tick',
        countdown_go: 'countdown-go',
        word_approved: 'word-approved',
        word_blocked: 'word-blocked',
        word_corrected: 'word-corrected',
        word_duplicate_removed: 'word-blocked',
        roulette_spin: 'roulette-tick',
      };
      soundManager.playSfx(map[cue]);
    });

    if (socket.connected) attach();

    const onWake = () => {
      if (document.visibilityState === 'visible') {
        if (!socket.connected) socket.connect();
        else attach();
      }
    };
    document.addEventListener('visibilitychange', onWake);

    return () => {
      document.removeEventListener('visibilitychange', onWake);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [routeCode, navigate]);

  const handleFallbackRecover = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeRoomCode(recoverInput);
    if (clean.length === 6) {
      soundManager.unlock();
      navigate(`/tv/${clean}`);
    }
  };

  if (statusError) {
    return (
      <div className="min-h-screen stage-spotlight flex items-center justify-center p-6">
        <div className="party-card rounded-3xl p-8 max-w-md w-full text-center space-y-5">
          <div className="text-5xl">📺</div>
          <h1 className="font-display text-3xl font-bold text-cream">Sessão da TV Desconectada</h1>
          <p className="text-cream/75 font-semibold">{statusError}</p>

          <form onSubmit={handleFallbackRecover} className="space-y-3 pt-2">
            <input
              type="text"
              value={recoverInput}
              onChange={(e) => setRecoverInput(e.target.value.toUpperCase())}
              maxLength={6}
              placeholder="Código de 6 caracteres"
              className="w-full rounded-xl bg-plum-950/80 border-2 border-white/20 px-4 py-3 text-center font-display text-xl tracking-widest uppercase text-cream"
            />
            <button
              type="submit"
              className="w-full cursor-pointer rounded-xl bg-brand-teal hover:bg-cyan-500 py-3 font-display font-bold text-lg text-white flex items-center justify-center gap-2"
            >
              <RotateCcw className="w-5 h-5" />
              Reconectar / Recuperar Sessão
            </button>
          </form>

          <button
            type="button"
            onClick={() => navigate('/')}
            className="w-full cursor-pointer rounded-xl bg-white/10 hover:bg-white/20 py-2.5 font-bold text-sm text-cream flex items-center justify-center gap-2"
          >
            <Home className="w-4 h-4" />
            Voltar ao Início
          </button>
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="min-h-screen stage-spotlight flex items-center justify-center text-cream font-display text-2xl">
        Conectando à sala na TV...
      </div>
    );
  }

  const renderPhase = () => {
    const activeImageId = snapshot.currentRound?.imageId;
    const resolvedRoundImageSrc = preloader.resolveSrc(
      activeImageId,
      snapshot.currentRound?.imageUrl,
    );

    switch (snapshot.phase) {
      case 'LOBBY':
        return <TvLobby snapshot={snapshot} />;
      case 'ROUND_PREP':
        return (
          <TvRoundPrep
            snapshot={snapshot}
            preloadStatus={preloader.status}
            performanceMode={performanceMode}
          />
        );
      case 'COUNTDOWN':
        return <TvCountdown snapshot={snapshot} />;
      case 'PLAYING':
      case 'PAUSED':
      case 'GRACE_PERIOD':
        return (
          <TvPlaying
            snapshot={snapshot}
            resolvedImageSrc={resolvedRoundImageSrc}
            imageReady={preloader.isReady(activeImageId)}
            imagePercent={preloader.getPercent(activeImageId)}
            performanceMode={performanceMode}
          />
        );
      case 'TRIAGE':
      case 'REVIEW':
      case 'FINAL_TOUCHES':
        return (
          <TvReview
            snapshot={snapshot}
            emotes={emotes}
            resolvedImageSrc={resolvedRoundImageSrc}
            performanceMode={performanceMode}
          />
        );
      case 'SCORING':
        return <TvScoring snapshot={snapshot} />;
      case 'INTER_ROUND':
        return <TvInterRound snapshot={snapshot} performanceMode={performanceMode} />;
      case 'GAME_OVER':
        return <TvGameOver snapshot={snapshot} performanceMode={performanceMode} />;
      default:
        return null;
    }
  };

  return (
    <MotionConfig reducedMotion={performanceMode ? 'always' : 'user'}>
      <div
        data-tv-perf-mode={performanceMode ? 'true' : 'false'}
        className="relative w-full app-viewport overflow-hidden"
      >
        {renderPhase()}
        {autoplayBlocked && (
          <button
            type="button"
            data-testid="tv-autoplay-unlock-pill"
            onClick={() => soundManager.unlock()}
            className="fixed bottom-4 left-4 z-50 cursor-pointer rounded-full bg-plum-950/90 border-2 border-brand-gold/80 px-4 py-2 text-sm font-bold text-brand-gold flex items-center gap-2 shadow-lg hover:bg-plum-900 transition"
          >
            <VolumeX className="w-4 h-4 shrink-0" />
            Clique ou aperte OK na TV para ativar o áudio
          </button>
        )}
        <FullscreenButton variant="tv" />
      </div>
    </MotionConfig>
  );
};
