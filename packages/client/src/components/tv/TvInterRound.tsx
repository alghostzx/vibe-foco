import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Trophy } from 'lucide-react';
import {
  getTeamColor,
  type AwardItem,
  type ClientRoomSnapshot,
  type TeamId,
} from '@vibe-foco/shared';
import { AwardsAutoScroller } from './AwardsAutoScroller.js';

interface TvInterRoundProps {
  snapshot: ClientRoomSnapshot;
  performanceMode?: boolean;
}

export const TvInterRound: React.FC<TvInterRoundProps> = ({
  snapshot,
  performanceMode = false,
}) => {
  const summary = snapshot.lastRoundSummary;
  const isRoundWins = (snapshot.settings.scoringMode ?? 'total_points') === 'round_wins';

  const roundAwards = useMemo<AwardItem[]>(() => {
    if (summary?.awards && summary.awards.length > 0) {
      return summary.awards;
    }
    if (!summary) return [];
    const deviceMap = new Map(snapshot.devices.map((d) => [d.id, d]));
    const fallback: AwardItem[] = [];
    for (const [tid, mvp] of [
      ['A', summary.scoring.roundMvpA],
      ['B', summary.scoring.roundMvpB],
    ] as const) {
      if (!mvp) continue;
      const dev = deviceMap.get(mvp.deviceId);
      if (!dev) continue;
      fallback.push({
        id: `round_mvp_${tid.toLowerCase()}`,
        emoji: '🏆',
        title: `MVP • ${snapshot.teams[tid].name}`,
        subtitle: 'Maior pontuador da equipe na rodada',
        tone: 'gold',
        metricLabel: `${mvp.scoredCount} ${mvp.scoredCount === 1 ? 'pt' : 'pts'}`,
        winners: [
          {
            deviceId: dev.id,
            iconId: dev.iconId,
            playerNames: dev.playerNames,
            teamId: dev.teamId,
          },
        ],
      });
    }
    return fallback;
  }, [summary, snapshot.devices, snapshot.teams]);

  const renderTeamCard = (teamId: TeamId) => {
    const team = snapshot.teams[teamId];
    const palette = getTeamColor(team.colorId);
    const gained = summary ? (teamId === 'A' ? summary.pointsA : summary.pointsB) : 0;
    const otherGained = summary ? (teamId === 'A' ? summary.pointsB : summary.pointsA) : 0;
    const wonRound = isRoundWins && gained > otherGained;
    const tiedRound = isRoundWins && gained === otherGained;

    const roundBadgeText = isRoundWins
      ? wonRound
        ? `🏆 +1 vitória (${gained} ${gained === 1 ? 'pt' : 'pts'} na rodada)`
        : tiedRound
          ? `Empate na rodada (${gained} ${gained === 1 ? 'pt' : 'pts'})`
          : `${gained} ${gained === 1 ? 'pt' : 'pts'} na rodada`
      : `+${gained} ${gained === 1 ? 'ponto' : 'pontos'} nesta rodada`;

    return (
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-3xl px-5 py-3.5 xl:py-4 border-2 flex flex-col items-center gap-1.5 text-center min-w-0"
        style={{ backgroundColor: `${palette.primary}22`, borderColor: palette.primary }}
      >
        <h2 className="font-display text-xl xl:text-2xl font-bold text-cream truncate max-w-full">
          {team.name}
        </h2>
        <div className="font-display text-5xl xl:text-6xl font-bold text-cream leading-none">
          {team.score}
        </div>
        {isRoundWins && (
          <div className="text-xs uppercase tracking-widest font-bold text-cream/70">
            {team.score === 1 ? 'vitória' : 'vitórias'}
          </div>
        )}
        <span
          className="rounded-full px-3.5 py-1 font-display text-sm xl:text-base font-bold mt-0.5"
          style={{
            backgroundColor: isRoundWins && !wonRound ? 'rgba(255,255,255,0.12)' : palette.primary,
            color: isRoundWins && !wonRound ? '#FFF9F0' : palette.textOnPrimary,
          }}
        >
          {roundBadgeText}
        </span>
      </motion.div>
    );
  };

  return (
    <div
      data-testid="tv-inter-round"
      className="app-viewport overflow-hidden stage-spotlight px-5 py-4 xl:px-7 xl:py-5 flex flex-col justify-between items-center gap-3"
    >
      <div className="text-center space-y-1 shrink-0">
        <div className="inline-flex items-center gap-2 rounded-full bg-brand-gold/20 border border-brand-gold px-3.5 py-0.5 font-display text-sm xl:text-base font-bold text-brand-gold">
          <Trophy className="w-4 h-4" />
          Resumo da Rodada {summary?.roundNumber ?? ''}
        </div>
        <h1 className="font-display text-3xl xl:text-4xl font-bold text-cream leading-tight">
          {isRoundWins ? 'Placar de Vitórias' : 'Placar Acumulado'}
        </h1>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full max-w-4xl shrink-0">
        {renderTeamCard('A')}
        {renderTeamCard('B')}
      </div>

      {roundAwards.length > 0 && (
        <AwardsAutoScroller
          awards={roundAwards}
          heading="Destaques da Rodada"
          visibleSlots={2}
          initialPauseMs={5500}
          secondsPerCard={5}
          resetKey={summary?.roundNumber ?? 0}
          performanceMode={performanceMode}
          testId="tv-inter-round-awards"
        />
      )}

      <div
        data-testid="tv-inter-round-footer"
        className="party-card rounded-2xl px-5 py-2 text-xs xl:text-sm font-bold text-cream/85 text-center shrink-0"
      >
        {snapshot.remainingImagesCount > 0
          ? `Restam ${snapshot.remainingImagesCount} ${snapshot.remainingImagesCount === 1 ? 'imagem' : 'imagens'} no pool • Aguardando o anfitrião avançar ou encerrar o jogo.`
          : 'Todas as imagens do pool foram jogadas! O anfitrião já pode encerrar para ver os prêmios finais.'}
      </div>
    </div>
  );
};
