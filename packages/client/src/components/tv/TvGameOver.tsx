import React, { useEffect } from 'react';
import { motion } from 'framer-motion';
import { Trophy, Zap, Turtle, Keyboard, Star } from 'lucide-react';
import {
  getDeviceIcon,
  getTeamColor,
  type ClientRoomSnapshot,
  type DeviceStatSummary,
} from '@vibe-foco/shared';
import { soundManager } from '../../audio/soundManager.js';

interface TvGameOverProps {
  snapshot: ClientRoomSnapshot;
}

export const TvGameOver: React.FC<TvGameOverProps> = ({ snapshot }) => {
  useEffect(() => {
    soundManager.playSfx('victory-fanfare');
  }, []);

  const scoreA = snapshot.teams.A.score;
  const scoreB = snapshot.teams.B.score;
  const isRoundWins = (snapshot.settings.scoringMode ?? 'total_points') === 'round_wins';
  const isTie = scoreA === scoreB;
  const winnerTeam = scoreA > scoreB ? snapshot.teams.A : snapshot.teams.B;
  const winnerPalette = getTeamColor(winnerTeam.colorId);
  const mvps = snapshot.mvpStats;

  const renderMvpCard = (
    title: string,
    subtitle: string,
    iconNode: React.ReactNode,
    winners: DeviceStatSummary[],
    valueFormatter: (d: DeviceStatSummary) => string,
    delay: number,
  ) => (
    <motion.div
      initial={{ opacity: 0, y: 24, scale: 0.92 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ delay, type: 'spring', stiffness: 220, damping: 18 }}
      className="party-card rounded-3xl p-5 flex flex-col justify-between gap-3"
    >
      <div className="flex items-center gap-2.5">
        <div className="w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center">
          {iconNode}
        </div>
        <div>
          <h3 className="font-display text-lg font-bold text-cream leading-tight">{title}</h3>
          <p className="text-xs text-cream/65">{subtitle}</p>
        </div>
      </div>

      {winners.length === 0 ? (
        <div className="text-sm text-cream/50 font-semibold py-2">
          Dados insuficientes nesta partida
        </div>
      ) : (
        <div className="space-y-2">
          {winners.map((w) => {
            const devIcon = getDeviceIcon(w.iconId);
            return (
              <div
                key={w.deviceId}
                className="flex items-center justify-between gap-2 rounded-2xl bg-plum-950/70 px-3.5 py-2.5 border border-white/10"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-2xl">{devIcon.emoji}</span>
                  <span className="font-display font-bold text-base text-cream truncate">
                    {w.playerNames.join(' & ')}
                  </span>
                </div>
                <span className="font-display font-bold text-brand-gold shrink-0">
                  {valueFormatter(w)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </motion.div>
  );

  return (
    <div
      data-testid="tv-game-over"
      className="min-h-screen stage-spotlight p-6 xl:p-8 flex flex-col justify-between gap-6"
    >
      {/* Winner / Tie Banner */}
      <motion.header
        initial={{ scale: 0.85, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="text-center space-y-3"
      >
        <div className="inline-flex items-center gap-2 rounded-full bg-brand-gold/25 border border-brand-gold px-5 py-1.5 font-display text-lg font-bold text-brand-gold">
          <Trophy className="w-5 h-5" />
          Fim de Jogo!
        </div>
        <h1 className="font-display text-5xl xl:text-6xl font-bold text-cream">
          {isTie ? (
            'EMPATE ÉPICO!'
          ) : (
            <>
              Vitória de{' '}
              <span style={{ color: winnerPalette.secondary }}>{winnerTeam.name}</span>!
            </>
          )}
        </h1>

        <div className="flex items-center justify-center gap-8 pt-2">
          <div className="party-card rounded-2xl px-6 py-3">
            <div className="text-xs font-bold uppercase text-cream/65">{snapshot.teams.A.name}</div>
            <div className="font-display text-4xl font-bold">{scoreA}</div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-cream/60">
              {isRoundWins
                ? scoreA === 1
                  ? 'vitória'
                  : 'vitórias'
                : scoreA === 1
                  ? 'ponto'
                  : 'pontos'}
            </div>
          </div>
          <div className="font-display text-2xl font-bold text-cream/50">×</div>
          <div className="party-card rounded-2xl px-6 py-3">
            <div className="text-xs font-bold uppercase text-cream/65">{snapshot.teams.B.name}</div>
            <div className="font-display text-4xl font-bold">{scoreB}</div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-cream/60">
              {isRoundWins
                ? scoreB === 1
                  ? 'vitória'
                  : 'vitórias'
                : scoreB === 1
                  ? 'ponto'
                  : 'pontos'}
            </div>
          </div>
        </div>
      </motion.header>

      {/* MVPs Panel (per device entity) */}
      {mvps && (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 max-w-7xl w-full mx-auto">
          {renderMvpCard(
            'Mais Palavras Digitadas',
            'Volume total enviado',
            <Keyboard className="w-5 h-5 text-brand-teal" />,
            mvps.mostTyped,
            (d) => `${d.totalTyped} palavras`,
            0.15,
          )}
          {renderMvpCard(
            'Mais Palavras Pontuadas',
            'Únicas válidas pós-aniquilação',
            <Star className="w-5 h-5 text-brand-gold" />,
            mvps.mostScored,
            (d) => `${d.totalScored} pts`,
            0.28,
          )}
          {renderMvpCard(
            'Digitador Mais Rápido',
            'Velocidade média (mín. 3 palavras)',
            <Zap className="w-5 h-5 text-brand-tangerine" />,
            mvps.fastestTypist,
            (d) => `${d.avgCps?.toFixed(1)} c/s`,
            0.41,
          )}
          {renderMvpCard(
            'Digitador Mais Lento',
            'Calma e precisão (mín. 3 palavras)',
            <Turtle className="w-5 h-5 text-brand-magenta" />,
            mvps.slowestTypist,
            (d) => `${d.avgCps?.toFixed(1)} c/s`,
            0.54,
          )}
        </section>
      )}

      <footer className="text-center text-sm font-bold text-cream/70">
        O anfitrião pode clicar em <strong className="text-cream">Reiniciar Sala</strong> no celular para jogar novamente sem ninguém precisar reconectar!
      </footer>
    </div>
  );
};
