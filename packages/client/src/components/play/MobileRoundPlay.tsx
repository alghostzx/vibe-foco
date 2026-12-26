import React, { useEffect, useRef, useState } from 'react';
import { Send, Pause, AlertTriangle, Clock } from 'lucide-react';
import {
  getTeamColor,
  MAX_WORD_LENGTH,
  validateWordSubmission,
  type ClientRoomSnapshot,
  type TeamId,
} from '@vibe-foco/shared';
import { useViewportMetrics } from '../../hooks/useViewport.js';
import { SheriffBadge } from '../common/BrandLogo.js';
import { FullscreenButton } from '../common/FullscreenButton.js';

interface MobileRoundPlayProps {
  snapshot: ClientRoomSnapshot;
  teamId: TeamId;
  isHost: boolean;
  onSubmitWord: (text: string, typingDurationMs: number) => Promise<string | null>;
  onPause: () => void;
}

export const MobileRoundPlay: React.FC<MobileRoundPlayProps> = ({
  snapshot,
  teamId,
  isHost,
  onSubmitWord,
  onPause,
}) => {
  const round = snapshot.currentRound;
  const team = snapshot.teams[teamId];
  const palette = getTeamColor(team.colorId);
  const viewport = useViewportMetrics();

  const [text, setText] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'error' | 'ok'; msg: string } | null>(null);
  const [graceLocked, setGraceLocked] = useState(false);
  const [sending, setSending] = useState(false);

  const firstKeystrokeAtRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const prevPhaseRef = useRef(snapshot.phase);

  // Grace period exact rule:
  // If field is empty when timer hits 0 -> lock immediately.
  // If non-empty -> allow ONLY finishing & submitting that 1 word (locks upon submit or if cleared).
  useEffect(() => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = snapshot.phase;

    if (snapshot.phase === 'GRACE_PERIOD') {
      const alreadyUsedGrace =
        snapshot.selfDeviceId !== null &&
        (round?.graceSubmittedDeviceIds.includes(snapshot.selfDeviceId) ?? false);
      if (alreadyUsedGrace || (prev !== 'GRACE_PERIOD' && text.trim().length === 0)) {
        setGraceLocked(true);
      }
    } else if (snapshot.phase === 'PLAYING') {
      setGraceLocked(false);
    }
  }, [snapshot.phase, snapshot.selfDeviceId, round?.graceSubmittedDeviceIds, text]);

  if (!round) return null;

  const myWords = teamId === 'A' ? round.wordsA : round.wordsB;
  const isGrace = snapshot.phase === 'GRACE_PERIOD';
  const inputDisabled = (isGrace && graceLocked) || sending;

  const handleInputChange = (val: string) => {
    const capped = val.slice(0, MAX_WORD_LENGTH);
    if (capped.length === 0) {
      firstKeystrokeAtRef.current = null;
      if (isGrace) {
        setGraceLocked(true);
      }
    } else if (firstKeystrokeAtRef.current === null) {
      firstKeystrokeAtRef.current = Date.now();
    }
    setText(capped);
    if (feedback?.type === 'error') setFeedback(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inputDisabled) return;

    const validation = validateWordSubmission(text, round.letter);
    if (!validation.ok) {
      setFeedback({ type: 'error', msg: validation.message });
      return;
    }

    const startedAt = firstKeystrokeAtRef.current ?? Date.now() - 800;
    const typingDurationMs = Math.max(150, Date.now() - startedAt);

    setSending(true);
    const errMsg = await onSubmitWord(text, typingDurationMs);
    setSending(false);

    if (errMsg) {
      setFeedback({ type: 'error', msg: errMsg });
      inputRef.current?.focus();
      return;
    }

    setText('');
    firstKeystrokeAtRef.current = null;
    setFeedback({ type: 'ok', msg: `"${validation.displayText}" enviada!` });
    if (isGrace) {
      setGraceLocked(true);
    } else {
      inputRef.current?.focus();
    }
  };

  return (
    <div
      data-testid="mobile-round-play"
      style={{ backgroundColor: palette.lightBg, color: palette.textOnLight }}
      className="app-viewport flex flex-col overflow-hidden"
    >
      {/* Top Team Bar (compacts smoothly when virtual keyboard opens) */}
      <header
        style={{ backgroundColor: palette.primary, color: palette.textOnPrimary }}
        className={`px-3.5 flex items-center justify-between shadow-md shrink-0 transition-all ${
          viewport.keyboardOpen ? 'py-1.5' : 'py-3'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`rounded-xl bg-white text-plum-950 font-display font-bold flex items-center justify-center shrink-0 transition-all ${
              viewport.keyboardOpen ? 'w-8 h-8 text-lg' : 'w-10 h-10 text-2xl'
            }`}
          >
            {round.letter}
          </div>
          <div className="min-w-0">
            <div className="font-display text-sm sm:text-base font-bold truncate flex items-center gap-1.5">
              {team.name}
              {isHost && <SheriffBadge className="w-4 h-4 shrink-0" />}
            </div>
            <div className="text-[11px] opacity-90 font-bold">
              Rodada {round.roundNumber} • {myWords.length}{' '}
              {myWords.length === 1 ? 'palavra' : 'palavras'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Host-only Pause button (explicitly NO end-round-early button) */}
          {isHost && snapshot.phase === 'PLAYING' && (
            <button
              type="button"
              data-testid="btn-host-pause"
              onClick={onPause}
              className="cursor-pointer rounded-xl bg-black/25 hover:bg-black/35 px-2.5 py-2 text-xs font-bold text-white flex items-center gap-1 shrink-0"
            >
              <Pause className="w-4 h-4" />
              Pausar
            </button>
          )}
          <FullscreenButton variant="light" />
        </div>
      </header>

      {/* Grace Time Alert Banner */}
      {isGrace && (
        <div
          data-testid="mobile-grace-banner"
          className={`px-4 py-2.5 text-center text-sm font-bold flex items-center justify-center gap-2 ${
            graceLocked
              ? 'bg-red-600 text-white'
              : 'bg-amber-400 text-plum-950 animate-pulse'
          }`}
        >
          <Clock className="w-4 h-4" />
          {graceLocked
            ? 'Tempo esgotado! Envio bloqueado.'
            : '5s extras! Termine e envie apenas esta palavra!'}
        </div>
      )}

      {/* Team Submitted Words List */}
      <main className="flex-1 overflow-y-auto p-4 space-y-2">
        {myWords.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center opacity-60 py-12">
            <p className="font-display text-lg font-bold">
              Olhe na TV e digite palavras com a letra "{round.letter}"!
            </p>
            <p className="text-xs mt-1 font-semibold">
              Digite a palavra completa (incluindo a letra {round.letter}).
            </p>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {[...myWords].reverse().map((w) => (
              <span
                key={w.id}
                style={{
                  backgroundColor: palette.lightSurface,
                  borderColor: palette.lightBorder,
                  color: palette.textOnLight,
                }}
                className="rounded-xl border px-3 py-1.5 font-display text-base font-bold shadow-xs"
              >
                {w.displayText}
              </span>
            ))}
          </div>
        )}
      </main>

      {/* Bottom Sticky Input Form */}
      <footer
        style={{
          backgroundColor: '#ffffff',
          borderColor: palette.lightBorder,
        }}
        className="border-t-2 p-3 space-y-2 sticky bottom-0"
      >
        {feedback && (
          <div
            role="status"
            data-testid="word-feedback"
            className={`rounded-xl px-3 py-1.5 text-xs font-bold flex items-center gap-1.5 ${
              feedback.type === 'error'
                ? 'bg-red-100 text-red-800 border border-red-300'
                : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
            }`}
          >
            {feedback.type === 'error' && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
            {feedback.msg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <div className="relative flex-1">
            <input
              ref={inputRef}
              type="text"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              disabled={inputDisabled}
              value={text}
              onChange={(e) => handleInputChange(e.target.value)}
              maxLength={MAX_WORD_LENGTH}
              placeholder={
                inputDisabled
                  ? 'Envio bloqueado'
                  : `Palavra com "${round.letter}"...`
              }
              data-testid="input-round-word"
              style={{ borderColor: palette.primary }}
              className="w-full rounded-2xl border-2 bg-white px-4 py-3 pr-12 text-base font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400">
              {text.length}/{MAX_WORD_LENGTH}
            </span>
          </div>

          <button
            type="submit"
            disabled={inputDisabled || text.trim().length === 0}
            data-testid="btn-submit-word"
            style={{ backgroundColor: palette.primary, color: palette.textOnPrimary }}
            className="cursor-pointer rounded-2xl px-4 py-3.5 font-display font-bold shadow-md disabled:opacity-40 flex items-center justify-center"
            aria-label="Enviar palavra"
          >
            <Send className="w-5 h-5" />
          </button>
        </form>
      </footer>
    </div>
  );
};
