import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Atom, Sparkles } from 'lucide-react';
import { getTeamColor, type ClientRoomSnapshot } from '@vibe-foco/shared';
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
  // 0..pairs.length-1 -> antimatter annihilation clashes
  // pairs.length..pairs.length+totalUnique-1 -> +1 animated points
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

  const revealedUniqueCount = Math.max(0, stepIndex - pairs.length);
  const shownPointsA = Math.min(uniqueA.length, revealedUniqueCount);
  const shownPointsB = Math.min(uniqueB.length, revealedUniqueCount);
  const activePair = stepIndex < pairs.length ? pairs[stepIndex] : null;
  const doneAnimating = stepIndex >= totalSteps;

  return (
    <div
      data-testid="tv-scoring-screen"
      className="app-min-viewport stage-spotlight p-6 xl:p-8 flex flex-col justify-between gap-6"
    >
      <header className="text-center space-y-2">
        <div className="inline-flex items-center gap-2 rounded-full bg-brand-magenta/25 border border-brand-magenta px-4 py-1.5 font-display text-lg font-bold text-pink-100">
          {activePair ? (
            <>
              <Atom className="w-5 h-5 animate-spin" />
              Aniquilação de Antimatéria!
            </>
          ) : (
            <>
              <Sparkles className="w-5 h-5 text-brand-gold" />
              Contagem de Pontos!
            </>
          )}
        </div>
        <h1 className="font-display text-4xl font-bold text-cream">
          {activePair
            ? 'Palavras repetidas se autodestroem (0 pt)!'
            : doneAnimating
              ? 'Contagem concluída! Aguardando o anfitrião continuar.'
              : 'Somando palavras únicas (+1 pt cada)!'}
        </h1>
      </header>

      {/* Center Collision Arena */}
      <div className="flex-1 flex flex-col items-center justify-center gap-6">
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
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-5xl">
              {/* Team A Unique Words */}
              <div
                className="rounded-3xl p-6 border-2 space-y-4"
                style={{ backgroundColor: `${colorA.primary}20`, borderColor: colorA.primary }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-display text-2xl font-bold">{snapshot.teams.A.name}</span>
                  <motion.span
                    key={shownPointsA}
                    initial={{ scale: 1.4 }}
                    animate={{ scale: 1 }}
                    className="font-display text-5xl font-bold text-brand-gold"
                  >
                    +{shownPointsA}
                  </motion.span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {uniqueA.slice(0, shownPointsA).map((w) => (
                    <motion.span
                      key={w.id}
                      initial={{ scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className="rounded-full px-3.5 py-1.5 font-display font-bold text-base text-white"
                      style={{ backgroundColor: colorA.primary }}
                    >
                      {w.displayText} +1
                    </motion.span>
                  ))}
                </div>
              </div>

              {/* Team B Unique Words */}
              <div
                className="rounded-3xl p-6 border-2 space-y-4"
                style={{ backgroundColor: `${colorB.primary}20`, borderColor: colorB.primary }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-display text-2xl font-bold">{snapshot.teams.B.name}</span>
                  <motion.span
                    key={shownPointsB}
                    initial={{ scale: 1.4 }}
                    animate={{ scale: 1 }}
                    className="font-display text-5xl font-bold text-brand-gold"
                  >
                    +{shownPointsB}
                  </motion.span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {uniqueB.slice(0, shownPointsB).map((w) => (
                    <motion.span
                      key={w.id}
                      initial={{ scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className="rounded-full px-3.5 py-1.5 font-display font-bold text-base text-white"
                      style={{ backgroundColor: colorB.primary }}
                    >
                      {w.displayText} +1
                    </motion.span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </AnimatePresence>

        {pairs.length > 0 && (
          <div className="text-sm text-cream/70 font-bold">
            Anuladas por antimatéria:{' '}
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
          className="text-center font-display text-xl xl:text-2xl font-bold text-brand-gold"
        >
          {scoring.roundPointsA > scoring.roundPointsB
            ? `🏆 ${snapshot.teams.A.name} vence a rodada (+1 vitória)!`
            : scoring.roundPointsB > scoring.roundPointsA
              ? `🏆 ${snapshot.teams.B.name} vence a rodada (+1 vitória)!`
              : `🤝 Empate na rodada (${scoring.roundPointsA} × ${scoring.roundPointsB}) — nenhuma vitória somada!`}
        </div>
      )}

      {/* Total Scores Footer */}
      <div className="grid grid-cols-2 gap-6 max-w-3xl w-full mx-auto">
        <div className="party-card rounded-2xl p-4 text-center">
          <div className="text-xs uppercase font-bold text-cream/65">
            {isRoundWins ? 'Vitórias' : 'Placar Total'} • {snapshot.teams.A.name}
          </div>
          <div className="font-display text-4xl font-bold mt-1">{snapshot.teams.A.score}</div>
        </div>
        <div className="party-card rounded-2xl p-4 text-center">
          <div className="text-xs uppercase font-bold text-cream/65">
            {isRoundWins ? 'Vitórias' : 'Placar Total'} • {snapshot.teams.B.name}
          </div>
          <div className="font-display text-4xl font-bold mt-1">{snapshot.teams.B.score}</div>
        </div>
      </div>
    </div>
  );
};
