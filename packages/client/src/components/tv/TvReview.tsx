import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, XCircle, Sparkles, SlidersHorizontal } from 'lucide-react';
import {
  getDeviceIcon,
  getTeamColor,
  type ClientRoomSnapshot,
  type EmoteBurstEvent,
  type SubmittedWord,
  type TeamId,
} from '@vibe-foco/shared';

interface TvReviewProps {
  snapshot: ClientRoomSnapshot;
  emotes: EmoteBurstEvent[];
}

export const TvReview: React.FC<TvReviewProps> = ({ snapshot, emotes }) => {
  const round = snapshot.currentRound;
  if (!round) return null;

  const isFinalTouches = snapshot.phase === 'FINAL_TOUCHES';
  const cursor = round.reviewCursor;
  const activeTeamId = cursor ? cursor.teamOrder[cursor.teamIndex] : null;
  const activeWordList =
    activeTeamId === 'A' ? round.wordsA : activeTeamId === 'B' ? round.wordsB : [];
  const activeWord = cursor ? activeWordList[cursor.wordIndex] ?? null : null;

  const deviceMap = new Map(snapshot.devices.map((d) => [d.id, d]));

  const renderStatusStamp = (word: SubmittedWord) => {
    if (word.status === 'APPROVED') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/25 border border-emerald-400 px-2.5 py-0.5 text-xs font-bold text-emerald-200">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Aprovada
        </span>
      );
    }
    if (word.status === 'BLOCKED') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-red-500/25 border border-red-400 px-2.5 py-0.5 text-xs font-bold text-red-200">
          <XCircle className="w-3.5 h-3.5" />
          Bloqueada
        </span>
      );
    }
    if (word.status === 'CORRECTED') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/25 border border-cyan-300 px-2.5 py-0.5 text-xs font-bold text-cyan-100">
          <Sparkles className="w-3.5 h-3.5" />
          Corrigida e Aprovada
        </span>
      );
    }
    return (
      <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-bold text-cream/60">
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
        className="rounded-3xl p-4 border-2 flex flex-col gap-3 min-h-0 overflow-hidden"
        style={{ backgroundColor: `${palette.primary}18`, borderColor: `${palette.primary}88` }}
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-xl font-bold text-cream truncate">{team.name}</h3>
          <span
            className="rounded-full px-3 py-0.5 text-xs font-bold"
            style={{ backgroundColor: palette.primary, color: palette.textOnPrimary }}
          >
            {words.length} {words.length === 1 ? 'palavra' : 'palavras'}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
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
                  layout
                  animate={isCurrent ? { scale: 1.03 } : { scale: 1 }}
                  className={`rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 border-2 transition ${
                    isCurrent
                      ? 'bg-brand-gold/25 border-brand-gold shadow-lg'
                      : w.status === 'BLOCKED'
                        ? 'bg-plum-950/40 border-red-500/30 opacity-65'
                        : 'bg-plum-950/70 border-white/10'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {icon && <span className="text-lg shrink-0">{icon.emoji}</span>}
                    <span
                      className={`font-display text-lg font-bold truncate ${
                        w.status === 'BLOCKED' ? 'line-through text-red-200/80' : 'text-cream'
                      }`}
                    >
                      {w.displayText}
                    </span>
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
    <div className="relative h-screen stage-spotlight p-5 flex flex-col gap-4 overflow-hidden">
      {/* Header */}
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-brand-tangerine font-display text-3xl font-bold flex items-center justify-center text-white">
            {round.letter}
          </div>
          <div>
            <h1 className="font-display text-2xl xl:text-3xl font-bold text-cream flex items-center gap-2">
              {isFinalTouches ? (
                <>
                  <SlidersHorizontal className="w-6 h-6 text-brand-gold" />
                  Ajustes Finais do Anfitrião
                </>
              ) : (
                `Apuração — Rodada ${round.roundNumber}`
              )}
            </h1>
            <p className="text-xs sm:text-sm text-cream/70 font-semibold">
              {isFinalTouches
                ? 'O anfitrião pode revisar qualquer palavra antes de iniciar a contagem animada!'
                : 'Listas 100% públicas! Jogadores podem mandar reações pelo celular.'}
            </p>
          </div>
        </div>

        {activeWord && (
          <motion.div
            key={activeWord.id}
            initial={{ scale: 0.85, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            data-testid="tv-review-current-word"
            className="party-card rounded-2xl px-6 py-2.5 border-brand-gold text-center"
          >
            <div className="text-[11px] uppercase tracking-widest text-brand-gold font-bold">
              Em Conferência
            </div>
            <div className="font-display text-3xl font-bold text-cream">
              {activeWord.displayText}
            </div>
          </motion.div>
        )}
      </header>

      {/* Main Split: Static Proof Image + Public Dual Lists */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
        <div className="lg:col-span-5 flex items-center justify-center min-h-0">
          <div className="w-full aspect-[4/3] max-h-full rounded-3xl overflow-hidden border-4 border-white/15 bg-plum-950/90 flex items-center justify-center shadow-xl">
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

        <div className="lg:col-span-7 grid grid-cols-2 gap-4 min-h-0">
          {renderTeamList('A')}
          {renderTeamList('B')}
        </div>
      </div>

      {/* Floating Whimsical Emotes Layer */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-40">
        <AnimatePresence>
          {emotes.map((em, idx) => {
            const leftPct = 10 + ((idx * 17 + (em.timestamp % 70)) % 80);
            const icon = getDeviceIcon(em.iconId);
            return (
              <motion.div
                key={em.id}
                initial={{ y: '105vh', opacity: 0, scale: 0.6 }}
                animate={{
                  y: '12vh',
                  opacity: [0, 1, 1, 0],
                  scale: [0.7, 1.25, 1.05, 0.9],
                  x: [0, 18, -18, 10],
                }}
                exit={{ opacity: 0 }}
                transition={{ duration: 3.1, ease: 'easeOut' }}
                style={{ left: `${leftPct}%` }}
                className="absolute bottom-0 flex flex-col items-center"
              >
                <div className="rounded-full bg-plum-900/90 border-2 border-white/25 px-4 py-2 shadow-2xl flex items-center gap-2">
                  <span className="text-4xl leading-none">{em.emoji}</span>
                  <span className="text-xs font-display font-bold text-cream">{em.label}</span>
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
