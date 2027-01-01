import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  CheckCircle2,
  Dices,
  Loader2,
  Play,
  Flag,
  RotateCcw,
  LogOut,
  ArrowRight,
  Image as ImageIcon,
  Trash2,
} from 'lucide-react';
import {
  buildImageVariantUrl,
  FULL_ALPHABET,
  getActiveTeamIds,
  getDeviceIcon,
  getTeamColor,
  IMAGE_VARIANT_LABELS,
  normalizeRoomCode,
  type ClientRoomSnapshot,
  type TeamId,
  type TvPreloadStatus,
} from '@vibe-foco/shared';
import { BrandLogo, SheriffBadge } from '../components/common/BrandLogo.js';
import { FullscreenButton } from '../components/common/FullscreenButton.js';
import { HostLobbyControls } from '../components/play/HostLobbyControls.js';
import { JoinWizard } from '../components/play/JoinWizard.js';
import { MobileFullscreenTip } from '../components/play/MobileFullscreenTip.js';
import { MobilePauseScreen } from '../components/play/MobilePauseScreen.js';
import { MobileReviewHost } from '../components/play/MobileReviewHost.js';
import { MobileReviewPlayer } from '../components/play/MobileReviewPlayer.js';
import { MobileRoundPlay } from '../components/play/MobileRoundPlay.js';
import { MobileVotingScreen } from '../components/play/MobileVotingScreen.js';
import { useWakeLock } from '../hooks/useWakeLock.js';
import {
  clearPlayerSession,
  createAppSocket,
  loadPlayerSession,
  savePlayerSession,
  type TypedClientSocket,
} from '../lib/socket.js';
import { reportServerVersion } from '../lib/version.js';

export const PlayPage: React.FC = () => {
  const { code: routeCode } = useParams<{ code?: string }>();
  const navigate = useNavigate();
  const socketRef = useRef<TypedClientSocket | null>(null);

  const [snapshot, setSnapshot] = useState<ClientRoomSnapshot | null>(null);
  const [needsJoin, setNeedsJoin] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showManualLetters, setShowManualLetters] = useState(false);
  const [showManualImages, setShowManualImages] = useState(false);
  const [confirmDisband, setConfirmDisband] = useState(false);
  const [tvPreloadStatus, setTvPreloadStatus] = useState<TvPreloadStatus | null>(null);
  const actionErrorTimerRef = useRef<number | null>(null);

  const reportActionError = (res: { ok: boolean; message?: string }) => {
    if (res.ok) {
      setActionError(null);
      return;
    }
    setActionError(res.message ?? 'Não foi possível concluir a ação.');
    if (actionErrorTimerRef.current) window.clearTimeout(actionErrorTimerRef.current);
    actionErrorTimerRef.current = window.setTimeout(() => setActionError(null), 5000);
  };

  const saved = loadPlayerSession();
  const [activeCode, setActiveCode] = useState<string>(() =>
    routeCode ? normalizeRoomCode(routeCode) : saved?.code ?? '',
  );
  const boundRef = useRef(false);

  useEffect(() => {
    const nextCode = routeCode ? normalizeRoomCode(routeCode) : loadPlayerSession()?.code ?? '';
    if (nextCode && nextCode !== activeCode) {
      setActiveCode(nextCode);
      setBannerError(null);
      setSnapshot(null);
      setTvPreloadStatus(null);
      boundRef.current = false;
    } else if (!nextCode && !bannerError && !activeCode) {
      navigate('/', { replace: true });
    }
  }, [routeCode, activeCode, bannerError, navigate]);

  // Prevent screen from dimming/locking during active sessions (iOS Safari 16.4+/18.4+ & Android)
  useWakeLock(Boolean(snapshot));

  useEffect(() => {
    if (!activeCode) {
      if (!bannerError) navigate('/', { replace: true });
      return;
    }

    const socket = createAppSocket();
    socketRef.current = socket;

    const tryAutoReconnect = () => {
      const currentSaved = loadPlayerSession();
      if (currentSaved && currentSaved.code === activeCode) {
        socket.emit(
          'player:reconnect',
          { code: activeCode, deviceToken: currentSaved.deviceToken },
          (res) => {
            if (!res.ok) {
              boundRef.current = false;
              const isTerminal =
                res.code === 'INVALID_SESSION' ||
                res.code === 'ROOM_NOT_FOUND' ||
                res.code === 'INVALID_PAYLOAD';
              if (isTerminal) {
                clearPlayerSession();
                setNeedsJoin(true);
              }
            } else {
              boundRef.current = true;
              setNeedsJoin(false);
              setBannerError(null);
            }
          },
        );
      } else {
        boundRef.current = false;
        setNeedsJoin(true);
      }
    };

    socket.on('connect', tryAutoReconnect);
    socket.on('room:state', (next) => {
      boundRef.current = true;
      reportServerVersion(next.serverVersion);
      setSnapshot(next);
      setNeedsJoin(false);
      setBannerError(null);
    });
    socket.on('tv:preloadStatus', (preload) => {
      setTvPreloadStatus(preload);
    });
    socket.on('room:closed', ({ reason }) => {
      boundRef.current = false;
      clearPlayerSession();
      setSnapshot(null);
      setBannerError(reason);
    });
    socket.on('session:replaced', ({ reason }) => {
      boundRef.current = false;
      clearPlayerSession();
      setSnapshot(null);
      setBannerError(reason);
    });

    if (socket.connected) tryAutoReconnect();

    // iOS Safari / Android background recovery: reconnect WS only when disconnected or unbound
    const onWake = () => {
      if (document.visibilityState === 'visible') {
        if (!socket.connected) {
          socket.connect();
        } else if (!boundRef.current) {
          tryAutoReconnect();
        }
      }
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      if (!socket.connected) socket.connect();
      else if (!boundRef.current) tryAutoReconnect();
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('pageshow', onPageShow);

    return () => {
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('pageshow', onPageShow);
      if (actionErrorTimerRef.current) window.clearTimeout(actionErrorTimerRef.current);
      socket.disconnect();
      socketRef.current = null;
      boundRef.current = false;
    };
  }, [activeCode, navigate]);

  const handleJoinNew = (payload: {
    iconId: string;
    playerNames: string[];
    teamId: TeamId;
  }): Promise<string | null> =>
    new Promise((resolve) => {
      const socket = socketRef.current;
      if (!socket) return resolve('Sem conexão com o servidor.');
      socket.emit('player:join', { code: activeCode, ...payload }, (res) => {
        if (!res.ok) return resolve(res.message);
        savePlayerSession({
          code: activeCode,
          deviceId: res.deviceId,
          deviceToken: res.deviceToken,
        });
        setNeedsJoin(false);
        resolve(null);
      });
    });

  const handleAdoptDevice = (deviceId: string, force: boolean): Promise<string | null> =>
    new Promise((resolve) => {
      const socket = socketRef.current;
      if (!socket) return resolve('Sem conexão com o servidor.');
      socket.emit('player:adopt', { code: activeCode, deviceId, force }, (res) => {
        if (!res.ok) return resolve(res.message);
        savePlayerSession({
          code: activeCode,
          deviceId: res.deviceId,
          deviceToken: res.deviceToken,
        });
        setNeedsJoin(false);
        resolve(null);
      });
    });

  const handleLeaveRoom = () => {
    socketRef.current?.emit('player:leave', () => {
      clearPlayerSession();
      navigate('/');
    });
  };

  if (bannerError) {
    return (
      <div className="min-h-screen stage-spotlight flex items-center justify-center p-6">
        <div className="party-card rounded-3xl p-7 max-w-md w-full text-center space-y-4">
          <div className="text-4xl">📱</div>
          <h1 className="font-display text-2xl font-bold text-cream">Sessão Encerrada</h1>
          <p className="text-sm text-cream/80 font-semibold">{bannerError}</p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="w-full cursor-pointer rounded-2xl bg-brand-tangerine py-3 font-display text-lg font-bold text-white"
          >
            Voltar ao Início
          </button>
        </div>
      </div>
    );
  }

  if (needsJoin) {
    return (
      <JoinWizard
        code={activeCode}
        onJoinNew={handleJoinNew}
        onAdoptDevice={handleAdoptDevice}
        onBackHome={() => navigate('/')}
      />
    );
  }

  if (!snapshot || !snapshot.selfDeviceId) {
    return (
      <div className="min-h-screen stage-spotlight flex items-center justify-center text-cream font-display text-xl">
        Conectando à sala {activeCode}...
      </div>
    );
  }

  const selfDevice = snapshot.devices.find((d) => d.id === snapshot.selfDeviceId);
  if (!selfDevice) {
    return (
      <JoinWizard
        code={activeCode}
        onJoinNew={handleJoinNew}
        onAdoptDevice={handleAdoptDevice}
        onBackHome={() => navigate('/')}
      />
    );
  }

  const isHost = snapshot.hostDeviceId === selfDevice.id;
  const socket = socketRef.current!;
  const myTeam = snapshot.teams[selfDevice.teamId] ?? snapshot.teams.A;
  const myPalette = getTeamColor(myTeam.colorId);
  const myIcon = getDeviceIcon(selfDevice.iconId);

  // PAUSED -> strictly hide everything for everyone (including host)
  if (snapshot.phase === 'PAUSED') {
    return (
      <MobilePauseScreen
        isHost={isHost}
        pausedFromPhase={snapshot.currentRound?.pausedFromPhase}
        onResume={() => socket.emit('host:resumeRound', () => {})}
      />
    );
  }

  // PLAYING / GRACE_PERIOD -> team-tinted light theme typing screen
  if (snapshot.phase === 'PLAYING' || snapshot.phase === 'GRACE_PERIOD') {
    return (
      <MobileRoundPlay
        snapshot={snapshot}
        teamId={selfDevice.teamId}
        isHost={isHost}
        onSubmitWord={(text, typingDurationMs) =>
          new Promise((resolve) => {
            socket.emit('word:submit', { text, typingDurationMs }, (res) => {
              resolve(res.ok ? null : res.message);
            });
          })
        }
        onPause={() => socket.emit('host:pauseRound', () => {})}
      />
    );
  }

  // TRIAGE / REVIEW / FINAL_TOUCHES
  if (
    snapshot.phase === 'TRIAGE' ||
    snapshot.phase === 'REVIEW' ||
    snapshot.phase === 'FINAL_TOUCHES'
  ) {
    // Collective Voting Mode during REVIEW: everyone (including Host) uses the voting screen
    if (snapshot.phase === 'REVIEW' && snapshot.currentRound?.voting) {
      return (
        <MobileVotingScreen
          snapshot={snapshot}
          isHost={isHost}
          onCastVote={(wordId, choice) =>
            new Promise((resolve) => {
              socket.emit('vote:cast', { wordId, choice }, (res) => {
                resolve(res.ok ? null : res.message);
              });
            })
          }
          onPlacePin={(wordId, x, y) =>
            new Promise((resolve) => {
              socket.emit('vote:placePin', { wordId, x, y }, (res) => {
                resolve(res.ok ? null : res.message);
              });
            })
          }
          onSetEditing={(editing) =>
            new Promise((resolve) => {
              socket.emit('host:votingSetEditing', { editing }, (res) => {
                resolve(res.ok ? null : res.message);
              });
            })
          }
          onCorrectWord={(wordId, correctedText) =>
            new Promise((resolve) => {
              socket.emit('host:votingCorrectWord', { wordId, correctedText }, (res) => {
                if (!res.ok) resolve({ error: res.message });
                else resolve({ removedAsDuplicate: res.removedAsDuplicate });
              });
            })
          }
          onForceClose={(wordId) =>
            new Promise((resolve) => {
              socket.emit('host:votingForceClose', { wordId }, (res) => {
                resolve(res.ok ? null : res.message);
              });
            })
          }
          onSendEmote={(emoteId) =>
            new Promise((resolve) => {
              socket.emit('review:emote', { emoteId }, (res) => {
                resolve(res.ok ? null : res.message);
              });
            })
          }
          onPause={() => socket.emit('host:pauseRound', () => {})}
        />
      );
    }

    if (isHost) {
      return (
        <MobileReviewHost
          snapshot={snapshot}
          onResolveTriage={(pairId, action) =>
            new Promise((resolve) => {
              socket.emit('host:resolveTriage', { pairId, action }, (res) => {
                if (!res.ok) resolve({ error: res.message });
                else resolve({});
              });
            })
          }
          onReviewDecision={(mode, wordId, action, correctedText) =>
            new Promise((resolve) => {
              const event = mode === 'review' ? 'host:reviewWord' : 'host:finalTouchWord';
              socket.emit(event, { wordId, action, correctedText }, (res) => {
                if (!res.ok) resolve({ error: res.message });
                else resolve({ removedAsDuplicate: res.removedAsDuplicate });
              });
            })
          }
          onStartScoring={() => socket.emit('host:startScoring', () => {})}
        />
      );
    }
    return (
      <MobileReviewPlayer
        snapshot={snapshot}
        onSendEmote={(emoteId) =>
          new Promise((resolve) => {
            socket.emit('review:emote', { emoteId }, (res) => {
              resolve(res.ok ? null : res.message);
            });
          })
        }
      />
    );
  }

  // LOBBY / ROUND_PREP / COUNTDOWN / SCORING / INTER_ROUND / GAME_OVER
  const unusedSelectedImages = snapshot.availableImages.filter(
    (img) =>
      snapshot.settings.selectedImageIds.includes(img.id) &&
      !snapshot.usedImageIds.includes(img.id),
  );

  return (
    <div className="app-min-viewport stage-spotlight px-4 py-5 flex flex-col items-center">
      <div className="w-full max-w-md space-y-5">
        {/* Identity Header */}
        <header className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-3xl">{myIcon.emoji}</span>
            <div className="min-w-0">
              <div className="font-display font-bold text-cream truncate flex items-center gap-1.5">
                {selfDevice.playerNames.join(' & ')}
                {isHost && <SheriffBadge className="w-4 h-4 shrink-0" />}
              </div>
              <div className="text-xs font-bold" style={{ color: myPalette.secondary }}>
                {myTeam.name} • Sala {snapshot.code}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <FullscreenButton variant="mobile" />
            <button
              type="button"
              onClick={handleLeaveRoom}
              title="Sair da sala"
              className="cursor-pointer rounded-xl bg-white/10 hover:bg-red-500/30 p-2 text-cream/80"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {actionError && (
          <div
            role="alert"
            data-testid="play-action-error"
            className="rounded-2xl bg-amber-500/20 border border-amber-400/60 px-3.5 py-2 text-xs font-bold text-amber-100 text-center"
          >
            {actionError}
          </div>
        )}

        {/* LOBBY */}
        {snapshot.phase === 'LOBBY' && (
          <>
            <MobileFullscreenTip />
            {isHost ? (
              <HostLobbyControls
                snapshot={snapshot}
                onUpdateTeam={(teamId, name, colorId) =>
                  socket.emit('host:updateTeam', { teamId, name, colorId }, reportActionError)
                }
                onAddTeam={() => socket.emit('host:addTeam', reportActionError)}
                onRemoveTeam={() => socket.emit('host:removeTeam', reportActionError)}
                onUpdateSettings={(patch) =>
                  socket.emit('host:updateSettings', patch, reportActionError)
                }
                onMoveDevice={(deviceId, targetTeamId) =>
                  socket.emit('host:moveDevice', { deviceId, targetTeamId }, reportActionError)
                }
                onTransferHost={(targetDeviceId) =>
                  socket.emit('host:transferHost', { targetDeviceId }, reportActionError)
                }
                onStartMatch={() => socket.emit('host:startMatch', reportActionError)}
              />
            ) : (
              <div className="party-card rounded-3xl p-6 text-center space-y-4">
                <BrandLogo size="sm" />
                <h1 className="font-display text-2xl font-bold text-cream">
                  Tudo pronto por aqui!
                </h1>
                <p className="text-sm text-cream/75 font-semibold">
                  Aguarde o anfitrião finalizar as configurações e iniciar a partida. Fique de olho na TV!
                </p>
              </div>
            )}
          </>
        )}

        {/* ROUND PREP */}
        {snapshot.phase === 'ROUND_PREP' && snapshot.currentRound && (
          <div className="party-card rounded-3xl p-5 space-y-4">
            <div className="text-center space-y-1">
              <div className="text-xs uppercase font-bold text-brand-gold">
                Preparação • Rodada {snapshot.currentRound.roundNumber}
              </div>
              <div className="font-display text-6xl font-bold text-cream">
                Letra {snapshot.currentRound.letter}
              </div>
            </div>

            {isHost ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    data-testid="btn-reroll-letter"
                    onClick={() => socket.emit('host:pickLetter', { mode: 'random' }, () => {})}
                    className="cursor-pointer rounded-2xl bg-brand-magenta/85 hover:bg-brand-magenta py-3 font-display font-bold text-white flex items-center justify-center gap-1.5"
                  >
                    <Dices className="w-5 h-5" />
                    Resortear Letra
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowManualLetters((v) => !v)}
                    className="cursor-pointer rounded-2xl bg-white/15 hover:bg-white/25 py-3 font-display font-bold text-cream"
                  >
                    Escolher Letra
                  </button>
                </div>

                {showManualLetters && (
                  <div className="grid grid-cols-7 gap-1.5 p-2 rounded-2xl bg-plum-950/75">
                    {FULL_ALPHABET.map((letter) => (
                      <button
                        key={letter}
                        type="button"
                        data-testid={`pick-letter-${letter}`}
                        onClick={() => {
                          socket.emit('host:pickLetter', { mode: 'manual', letter }, () => {});
                          setShowManualLetters(false);
                        }}
                        className={`cursor-pointer rounded-lg py-1.5 font-display font-bold text-sm ${
                          snapshot.currentRound?.letter === letter
                            ? 'bg-brand-gold text-plum-950'
                            : 'bg-white/10 text-cream hover:bg-white/20'
                        }`}
                      >
                        {letter}
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => socket.emit('host:pickImage', { mode: 'random' }, () => {})}
                    className="cursor-pointer rounded-2xl bg-brand-teal/85 hover:bg-brand-teal py-2.5 font-display text-sm font-bold text-white flex items-center justify-center gap-1.5"
                  >
                    <ImageIcon className="w-4 h-4" />
                    Trocar Imagem
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowManualImages((v) => !v)}
                    className="cursor-pointer rounded-2xl bg-white/15 hover:bg-white/25 py-2.5 font-display text-sm font-bold text-cream"
                  >
                    Escolher Cena
                  </button>
                </div>

                {showManualImages && (
                  <div className="grid grid-cols-3 gap-2 max-h-52 overflow-y-auto p-2 rounded-2xl bg-plum-950/75">
                    {unusedSelectedImages.map((img) => (
                      <button
                        key={img.id}
                        type="button"
                        title={`${img.label} (${img.collectionName})`}
                        onClick={() => {
                          socket.emit(
                            'host:pickImage',
                            { mode: 'manual', imageId: img.id },
                            () => {},
                          );
                          setShowManualImages(false);
                        }}
                        className={`relative cursor-pointer rounded-xl overflow-hidden border-2 aspect-[4/3] ${
                          snapshot.currentRound?.imageId === img.id
                            ? 'border-brand-gold'
                            : 'border-white/15'
                        }`}
                      >
                        <img
                          src={img.thumbUrl ?? buildImageVariantUrl(img.url, 'thumb')}
                          alt={img.label}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-1 py-0.5 text-[9px] font-bold text-white truncate">
                          {img.label}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {tvPreloadStatus &&
                  tvPreloadStatus.activeImageId === snapshot.currentRound.imageId && (
                    <div
                      data-testid="host-tv-preload-status"
                      className="rounded-2xl bg-plum-950/70 border border-white/10 px-3 py-2 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-[11px] font-bold">
                        <span
                          className={`inline-flex items-center gap-1.5 ${
                            tvPreloadStatus.activeReady ? 'text-emerald-300' : 'text-brand-gold'
                          }`}
                        >
                          {tvPreloadStatus.activeReady ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Cena pronta na TV
                              {tvPreloadStatus.resolvedVariant
                                ? ` (${IMAGE_VARIANT_LABELS[tvPreloadStatus.resolvedVariant]})`
                                : ''}
                            </>
                          ) : (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              TV carregando imagem...
                            </>
                          )}
                        </span>
                        <span className="text-cream/70 tabular-nums">
                          {tvPreloadStatus.activeReady
                            ? `${tvPreloadStatus.preloadedCount}/${tvPreloadStatus.totalSelectedCount} em cache`
                            : `${tvPreloadStatus.activePercent}%`}
                        </span>
                      </div>
                      {!tvPreloadStatus.activeReady && (
                        <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-brand-teal to-brand-gold transition-all duration-150"
                            style={{
                              width: `${Math.max(5, Math.min(100, tvPreloadStatus.activePercent))}%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}

                <button
                  type="button"
                  data-testid="btn-start-countdown"
                  onClick={() => socket.emit('host:startCountdown', () => {})}
                  className="w-full cursor-pointer rounded-2xl bg-emerald-500 hover:bg-emerald-400 py-4 font-display text-xl font-bold text-plum-950 tile-shadow flex items-center justify-center gap-2"
                >
                  <Play className="w-6 h-6 fill-current" />
                  Começar Rodada (3, 2, 1!)
                </button>
              </div>
            ) : (
              <p className="text-center text-sm text-cream/75 font-semibold">
                Olhe para a TV! O anfitrião está definindo a letra e a imagem da rodada.
              </p>
            )}
          </div>
        )}

        {/* COUNTDOWN */}
        {snapshot.phase === 'COUNTDOWN' && snapshot.currentRound && (
          <div className="party-card rounded-3xl p-8 text-center space-y-3">
            <div className="text-5xl">🚀</div>
            <h1 className="font-display text-3xl font-bold text-brand-gold">Prepare os dedos!</h1>
            <p className="font-display text-xl text-cream">
              Letra da rodada: <strong className="text-brand-tangerine">{snapshot.currentRound.letter}</strong>
            </p>
          </div>
        )}

        {/* SCORING */}
        {snapshot.phase === 'SCORING' && (
          <div className="party-card rounded-3xl p-6 text-center space-y-4">
            <div className="text-5xl">💥</div>
            <h1 className="font-display text-2xl font-bold text-cream">
              Contagem Animada na TV!
            </h1>
            <p className="text-sm text-cream/75 font-semibold">
              Acompanhe as colisões de palavras e a soma dos pontos na tela principal.
            </p>
            {isHost && (
              <button
                type="button"
                data-testid="btn-finish-scoring"
                onClick={() => socket.emit('host:finishScoring', () => {})}
                className="w-full cursor-pointer rounded-2xl bg-brand-gold hover:bg-yellow-300 py-3.5 font-display text-lg font-bold text-plum-950 flex items-center justify-center gap-2"
              >
                Ir para Resumo da Rodada
                <ArrowRight className="w-5 h-5" />
              </button>
            )}
          </div>
        )}

        {/* INTER ROUND */}
        {snapshot.phase === 'INTER_ROUND' && (() => {
          const isRoundWins = (snapshot.settings.scoringMode ?? 'total_points') === 'round_wins';
          const activeTeamIds = getActiveTeamIds(snapshot);
          return (
          <div className="party-card rounded-3xl p-6 space-y-4 text-center">
            <h1 className="font-display text-2xl font-bold text-cream">Entre Rodadas</h1>
            <div className="grid grid-cols-2 gap-3">
              {activeTeamIds.map((tid) => {
                const team = snapshot.teams[tid];
                if (!team) return null;
                const pal = getTeamColor(team.colorId);
                return (
                  <div
                    key={tid}
                    className="rounded-2xl bg-plum-950/70 p-3 border"
                    style={{ borderColor: `${pal.primary}55` }}
                  >
                    <div className="text-xs font-bold truncate" style={{ color: pal.secondary }}>
                      {team.name}
                    </div>
                    <div className="font-display text-3xl font-bold text-cream">
                      {team.score}
                    </div>
                    <div className="text-[10px] uppercase tracking-wider font-bold text-cream/55">
                      {isRoundWins
                        ? team.score === 1
                          ? 'vitória'
                          : 'vitórias'
                        : team.score === 1
                          ? 'ponto'
                          : 'pontos'}
                    </div>
                  </div>
                );
              })}
            </div>

            {isHost ? (
              <div className="space-y-2.5 pt-2">
                {snapshot.remainingImagesCount > 0 && (
                  <button
                    type="button"
                    data-testid="btn-next-round"
                    onClick={() => socket.emit('host:nextRound', reportActionError)}
                    className="w-full cursor-pointer rounded-2xl bg-emerald-500 hover:bg-emerald-400 py-3.5 font-display text-xl font-bold text-plum-950 tile-shadow flex items-center justify-center gap-2"
                  >
                    <Play className="w-5 h-5 fill-current" />
                    Próxima Rodada ({snapshot.remainingImagesCount} rest.)
                  </button>
                )}
                <button
                  type="button"
                  data-testid="btn-end-match"
                  onClick={() => socket.emit('host:endMatch', () => {})}
                  className="w-full cursor-pointer rounded-2xl bg-brand-magenta hover:bg-pink-500 py-3.5 font-display text-lg font-bold text-white flex items-center justify-center gap-2"
                >
                  <Flag className="w-5 h-5" />
                  Encerrar Jogo e Ver MVPs
                </button>
              </div>
            ) : (
              <p className="text-sm text-cream/75 font-semibold">
                Aguardando o anfitrião iniciar a próxima rodada ou encerrar a partida.
              </p>
            )}
          </div>
          );
        })()}

        {/* GAME OVER */}
        {snapshot.phase === 'GAME_OVER' && (
          <div className="party-card rounded-3xl p-6 space-y-4 text-center">
            <div className="text-5xl">🏆</div>
            <h1 className="font-display text-3xl font-bold text-brand-gold">Partida Encerrada!</h1>
            <p className="text-sm text-cream/80 font-semibold">
              Confira o placar final e os MVPs na tela da TV!
            </p>
            {isHost && (
              <div className="space-y-3 pt-1">
                <button
                  type="button"
                  data-testid="btn-restart-room"
                  onClick={() => {
                    setConfirmDisband(false);
                    socket.emit('host:restartRoom', () => {});
                  }}
                  className="w-full cursor-pointer rounded-2xl bg-brand-teal hover:bg-cyan-500 py-4 font-display text-xl font-bold text-white tile-shadow flex items-center justify-center gap-2"
                >
                  <RotateCcw className="w-5 h-5" />
                  Reiniciar Sala (Manter Jogadores)
                </button>

                {!confirmDisband ? (
                  <button
                    type="button"
                    data-testid="btn-disband-room"
                    onClick={() => setConfirmDisband(true)}
                    className="w-full cursor-pointer rounded-2xl bg-red-500/20 hover:bg-red-500/35 border-2 border-red-400/50 py-3 font-display text-base font-bold text-red-100 flex items-center justify-center gap-2"
                  >
                    <Trash2 className="w-5 h-5" />
                    Desmantelar Sala
                  </button>
                ) : (
                  <div className="rounded-2xl bg-red-950/75 border-2 border-red-400 p-3.5 space-y-2.5">
                    <p className="text-xs font-bold text-red-100">
                      Tem certeza? A sala será encerrada e todos (TV e celulares) serão desconectados.
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDisband(false)}
                        className="cursor-pointer rounded-xl bg-white/15 py-2.5 text-sm font-bold text-cream"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        data-testid="btn-confirm-disband-room"
                        onClick={() => socket.emit('host:disbandRoom', () => {})}
                        className="cursor-pointer rounded-xl bg-red-600 hover:bg-red-500 py-2.5 text-sm font-display font-bold text-white"
                      >
                        Sim, Desmantelar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
