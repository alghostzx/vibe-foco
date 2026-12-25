import React, { useState } from 'react';
import { Check, X, Pencil, Sparkles, Play } from 'lucide-react';
import {
  getTeamColor,
  MAX_WORD_LENGTH,
  validateWordSubmission,
  type ClientRoomSnapshot,
  type SubmittedWord,
  type TeamId,
} from '@vibe-foco/shared';
import { SheriffBadge } from '../common/BrandLogo.js';

interface MobileReviewHostProps {
  snapshot: ClientRoomSnapshot;
  onReviewDecision: (
    mode: 'review' | 'finalTouch',
    wordId: string,
    action: 'approve' | 'block' | 'correct',
    correctedText?: string,
  ) => Promise<{ error?: string; removedAsDuplicate?: boolean }>;
  onStartScoring: () => void;
}

export const MobileReviewHost: React.FC<MobileReviewHostProps> = ({
  snapshot,
  onReviewDecision,
  onStartScoring,
}) => {
  const round = snapshot.currentRound;
  const [editingWord, setEditingWord] = useState<SubmittedWord | null>(null);
  const [correctionInput, setCorrectionInput] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!round) return null;

  const isFinalTouches = snapshot.phase === 'FINAL_TOUCHES';
  const cursor = round.reviewCursor;
  const activeTeamId = cursor ? cursor.teamOrder[cursor.teamIndex] : null;
  const activeList = activeTeamId === 'A' ? round.wordsA : activeTeamId === 'B' ? round.wordsB : [];
  const currentWord = cursor ? activeList[cursor.wordIndex] ?? null : null;

  const runDecision = async (
    mode: 'review' | 'finalTouch',
    wordId: string,
    action: 'approve' | 'block' | 'correct',
    correctedText?: string,
  ) => {
    setNotice(null);
    if (action === 'correct') {
      const check = validateWordSubmission(correctedText ?? '', round.letter);
      if (!check.ok) {
        setNotice(check.message);
        return;
      }
    }
    setBusy(true);
    const res = await onReviewDecision(mode, wordId, action, correctedText);
    setBusy(false);
    if (res.error) {
      setNotice(res.error);
      return;
    }
    setEditingWord(null);
    setCorrectionInput('');
    if (res.removedAsDuplicate) {
      setNotice('Palavra duplicada na mesma equipe após correção — removida automaticamente!');
    }
  };

  return (
    <div
      data-testid="mobile-review-host"
      className="min-h-screen stage-spotlight px-4 py-5 flex flex-col gap-4"
    >
      <header className="party-card rounded-2xl p-3.5 flex items-center justify-between border-brand-gold/50">
        <div className="flex items-center gap-2.5">
          <SheriffBadge className="w-6 h-6" />
          <div>
            <div className="font-display text-lg font-bold text-brand-gold leading-tight">
              {isFinalTouches ? 'Ajustes Finais' : 'Apuração — Anfitrião'}
            </div>
            <div className="text-xs text-cream/70">
              Rodada {round.roundNumber} • Letra {round.letter}
            </div>
          </div>
        </div>
      </header>

      {notice && (
        <div
          role="alert"
          data-testid="review-notice"
          className="rounded-2xl bg-amber-500/20 border border-amber-400/60 px-4 py-3 text-sm font-bold text-amber-100"
        >
          {notice}
        </div>
      )}

      {/* WORD-BY-WORD REVIEW */}
      {!isFinalTouches && currentWord && activeTeamId && (
        <div className="flex-1 flex flex-col justify-center gap-5">
          <div
            className="rounded-3xl p-6 text-center border-2 space-y-2"
            style={{
              backgroundColor: `${getTeamColor(snapshot.teams[activeTeamId].colorId).primary}22`,
              borderColor: getTeamColor(snapshot.teams[activeTeamId].colorId).primary,
            }}
          >
            <div className="text-xs uppercase tracking-widest font-bold text-cream/75">
              {snapshot.teams[activeTeamId].name} • Palavra {(cursor?.wordIndex ?? 0) + 1} de{' '}
              {activeList.length}
            </div>
            <div
              data-testid="host-review-word"
              className="font-display text-4xl font-bold text-cream break-words"
            >
              {currentWord.displayText}
            </div>
          </div>

          {editingWord?.id === currentWord.id ? (
            <div className="party-card rounded-2xl p-4 space-y-3">
              <label className="text-xs font-bold text-cream/80 block">
                Corrigir palavra (deve começar com "{round.letter}"):
              </label>
              <input
                type="text"
                value={correctionInput}
                maxLength={MAX_WORD_LENGTH}
                onChange={(e) => setCorrectionInput(e.target.value)}
                data-testid="input-correction"
                className="w-full rounded-xl bg-plum-950/85 border-2 border-brand-teal px-4 py-3 font-bold text-cream"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEditingWord(null)}
                  className="cursor-pointer rounded-xl bg-white/10 py-3 font-bold text-sm text-cream"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  data-testid="btn-confirm-correction"
                  onClick={() =>
                    void runDecision('review', currentWord.id, 'correct', correctionInput)
                  }
                  className="cursor-pointer rounded-xl bg-brand-teal py-3 font-display font-bold text-white"
                >
                  Salvar e Aprovar
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              <button
                type="button"
                disabled={busy}
                data-testid="btn-review-approve"
                onClick={() => void runDecision('review', currentWord.id, 'approve')}
                className="cursor-pointer rounded-2xl bg-emerald-500 hover:bg-emerald-400 py-4 font-display text-2xl font-bold text-plum-950 tile-shadow flex items-center justify-center gap-2"
              >
                <Check className="w-7 h-7 stroke-[3]" />
                Aprovar
              </button>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={busy}
                  data-testid="btn-review-block"
                  onClick={() => void runDecision('review', currentWord.id, 'block')}
                  className="cursor-pointer rounded-2xl bg-red-500 hover:bg-red-400 py-4 font-display text-xl font-bold text-white tile-shadow flex items-center justify-center gap-1.5"
                >
                  <X className="w-6 h-6 stroke-[3]" />
                  Bloquear
                </button>

                <button
                  type="button"
                  disabled={busy}
                  data-testid="btn-review-correct"
                  onClick={() => {
                    setEditingWord(currentWord);
                    setCorrectionInput(currentWord.displayText);
                  }}
                  className="cursor-pointer rounded-2xl bg-brand-teal hover:bg-cyan-500 py-4 font-display text-xl font-bold text-white tile-shadow flex items-center justify-center gap-1.5"
                >
                  <Pencil className="w-5 h-5" />
                  Corrigir
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* FINAL TOUCHES */}
      {isFinalTouches && (
        <div className="flex-1 flex flex-col gap-4">
          <p className="text-xs text-cream/80 font-semibold">
            Toque em qualquer palavra abaixo para alterar o status ou corrigir antes de iniciar a contagem animada na TV.
          </p>

          <div className="flex-1 space-y-4 overflow-y-auto pb-20">
            {(['A', 'B'] as TeamId[]).map((tid) => {
              const team = snapshot.teams[tid];
              const words = tid === 'A' ? round.wordsA : round.wordsB;
              return (
                <div key={tid} className="party-card rounded-2xl p-3.5 space-y-2">
                  <div className="font-display text-base font-bold text-cream">{team.name}</div>
                  {words.length === 0 ? (
                    <div className="text-xs text-cream/50">Nenhuma palavra.</div>
                  ) : (
                    words.map((w) => (
                      <div
                        key={w.id}
                        className="rounded-xl bg-plum-950/70 border border-white/10 p-2.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`font-bold text-sm ${
                              w.status === 'BLOCKED' ? 'line-through text-red-300' : 'text-cream'
                            }`}
                          >
                            {w.displayText}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void runDecision('finalTouch', w.id, 'approve')}
                              className={`cursor-pointer rounded-lg px-2 py-1 text-xs font-bold ${
                                w.status === 'APPROVED'
                                  ? 'bg-emerald-500 text-plum-950'
                                  : 'bg-white/10 text-cream'
                              }`}
                            >
                              ✓
                            </button>
                            <button
                              type="button"
                              onClick={() => void runDecision('finalTouch', w.id, 'block')}
                              className={`cursor-pointer rounded-lg px-2 py-1 text-xs font-bold ${
                                w.status === 'BLOCKED'
                                  ? 'bg-red-500 text-white'
                                  : 'bg-white/10 text-cream'
                              }`}
                            >
                              ✕
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingWord(w);
                                setCorrectionInput(w.displayText);
                              }}
                              className={`cursor-pointer rounded-lg px-2 py-1 text-xs font-bold ${
                                w.status === 'CORRECTED'
                                  ? 'bg-brand-teal text-white'
                                  : 'bg-white/10 text-cream'
                              }`}
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {editingWord?.id === w.id && (
                          <div className="flex gap-2 pt-1">
                            <input
                              type="text"
                              value={correctionInput}
                              maxLength={MAX_WORD_LENGTH}
                              onChange={(e) => setCorrectionInput(e.target.value)}
                              className="flex-1 rounded-lg bg-plum-900 border border-brand-teal px-2.5 py-1.5 text-xs font-bold text-cream"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                void runDecision('finalTouch', w.id, 'correct', correctionInput)
                              }
                              className="cursor-pointer rounded-lg bg-brand-teal px-3 py-1.5 text-xs font-bold text-white"
                            >
                              OK
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              );
            })}
          </div>

          <div className="fixed bottom-0 left-0 right-0 p-4 bg-plum-950/95 border-t border-white/15">
            <button
              type="button"
              data-testid="btn-start-scoring"
              onClick={onStartScoring}
              className="w-full max-w-md mx-auto cursor-pointer rounded-2xl bg-brand-gold hover:bg-yellow-300 py-4 font-display text-xl font-bold text-plum-950 tile-shadow flex items-center justify-center gap-2"
            >
              <Play className="w-6 h-6 fill-current" />
              Iniciar Contagem Animada!
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
