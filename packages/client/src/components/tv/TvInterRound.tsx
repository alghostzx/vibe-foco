import React from 'react';
import { motion } from 'framer-motion';
import { Trophy, Award } from 'lucide-react';
import { getDeviceIcon, getTeamColor, type ClientRoomSnapshot, type TeamId } from '@vibe-foco/shared';

interface TvInterRoundProps {
  snapshot: ClientRoomSnapshot;
}

export const TvInterRound: React.FC<TvInterRoundProps> = ({ snapshot }) => {
  const summary = snapshot.lastRoundSummary;
  const deviceMap = new Map(snapshot.devices.map((d) => [d.id, d]));
  const isRoundWins = (snapshot.settings.scoringMode ?? 'total_points') === 'round_wins';

  const renderTeamCard = (teamId: TeamId) => {
    const team = snapshot.teams[teamId];
    const palette = getTeamColor(team.colorId);
    const gained = summary ? (teamId === 'A' ? summary.pointsA : summary.pointsB) : 0;
    const otherGained = summary ? (teamId === 'A' ? summary.pointsB : summary.pointsA) : 0;
    const wonRound = isRoundWins && gained > otherGained;
    const tiedRound = isRoundWins && gained === otherGained;
    const mvpInfo = summary
      ? teamId === 'A'
        ? summary.scoring.roundMvpA
        : summary.scoring.roundMvpB
      : null;
    const mvpDev = mvpInfo ? deviceMap.get(mvpInfo.deviceId) : null;
    const mvpIcon = mvpDev ? getDeviceIcon(mvpDev.iconId) : null;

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
        className="rounded-3xl p-8 border-2 flex flex-col items-center gap-4 text-center"
        style={{ backgroundColor: `${palette.primary}22`, borderColor: palette.primary }}
      >
        <h2 className="font-display text-3xl font-bold text-cream">{team.name}</h2>
        <div className="font-display text-7xl font-bold text-cream">{team.score}</div>
        {isRoundWins && (
          <div className="text-sm uppercase tracking-widest font-bold text-cream/70 -mt-2">
            {team.score === 1 ? 'vitória' : 'vitórias'}
          </div>
        )}
        <span
          className="rounded-full px-4 py-1.5 font-display text-xl font-bold"
          style={{
            backgroundColor: isRoundWins && !wonRound ? 'rgba(255,255,255,0.12)' : palette.primary,
            color: isRoundWins && !wonRound ? '#FFF9F0' : palette.textOnPrimary,
          }}
        >
          {roundBadgeText}
        </span>

        {mvpDev && mvpIcon && mvpInfo && (
          <div className="mt-2 rounded-2xl bg-plum-950/65 border border-white/10 px-4 py-2.5 flex items-center gap-2 text-sm font-bold">
            <Award className="w-4 h-4 text-brand-gold shrink-0" />
            <span>MVP da rodada:</span>
            <span className="text-lg">{mvpIcon.emoji}</span>
            <span className="text-brand-gold">{mvpDev.playerNames.join(' & ')}</span>
            <span className="text-cream/70">({mvpInfo.scoredCount} pts)</span>
          </div>
        )}
      </motion.div>
    );
  };

  return (
    <div
      data-testid="tv-inter-round"
      className="min-h-screen stage-spotlight p-8 flex flex-col justify-center items-center gap-8"
    >
      <div className="text-center space-y-2">
        <div className="inline-flex items-center gap-2 rounded-full bg-brand-gold/20 border border-brand-gold px-4 py-1 font-display text-lg font-bold text-brand-gold">
          <Trophy className="w-5 h-5" />
          Resumo da Rodada {summary?.roundNumber ?? ''}
        </div>
        <h1 className="font-display text-4xl xl:text-5xl font-bold text-cream">
          {isRoundWins ? 'Placar de Vitórias' : 'Placar Acumulado'}
        </h1>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-4xl">
        {renderTeamCard('A')}
        {renderTeamCard('B')}
      </div>

      <div className="party-card rounded-2xl px-6 py-3 text-base font-bold text-cream/85 text-center">
        {snapshot.remainingImagesCount > 0
          ? `Restam ${snapshot.remainingImagesCount} ${snapshot.remainingImagesCount === 1 ? 'imagem' : 'imagens'} no pool • Aguardando o anfitrião avançar ou encerrar o jogo.`
          : 'Todas as imagens do pool foram jogadas! O anfitrião já pode encerrar para ver os MVPs finais.'}
      </div>
    </div>
  );
};
