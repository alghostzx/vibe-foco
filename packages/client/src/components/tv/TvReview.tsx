import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, XCircle, Sparkles, SlidersHorizontal, Link2 } from 'lucide-react';
import {
  getDeviceIcon,
  getTeamColor,
  type ClientRoomSnapshot,
  type EmoteBurstEvent,
  type SubmittedWord,
  type TeamId,
} from '@vibe-foco/shared';
import { useViewportMetrics } from '../../hooks/useViewport.js';
import { AutoFitWord } from '../common/AutoFitWord.js';

interface TvReviewProps {
  snapshot: ClientRoomSnapshot;
  emotes: EmoteBurstEvent[];
}

export const TvReview: React.FC<TvReviewProps> = ({ snapshot, emotes }) => {
  const round = snapshot.currentRound;
  const viewport = useViewportMetrics();
  const wordRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const isFinalTouches = snapshot.phase === 'FINAL_TOUCHES';
  const cursor = round?.reviewCursor ?? null;
  const activeTeamId = cursor ? cursor.teamOrder[cursor.teamIndex] : null;
  const activeWordList =
    round && activeTeamId === 'A'
      ? round.wordsA
      : round && activeTeamId === 'B'
        ? round.wordsB
        : [];
  const activeWord = cursor ? activeWordList[cursor.wordIndex] ?? null : null;

  // Automatically scroll the word list on TV to keep the word under review centered
  useEffect(() => {
    if (!activeWord?.id) return;
    const el = wordRefs.current.get(activeWord.id);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    }
  }, [activeWord?.id]);

  if (!round) return null;

  const isStacked = viewport.aspectRatio < 1.15 || viewport.width < 880;
  const deviceMap = new Map(snapshot.devices.map((d) => [d.id, d]));

  const renderStatusStamp = (word: SubmittedWord) => {
    if (word.status === 'APPROVED' && word.autoConfirmedMatch) {
      return (
        <span
          data-testid={`auto-confirmed-${word.id}`}
          className="inline-flex items-center gap-1 rounded-full bg-teal-500/25 border border-teal-300 px-2.5 py-0.5 text-xs font-bold text-teal-100 whitespace-nowrap"
        >
          <Link2 className="w-3.5 h-3.5" />
          Auto-confirmada
        </span>
      );
    }
    if (word.status === 'APPROVED') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/25 border border-emerald-400 px-2.5 py-0.5 text-xs font-bold text-emerald-200 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Aprovada
        </span>
      );
    }
    if (word.status === 'BLOCKED') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-red-500/25 border border-red-400 px-2.5 py-0.5 text-xs font-bold text-red-200 whitespace-nowrap">
          <XCircle className="w-3.5 h-3.5" />
          Bloqueada
        </span>
      );
    }
    if (word.status === 'CORRECTED') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/25 border border-cyan-300 px-2.5 py-0.5 text-xs font-bold text-cyan-100 whitespace-nowrap">
          <Sparkles className="w-3.5 h-3.5" />
          Corrigida e Aprovada
        </span>
      );
    }
    return (
      <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-bold text-cream/60 whitespace-nowrap">
        Aguardando
      </span>
    );
  };

  const renderTeamList = (teamId: TeamId) => {
    const team = snapshot.teams[teamId];
    const palette = getTeamColor(team.colorId);
    const words = teamId === 'A' ? round.wordsA : round.wordsB;

    return (
      <div
        className="rounded-3xl p-3.5 border-2 flex flex-col gap-2.5 min-h-0 min-w-0 overflow-hidden"
        style={{ backgroundColor: `${palette.primary}18`, borderColor: `${palette.primary}88` }}
      >
        <div className="flex items-center justify-between gap-2 shrink-0">
          <h3 className="font-display text-lg xl:text-xl font-bold text-cream truncate">
            {team.name}
          </h3>
          <span
            className="rounded-full px-3 py-0.5 text-xs font-bold shrink-0"
            style={{ backgroundColor: palette.primary, color: palette.textOnPrimary }}
          >
            {words.length} {words.length === 1 ? 'palavra' : 'palavras'}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2 pr-1 scroll-smooth">
          {words.length === 0 ? (
            <div className="text-center text-cream/50 text-sm py-8 font-semibold">
              Nenhuma palavra enviada.
            </div>
          ) : (
            words.map((w) => {
              const isCurrent = activeWord?.id === w.id;
              const dev = deviceMap.get(w.deviceId);
              const icon = dev ? getDeviceIcon(dev.iconId) : null;
              return (
                <motion.div
                  key={w.id}
                  ref={(node) => {
                    if (node) wordRefs.current.set(w.id, node);
                    else wordRefs.current.delete(w.id);
                  }}
                  layout
                  animate={isCurrent ? { scale: 1.02 } : { scale: 1 }}
                  data-review-active={isCurrent ? 'true' : 'false'}
                  className={`rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2.5 border-2 transition ${
                    isCurrent
                      ? 'bg-brand-gold/25 border-brand-gold shadow-lg'
                      : w.status === 'BLOCKED'
                        ? 'bg-plum-950/40 border-red-500/30 opacity-65'
                        : w.autoConfirmedMatch && w.status === 'APPROVED'
                          ? 'bg-teal-950/45 border-teal-400/40'
                          : 'bg-plum-950/70 border-white/10'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {icon && <span className="text-lg shrink-0">{icon.emoji}</span>}
                    <AutoFitWord
                      text={w.displayText}
                      className={`font-display text-base xl:text-lg font-bold ${
                        w.status === 'BLOCKED' ? 'line-through text-red-200/80' : 'text-cream'
                      }`}
                    />
                  </div>
                  <div className="shrink-0">{renderStatusStamp(w)}</div>
                </motion.div>
              );
            })
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="relative app-viewport stage-spotlight p-4 xl:p-5 flex flex-col gap-3.5 overflow-hidden">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-brand-tangerine font-display text-2xl font-bold flex items-center justify-center text-white shrink-0">
            {round.letter}
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-xl xl:text-3xl font-bold text-cream flex items-center gap-2">
              {isFinalTouches ? (
                <>
                  <SlidersHorizontal className="w-5 h-5 xl:w-6 xl:h-6 text-brand-gold shrink-0" />
                  Ajustes Finais do Anfitrião
                </>
              ) : (
                `Apuração — Rodada ${round.roundNumber}`
              )}
            </h1>
            <p className="text-xs sm:text-sm text-cream/70 font-semibold">
              {isFinalTouches
                ? 'O anfitrião pode revisar qualquer palavra antes de iniciar a contagem animada!'
                : 'Palavras idênticas já vêm auto-confirmadas! Jogadores podem mandar reações pelo celular.'}
            </p>
          </div>
        </div>

        {activeWord && (
          <motion.div
            key={activeWord.id}
            initial={{ scale: 0.85, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            data-testid="tv-review-current-word"
            className="party-card rounded-2xl px-5 py-2 border-brand-gold text-center max-w-md min-w-[200px]"
          >
            <div className="text-[11px] uppercase tracking-widest text-brand-gold font-bold">
              Em Conferência
            </div>
            <AutoFitWord
              text={activeWord.displayText}
              className="font-display text-2xl xl:text-3xl font-bold text-cream"
            />
          </motion.div>
        )}
      </header>

      {/* Main Split: Static Proof Image + Public Dual Lists (adapts for TV mirroring) */}
      <div
        className={`flex-1 min-h-0 flex gap-4 ${isStacked ? 'flex-col' : 'flex-row'}`}
      >
        <div
          className={`flex items-center justify-center min-h-0 min-w-0 ${
            isStacked ? 'h-[34%] shrink-0' : 'w-[38%] xl:w-[40%] shrink-0'
          }`}
        >
          <div className="max-w-full max-h-full aspect-[4/3] h-full rounded-3xl overflow-hidden border-4 border-white/15 bg-plum-950/90 flex items-center justify-center shadow-xl">
            {round.imageUrl && (
              <img
                src={round.imageUrl}
                alt="Imagem de conferência"
                className="w-full h-full object-contain"
                draggable={false}
              />
            )}
          </div>
        </div>

        <div className="flex-1 grid grid-cols-2 gap-3.5 min-h-0 min-w-0">
          {renderTeamList('A')}
          {renderTeamList('B')}
        </div>
      </div>

      {/* Floating Whimsical Emotes Layer */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-40">
        <AnimatePresence>
          {emotes.map((em, idx) => {
            const leftPct = 10 + ((idx * 17 + (em.timestamp % 70)) % 76);
            const icon = getDeviceIcon(em.iconId);
            return (
              <motion.div
                key={em.id}
                data-testid="tv-floating-emote"
                initial={{ y: 40, opacity: 0, scale: 0.6 }}
                animate={{
                  y: '-78vh',
                  opacity: [0, 1, 1, 0],
                  scale: [0.75, 1.25, 1.08, 0.92],
                  x: [0, 22, -22, 12],
                }}
                exit={{ opacity: 0 }}
                transition={{ duration: 3.1, ease: 'easeOut' }}
                style={{ left: `${leftPct}%` }}
                className="absolute bottom-4 flex flex-col items-center"
              >
                <div className="rounded-full bg-plum-900/95 border-2 border-brand-gold/60 px-4 py-2 shadow-2xl flex items-center gap-2">
                  <span className="text-4xl leading-none">{em.emoji}</span>
                  <span className="text-xs font-display font-bold text-cream whitespace-nowrap">
                    {em.label}
                  </span>
                  <span className="text-lg">{icon.emoji}</span>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
};
