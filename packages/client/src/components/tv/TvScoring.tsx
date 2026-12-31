import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap, Sparkles } from 'lucide-react';
import { getTeamColor, getWordScoringWeights, type ClientRoomSnapshot } from '@vibe-foco/shared';
import { soundManager } from '../../audio/soundManager.js';
import { AutoFitWord } from '../common/AutoFitWord.js';

interface TvScoringProps {
  snapshot: ClientRoomSnapshot;
}

export const TvScoring: React.FC<TvScoringProps> = ({ snapshot }) => {
  const scoring = snapshot.currentRound?.scoring;
  const [stepIndex, setStepIndex] = useState(0);

  const pairs = scoring?.annihilatedPairs ?? [];
  const uniqueA = scoring?.uniqueWordsA ?? [];
  const uniqueB = scoring?.uniqueWordsB ?? [];
  const totalUnique = Math.max(uniqueA.length, uniqueB.length);

  // Step timeline:
  // 0..pairs.length-1 -> word collision clashes
  // pairs.length..pairs.length+totalUnique-1 -> animated unique word points
  const totalSteps = pairs.length + totalUnique;

  useEffect(() => {
    setStepIndex(0);
  }, [snapshot.currentRound?.roundNumber]);

  useEffect(() => {
    if (!scoring) return;
    if (stepIndex >= totalSteps) return;

    const isClash = stepIndex < pairs.length;
    soundManager.playSfx(isClash ? 'antimatter-clash' : 'point-pop');

    const timer = window.setTimeout(
      () => setStepIndex((i) => i + 1),
      isClash ? 950 : 420,
    );
    return () => window.clearTimeout(timer);
  }, [stepIndex, totalSteps, pairs.length, scoring]);

  if (!scoring) return null;

  const colorA = getTeamColor(snapshot.teams.A.colorId);
  const colorB = getTeamColor(snapshot.teams.B.colorId);
  const isRoundWins = (snapshot.settings.scoringMode ?? 'total_points') === 'round_wins';
  const weights = getWordScoringWeights(
    scoring.wordScoringMode ?? snapshot.settings.wordScoringMode,
  );
  const uniquePts = scoring.uniqueWordPoints ?? weights.uniquePoints;
  const collisionPts = scoring.collisionWordPoints ?? weights.collisionPoints;

  const revealedUniqueCount = Math.max(0, stepIndex - pairs.length);
  const shownUniqueA = Math.min(uniqueA.length, revealedUniqueCount);
  const shownUniqueB = Math.min(uniqueB.length, revealedUniqueCount);
  const clashBonus = pairs.length * collisionPts;
  const shownPointsA = shownUniqueA * uniquePts + clashBonus;
  const shownPointsB = shownUniqueB * uniquePts + clashBonus;
  const activePair = stepIndex < pairs.length ? pairs[stepIndex] : null;
  const doneAnimating = stepIndex >= totalSteps;
  const listARef = useRef<HTMLDivElement | null>(null);
  const listBRef = useRef<HTMLDivElement | null>(null);

  // Auto-scroll internal word trays softly as many words reveal so the page itself NEVER overflows
  useEffect(() => {
    if (listARef.current) {
      listARef.current.scrollTop = listARef.current.scrollHeight;
    }
    if (listBRef.current) {
      listBRef.current.scrollTop = listBRef.current.scrollHeight;
    }
  }, [shownUniqueA, shownUniqueB]);

  const maxUnique = Math.max(uniqueA.length, uniqueB.length);
  const wordPillClass =
    maxUnique >= 32
      ? 'rounded-full px-2 py-0.5 font-display font-bold text-xs text-white'
      : maxUnique >= 18
        ? 'rounded-full px-2.5 py-0.5 font-display font-bold text-sm text-white'
        : 'rounded-full px-3.5 py-1 font-display font-bold text-base text-white';

  return (
    <div
      data-testid="tv-scoring-screen"
      className="app-viewport overflow-hidden stage-spotlight px-5 py-4 xl:px-7 xl:py-5 flex flex-col justify-between gap-3"
    >
      <header className="text-center space-y-1 shrink-0">
        <div className="inline-flex items-center gap-2 rounded-full bg-brand-magenta/25 border border-brand-magenta px-4 py-1 font-display text-sm xl:text-base font-bold text-pink-100">
          {activePair ? (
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
          {activePair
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
          {activePair ? (
            <motion.div
              key={activePair.normalizedKey}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, scale: 1.4 }}
              className="relative flex items-center justify-center gap-6 w-full max-w-3xl"
            >
              <motion.div
                initial={{ x: -160, rotate: -6 }}
                animate={{ x: 18, rotate: 0 }}
                transition={{ duration: 0.45, ease: 'easeIn' }}
                className="rounded-3xl px-6 py-4 max-w-[42%] font-display text-3xl xl:text-4xl font-bold text-white shadow-2xl text-center"
                style={{ backgroundColor: colorA.primary }}
              >
                <AutoFitWord text={activePair.wordA.displayText} />
              </motion.div>

              <motion.div
                initial={{ scale: 0, rotate: -90 }}
                animate={{ scale: [0, 1.5, 1], rotate: 0 }}
                transition={{ delay: 0.35, duration: 0.35 }}
                className="text-6xl z-10 shrink-0"
              >
                💥
              </motion.div>

              <motion.div
                initial={{ x: 160, rotate: 6 }}
                animate={{ x: -18, rotate: 0 }}
                transition={{ duration: 0.45, ease: 'easeIn' }}
                className="rounded-3xl px-6 py-4 max-w-[42%] font-display text-3xl xl:text-4xl font-bold text-white shadow-2xl text-center"
                style={{ backgroundColor: colorB.primary }}
              >
                <AutoFitWord text={activePair.wordB.displayText} />
              </motion.div>
            </motion.div>
          ) : (
            <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 gap-4 w-full max-w-6xl overflow-hidden">
              {/* Team A Unique Words */}
              <div
                className="rounded-3xl p-4 xl:p-5 border-2 flex flex-col gap-2.5 min-h-0 overflow-hidden"
                style={{ backgroundColor: `${colorA.primary}20`, borderColor: colorA.primary }}
              >
                <div className="flex items-center justify-between gap-2 shrink-0">
                  <span className="font-display text-xl xl:text-2xl font-bold truncate">
                    {snapshot.teams.A.name}
                  </span>
                  <motion.span
                    key={shownPointsA}
                    initial={{ scale: 1.4 }}
                    animate={{ scale: 1 }}
                    className="font-display text-4xl xl:text-5xl font-bold text-brand-gold shrink-0 leading-none"
                  >
                    +{shownPointsA}
                  </motion.span>
                </div>
                <div
                  ref={listARef}
                  className="flex-1 min-h-0 overflow-y-auto flex flex-wrap content-start gap-1.5 pr-1"
                >
                  {uniqueA.slice(0, shownUniqueA).map((w) => (
                    <motion.span
                      key={w.id}
                      initial={{ scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className={wordPillClass}
                      style={{ backgroundColor: colorA.primary }}
                    >
                      {w.displayText} +{uniquePts}
                    </motion.span>
                  ))}
                </div>
              </div>

              {/* Team B Unique Words */}
              <div
                className="rounded-3xl p-4 xl:p-5 border-2 flex flex-col gap-2.5 min-h-0 overflow-hidden"
                style={{ backgroundColor: `${colorB.primary}20`, borderColor: colorB.primary }}
              >
                <div className="flex items-center justify-between gap-2 shrink-0">
                  <span className="font-display text-xl xl:text-2xl font-bold truncate">
                    {snapshot.teams.B.name}
                  </span>
                  <motion.span
                    key={shownPointsB}
                    initial={{ scale: 1.4 }}
                    animate={{ scale: 1 }}
                    className="font-display text-4xl xl:text-5xl font-bold text-brand-gold shrink-0 leading-none"
                  >
                    +{shownPointsB}
                  </motion.span>
                </div>
                <div
                  ref={listBRef}
                  className="flex-1 min-h-0 overflow-y-auto flex flex-wrap content-start gap-1.5 pr-1"
                >
                  {uniqueB.slice(0, shownUniqueB).map((w) => (
                    <motion.span
                      key={w.id}
                      initial={{ scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className={wordPillClass}
                      style={{ backgroundColor: colorB.primary }}
                    >
                      {w.displayText} +{uniquePts}
                    </motion.span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </AnimatePresence>

        {pairs.length > 0 && (
          <div className="text-xs xl:text-sm text-cream/75 font-bold max-w-6xl w-full text-center line-clamp-2 shrink-0">
            {collisionPts > 0
              ? `Palavras em colisão (+${collisionPts} pt cada): `
              : 'Palavras em colisão (0 pt): '}
            {pairs
              .map((p) =>
                p.wordA.displayText.toLowerCase() === p.wordB.displayText.toLowerCase()
                  ? p.wordA.displayText
                  : `${p.wordA.displayText} ↔ ${p.wordB.displayText}`,
              )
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
          {scoring.roundPointsA > scoring.roundPointsB
            ? `🏆 ${snapshot.teams.A.name} vence a rodada (+1 vitória)!`
            : scoring.roundPointsB > scoring.roundPointsA
              ? `🏆 ${snapshot.teams.B.name} vence a rodada (+1 vitória)!`
              : `🤝 Empate na rodada (${scoring.roundPointsA} × ${scoring.roundPointsB}) — nenhuma vitória somada!`}
        </div>
      )}

      {/* Total Scores Footer */}
      <div
        data-testid="tv-scoring-footer"
        className="grid grid-cols-2 gap-4 max-w-3xl w-full mx-auto shrink-0"
      >
        <div className="party-card rounded-2xl px-4 py-2.5 text-center">
          <div className="text-[0.6875rem] uppercase font-bold text-cream/65 truncate">
            {isRoundWins ? 'Vitórias' : 'Placar Total'} • {snapshot.teams.A.name}
          </div>
          <div className="font-display text-3xl font-bold leading-tight mt-0.5">
            {snapshot.teams.A.score}
          </div>
        </div>
        <div className="party-card rounded-2xl px-4 py-2.5 text-center">
          <div className="text-[0.6875rem] uppercase font-bold text-cream/65 truncate">
            {isRoundWins ? 'Vitórias' : 'Placar Total'} • {snapshot.teams.B.name}
          </div>
          <div className="font-display text-3xl font-bold leading-tight mt-0.5">
            {snapshot.teams.B.score}
          </div>
        </div>
      </div>
    </div>
  );
};
