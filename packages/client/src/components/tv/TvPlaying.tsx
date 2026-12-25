import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { PauseCircle, Timer, MessageSquareText } from 'lucide-react';
import {
  getDeviceIcon,
  getTeamColor,
  type ClientRoomSnapshot,
  type TeamId,
} from '@vibe-foco/shared';
import { SheriffBadge } from '../common/BrandLogo.js';

interface TvPlayingProps {
  snapshot: ClientRoomSnapshot;
}

export const TvPlaying: React.FC<TvPlayingProps> = ({ snapshot }) => {
  const round = snapshot.currentRound;
  const [secondsLeft, setSecondsLeft] = useState(
    round ? Math.ceil(round.remainingMs / 1000) : 0,
  );

  useEffect(() => {
    if (!round) return;
    if (snapshot.phase === 'PAUSED') {
      setSecondsLeft(Math.ceil(round.remainingMs / 1000));
      return;
    }
    const tick = () => {
      if (round.phaseEndsAt) {
        const ms = Math.max(0, round.phaseEndsAt - Date.now());
        setSecondsLeft(Math.ceil(ms / 1000));
      } else {
        setSecondsLeft(Math.ceil(round.remainingMs / 1000));
      }
    };
    tick();
    const id = window.setInterval(tick, 150);
    return () => window.clearInterval(id);
  }, [round?.phaseEndsAt, round?.remainingMs, snapshot.phase]);

  if (!round) return null;

  // Full screen opaque pause veil hiding the round image completely
  if (snapshot.phase === 'PAUSED') {
    return (
      <div
        data-testid="tv-paused-overlay"
        className="min-h-screen stage-spotlight flex flex-col items-center justify-center p-8 text-center gap-6"
      >
        <motion.div
          animate={{ scale: [1, 1.07, 1] }}
          transition={{ repeat: Infinity, duration: 1.6 }}
          className="w-28 h-28 rounded-full bg-brand-gold/20 border-4 border-brand-gold flex items-center justify-center"
        >
          <PauseCircle className="w-16 h-16 text-brand-gold" />
        </motion.div>
        <h1 className="font-display text-6xl font-bold text-cream">JOGO PAUSADO</h1>
        <p className="text-xl text-cream/75 font-semibold max-w-lg">
          A imagem e todos os celulares estão ocultos até o anfitrião retomar a rodada.
        </p>
        <div className="party-card rounded-2xl px-6 py-3 font-display text-2xl text-brand-gold">
          Tempo restante: {secondsLeft}s
        </div>
      </div>
    );
  }

  const isGrace = snapshot.phase === 'GRACE_PERIOD';
  const isDanger = !isGrace && secondsLeft <= 10;
  const isWarning = !isGrace && !isDanger && secondsLeft <= 30;

  const timerColorClass = isGrace
    ? 'text-red-300 border-red-400 bg-red-500/25'
    : isDanger
      ? 'text-red-200 border-red-500 bg-red-600/35 animate-pulse'
      : isWarning
        ? 'text-amber-200 border-amber-400 bg-amber-500/25'
        : 'text-cream border-white/20 bg-plum-950/75';

  const formatClock = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const renderTeamRoster = (teamId: TeamId) => {
    const team = snapshot.teams[teamId];
    const palette = getTeamColor(team.colorId);
    const wordCount = teamId === 'A' ? round.wordCountA : round.wordCountB;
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
        className="rounded-2xl p-3.5 border-2 space-y-2"
        style={{ backgroundColor: `${palette.primary}20`, borderColor: `${palette.primary}99` }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="font-display text-lg font-bold truncate text-cream">{team.name}</div>
          <div
            className="rounded-xl px-2.5 py-0.5 font-display text-xl font-bold"
            style={{ backgroundColor: palette.primary, color: palette.textOnPrimary }}
          >
            {team.score}
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-sm font-bold text-cream/90">
          <MessageSquareText className="w-4 h-4" />
          <span data-testid={`tv-wordcount-${teamId}`}>
            {wordCount} {wordCount === 1 ? 'palavra' : 'palavras'}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5 pt-1">
          {players.map((p) => (
            <span
              key={p.key}
              className="inline-flex items-center gap-1 rounded-full bg-plum-950/70 px-2.5 py-0.5 text-xs font-bold text-cream/90"
            >
              <span>{p.icon.emoji}</span>
              <span>{p.name}</span>
              {p.isHost && <SheriffBadge className="w-3.5 h-3.5" />}
            </span>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="h-screen stage-spotlight p-4 xl:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 overflow-hidden">
      {/* Left: Prominent 4:3 Image Frame (object-contain with themed backdrop) */}
      <div className="lg:col-span-8 xl:col-span-9 flex items-center justify-center min-h-0">
        <div className="relative w-full h-full max-h-full aspect-[4/3] mx-auto rounded-3xl overflow-hidden border-4 border-white/15 bg-plum-950/90 shadow-2xl flex items-center justify-center">
          {isGrace || !round.imageUrl ? (
            <motion.div
              initial={{ scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              data-testid="tv-grace-banner"
              className="p-8 text-center space-y-4"
            >
              <div className="text-7xl">⏰</div>
              <h2 className="font-display text-5xl font-bold text-brand-gold">
                TEMPO ESGOTADO!
              </h2>
              <p className="text-xl text-cream/80 font-semibold max-w-md mx-auto">
                Quem já estava digitando tem <strong>{secondsLeft}s</strong> para finalizar e enviar a palavra!
              </p>
            </motion.div>
          ) : (
            <img
              src={round.imageUrl}
              alt="Imagem da rodada"
              data-testid="tv-round-image"
              className="w-full h-full object-contain select-none"
              draggable={false}
            />
          )}
        </div>
      </div>

      {/* Right Sidebar */}
      <aside className="lg:col-span-4 xl:col-span-3 flex flex-col justify-between gap-3 min-h-0 overflow-y-auto">
        {/* Round badge + Letter + Timer */}
        <div className="party-card rounded-3xl p-4 space-y-3 text-center">
          <div className="text-xs font-bold uppercase tracking-widest text-cream/70">
            Rodada {round.roundNumber}
          </div>

          <div className="flex items-center justify-center gap-4">
            <div className="flex flex-col items-center">
              <span className="text-[11px] uppercase font-bold text-cream/60">Letra</span>
              <div
                data-testid="tv-active-letter"
                className="w-20 h-20 rounded-2xl bg-gradient-to-br from-brand-magenta to-brand-tangerine font-display text-5xl font-bold text-white flex items-center justify-center tile-shadow"
              >
                {round.letter}
              </div>
            </div>

            <div className="flex flex-col items-center flex-1">
              <span className="text-[11px] uppercase font-bold text-cream/60 flex items-center gap-1">
                <Timer className="w-3.5 h-3.5" />
                {isGrace ? 'Tempo Extra' : 'Tempo'}
              </span>
              <div
                data-testid="tv-timer"
                className={`mt-1 w-full rounded-2xl border-2 py-3 font-display text-4xl xl:text-5xl font-bold tabular-nums ${timerColorClass}`}
              >
                {isGrace ? `${secondsLeft}s` : formatClock(secondsLeft)}
              </div>
            </div>
          </div>
        </div>

        {/* Teams */}
        <div className="space-y-3 flex-1 flex flex-col justify-center">
          {renderTeamRoster('A')}
          {renderTeamRoster('B')}
        </div>
      </aside>
    </div>
  );
};
