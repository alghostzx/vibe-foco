import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { RotateCcw, Home } from 'lucide-react';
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
import { TvStreamPlayer } from '../components/tv/TvStreamPlayer.js';
import { useTvImagePreloader } from '../hooks/useTvImagePreloader.js';
import { useWakeLock } from '../hooks/useWakeLock.js';
import {
  clearTvSession,
  createAppSocket,
  loadTvSession,
  saveTvSession,
  type TypedClientSocket,
} from '../lib/socket.js';

export const TvPage: React.FC = () => {
  const { code: routeCode } = useParams<{ code?: string }>();
  const [searchParams] = useSearchParams();
  const isInternalRenderer = searchParams.get('renderer') === '1';
  const rendererSecret = searchParams.get('secret') ?? undefined;
  const navigate = useNavigate();
  const socketRef = useRef<TypedClientSocket | null>(null);

  const [snapshot, setSnapshot] = useState<ClientRoomSnapshot | null>(null);
  const snapshotRef = useRef<ClientRoomSnapshot | null>(null);
  snapshotRef.current = snapshot;
  const [statusError, setStatusError] = useState<string | null>(null);
  const [emotes, setEmotes] = useState<FloatingEmoteInstance[]>([]);
  const [recoverInput, setRecoverInput] = useState('');

  // Physical TV switches seamlessly into lightweight GPU video player when Host activates stream mode
  const isStreamingMode = !isInternalRenderer && snapshot?.streamState?.mode === 'stream';

  // Enable proportional DPI-independent root scaling while TV screen is mounted
  useEffect(() => {
    document.documentElement.classList.add('tv-scale-root');
    return () => {
      document.documentElement.classList.remove('tv-scale-root');
    };
  }, []);

  // Keep TV / mirrored display awake during active room session
  useWakeLock(Boolean(snapshot) && !isInternalRenderer);

  // Progressive high-resolution image preloader (disabled on physical TV while streaming video!)
  const preloader = useTvImagePreloader(
    isStreamingMode ? null : snapshot,
    (preloadStatus) => {
      socketRef.current?.emit('tv:preloadStatus', preloadStatus);
    },
  );

  // Load dynamic BGM playlists and ensure audio unlocks (auto-unlocked in kiosk Chromium renderer)
  useEffect(() => {
    void soundManager.loadPlaylists();
    if (isInternalRenderer) {
      soundManager.unlock();
      return () => {
        soundManager.stopAll();
      };
    }
    const unlockOnce = () => soundManager.unlock();
    window.addEventListener('pointerdown', unlockOnce, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      soundManager.stopAll();
    };
  }, [isInternalRenderer]);

  // Sync dynamic BGM with game phase (silenced on physical TV while remote stream carries audio)
  useEffect(() => {
    if (!snapshot || isStreamingMode) {
      soundManager.setBgm('none');
      return;
    }
    if (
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
  }, [snapshot?.phase, isStreamingMode]);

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
          tvToken:
            !isInternalRenderer && currentSaved?.code === targetCode
              ? currentSaved.tvToken
              : undefined,
          rendererSecret: isInternalRenderer ? rendererSecret : undefined,
        },
        (res) => {
          if (!res.ok) {
            setStatusError(res.message);
            return;
          }
          setStatusError(null);
          if (!isInternalRenderer) {
            saveTvSession({ code: res.code, tvToken: res.tvToken });
          }
        },
      );
    };

    socket.on('connect', attach);
    socket.on('room:state', (next) => {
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
      // Avoid duplicate audio/work when physical TV is displaying the remote GPU video stream
      if (!isInternalRenderer && snapshotRef.current?.streamState?.mode === 'stream') return;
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
      if (!isInternalRenderer && snapshotRef.current?.streamState?.mode === 'stream') return;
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
        return <TvRoundPrep snapshot={snapshot} preloadStatus={preloader.status} />;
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
          />
        );
      case 'SCORING':
        return <TvScoring snapshot={snapshot} />;
      case 'INTER_ROUND':
        return <TvInterRound snapshot={snapshot} />;
      case 'GAME_OVER':
        return <TvGameOver snapshot={snapshot} />;
      default:
        return null;
    }
  };

  if (isStreamingMode && snapshot.streamState) {
    return <TvStreamPlayer code={snapshot.code} streamState={snapshot.streamState} />;
  }

  return (
    <div className="relative w-full app-min-viewport overflow-x-hidden">
      {renderPhase()}
      {!isInternalRenderer && <FullscreenButton variant="tv" />}
    </div>
  );
};
