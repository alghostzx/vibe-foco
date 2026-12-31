import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  EMOTE_COOLDOWN_MS,
  REVIEW_EMOTES,
  type ClientRoomSnapshot,
} from '@vibe-foco/shared';
import { AutoFitWord } from '../common/AutoFitWord.js';
import { FullscreenButton } from '../common/FullscreenButton.js';

interface MobileReviewPlayerProps {
  snapshot: ClientRoomSnapshot;
  onSendEmote: (emoteId: string) => Promise<string | null> | void;
}

export const MobileReviewPlayer: React.FC<MobileReviewPlayerProps> = ({
  snapshot,
  onSendEmote,
}) => {
  const round = snapshot.currentRound;
  const [coolingDown, setCoolingDown] = useState(false);
  const [lastFeedback, setLastFeedback] = useState<string | null>(null);

  if (!round) return null;

  const cursor = round.reviewCursor;
  const activeTeamId = cursor ? cursor.teamOrder[cursor.teamIndex] ?? null : null;
  const activeList = activeTeamId
    ? round.wordsByTeam?.[activeTeamId] ??
      (activeTeamId === 'A' ? round.wordsA : activeTeamId === 'B' ? round.wordsB : [])
    : [];
  const currentWord = cursor ? activeList[cursor.wordIndex] ?? null : null;

  const handleEmote = async (emoteId: string, emoji: string) => {
    if (coolingDown) return;
    setCoolingDown(true);
    const err = await onSendEmote(emoteId);
    setLastFeedback(err ? err : `${emoji}`);
    window.setTimeout(() => setCoolingDown(false), EMOTE_COOLDOWN_MS);
  };

  return (
    <div
      data-testid="mobile-review-player"
      className="app-viewport stage-spotlight px-4 py-5 flex flex-col justify-between gap-4 overflow-y-auto"
    >
      <div className="flex justify-end shrink-0">
        <FullscreenButton variant="mobile" />
      </div>

      {/* Current Word Highlight */}
      <div className="party-card rounded-3xl p-5 text-center space-y-2 border-brand-gold/40">
        <div className="text-xs uppercase tracking-widest font-bold text-brand-gold">
          {snapshot.phase === 'TRIAGE'
            ? 'Triagem em Andamento'
            : snapshot.phase === 'FINAL_TOUCHES'
              ? 'Ajustes Finais'
              : 'Em Apuração na TV'}
        </div>
        <AutoFitWord
          text={
            currentWord
              ? currentWord.displayText
              : snapshot.phase === 'TRIAGE'
                ? 'Anfitrião conferindo palavras parecidas na TV...'
                : 'Anfitrião finalizando a conferência...'
          }
          className="font-display text-3xl font-bold text-cream"
        />
        {activeTeamId && (
          <div className="text-xs font-bold text-cream/70">
            {snapshot.teams[activeTeamId]?.name ?? activeTeamId}
          </div>
        )}
      </div>

      {/* Pure Emoji Reaction Pad (Google Meet style, no text labels) */}
      <div className="space-y-3">
        <div className="text-center text-sm font-bold text-cream/80 min-h-[1.5rem]">
          {lastFeedback ?? 'Reaja ao vivo na TV!'}
        </div>
        <div className="grid grid-cols-4 gap-3">
          {REVIEW_EMOTES.map((em) => (
            <motion.button
              key={em.id}
              type="button"
              whileTap={{ scale: 0.85 }}
              disabled={coolingDown}
              data-testid={`btn-emote-${em.id}`}
              aria-label={em.label}
              title={em.label}
              onClick={() => void handleEmote(em.id, em.emoji)}
              className="cursor-pointer party-card aspect-square rounded-2xl flex items-center justify-center hover:border-brand-gold/60 disabled:opacity-50"
            >
              <span className="text-4xl leading-none">{em.emoji}</span>
            </motion.button>
          ))}
        </div>
      </div>
    </div>
  );
};
