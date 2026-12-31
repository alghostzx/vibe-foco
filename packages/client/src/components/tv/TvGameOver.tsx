import React, { useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { Trophy } from 'lucide-react';
import {
  getTeamColor,
  type AwardItem,
  type ClientRoomSnapshot,
  type DeviceStatSummary,
} from '@vibe-foco/shared';
import { soundManager } from '../../audio/soundManager.js';
import { AwardsAutoScroller } from './AwardsAutoScroller.js';

interface TvGameOverProps {
  snapshot: ClientRoomSnapshot;
  performanceMode?: boolean;
}

function toWinners(list: DeviceStatSummary[]) {
  return list.map((d) => ({
    deviceId: d.deviceId,
    iconId: d.iconId,
    playerNames: d.playerNames,
    teamId: d.teamId,
  }));
}

export const TvGameOver: React.FC<TvGameOverProps> = ({
  snapshot,
  performanceMode = false,
}) => {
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

  const matchAwards = useMemo<AwardItem[]>(() => {
    if (!mvps) return [];
    if (mvps.awards && mvps.awards.length > 0) {
      return mvps.awards;
    }
    // Fallback for snapshots without precomputed awards array
    const fallback: AwardItem[] = [];
    if (mvps.mostScored.length > 0) {
      const pts = mvps.mostScored[0]!.totalScored;
      fallback.push({
        id: 'match_most_scored',
        emoji: '⭐',
        title: 'MVP • Maior Pontuador',
        subtitle: 'Pontos válidos somados na partida',
        tone: 'gold',
        metricLabel: `${pts} ${pts === 1 ? 'pt' : 'pts'}`,
        winners: toWinners(mvps.mostScored),
      });
    }
    if (mvps.mostTyped.length > 0) {
      const total = mvps.mostTyped[0]!.totalTyped;
      fallback.push({
        id: 'match_most_typed',
        emoji: '⌨️',
        title: 'Mais Palavras Digitadas',
        subtitle: 'Volume total enviado na partida',
        tone: 'teal',
        metricLabel: `${total} ${total === 1 ? 'palavra' : 'palavras'}`,
        winners: toWinners(mvps.mostTyped),
      });
    }
    if (mvps.fastestTypist.length > 0) {
      const cps = mvps.fastestTypist[0]!.avgCps ?? 0;
      fallback.push({
        id: 'match_fastest_typist',
        emoji: '⚡',
        title: 'Digitador Mais Rápido',
        subtitle: 'Velocidade média (mín. 3 palavras)',
        tone: 'tangerine',
        metricLabel: `${cps.toFixed(1)} c/s`,
        winners: toWinners(mvps.fastestTypist),
      });
    }
    if (mvps.slowestTypist.length > 0) {
      const cps = mvps.slowestTypist[0]!.avgCps ?? 0;
      fallback.push({
        id: 'match_slowest_typist',
        emoji: '🐢',
        title: 'Digitador Mais Lento',
        subtitle: 'Calma e precisão (mín. 3 palavras)',
        tone: 'magenta',
        metricLabel: `${cps.toFixed(1)} c/s`,
        winners: toWinners(mvps.slowestTypist),
      });
    }
    return fallback;
  }, [mvps]);

  return (
    <div
      data-testid="tv-game-over"
      className="app-viewport overflow-hidden stage-spotlight px-5 py-4 xl:px-7 xl:py-5 flex flex-col justify-between gap-3"
    >
      {/* Winner / Tie Banner */}
      <motion.header
        initial={{ scale: 0.85, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="text-center space-y-1.5 shrink-0"
      >
        <div className="inline-flex items-center gap-2 rounded-full bg-brand-gold/25 border border-brand-gold px-4 py-1 font-display text-sm xl:text-base font-bold text-brand-gold">
          <Trophy className="w-4 h-4" />
          Fim de Jogo!
        </div>
        <h1 className="font-display text-3xl xl:text-5xl font-bold text-cream leading-tight">
          {isTie ? (
            'EMPATE ÉPICO!'
          ) : (
            <>
              Vitória de{' '}
              <span style={{ color: winnerPalette.secondary }}>{winnerTeam.name}</span>!
            </>
          )}
        </h1>

        <div className="flex items-center justify-center gap-6 pt-1">
          <div className="party-card rounded-2xl px-5 py-2">
            <div className="text-[0.6875rem] font-bold uppercase text-cream/65">
              {snapshot.teams.A.name}
            </div>
            <div className="font-display text-3xl font-bold leading-tight">{scoreA}</div>
            <div className="text-[0.625rem] font-bold uppercase tracking-wider text-cream/60">
              {isRoundWins
                ? scoreA === 1
                  ? 'vitória'
                  : 'vitórias'
                : scoreA === 1
                  ? 'ponto'
                  : 'pontos'}
            </div>
          </div>
          <div className="font-display text-xl font-bold text-cream/50">×</div>
          <div className="party-card rounded-2xl px-5 py-2">
            <div className="text-[0.6875rem] font-bold uppercase text-cream/65">
              {snapshot.teams.B.name}
            </div>
            <div className="font-display text-3xl font-bold leading-tight">{scoreB}</div>
            <div className="text-[0.625rem] font-bold uppercase tracking-wider text-cream/60">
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

      {/* Auto-Scrolling Match Awards & MVPs Showcase */}
      {matchAwards.length > 0 && (
        <AwardsAutoScroller
          awards={matchAwards}
          heading="Prêmios & MVPs da Partida"
          visibleSlots={3}
          initialPauseMs={6000}
          secondsPerCard={5}
          performanceMode={performanceMode}
          testId="tv-game-over-awards"
        />
      )}

      <footer
        data-testid="tv-game-over-footer"
        className="text-center text-xs xl:text-sm font-bold text-cream/70 shrink-0"
      >
        O anfitrião pode clicar em <strong className="text-cream">Reiniciar Sala</strong> no celular para jogar novamente sem ninguém precisar reconectar!
      </footer>
    </div>
  );
};
