import React, { memo } from 'react';
import { motion } from 'framer-motion';
import { Loader2, PauseCircle, Timer, MessageSquareText } from 'lucide-react';
import {
  getActiveTeamIds,
  getDeviceIcon,
  getTeamColor,
  type ClientRoomSnapshot,
  type TeamId,
} from '@vibe-foco/shared';
import { useServerClock } from '../../hooks/useServerClock.js';
import { useViewportMetrics } from '../../hooks/useViewport.js';
import { SheriffBadge } from '../common/BrandLogo.js';

interface TvPlayingProps {
  snapshot: ClientRoomSnapshot;
  resolvedImageSrc?: string | null;
  imageReady?: boolean;
  imagePercent?: number;
  performanceMode?: boolean;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function useRoundSecondsLeft(
  phaseEndsAt: number | null,
  remainingMs: number,
  paused: boolean,
  serverNow: number | undefined,
): number {
  const estimatedNow = useServerClock(serverNow, 150);
  if (paused || !phaseEndsAt) {
    return Math.ceil(remainingMs / 1000);
  }
  return Math.ceil(Math.max(0, phaseEndsAt - estimatedNow) / 1000);
}

/**
 * Isolated countdown readout so 150ms timer ticks never re-render the 4K round image
 * or team rosters on Smart TVs.
 */
const RoundTimerDisplay = memo<{
  phaseEndsAt: number | null;
  remainingMs: number;
  isGrace: boolean;
  performanceMode: boolean;
  serverNow: number | undefined;
}>(({ phaseEndsAt, remainingMs, isGrace, performanceMode, serverNow }) => {
  const secondsLeft = useRoundSecondsLeft(phaseEndsAt, remainingMs, false, serverNow);
  const isDanger = !isGrace && secondsLeft <= 10;
  const isWarning = !isGrace && !isDanger && secondsLeft <= 30;

  const timerColorClass = isGrace
    ? 'text-red-300 border-red-400 bg-red-500/25'
    : isDanger
      ? `text-red-200 border-red-500 bg-red-600/35 ${performanceMode ? '' : 'animate-pulse'}`
      : isWarning
        ? 'text-amber-200 border-amber-400 bg-amber-500/25'
        : 'text-cream border-white/20 bg-plum-950/75';

  return (
    <div
      data-testid="tv-timer"
      className={`mt-1 w-full rounded-2xl border-2 py-2.5 font-display text-3xl xl:text-5xl font-bold tabular-nums ${timerColorClass}`}
    >
      {isGrace ? `${secondsLeft}s` : formatClock(secondsLeft)}
    </div>
  );
});
RoundTimerDisplay.displayName = 'RoundTimerDisplay';

const GraceCountdownBanner = memo<{
  phaseEndsAt: number | null;
  remainingMs: number;
  serverNow: number | undefined;
}>(({ phaseEndsAt, remainingMs, serverNow }) => {
  const secondsLeft = useRoundSecondsLeft(phaseEndsAt, remainingMs, false, serverNow);
  return (
    <motion.div
      initial={{ scale: 0.85, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      data-testid="tv-grace-banner"
      className="p-6 text-center space-y-3"
    >
      <div className="text-6xl">⏰</div>
      <h2 className="font-display text-4xl xl:text-5xl font-bold text-brand-gold">
        TEMPO ESGOTADO!
      </h2>
      <p className="text-base xl:text-xl text-cream/80 font-semibold max-w-md mx-auto">
        Quem já estava digitando tem <strong>{secondsLeft}s</strong> para finalizar e enviar a palavra!
      </p>
    </motion.div>
  );
});
GraceCountdownBanner.displayName = 'GraceCountdownBanner';

export const TvPlaying: React.FC<TvPlayingProps> = ({
  snapshot,
  resolvedImageSrc,
  imageReady = true,
  imagePercent = 100,
  performanceMode = false,
}) => {
  const round = snapshot.currentRound;
  const viewport = useViewportMetrics();

  if (!round) return null;

  // Full screen opaque pause veil hiding the round image completely
  if (snapshot.phase === 'PAUSED') {
    const isPausedFromVoting = round.pausedFromPhase === 'REVIEW';
    const pausedSecondsLeft = Math.ceil(round.remainingMs / 1000);
    return (
      <div
        data-testid="tv-paused-overlay"
        className="app-viewport stage-spotlight flex flex-col items-center justify-center p-8 text-center gap-6"
      >
        {performanceMode ? (
          <div className="w-28 h-28 rounded-full bg-brand-gold/20 border-4 border-brand-gold flex items-center justify-center">
            <PauseCircle className="w-16 h-16 text-brand-gold" />
          </div>
        ) : (
          <motion.div
            animate={{ scale: [1, 1.07, 1] }}
            transition={{ repeat: Infinity, duration: 1.6 }}
            className="w-28 h-28 rounded-full bg-brand-gold/20 border-4 border-brand-gold flex items-center justify-center"
          >
            <PauseCircle className="w-16 h-16 text-brand-gold" />
          </motion.div>
        )}
        <h1 className="font-display text-5xl sm:text-6xl font-bold text-cream">
          {isPausedFromVoting ? 'VOTAÇÃO PAUSADA' : 'JOGO PAUSADO'}
        </h1>
        <p className="text-lg sm:text-xl text-cream/75 font-semibold max-w-lg">
          {isPausedFromVoting
            ? 'A imagem, a palavra e os apontamentos estão ocultos até o anfitrião retomar a votação.'
            : 'A imagem e todos os celulares estão ocultos até o anfitrião retomar a rodada.'}
        </p>
        {!isPausedFromVoting && (
          <div className="party-card rounded-2xl px-6 py-3 font-display text-2xl text-brand-gold">
            Tempo restante: {pausedSecondsLeft}s
          </div>
        )}
      </div>
    );
  }

  const isGrace = snapshot.phase === 'GRACE_PERIOD';
  // Adaptive mirroring layout: stack cleanly if mirrored on portrait/narrow displays
  const isStacked = viewport.aspectRatio < 1.15 || viewport.width < 820;
  const isRoundWins = (snapshot.settings.scoringMode ?? 'total_points') === 'round_wins';
  const activeTeamIds = getActiveTeamIds(snapshot);
  const isCompactMultiTeam = activeTeamIds.length >= 3;

  const renderTeamRoster = (teamId: TeamId) => {
    const team = snapshot.teams[teamId];
    if (!team) return null;
    const palette = getTeamColor(team.colorId);
    const wordCount =
      round.wordCountsByTeam?.[teamId] ??
      (teamId === 'A' ? round.wordCountA : teamId === 'B' ? round.wordCountB : 0);
    const players = snapshot.devices
      .filter((d) => d.teamId === teamId)
      .flatMap((d) => {
        const icon = getDeviceIcon(d.iconId);
        const isHost = snapshot.hostDeviceId === d.id;
        return d.playerNames.map((name, idx) => ({
          key: `${d.id}-${idx}`,
          name,
          icon,
          isHost,
        }));
      });

    return (
      <div
        key={teamId}
        className={`rounded-2xl ${isCompactMultiTeam ? 'p-2 space-y-1' : 'p-3 space-y-1.5'} border-2 min-w-0`}
        style={{ backgroundColor: `${palette.primary}20`, borderColor: `${palette.primary}99` }}
      >
        <div className="flex items-center justify-between gap-2">
          <div
            className={`font-display ${
              isCompactMultiTeam ? 'text-sm xl:text-base' : 'text-base xl:text-lg'
            } font-bold truncate text-cream`}
          >
            {team.name}
          </div>
          <div
            title={isRoundWins ? 'Vitórias de rodada' : 'Pontos acumulados'}
            className={`rounded-xl px-2 py-0.5 font-display ${
              isCompactMultiTeam ? 'text-sm xl:text-base' : 'text-lg xl:text-xl'
            } font-bold shrink-0`}
            style={{ backgroundColor: palette.primary, color: palette.textOnPrimary }}
          >
            {isRoundWins ? `🏆 ${team.score}` : team.score}
          </div>
        </div>
        <div
          className={`flex items-center gap-1.5 ${
            isCompactMultiTeam ? 'text-xs' : 'text-xs xl:text-sm'
          } font-bold text-cream/90`}
        >
          <MessageSquareText className="w-3.5 h-3.5 shrink-0" />
          <span data-testid={`tv-wordcount-${teamId}`}>
            {wordCount} {wordCount === 1 ? 'palavra' : 'palavras'}
          </span>
        </div>
        {!viewport.isShortViewport && !isCompactMultiTeam && (
          <div className="flex flex-wrap gap-1 pt-0.5 max-h-[4.2rem] overflow-hidden">
            {players.slice(0, 8).map((p) => (
              <span
                key={p.key}
                className="inline-flex items-center gap-1 rounded-full bg-plum-950/70 px-2 py-0.5 text-[11px] font-bold text-cream/90 max-w-full truncate"
              >
                <span className="shrink-0">{p.icon.emoji}</span>
                <span className="truncate">{p.name}</span>
                {p.isHost && <SheriffBadge className="w-3.5 h-3.5 shrink-0" />}
              </span>
            ))}
            {players.length > 8 && (
              <span className="inline-flex items-center rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-bold text-cream/85">
                +{players.length - 8}
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className={`app-viewport stage-spotlight p-3 sm:p-4 xl:p-6 overflow-hidden flex gap-4 ${
        isStacked ? 'flex-col' : 'flex-row'
      }`}
    >
      {/* Left / Top: Prominent 4:3 Image Frame (fluidly scales for mirrored TVs without clipping) */}
      <div className="flex-1 min-w-0 min-h-0 flex items-center justify-center">
        <div className="relative w-full h-full max-h-full max-w-full flex items-center justify-center">
          <div className="relative max-w-full max-h-full aspect-[4/3] h-full rounded-3xl overflow-hidden border-4 border-white/15 bg-plum-950/90 shadow-2xl flex items-center justify-center">
            {isGrace || !round.imageUrl ? (
              <GraceCountdownBanner
                phaseEndsAt={round.phaseEndsAt}
                remainingMs={round.remainingMs}
                serverNow={snapshot.serverNow}
              />
            ) : (
              <>
                <img
                  src={resolvedImageSrc ?? round.imageUrl}
                  alt="Imagem da rodada"
                  data-testid="tv-round-image"
                  className={`w-full h-full object-contain select-none transition-opacity duration-200 ${
                    imageReady ? 'opacity-100' : 'opacity-0'
                  }`}
                  draggable={false}
                />
                {!imageReady && (
                  <div
                    data-testid="tv-playing-loading-overlay"
                    className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 bg-plum-950/90 text-center"
                  >
                    <Loader2 className="w-10 h-10 text-brand-gold animate-spin" />
                    <div className="font-display text-xl font-bold text-cream">
                      Carregando cena em alta resolução...
                    </div>
                    <div className="w-64 max-w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-brand-teal via-brand-gold to-brand-tangerine transition-all duration-150"
                        style={{ width: `${Math.max(6, Math.min(100, imagePercent))}%` }}
                      />
                    </div>
                    <div className="text-xs font-bold text-cream/75 tabular-nums">
                      {imagePercent}%
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Right / Bottom Sidebar */}
      <aside
        className={`flex flex-col justify-between gap-2.5 min-h-0 overflow-hidden shrink-0 ${
          isStacked ? 'w-full' : 'w-[17.5rem] lg:w-[19rem] xl:w-[21rem]'
        }`}
      >
        {/* Round badge + Letter + Timer */}
        <div className="party-card rounded-3xl p-3.5 space-y-2.5 text-center">
          <div className="text-xs font-bold uppercase tracking-widest text-cream/70">
            Rodada {round.roundNumber}
          </div>

          <div className="flex items-center justify-center gap-3">
            <div className="flex flex-col items-center shrink-0">
              <span className="text-[0.6875rem] uppercase font-bold text-cream/60">Letra</span>
              <div
                data-testid="tv-active-letter"
                className="w-16 h-16 xl:w-20 xl:h-20 rounded-2xl bg-gradient-to-br from-brand-magenta to-brand-tangerine font-display text-4xl xl:text-5xl font-bold text-white flex items-center justify-center tile-shadow"
              >
                {round.letter}
              </div>
            </div>

            <div className="flex flex-col items-center flex-1 min-w-0">
              <span className="text-[0.6875rem] uppercase font-bold text-cream/60 flex items-center gap-1">
                <Timer className="w-3.5 h-3.5" />
                {isGrace ? 'Tempo Extra' : 'Tempo'}
              </span>
              <RoundTimerDisplay
                phaseEndsAt={round.phaseEndsAt}
                remainingMs={round.remainingMs}
                isGrace={isGrace}
                performanceMode={performanceMode}
                serverNow={snapshot.serverNow}
              />
            </div>
          </div>
        </div>

        {/* Teams */}
        <div
          className={
            isStacked
              ? 'grid grid-cols-2 gap-2'
              : `${isCompactMultiTeam ? 'space-y-2' : 'space-y-3'} flex-1 min-h-0 flex flex-col justify-center overflow-hidden`
          }
        >
          {activeTeamIds.map((tid) => renderTeamRoster(tid))}
        </div>
      </aside>
    </div>
  );
};
