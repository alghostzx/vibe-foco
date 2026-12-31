import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, X, Sparkles, SlidersHorizontal, Link2, Clock, Scale } from 'lucide-react';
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
import { TvVotingView } from './TvVotingView.js';

export interface FloatingEmoteInstance extends EmoteBurstEvent {
  leftPct?: number;
  driftX?: number;
  peakScale?: number;
  durationSec?: number;
}

interface TvReviewProps {
  snapshot: ClientRoomSnapshot;
  emotes: FloatingEmoteInstance[];
  resolvedImageSrc?: string | null;
  performanceMode?: boolean;
}

export const TvReview: React.FC<TvReviewProps> = ({
  snapshot,
  emotes,
  resolvedImageSrc,
  performanceMode = false,
}) => {
  const round = snapshot.currentRound;
  const viewport = useViewportMetrics();
  const wordRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const isTriage = snapshot.phase === 'TRIAGE';
  const isFinalTouches = snapshot.phase === 'FINAL_TOUCHES';
  const isVotingMode = Boolean(snapshot.settings.votingModeEnabled);
  const votingView = snapshot.phase === 'REVIEW' ? round?.voting ?? null : null;
  const triagePair = isTriage ? round?.triagePair ?? null : null;
  const cursor = round?.reviewCursor ?? null;
  const activeTeamId = cursor ? cursor.teamOrder[cursor.teamIndex] : null;
  const activeWordList =
    round && activeTeamId === 'A'
      ? round.wordsA
      : round && activeTeamId === 'B'
        ? round.wordsB
        : [];
  const activeWord = cursor ? activeWordList[cursor.wordIndex] ?? null : null;

  const allRoundWords = round ? [...round.wordsA, ...round.wordsB] : [];
  const triageWordA = triagePair
    ? allRoundWords.find((w) => w.id === triagePair.wordAId) ?? null
    : null;
  const triageWordB = triagePair
    ? allRoundWords.find((w) => w.id === triagePair.wordBId) ?? null
    : null;
  // In Voting Mode CROSS_TEAM triage, deterministically swap left/right visual order so left != always Team A
  const swapCrossTeamOrder =
    Boolean(isVotingMode && triagePair?.kind === 'CROSS_TEAM') &&
    ((triagePair?.id.charCodeAt(triagePair.id.length - 1) ?? 0) % 2 === 1);
  const displayTriageFirst = swapCrossTeamOrder ? triageWordB : triageWordA;
  const displayTriageSecond = swapCrossTeamOrder ? triageWordA : triageWordB;

  const scrollTargetId = triageWordA?.id ?? activeWord?.id ?? null;

  // Automatically scroll the word list on TV to keep the active review/triage word centered
  useEffect(() => {
    if (!scrollTargetId) return;
    const el = wordRefs.current.get(scrollTargetId);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({
        behavior: performanceMode ? 'auto' : 'smooth',
        block: 'center',
        inline: 'nearest',
      });
    }
  }, [scrollTargetId, performanceMode]);

  if (!round) return null;

  const isStacked = viewport.aspectRatio < 1.15 || viewport.width < 880;
  const deviceMap = new Map(snapshot.devices.map((d) => [d.id, d]));

  const renderStatusStamp = (word: SubmittedWord) => {
    if (word.status === 'APPROVED' && word.autoConfirmedMatch) {
      return (
        <span
          role="img"
          aria-label="Auto-confirmada"
          title="Auto-confirmada"
          data-testid={`auto-confirmed-${word.id}`}
          className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-teal-500/25 border border-teal-300 text-teal-100"
        >
          <Link2 className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
        </span>
      );
    }
    if (word.status === 'APPROVED') {
      return (
        <span
          role="img"
          aria-label="Aprovada"
          title="Aprovada"
          data-testid={`status-approved-${word.id}`}
          className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-emerald-500/25 border border-emerald-400 text-emerald-200"
        >
          <Check className="w-4 h-4 stroke-[3]" aria-hidden="true" />
        </span>
      );
    }
    if (word.status === 'BLOCKED') {
      return (
        <span
          role="img"
          aria-label="Bloqueada"
          title="Bloqueada"
          data-testid={`status-blocked-${word.id}`}
          className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-red-500/25 border border-red-400 text-red-200"
        >
          <X className="w-4 h-4 stroke-[3]" aria-hidden="true" />
        </span>
      );
    }
    if (word.status === 'CORRECTED') {
      return (
        <span
          role="img"
          aria-label="Corrigida e Aprovada"
          title="Corrigida e Aprovada"
          data-testid={`status-corrected-${word.id}`}
          className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-cyan-500/25 border border-cyan-300 text-cyan-100"
        >
          <Sparkles className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
        </span>
      );
    }
    return (
      <span
        role="img"
        aria-label="Aguardando"
        title="Aguardando"
        data-testid={`status-pending-${word.id}`}
        className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-white/10 border border-white/15 text-cream/55"
      >
        <Clock className="w-4 h-4" aria-hidden="true" />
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

        <div
          className={`flex-1 overflow-y-auto overflow-x-hidden space-y-2 px-1.5 py-1.5 ${
            performanceMode ? '' : 'scroll-smooth'
          }`}
        >
          {words.length === 0 ? (
            <div className="text-center text-cream/50 text-sm py-8 font-semibold">
              Nenhuma palavra enviada.
            </div>
          ) : (
            words.map((w) => {
              const isCurrent =
                activeWord?.id === w.id ||
                triageWordA?.id === w.id ||
                triageWordB?.id === w.id;
              const dev = deviceMap.get(w.deviceId);
              const icon = dev ? getDeviceIcon(dev.iconId) : null;
              const rowClass = `rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2.5 border-2 transition ${
                isCurrent
                  ? performanceMode
                    ? 'bg-brand-gold/25 border-brand-gold'
                    : 'bg-brand-gold/25 border-brand-gold ring-2 ring-brand-gold/35 shadow-[0_0_16px_rgba(255,209,102,0.22)]'
                  : w.status === 'BLOCKED'
                    ? 'bg-plum-950/40 border-red-500/30 opacity-65'
                    : w.autoConfirmedMatch && w.status === 'APPROVED'
                      ? 'bg-teal-950/45 border-teal-400/40'
                      : 'bg-plum-950/70 border-white/10'
              }`;
              const rowInner = (
                <>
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
                </>
              );

              if (performanceMode) {
                return (
                  <div
                    key={w.id}
                    ref={(node) => {
                      if (node) wordRefs.current.set(w.id, node);
                      else wordRefs.current.delete(w.id);
                    }}
                    data-review-active={isCurrent ? 'true' : 'false'}
                    className={rowClass}
                  >
                    {rowInner}
                  </div>
                );
              }

              return (
                <motion.div
                  key={w.id}
                  ref={(node) => {
                    if (node) wordRefs.current.set(w.id, node);
                    else wordRefs.current.delete(w.id);
                  }}
                  layout
                  data-review-active={isCurrent ? 'true' : 'false'}
                  className={rowClass}
                >
                  {rowInner}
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
      {votingView ? (
        <TvVotingView
          snapshot={snapshot}
          voting={votingView}
          resolvedImageSrc={resolvedImageSrc}
          performanceMode={performanceMode}
        />
      ) : (
      <>
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-brand-tangerine font-display text-2xl font-bold flex items-center justify-center text-white shrink-0">
            {round.letter}
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-xl xl:text-3xl font-bold text-cream flex items-center gap-2">
              {isTriage ? (
                <>
                  <Scale className="w-5 h-5 xl:w-6 xl:h-6 text-brand-gold shrink-0" />
                  {triagePair?.kind === 'SAME_TEAM'
                    ? 'Triagem — Possível Repetição'
                    : 'Triagem — São a Mesma Coisa?'}
                </>
              ) : isFinalTouches ? (
                <>
                  <SlidersHorizontal className="w-5 h-5 xl:w-6 xl:h-6 text-brand-gold shrink-0" />
                  Ajustes Finais do Anfitrião
                </>
              ) : (
                `Apuração — Rodada ${round.roundNumber}`
              )}
            </h1>
            <p className="text-xs sm:text-sm text-cream/70 font-semibold">
              {isTriage
                ? 'O anfitrião decide se as palavras parecidas são equivalentes! Jogadores já podem mandar reações.'
                : isFinalTouches
                  ? 'O anfitrião pode revisar qualquer palavra antes de iniciar a contagem animada!'
                  : 'Palavras idênticas já vêm auto-confirmadas! Jogadores podem mandar reações pelo celular.'}
            </p>
          </div>
        </div>

        {isTriage && triagePair && displayTriageFirst && displayTriageSecond ? (
          <motion.div
            key={triagePair.id}
            initial={{ scale: 0.92, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            data-testid="tv-triage-card"
            className="party-card rounded-2xl px-5 py-3 border-brand-gold flex flex-col items-center gap-1.5 max-w-2xl shrink-0"
          >
            <div className="flex items-center gap-2 text-[0.6875rem] uppercase tracking-wider font-bold">
              <span className="text-brand-gold">
                {triagePair.kind === 'SAME_TEAM'
                  ? isVotingMode
                    ? 'Mesma Equipe (Anônimo)'
                    : `Mesma Equipe (${snapshot.teams[triagePair.teamA].name})`
                  : 'Entre Equipes'}
              </span>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-cyan-200 normal-case tracking-normal">
                {triagePair.reasonLabel}
              </span>
              {round.triageRemainingCount > 1 && (
                <span className="text-cream/60 normal-case tracking-normal">
                  ({round.triageRemainingCount} restantes)
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 flex-wrap justify-center">
              <span
                className="rounded-xl px-3.5 py-1 font-display text-xl xl:text-2xl font-bold text-white"
                style={{
                  backgroundColor: isVotingMode
                    ? '#4C1D95'
                    : getTeamColor(snapshot.teams[triagePair.teamA].colorId).primary,
                }}
              >
                {displayTriageFirst.displayText}
              </span>
              <span className="font-display text-lg font-bold text-brand-gold">⚡</span>
              <span
                className="rounded-xl px-3.5 py-1 font-display text-xl xl:text-2xl font-bold text-white"
                style={{
                  backgroundColor: isVotingMode
                    ? '#4C1D95'
                    : getTeamColor(snapshot.teams[triagePair.teamB].colorId).primary,
                }}
              >
                {displayTriageSecond.displayText}
              </span>
            </div>
          </motion.div>
        ) : (
          activeWord && (
            <motion.div
              key={activeWord.id}
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              data-testid="tv-review-current-word"
              className="party-card rounded-2xl px-6 py-3 border-brand-gold text-center max-w-xl min-w-[15rem] flex flex-col items-center justify-center shrink-0"
            >
              <div className="text-[0.6875rem] uppercase tracking-widest text-brand-gold font-bold leading-tight">
                Em Conferência
              </div>
              <div className="w-full flex items-center justify-center mt-0.5">
                <AutoFitWord
                  text={activeWord.displayText}
                  className="font-display text-2xl xl:text-3xl font-bold text-cream"
                />
              </div>
            </motion.div>
          )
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
                src={resolvedImageSrc ?? round.imageUrl}
                alt="Imagem de conferência"
                className="w-full h-full object-contain"
                draggable={false}
              />
            )}
          </div>
        </div>

        {isTriage && isVotingMode ? (
          <div className="flex-1 rounded-3xl party-card p-8 flex flex-col items-center justify-center text-center gap-3">
            <div className="text-5xl">🗳️</div>
            <h2 className="font-display text-2xl xl:text-3xl font-bold text-brand-gold">
              Triagem antes da Votação Anônima
            </h2>
            <p className="text-sm xl:text-base text-cream/80 font-semibold max-w-md">
              O Anfitrião está resolvendo possíveis duplicatas sem revelar de qual equipe é cada
              palavra. Logo em seguida começa a votação coletiva!
            </p>
          </div>
        ) : (
          <div className="flex-1 grid grid-cols-2 gap-3.5 min-h-0 min-w-0">
            {renderTeamList('A')}
            {renderTeamList('B')}
          </div>
        )}
      </div>
      </>
      )}

      {/* Floating Google-Meet-Style Pure Emoji Reactions (100% independent per reaction) */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-40">
        {performanceMode ? (
          emotes.slice(-8).map((em) => {
            const leftPct = em.leftPct ?? 50;
            const driftX = em.driftX ?? 0;
            const durationSec = em.durationSec ?? 3.1;
            return (
              <div
                key={em.id}
                data-testid="tv-floating-emote"
                data-emote-mode="lite"
                style={{
                  left: `${leftPct}%`,
                  animationDuration: `${durationSec}s`,
                  ['--emote-dx' as string]: `${Math.round(driftX)}px`,
                }}
                className="absolute bottom-4 select-none tv-emote-xy-lite"
                aria-label={em.label}
              >
                <span className="block text-6xl xl:text-7xl leading-none">
                  {em.emoji}
                </span>
              </div>
            );
          })
        ) : (
          <AnimatePresence>
            {emotes.map((em) => {
              const leftPct = em.leftPct ?? 50;
              const driftX = em.driftX ?? 0;
              const peakScale = em.peakScale ?? 1.15;
              const durationSec = em.durationSec ?? 3.1;
              return (
                <motion.div
                  key={em.id}
                  data-testid="tv-floating-emote"
                  data-emote-mode="rich"
                  initial={{ y: 40, x: 0, opacity: 0, scale: 0.65 }}
                  animate={{
                    y: '-82vh',
                    x: [0, driftX * 0.6, -driftX * 0.4, driftX],
                    opacity: [0, 1, 1, 0],
                    scale: [0.7, peakScale, 1.05, 0.9],
                  }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: durationSec, ease: 'easeOut' }}
                  style={{ left: `${leftPct}%` }}
                  className="absolute bottom-4 select-none"
                  aria-label={em.label}
                >
                  <span className="block text-6xl xl:text-7xl leading-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.48)]">
                    {em.emoji}
                  </span>
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}
      </div>
    </div>
  );
};
