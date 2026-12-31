import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Dices, FolderOpen, Image as ImageIcon, Loader2, Sparkles } from 'lucide-react';
import {
  DEFAULT_DRAW_ALPHABET,
  getActiveTeamIds,
  getTeamColor,
  IMAGE_VARIANT_LABELS,
  sanitizeAllowedLetters,
  type ClientRoomSnapshot,
  type TvPreloadStatus,
} from '@vibe-foco/shared';
import { soundManager } from '../../audio/soundManager.js';

interface TvRoundPrepProps {
  snapshot: ClientRoomSnapshot;
  preloadStatus?: TvPreloadStatus;
  performanceMode?: boolean;
}

export const TvRoundPrep: React.FC<TvRoundPrepProps> = ({
  snapshot,
  preloadStatus,
  performanceMode = false,
}) => {
  const round = snapshot.currentRound;
  const [displayLetter, setDisplayLetter] = useState(round?.letter ?? 'A');
  const [spinning, setSpinning] = useState(false);
  const allowedLettersRef = useRef(snapshot.settings.allowedLetters);
  allowedLettersRef.current = snapshot.settings.allowedLetters;

  useEffect(() => {
    if (!round) return;
    if (performanceMode) {
      setDisplayLetter(round.letter);
      setSpinning(false);
      return;
    }
    const rawAllowed = allowedLettersRef.current;
    const spinPool = rawAllowed?.length
      ? sanitizeAllowedLetters(rawAllowed)
      : DEFAULT_DRAW_ALPHABET;
    setSpinning(true);
    let ticks = 0;
    const interval = window.setInterval(() => {
      ticks += 1;
      const randomChar =
        spinPool[Math.floor(Math.random() * spinPool.length)] ?? round.letter ?? 'A';
      setDisplayLetter(randomChar);
      soundManager.playSfx('roulette-tick');
      if (ticks >= 10) {
        window.clearInterval(interval);
        setDisplayLetter(round.letter);
        setSpinning(false);
      }
    }, 65);

    return () => window.clearInterval(interval);
  }, [round?.letter, round?.letterRollNonce, performanceMode]);

  if (!round) return null;

  const activeTeamIds = getActiveTeamIds(snapshot);
  const isRoundWins = (snapshot.settings.scoringMode ?? 'total_points') === 'round_wins';
  const selectedImg = snapshot.availableImages.find((img) => img.id === round.imageId);
  const isImageLoading =
    Boolean(preloadStatus) &&
    preloadStatus!.activeImageId === round.imageId &&
    !preloadStatus!.activeReady;
  const activePercent = preloadStatus?.activePercent ?? 100;

  return (
    <div
      data-testid="tv-round-prep-screen"
      className="app-viewport overflow-hidden stage-spotlight p-5 xl:p-6 flex flex-col justify-between gap-4"
    >
      {/* Top Scoreboard */}
      <div className="max-w-5xl w-full mx-auto space-y-2 shrink-0">
        <div
          className={`grid items-center gap-3 ${
            activeTeamIds.length === 4
              ? 'grid-cols-4'
              : activeTeamIds.length === 3
                ? 'grid-cols-3'
                : 'grid-cols-3'
          }`}
        >
          {activeTeamIds.length === 2 ? (
            <>
              {(['A', 'B'] as const).map((tid, idx) => {
                const team = snapshot.teams[tid];
                const col = getTeamColor(team.colorId);
                return (
                  <React.Fragment key={tid}>
                    {idx === 1 && (
                      <div className="text-center">
                        <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1 font-display text-base xl:text-lg font-bold text-brand-gold">
                          <Sparkles className="w-4 h-4" />
                          Rodada {round.roundNumber}
                        </div>
                        <p className="text-xs text-cream/65 mt-1.5 font-semibold">
                          Aguardando o anfitrião confirmar e dar início
                        </p>
                      </div>
                    )}
                    <div
                      className="rounded-3xl p-3.5 text-center border-2"
                      style={{ backgroundColor: `${col.primary}24`, borderColor: col.primary }}
                    >
                      <div className="font-display text-lg xl:text-xl font-bold truncate">
                        {team.name}
                      </div>
                      <div className="font-display text-4xl xl:text-5xl font-bold leading-tight mt-0.5">
                        {team.score}
                      </div>
                      {isRoundWins && (
                        <div className="text-[0.6875rem] uppercase tracking-widest font-bold text-cream/70">
                          {team.score === 1 ? 'vitória' : 'vitórias'}
                        </div>
                      )}
                    </div>
                  </React.Fragment>
                );
              })}
            </>
          ) : (
            activeTeamIds.map((tid) => {
              const team = snapshot.teams[tid];
              if (!team) return null;
              const col = getTeamColor(team.colorId);
              return (
                <div
                  key={tid}
                  className="rounded-2xl px-3 py-2 text-center border-2 min-w-0"
                  style={{ backgroundColor: `${col.primary}24`, borderColor: col.primary }}
                >
                  <div className="font-display text-sm xl:text-base font-bold truncate">
                    {team.name}
                  </div>
                  <div className="font-display text-2xl xl:text-3xl font-bold leading-tight">
                    {team.score}
                  </div>
                  {isRoundWins && (
                    <div className="text-[10px] uppercase tracking-widest font-bold text-cream/70">
                      {team.score === 1 ? 'vitória' : 'vitórias'}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {activeTeamIds.length >= 3 && (
          <div className="text-center flex items-center justify-center gap-3">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-0.5 font-display text-sm xl:text-base font-bold text-brand-gold">
              <Sparkles className="w-3.5 h-3.5" />
              Rodada {round.roundNumber}
            </div>
            <span className="text-xs text-cream/65 font-semibold">
              Aguardando o anfitrião confirmar e dar início
            </span>
          </div>
        )}
      </div>

      {/* Center Roulette Stage */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row items-center justify-center gap-10 max-w-5xl w-full mx-auto">
        {/* Letter Roulette */}
        <div className="flex flex-col items-center gap-3">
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
            className="w-44 h-44 rounded-[2rem] bg-gradient-to-br from-brand-magenta via-brand-tangerine to-brand-gold p-1.5 tile-shadow"
          >
            <div className="w-full h-full rounded-[1.7rem] bg-plum-950/90 flex items-center justify-center">
              <span className="font-display text-[6.5rem] font-bold leading-none text-cream">
                {displayLetter}
              </span>
            </div>
          </motion.div>
        </div>

        {/* Mystery Scene Card (kept hidden until PLAYING starts so nobody peeks early) */}
        <div className="flex flex-col items-center gap-3">
          <div className="inline-flex items-center gap-2 text-sm uppercase tracking-widest font-bold text-cream/75">
            <ImageIcon className="w-5 h-5 text-brand-teal" />
            Cena Sorteada
          </div>
          <motion.div
            key={round.imageRollNonce}
            initial={{ rotateY: 90, opacity: 0.4 }}
            animate={{ rotateY: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 200, damping: 18 }}
            className="w-80 min-h-[11.5rem] rounded-3xl party-card border-2 border-brand-teal/60 flex flex-col items-center justify-center gap-2 p-5 text-center"
          >
            <div className="w-14 h-14 rounded-2xl bg-brand-teal/25 flex items-center justify-center text-3xl">
              🔍
            </div>
            {selectedImg?.collectionName && (
              <div className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[0.6875rem] font-bold text-cyan-100/90 max-w-full truncate">
                <FolderOpen className="w-3 h-3 shrink-0" />
                <span className="truncate">{selectedImg.collectionName}</span>
              </div>
            )}
            <div className="font-display text-2xl font-bold text-cream leading-tight">
              {selectedImg ? selectedImg.label : 'Cena Secreta'}
            </div>

            {preloadStatus && preloadStatus.totalSelectedCount > 0 ? (
              <div data-testid="tv-preload-bar" className="w-full space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-[0.6875rem] font-bold">
                  <span
                    className={`inline-flex items-center gap-1 ${
                      isImageLoading ? 'text-brand-gold' : 'text-emerald-300'
                    }`}
                  >
                    {isImageLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Pré-carregando cena...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Cena pronta
                        {preloadStatus.resolvedVariant
                          ? ` • ${IMAGE_VARIANT_LABELS[preloadStatus.resolvedVariant]}`
                          : ''}
                      </>
                    )}
                  </span>
                  <span className="tabular-nums text-cream/80">{activePercent}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-plum-950/90 overflow-hidden border border-white/10">
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${
                      isImageLoading
                        ? 'bg-gradient-to-r from-brand-teal via-brand-gold to-brand-tangerine'
                        : 'bg-emerald-400'
                    }`}
                    style={{ width: `${Math.max(4, Math.min(100, activePercent))}%` }}
                  />
                </div>
              </div>
            ) : (
              <div className="text-xs font-bold text-cyan-200/80 uppercase tracking-wider">
                Revelada após o 3, 2, 1!
              </div>
            )}
          </motion.div>
        </div>
      </div>

      {/* Bottom status */}
      <div className="text-center text-cream/70 font-semibold text-sm xl:text-base flex flex-wrap items-center justify-center gap-x-4 gap-y-1 shrink-0">
        <span>
          Tempo da rodada: <strong className="text-cream">{Math.round(round.durationMs / 1000)}s</strong>
        </span>
        <span>•</span>
        <span>
          Imagens restantes no pool: <strong className="text-cream">{snapshot.remainingImagesCount}</strong>
        </span>
        {preloadStatus && preloadStatus.totalSelectedCount > 1 && (
          <>
            <span>•</span>
            <span data-testid="tv-preload-pool-count">
              Em cache na TV:{' '}
              <strong className="text-emerald-300">
                {preloadStatus.preloadedCount}/{preloadStatus.totalSelectedCount}
              </strong>
            </span>
          </>
        )}
      </div>
    </div>
  );
};
