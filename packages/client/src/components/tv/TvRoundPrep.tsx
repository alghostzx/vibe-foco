import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Dices, Image as ImageIcon, Sparkles } from 'lucide-react';
import {
  DEFAULT_DRAW_ALPHABET,
  getTeamColor,
  type ClientRoomSnapshot,
} from '@vibe-foco/shared';
import { soundManager } from '../../audio/soundManager.js';

interface TvRoundPrepProps {
  snapshot: ClientRoomSnapshot;
}

export const TvRoundPrep: React.FC<TvRoundPrepProps> = ({ snapshot }) => {
  const round = snapshot.currentRound;
  const [displayLetter, setDisplayLetter] = useState(round?.letter ?? 'A');
  const [spinning, setSpinning] = useState(false);

  useEffect(() => {
    if (!round) return;
    setSpinning(true);
    let ticks = 0;
    const interval = window.setInterval(() => {
      ticks += 1;
      const randomChar =
        DEFAULT_DRAW_ALPHABET[Math.floor(Math.random() * DEFAULT_DRAW_ALPHABET.length)] ?? 'A';
      setDisplayLetter(randomChar);
      soundManager.playSfx('roulette-tick');
      if (ticks >= 10) {
        window.clearInterval(interval);
        setDisplayLetter(round.letter);
        setSpinning(false);
      }
    }, 65);

    return () => window.clearInterval(interval);
  }, [round?.letter, round?.letterRollNonce]);

  if (!round) return null;

  const colorA = getTeamColor(snapshot.teams.A.colorId);
  const colorB = getTeamColor(snapshot.teams.B.colorId);
  const selectedImg = snapshot.availableImages.find((img) => img.id === round.imageId);

  return (
    <div className="min-h-screen stage-spotlight p-8 flex flex-col justify-between gap-8">
      {/* Top Scoreboard */}
      <div className="grid grid-cols-3 items-center max-w-5xl w-full mx-auto gap-4">
        <div
          className="rounded-3xl p-4 text-center border-2"
          style={{ backgroundColor: `${colorA.primary}24`, borderColor: colorA.primary }}
        >
          <div className="font-display text-xl font-bold truncate">{snapshot.teams.A.name}</div>
          <div className="font-display text-5xl font-bold mt-1">{snapshot.teams.A.score}</div>
        </div>

        <div className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1.5 font-display text-lg font-bold text-brand-gold">
            <Sparkles className="w-5 h-5" />
            Rodada {round.roundNumber}
          </div>
          <p className="text-xs text-cream/65 mt-2 font-semibold">
            Aguardando o anfitrião confirmar e dar início
          </p>
        </div>

        <div
          className="rounded-3xl p-4 text-center border-2"
          style={{ backgroundColor: `${colorB.primary}24`, borderColor: colorB.primary }}
        >
          <div className="font-display text-xl font-bold truncate">{snapshot.teams.B.name}</div>
          <div className="font-display text-5xl font-bold mt-1">{snapshot.teams.B.score}</div>
        </div>
      </div>

      {/* Center Roulette Stage */}
      <div className="flex-1 flex flex-col md:flex-row items-center justify-center gap-12 max-w-5xl w-full mx-auto">
        {/* Letter Roulette */}
        <div className="flex flex-col items-center gap-4">
          <div className="inline-flex items-center gap-2 text-sm uppercase tracking-widest font-bold text-cream/75">
            <Dices className="w-5 h-5 text-brand-magenta" />
            Letra da Rodada
          </div>
          <motion.div
            key={`${round.letterRollNonce}-${displayLetter}`}
            initial={{ scale: 0.85, rotate: -4 }}
            animate={{ scale: spinning ? 1.04 : 1, rotate: spinning ? 2 : 0 }}
            transition={{ type: 'spring', stiffness: 360, damping: 18 }}
            data-testid="tv-prep-letter"
            className="w-48 h-48 rounded-[2rem] bg-gradient-to-br from-brand-magenta via-brand-tangerine to-brand-gold p-1.5 tile-shadow"
          >
            <div className="w-full h-full rounded-[1.7rem] bg-plum-950/90 flex items-center justify-center">
              <span className="font-display text-[7.5rem] font-bold leading-none text-cream">
                {displayLetter}
              </span>
            </div>
          </motion.div>
        </div>

        {/* Mystery Scene Card (kept hidden until PLAYING starts so nobody peeks early) */}
        <div className="flex flex-col items-center gap-4">
          <div className="inline-flex items-center gap-2 text-sm uppercase tracking-widest font-bold text-cream/75">
            <ImageIcon className="w-5 h-5 text-brand-teal" />
            Cena Sorteada
          </div>
          <motion.div
            key={round.imageRollNonce}
            initial={{ rotateY: 90, opacity: 0.4 }}
            animate={{ rotateY: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 200, damping: 18 }}
            className="w-72 h-48 rounded-3xl party-card border-2 border-brand-teal/60 flex flex-col items-center justify-center gap-3 p-6 text-center"
          >
            <div className="w-16 h-16 rounded-2xl bg-brand-teal/25 flex items-center justify-center text-4xl">
              🔍
            </div>
            <div className="font-display text-2xl font-bold text-cream">
              {selectedImg ? selectedImg.label : 'Cena Secreta'}
            </div>
            <div className="text-xs font-bold text-cyan-200/80 uppercase tracking-wider">
              Revelada após o 3, 2, 1!
            </div>
          </motion.div>
        </div>
      </div>

      {/* Bottom status */}
      <div className="text-center text-cream/70 font-semibold text-base">
        Tempo da rodada: <strong className="text-cream">{Math.round(round.durationMs / 1000)}s</strong> • Imagens restantes no pool: <strong className="text-cream">{snapshot.remainingImagesCount}</strong>
      </div>
    </div>
  );
};
