import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap, Sparkles } from 'lucide-react';
import {
  getActiveTeamIds,
  getTeamColor,
  getWordScoringWeights,
  type ClientRoomSnapshot,
  type CollisionGroup,
  type SubmittedWord,
  type TeamId,
} from '@vibe-foco/shared';
import { soundManager } from '../../audio/soundManager.js';
import { AutoFitWord } from '../common/AutoFitWord.js';

interface TvScoringProps {
  snapshot: ClientRoomSnapshot;
}

export const TvScoring: React.FC<TvScoringProps> = ({ snapshot }) => {
  const scoring = snapshot.currentRound?.scoring;
  const [stepIndex, setStepIndex] = useState(0);
  const activeTeamIds = getActiveTeamIds(snapshot);

  const collisionGroups: CollisionGroup[] =
    scoring?.collisionGroups && scoring.collisionGroups.length > 0
      ? scoring.collisionGroups
      : (scoring?.annihilatedPairs ?? []).map((p) => ({
          normalizedKey: p.normalizedKey,
          words: [p.wordA, p.wordB],
        }));

  const getUniqueForTeam = (tid: TeamId): SubmittedWord[] => {
    if (!scoring) return [];
    return (
      scoring.uniqueWordsByTeam?.[tid] ??
      (tid === 'A' ? scoring.uniqueWordsA : tid === 'B' ? scoring.uniqueWordsB : [])
    );
  };

  const totalUnique = Math.max(0, ...activeTeamIds.map((tid) => getUniqueForTeam(tid).length));

  // Step timeline:
  // 0..collisionGroups.length-1 -> word collision clashes
  // collisionGroups.length..collisionGroups.length+totalUnique-1 -> animated unique word points
  const totalSteps = collisionGroups.length + totalUnique;

  const hasScoring = Boolean(scoring);
  const roundNumber = snapshot.currentRound?.roundNumber ?? 0;

  useEffect(() => {
    setStepIndex(0);
  }, [roundNumber, hasScoring]);

  useEffect(() => {
    if (!hasScoring) return;
    if (stepIndex >= totalSteps) return;

    const isClash = stepIndex < collisionGroups.length;
    const timer = window.setTimeout(
      () => {
        soundManager.playSfx(isClash ? 'antimatter-clash' : 'point-pop');
        setStepIndex((i) => i + 1);
      },
      isClash ? 950 : 420,
    );
    return () => window.clearTimeout(timer);
  }, [stepIndex, totalSteps, collisionGroups.length, hasScoring]);

  const listRefs = useRef<Partial<Record<TeamId, HTMLDivElement | null>>>({});
  const revealedUniqueCount = Math.max(0, stepIndex - collisionGroups.length);

  // Auto-scroll internal word trays softly as many words reveal so the page itself NEVER overflows
  useEffect(() => {
    for (const tid of activeTeamIds) {
      const el = listRefs.current[tid];
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [revealedUniqueCount, activeTeamIds.join(',')]);

  if (!scoring) return null;

  const isRoundWins = (snapshot.settings.scoringMode ?? 'total_points') === 'round_wins';
  const weights = getWordScoringWeights(
    scoring.wordScoringMode ?? snapshot.settings.wordScoringMode,
  );
  const uniquePts = scoring.uniqueWordPoints ?? weights.uniquePoints;
  const collisionPts = scoring.collisionWordPoints ?? weights.collisionPoints;

  const activeGroup = stepIndex < collisionGroups.length ? collisionGroups[stepIndex] : null;
  const doneAnimating = stepIndex >= totalSteps;
  const isMultiTeam = activeTeamIds.length >= 3;

  const wordPillClass =
    totalUnique >= 32 || isMultiTeam
      ? 'rounded-full px-2 py-0.5 font-display font-bold text-xs text-white'
      : totalUnique >= 18
        ? 'rounded-full px-2.5 py-0.5 font-display font-bold text-sm text-white'
        : 'rounded-full px-3.5 py-1 font-display font-bold text-base text-white';

  const getTeamRoundPoints = (tid: TeamId) =>
    scoring.roundPointsByTeam?.[tid] ??
    (tid === 'A' ? scoring.roundPointsA : tid === 'B' ? scoring.roundPointsB : 0);

  const getShownPoints = (tid: TeamId) => {
    const shownUnique = Math.min(getUniqueForTeam(tid).length, revealedUniqueCount);
    const teamCollisions = collisionGroups.filter((g) =>
      g.words.some((w) => w.teamId === tid),
    ).length;
    return shownUnique * uniquePts + teamCollisions * collisionPts;
  };

  // Round winner banner calculation for round_wins mode
  const maxRoundPts = Math.max(...activeTeamIds.map(getTeamRoundPoints));
  const roundLeaders = activeTeamIds.filter((tid) => getTeamRoundPoints(tid) === maxRoundPts);
  const isAllTie = roundLeaders.length >= activeTeamIds.length;

  return (
    <div
      data-testid="tv-scoring-screen"
      className="app-viewport overflow-hidden stage-spotlight px-5 py-4 xl:px-7 xl:py-5 flex flex-col justify-between gap-3"
    >
      <header className="text-center space-y-1 shrink-0">
        <div className="inline-flex items-center gap-2 rounded-full bg-brand-magenta/25 border border-brand-magenta px-4 py-1 font-display text-sm xl:text-base font-bold text-pink-100">
          {activeGroup ? (
            <>
              <Zap className="w-4 h-4 text-brand-gold" />
              Colisão de Palavras!
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4 text-brand-gold" />
              Contagem de Pontos!
            </>
          )}
        </div>
        <h1 className="font-display text-2xl xl:text-3xl font-bold text-cream leading-tight">
          {activeGroup
            ? collisionPts > 0
              ? `Palavras em colisão valem +${collisionPts} pt cada (Focus Clássico)!`
              : 'Palavras em colisão valem 0 pt!'
            : doneAnimating
              ? 'Contagem concluída! Aguardando o anfitrião continuar.'
              : `Somando palavras únicas (+${uniquePts} ${uniquePts === 1 ? 'pt' : 'pts'} cada)!`}
        </h1>
      </header>

      {/* Center Collision Arena */}
      <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center gap-3 overflow-hidden">
        <AnimatePresence mode="wait">
          {activeGroup ? (
            <motion.div
              key={activeGroup.normalizedKey}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, scale: 1.3 }}
              className="relative flex flex-wrap items-center justify-center gap-4 w-full max-w-4xl"
            >
              {activeGroup.words.map((w, idx) => {
                const teamCfg = snapshot.teams[w.teamId] ?? snapshot.teams.A;
                const col = getTeamColor(teamCfg.colorId);
                const compactClash = activeGroup.words.length >= 3;
                return (
                  <React.Fragment key={w.id}>
                    {idx > 0 && (
                      <motion.div
                        initial={{ scale: 0, rotate: -90 }}
                        animate={{ scale: [0, 1.4, 1], rotate: 0 }}
                        transition={{ delay: 0.25, duration: 0.35 }}
                        className={`${compactClash ? 'text-3xl xl:text-4xl' : 'text-4xl xl:text-5xl'} z-10 shrink-0`}
                      >
                        💥
                      </motion.div>
                    )}
                    <motion.div
                      initial={{ scale: 0.7, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ duration: 0.35 }}
                      className={`rounded-3xl ${
                        compactClash
                          ? 'px-3.5 py-2 text-lg xl:text-2xl'
                          : 'px-5 py-3.5 text-2xl xl:text-3xl'
                      } max-w-[42%] font-display font-bold text-white shadow-2xl text-center`}
                      style={{ backgroundColor: col.primary }}
                    >
                      <div className="text-[11px] uppercase tracking-wider opacity-85 truncate">
                        {teamCfg.name}
                      </div>
                      <AutoFitWord text={w.displayText} />
                    </motion.div>
                  </React.Fragment>
                );
              })}
            </motion.div>
          ) : (
            <div
              className={`flex-1 min-h-0 grid gap-3 w-full max-w-6xl overflow-hidden ${
                activeTeamIds.length === 3
                  ? 'grid-cols-1 md:grid-cols-3'
                  : activeTeamIds.length === 4
                    ? 'grid-cols-2 grid-rows-2'
                    : 'grid-cols-1 md:grid-cols-2'
              }`}
            >
              {activeTeamIds.map((tid) => {
                const team = snapshot.teams[tid];
                if (!team) return null;
                const pal = getTeamColor(team.colorId);
                const uniqueList = getUniqueForTeam(tid);
                const shownUnique = Math.min(uniqueList.length, revealedUniqueCount);
                const shownPts = getShownPoints(tid);
                return (
                  <div
                    key={tid}
                    className={`rounded-3xl ${isMultiTeam ? 'p-3 gap-2' : 'p-4 xl:p-5 gap-2.5'} border-2 flex flex-col min-h-0 overflow-hidden`}
                    style={{ backgroundColor: `${pal.primary}20`, borderColor: pal.primary }}
                  >
                    <div className="flex items-center justify-between gap-2 shrink-0">
                      <span
                        className={`font-display ${
                          isMultiTeam ? 'text-base xl:text-xl' : 'text-xl xl:text-2xl'
                        } font-bold truncate`}
                      >
                        {team.name}
                      </span>
                      <motion.span
                        key={shownPts}
                        initial={{ scale: 1.35 }}
                        animate={{ scale: 1 }}
                        className={`font-display ${
                          isMultiTeam ? 'text-2xl xl:text-4xl' : 'text-4xl xl:text-5xl'
                        } font-bold text-brand-gold shrink-0 leading-none`}
                      >
                        +{shownPts}
                      </motion.span>
                    </div>
                    <div
                      ref={(node) => {
                        listRefs.current[tid] = node;
                      }}
                      className="flex-1 min-h-0 overflow-y-auto flex flex-wrap content-start gap-1.5 pr-1"
                    >
                      {uniqueList.slice(0, shownUnique).map((w) => (
                        <motion.span
                          key={w.id}
                          initial={{ scale: 0.5, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          className={wordPillClass}
                          style={{ backgroundColor: pal.primary }}
                        >
                          {w.displayText} +{uniquePts}
                        </motion.span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </AnimatePresence>

        {collisionGroups.length > 0 && (
          <div className="text-xs xl:text-sm text-cream/75 font-bold max-w-6xl w-full text-center line-clamp-2 shrink-0">
            {collisionPts > 0
              ? `Palavras em colisão (+${collisionPts} pt cada): `
              : 'Palavras em colisão (0 pt): '}
            {collisionGroups
              .map((g) => {
                const uniqueTexts = Array.from(
                  new Map(g.words.map((w) => [w.displayText.toLowerCase(), w.displayText])).values(),
                );
                return uniqueTexts.join(' ↔ ');
              })
              .join(', ')}
          </div>
        )}
      </div>

      {/* Round Winner Banner when playing in Round Wins mode */}
      {isRoundWins && doneAnimating && (
        <div
          data-testid="tv-scoring-round-win-banner"
          className="text-center font-display text-lg xl:text-xl font-bold text-brand-gold shrink-0"
        >
          {isAllTie
            ? `🤝 Empate geral na rodada (${maxRoundPts} pts) — nenhuma vitória somada!`
            : roundLeaders.length === 1
              ? `🏆 ${snapshot.teams[roundLeaders[0]!]?.name ?? roundLeaders[0]} vence a rodada (+1 vitória)!`
              : `🏆 ${roundLeaders.map((id) => snapshot.teams[id]?.name ?? id).join(' e ')} dividem a vitória (+1 cada)!`}
        </div>
      )}

      {/* Total Scores Footer */}
      <div
        data-testid="tv-scoring-footer"
        className={`grid gap-3 max-w-5xl w-full mx-auto shrink-0 ${
          activeTeamIds.length === 4
            ? 'grid-cols-4'
            : activeTeamIds.length === 3
              ? 'grid-cols-3'
              : 'grid-cols-2 max-w-3xl'
        }`}
      >
        {activeTeamIds.map((tid) => {
          const team = snapshot.teams[tid];
          if (!team) return null;
          return (
            <div key={tid} className="party-card rounded-2xl px-3 py-2 text-center min-w-0">
              <div className="text-[0.6875rem] uppercase font-bold text-cream/65 truncate">
                {isRoundWins ? 'Vitórias' : 'Placar Total'} • {team.name}
              </div>
              <div className="font-display text-2xl xl:text-3xl font-bold leading-tight mt-0.5">
                {team.score}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
