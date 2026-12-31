import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Trophy } from 'lucide-react';
import {
  getActiveTeamIds,
  getTeamColor,
  type AwardItem,
  type AwardWinnerEntry,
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
  const activeTeamIds = getActiveTeamIds(snapshot);
  const isMultiTeam = activeTeamIds.length >= 3;

  const roundAwards = useMemo<AwardItem[]>(() => {
    if (summary?.awards && summary.awards.length > 0) {
      return summary.awards;
    }
    if (!summary) return [];
    const deviceMap = new Map(snapshot.devices.map((d) => [d.id, d]));
    const winners: AwardWinnerEntry[] = [];
    for (const tid of activeTeamIds) {
      const mvp =
        summary.scoring.roundMvpByTeam?.[tid] ??
        (tid === 'A' ? summary.scoring.roundMvpA : tid === 'B' ? summary.scoring.roundMvpB : null);
      if (!mvp) continue;
      const dev = deviceMap.get(mvp.deviceId);
      if (!dev) continue;
      winners.push({
        deviceId: dev.id,
        iconId: dev.iconId,
        playerNames: dev.playerNames,
        teamId: tid,
        metricLabel: `${mvp.scoredCount} ${mvp.scoredCount === 1 ? 'pt' : 'pts'}`,
      });
    }
    if (winners.length === 0) return [];
    return [
      {
        id: 'round_mvps',
        emoji: '🏆',
        title: 'MVPs da Rodada',
        subtitle: 'Maior pontuador de cada equipe',
        tone: 'gold',
        metricLabel: `${winners.length} ${winners.length === 1 ? 'equipe' : 'equipes'}`,
        winners,
      },
    ];
  }, [summary, snapshot.devices, activeTeamIds.join(',')]);

  const getGained = (tid: TeamId): number => {
    if (!summary) return 0;
    return (
      summary.pointsByTeam?.[tid] ??
      (tid === 'A' ? summary.pointsA : tid === 'B' ? summary.pointsB : 0)
    );
  };
  const maxGained = Math.max(0, ...activeTeamIds.map(getGained));
  const roundLeaders = activeTeamIds.filter((tid) => getGained(tid) === maxGained);
  const isAllTied = roundLeaders.length >= activeTeamIds.length;

  const renderTeamCard = (teamId: TeamId) => {
    const team = snapshot.teams[teamId];
    if (!team) return null;
    const palette = getTeamColor(team.colorId);
    const gained = getGained(teamId);
    const wonRound = isRoundWins && !isAllTied && roundLeaders.includes(teamId);
    const tiedRound = isRoundWins && isAllTied;

    const roundBadgeText = isRoundWins
      ? wonRound
        ? isMultiTeam
          ? `🏆 +1 vitória (${gained} ${gained === 1 ? 'pt' : 'pts'})`
          : `🏆 +1 vitória (${gained} ${gained === 1 ? 'pt' : 'pts'} na rodada)`
        : tiedRound
          ? `Empate (${gained} ${gained === 1 ? 'pt' : 'pts'})`
          : `${gained} ${gained === 1 ? 'pt' : 'pts'} na rodada`
      : `+${gained} ${gained === 1 ? 'pt' : 'pts'} na rodada`;

    return (
      <motion.div
        key={teamId}
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        className={`rounded-3xl ${
          isMultiTeam ? 'px-3 py-2.5 gap-1' : 'px-5 py-3.5 xl:py-4 gap-1.5'
        } border-2 flex flex-col items-center text-center min-w-0`}
        style={{ backgroundColor: `${palette.primary}22`, borderColor: palette.primary }}
      >
        <h2
          className={`font-display ${
            isMultiTeam ? 'text-base xl:text-xl' : 'text-xl xl:text-2xl'
          } font-bold text-cream truncate max-w-full`}
        >
          {team.name}
        </h2>
        <div
          className={`font-display ${
            isMultiTeam ? 'text-4xl xl:text-5xl' : 'text-5xl xl:text-6xl'
          } font-bold text-cream leading-none`}
        >
          {team.score}
        </div>
        {isRoundWins && (
          <div className="text-[11px] uppercase tracking-widest font-bold text-cream/70">
            {team.score === 1 ? 'vitória' : 'vitórias'}
          </div>
        )}
        <span
          className={`rounded-full ${
            isMultiTeam ? 'px-2.5 py-0.5 text-xs xl:text-sm' : 'px-3.5 py-1 text-sm xl:text-base'
          } font-display font-bold mt-0.5 truncate max-w-full`}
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

      <div
        className={`grid gap-3 w-full shrink-0 ${
          activeTeamIds.length === 4
            ? 'grid-cols-2 lg:grid-cols-4 max-w-6xl'
            : activeTeamIds.length === 3
              ? 'grid-cols-1 md:grid-cols-3 max-w-5xl'
              : 'grid-cols-1 md:grid-cols-2 max-w-4xl'
        }`}
      >
        {activeTeamIds.map((tid) => renderTeamCard(tid))}
      </div>

      {roundAwards.length > 0 && (
        <AwardsAutoScroller
          awards={roundAwards}
          heading="Destaques da Rodada"
          teams={snapshot.teams}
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
