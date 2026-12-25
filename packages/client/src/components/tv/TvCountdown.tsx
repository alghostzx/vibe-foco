import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { ClientRoomSnapshot } from '@vibe-foco/shared';
import { soundManager } from '../../audio/soundManager.js';

interface TvCountdownProps {
  snapshot: ClientRoomSnapshot;
}

export const TvCountdown: React.FC<TvCountdownProps> = ({ snapshot }) => {
  const round = snapshot.currentRound;
  const [step, setStep] = useState(3);

  useEffect(() => {
    if (!round?.phaseEndsAt) return;
    const update = () => {
      const msLeft = Math.max(0, round.phaseEndsAt! - Date.now());
      const nextStep = Math.max(1, Math.min(3, Math.ceil(msLeft / 1000)));
      setStep((prev) => {
        if (nextStep !== prev) {
          soundManager.playSfx('countdown-tick');
        }
        return nextStep;
      });
    };
    update();
    const id = window.setInterval(update, 100);
    return () => window.clearInterval(id);
  }, [round?.phaseEndsAt]);

  if (!round) return null;

  return (
    <div className="min-h-screen stage-spotlight flex flex-col items-center justify-center gap-8 p-8 text-center">
      <div className="space-y-2">
        <div className="text-lg uppercase tracking-[0.25em] font-bold text-cream/75">
          Preparem-se! Letra em efeito:
        </div>
        <motion.div
          animate={{ scale: [1, 1.08, 1] }}
          transition={{ repeat: Infinity, duration: 0.9 }}
          className="inline-flex items-center justify-center w-32 h-32 rounded-3xl bg-brand-tangerine text-white font-display text-7xl font-bold tile-shadow"
        >
          {round.letter}
        </motion.div>
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={step}
          initial={{ scale: 0.35, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 1.5, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 320, damping: 20 }}
          data-testid="tv-countdown-number"
          className="font-display text-[11rem] font-bold leading-none text-brand-gold drop-shadow-[0_12px_28px_rgba(250,204,21,0.45)]"
        >
          {step}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
