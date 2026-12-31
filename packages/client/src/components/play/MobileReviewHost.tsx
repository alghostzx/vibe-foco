import React, { useEffect, useRef, useState } from 'react';
import { Check, X, Pencil, Sparkles, Play, Link2, ListChecks, Clock, Scale } from 'lucide-react';
import {
  getActiveTeamIds,
  getTeamColor,
  MAX_WORD_LENGTH,
  validateWordSubmission,
  type ClientRoomSnapshot,
  type SubmittedWord,
  type TeamId,
  type TriageDecisionAction,
} from '@vibe-foco/shared';
import { useViewportMetrics } from '../../hooks/useViewport.js';
import { AutoFitWord } from '../common/AutoFitWord.js';
import { SheriffBadge } from '../common/BrandLogo.js';
import { FullscreenButton } from '../common/FullscreenButton.js';

interface MobileReviewHostProps {
  snapshot: ClientRoomSnapshot;
  onResolveTriage?: (
    pairId: string,
    action: TriageDecisionAction,
  ) => Promise<{ error?: string }>;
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
  onResolveTriage,
  onReviewDecision,
  onStartScoring,
}) => {
  const round = snapshot.currentRound;
  const viewport = useViewportMetrics();
  const [editingWord, setEditingWord] = useState<SubmittedWord | null>(null);
  const [correctionInput, setCorrectionInput] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [listFilter, setListFilter] = useState<'ALL' | TeamId>('ALL');

  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const activeTeamIds = getActiveTeamIds(snapshot);
  const getTeamWords = (tid: TeamId): SubmittedWord[] => {
    if (!round) return [];
    return round.wordsByTeam?.[tid] ?? (tid === 'A' ? round.wordsA : tid === 'B' ? round.wordsB : []);
  };
  const isTriage = snapshot.phase === 'TRIAGE';
  const isFinalTouches = snapshot.phase === 'FINAL_TOUCHES';
  const isVotingMode = Boolean(snapshot.settings.votingModeEnabled);
  const triagePair = isTriage ? round?.triagePair ?? null : null;
  const cursor = round?.reviewCursor ?? null;
  const activeTeamId = cursor ? cursor.teamOrder[cursor.teamIndex] ?? null : null;
  const activeList = activeTeamId ? getTeamWords(activeTeamId) : [];
  const currentWord = cursor ? activeList[cursor.wordIndex] ?? null : null;

  const allWords = round ? activeTeamIds.flatMap((tid) => getTeamWords(tid)) : [];
  const triageWordA = triagePair
    ? allWords.find((w) => w.id === triagePair.wordAId) ?? null
    : null;
  const triageWordB = triagePair
    ? allWords.find((w) => w.id === triagePair.wordBId) ?? null
    : null;
  // In Voting Mode CROSS_TEAM triage, deterministically swap left/right visual order so left != always Team A
  const swapCrossTeamOrder =
    Boolean(isVotingMode && triagePair?.kind === 'CROSS_TEAM') &&
    ((triagePair?.id.charCodeAt(triagePair.id.length - 1) ?? 0) % 2 === 1);
  const displayTriageFirst = swapCrossTeamOrder ? triageWordB : triageWordA;
  const displayTriageSecond = swapCrossTeamOrder ? triageWordA : triageWordB;

  const scrollTargetId = triageWordA?.id ?? currentWord?.id ?? null;

  // Keep the host's complete reference list auto-scrolled to the active review/triage word
  useEffect(() => {
    if (!scrollTargetId) return;
    const el = itemRefs.current.get(scrollTargetId);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [scrollTargetId]);

  if (!round) return null;

  const runTriageDecision = async (pairId: string, action: TriageDecisionAction) => {
    if (!onResolveTriage) return;
    setNotice(null);
    setBusy(true);
    const res = await onResolveTriage(pairId, action);
    setBusy(false);
    if (res.error) setNotice(res.error);
  };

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

  const renderStatusPill = (w: SubmittedWord) => {
    if (w.status === 'APPROVED' && w.autoConfirmedMatch) {
      return (
        <span
          role="img"
          aria-label="Auto-confirmada"
          title="Auto-confirmada"
          className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-teal-500/25 border border-teal-300 text-teal-100 shrink-0"
        >
          <Link2 className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
        </span>
      );
    }
    if (w.status === 'APPROVED') {
      return (
        <span
          role="img"
          aria-label="Aprovada"
          title="Aprovada"
          className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500/25 border border-emerald-400 text-emerald-200 shrink-0"
        >
          <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
        </span>
      );
    }
    if (w.status === 'BLOCKED') {
      return (
        <span
          role="img"
          aria-label="Bloqueada"
          title="Bloqueada"
          className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-red-500/25 border border-red-400 text-red-200 shrink-0"
        >
          <X className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
        </span>
      );
    }
    if (w.status === 'CORRECTED') {
      return (
        <span
          role="img"
          aria-label="Corrigida e Aprovada"
          title="Corrigida e Aprovada"
          className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-cyan-500/25 border border-cyan-300 text-cyan-100 shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
        </span>
      );
    }
    return (
      <span
        role="img"
        aria-label="Pendente"
        title="Pendente"
        className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-white/10 border border-white/15 text-cream/55 shrink-0"
      >
        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
      </span>
    );
  };

  const visibleTeams: TeamId[] =
    listFilter === 'ALL' || !activeTeamIds.includes(listFilter) ? activeTeamIds : [listFilter];

  return (
    <div
      data-testid="mobile-review-host"
      className="mobile-fixed-viewport stage-spotlight px-3.5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] flex flex-col gap-3 overflow-hidden"
    >
      {/* Header */}
      <header className="party-card rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 border-brand-gold/50 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <SheriffBadge className="w-6 h-6 shrink-0" />
          <div className="min-w-0">
            <div className="font-display text-base font-bold text-brand-gold leading-tight truncate">
              {isTriage
                ? triagePair?.kind === 'SAME_TEAM'
                  ? 'Triagem — Mesma Equipe'
                  : 'Triagem — São a Mesma Coisa?'
                : isFinalTouches
                  ? 'Ajustes Finais'
                  : 'Apuração — Anfitrião'}
            </div>
            <div className="text-[11px] text-cream/70 font-bold">
              Rodada {round.roundNumber} • Letra {round.letter}
            </div>
          </div>
        </div>
        <FullscreenButton variant="mobile" />
      </header>

      {notice && (
        <div
          role="alert"
          data-testid="review-notice"
          className="rounded-2xl bg-amber-500/20 border border-amber-400/60 px-3.5 py-2 text-xs font-bold text-amber-100 shrink-0"
        >
          {notice}
        </div>
      )}

      {/* STAGE 1 TRIAGE ACTION PAD (Same-Team duplicates & Cross-Team equivalents) */}
      {isTriage && triagePair && triageWordA && triageWordB && displayTriageFirst && displayTriageSecond && (
        <section data-testid="host-triage-pad" className="space-y-2.5 shrink-0">
          <div className="party-card rounded-2xl p-3.5 border-2 border-brand-gold/80 space-y-2.5 text-center">
            <div className="flex items-center justify-center gap-2 flex-wrap text-[11px] font-bold">
              <span className="inline-flex items-center gap-1 text-brand-gold uppercase tracking-wider">
                <Scale className="w-3.5 h-3.5" />
                {triagePair.kind === 'SAME_TEAM'
                  ? isVotingMode
                    ? 'Mesma equipe (Anônimo)'
                    : `Mesma equipe • ${snapshot.teams[triagePair.teamA]?.name ?? triagePair.teamA}`
                  : 'Equipes diferentes'}
              </span>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-cyan-200">
                {triagePair.reasonLabel}
              </span>
              {round.triageRemainingCount > 1 && (
                <span className="text-cream/60">({round.triageRemainingCount} restantes)</span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div
                className="rounded-xl p-2.5 border-2 min-w-0"
                style={{
                  backgroundColor: isVotingMode
                    ? 'rgba(76, 29, 149, 0.45)'
                    : `${getTeamColor((snapshot.teams[triagePair.teamA] ?? snapshot.teams.A).colorId).primary}24`,
                  borderColor: isVotingMode
                    ? 'rgba(250, 204, 21, 0.45)'
                    : getTeamColor((snapshot.teams[triagePair.teamA] ?? snapshot.teams.A).colorId).primary,
                }}
              >
                <div className="text-[10px] font-bold text-cream/70 truncate">
                  {isVotingMode ? 'Palavra 1' : (snapshot.teams[triagePair.teamA]?.name ?? triagePair.teamA)}
                </div>
                <AutoFitWord
                  text={displayTriageFirst.displayText}
                  className="font-display text-lg font-bold text-cream mt-0.5"
                />
              </div>
              <div
                className="rounded-xl p-2.5 border-2 min-w-0"
                style={{
                  backgroundColor: isVotingMode
                    ? 'rgba(76, 29, 149, 0.45)'
                    : `${getTeamColor((snapshot.teams[triagePair.teamB] ?? snapshot.teams.B).colorId).primary}24`,
                  borderColor: isVotingMode
                    ? 'rgba(250, 204, 21, 0.45)'
                    : getTeamColor((snapshot.teams[triagePair.teamB] ?? snapshot.teams.B).colorId).primary,
                }}
              >
                <div className="text-[10px] font-bold text-cream/70 truncate">
                  {isVotingMode ? 'Palavra 2' : (snapshot.teams[triagePair.teamB]?.name ?? triagePair.teamB)}
                </div>
                <AutoFitWord
                  text={displayTriageSecond.displayText}
                  className="font-display text-lg font-bold text-cream mt-0.5"
                />
              </div>
            </div>
          </div>

          {triagePair.kind === 'SAME_TEAM' ? (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  data-testid="btn-triage-keep-first"
                  onClick={() => void runTriageDecision(triagePair.id, 'keep_first')}
                  className="cursor-pointer rounded-2xl bg-brand-teal hover:bg-cyan-500 py-2.5 px-2 font-display text-sm font-bold text-white tile-shadow truncate"
                >
                  Manter “{triageWordA.displayText}”
                </button>
                <button
                  type="button"
                  disabled={busy}
                  data-testid="btn-triage-keep-second"
                  onClick={() => void runTriageDecision(triagePair.id, 'keep_second')}
                  className="cursor-pointer rounded-2xl bg-brand-tangerine hover:bg-orange-400 py-2.5 px-2 font-display text-sm font-bold text-white tile-shadow truncate"
                >
                  Manter “{triageWordB.displayText}”
                </button>
              </div>
              <button
                type="button"
                disabled={busy}
                data-testid="btn-triage-keep-both"
                onClick={() => void runTriageDecision(triagePair.id, 'keep_both')}
                className="w-full cursor-pointer rounded-2xl bg-white/15 hover:bg-white/25 py-2.5 font-display text-sm font-bold text-cream"
              >
                São diferentes (manter ambas)
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                data-testid="btn-triage-same"
                onClick={() => void runTriageDecision(triagePair.id, 'same')}
                className="cursor-pointer rounded-2xl bg-emerald-500 hover:bg-emerald-400 py-3 px-2 font-display text-base font-bold text-plum-950 tile-shadow flex items-center justify-center gap-1.5"
              >
                <Link2 className="w-4 h-4 stroke-[3]" />
                Sim, iguais!
              </button>
              <button
                type="button"
                disabled={busy}
                data-testid="btn-triage-different"
                onClick={() => void runTriageDecision(triagePair.id, 'different')}
                className="cursor-pointer rounded-2xl bg-white/15 hover:bg-white/25 py-3 px-2 font-display text-base font-bold text-cream tile-shadow flex items-center justify-center gap-1.5"
              >
                <X className="w-4 h-4 stroke-[3]" />
                Diferentes
              </button>
            </div>
          )}
        </section>
      )}

      {/* ACTIVE WORD ACTION PAD (during word-by-word REVIEW) */}
      {!isTriage && !isFinalTouches && currentWord && activeTeamId && (
        <section className="space-y-2.5 shrink-0">
          <div
            className="rounded-2xl p-3.5 text-center border-2 space-y-1"
            style={{
              backgroundColor: `${getTeamColor((snapshot.teams[activeTeamId] ?? snapshot.teams.A).colorId).primary}22`,
              borderColor: getTeamColor((snapshot.teams[activeTeamId] ?? snapshot.teams.A).colorId).primary,
            }}
          >
            <div className="text-[11px] uppercase tracking-widest font-bold text-cream/75">
              {snapshot.teams[activeTeamId]?.name ?? activeTeamId} • Palavra {(cursor?.wordIndex ?? 0) + 1} de{' '}
              {activeList.length}
            </div>
            <div data-testid="host-review-word" className="px-1">
              <AutoFitWord
                text={currentWord.displayText}
                className="font-display text-3xl font-bold text-cream"
              />
            </div>
          </div>

          {editingWord?.id === currentWord.id ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runDecision('review', currentWord.id, 'correct', correctionInput);
              }}
              className="party-card rounded-2xl p-3 space-y-2.5"
            >
              <label className="text-xs font-bold text-cream/80 block">
                Corrigir palavra (deve começar com "{round.letter}"):
              </label>
              <input
                type="text"
                value={correctionInput}
                maxLength={MAX_WORD_LENGTH}
                onChange={(e) => setCorrectionInput(e.target.value)}
                data-testid="input-correction"
                autoFocus
                className="w-full rounded-xl bg-plum-950/85 border-2 border-brand-teal px-3.5 py-2.5 font-bold text-cream"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEditingWord(null)}
                  className="cursor-pointer rounded-xl bg-white/10 py-2.5 font-bold text-sm text-cream"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  data-testid="btn-confirm-correction"
                  className="cursor-pointer rounded-xl bg-brand-teal py-2.5 font-display font-bold text-white"
                >
                  Salvar e Aprovar
                </button>
              </div>
            </form>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={busy}
                data-testid="btn-review-approve"
                onClick={() => void runDecision('review', currentWord.id, 'approve')}
                className="cursor-pointer rounded-2xl bg-emerald-500 hover:bg-emerald-400 py-3 font-display text-base font-bold text-plum-950 tile-shadow flex items-center justify-center gap-1"
              >
                <Check className="w-5 h-5 stroke-[3]" />
                Aprovar
              </button>

              <button
                type="button"
                disabled={busy}
                data-testid="btn-review-block"
                onClick={() => void runDecision('review', currentWord.id, 'block')}
                className="cursor-pointer rounded-2xl bg-red-500 hover:bg-red-400 py-3 font-display text-base font-bold text-white tile-shadow flex items-center justify-center gap-1"
              >
                <X className="w-5 h-5 stroke-[3]" />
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
                className="cursor-pointer rounded-2xl bg-brand-teal hover:bg-cyan-500 py-3 font-display text-base font-bold text-white tile-shadow flex items-center justify-center gap-1"
              >
                <Pencil className="w-4 h-4" />
                Corrigir
              </button>
            </div>
          )}
        </section>
      )}

      {/* COMPLETE WORD LIST REFERENCE (keep mounted in FINAL_TOUCHES even when mobile keyboard is open!) */}
      {(!viewport.keyboardOpen || isFinalTouches) && !(isTriage && isVotingMode) && (
        <section
          data-testid="host-full-word-list"
          className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 shrink-0 flex-wrap">
            <div className="text-xs font-bold text-cream/85 flex items-center gap-1.5">
              <ListChecks className="w-4 h-4 text-brand-gold" />
              Lista Completa ({allWords.length})
            </div>
            <div className="flex gap-1 bg-plum-950/70 rounded-xl p-0.5 border border-white/10 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setListFilter('ALL')}
                className={`cursor-pointer rounded-lg px-2 py-1 ${
                  listFilter === 'ALL' ? 'bg-brand-gold text-plum-950' : 'text-cream/70'
                }`}
              >
                Todas
              </button>
              {activeTeamIds.map((tid) => (
                <button
                  key={tid}
                  type="button"
                  onClick={() => setListFilter(tid)}
                  className={`cursor-pointer rounded-lg px-2 py-1 ${
                    listFilter === tid ? 'bg-brand-gold text-plum-950' : 'text-cream/70'
                  }`}
                >
                  {tid} ({getTeamWords(tid).length})
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto space-y-3 pr-0.5 pb-2">
            {visibleTeams.map((tid) => {
              const team = snapshot.teams[tid];
              if (!team) return null;
              const palette = getTeamColor(team.colorId);
              const words = getTeamWords(tid);

              return (
                <div
                  key={tid}
                  className="party-card rounded-2xl p-3 space-y-1.5"
                  style={{ borderColor: `${palette.primary}66` }}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display text-sm font-bold text-cream">{team.name}</span>
                    <span className="text-[11px] font-bold text-cream/65">
                      {words.length} {words.length === 1 ? 'palavra' : 'palavras'}
                    </span>
                  </div>

                  {words.length === 0 ? (
                    <div className="text-xs text-cream/50 py-1">Nenhuma palavra.</div>
                  ) : (
                    words.map((w) => {
                      const isActive =
                        currentWord?.id === w.id ||
                        triageWordA?.id === w.id ||
                        triageWordB?.id === w.id;
                      return (
                        <div
                          key={w.id}
                          ref={(node) => {
                            if (node) itemRefs.current.set(w.id, node);
                            else itemRefs.current.delete(w.id);
                          }}
                          className={`rounded-xl border px-2.5 py-2 space-y-1.5 transition ${
                            isActive
                              ? 'bg-brand-gold/25 border-brand-gold'
                              : w.autoConfirmedMatch && w.status === 'APPROVED'
                                ? 'bg-teal-950/45 border-teal-400/35'
                                : 'bg-plum-950/70 border-white/10'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <AutoFitWord
                              text={w.displayText}
                              className={`font-bold text-sm ${
                                w.status === 'BLOCKED' ? 'line-through text-red-300' : 'text-cream'
                              }`}
                            />

                            {isFinalTouches ? (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={busy}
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
                                  disabled={busy}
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
                                  disabled={busy}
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
                            ) : (
                              renderStatusPill(w)
                            )}
                          </div>

                          {isFinalTouches && editingWord?.id === w.id && (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                void runDecision('finalTouch', w.id, 'correct', correctionInput);
                              }}
                              className="flex gap-1.5 pt-1"
                            >
                              <input
                                type="text"
                                data-testid={`input-final-touch-${w.id}`}
                                value={correctionInput}
                                maxLength={MAX_WORD_LENGTH}
                                onChange={(e) => setCorrectionInput(e.target.value)}
                                className="flex-1 min-w-0 rounded-lg bg-plum-900 border border-brand-teal px-2.5 py-1.5 text-xs font-bold text-cream"
                              />
                              <button
                                type="button"
                                onClick={() => setEditingWord(null)}
                                className="cursor-pointer rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-bold text-cream"
                              >
                                Cancelar
                              </button>
                              <button
                                type="submit"
                                disabled={busy}
                                className="cursor-pointer rounded-lg bg-brand-teal px-3 py-1.5 text-xs font-bold text-white"
                              >
                                OK
                              </button>
                            </form>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* FINAL TOUCHES CTA */}
      {isFinalTouches && (
        <footer className="shrink-0 pt-1">
          <button
            type="button"
            data-testid="btn-start-scoring"
            onClick={onStartScoring}
            className="w-full cursor-pointer rounded-2xl bg-brand-gold hover:bg-yellow-300 py-3.5 font-display text-lg font-bold text-plum-950 tile-shadow flex items-center justify-center gap-2"
          >
            <Play className="w-5 h-5 fill-current" />
            Iniciar Contagem Animada!
          </button>
        </footer>
      )}
    </div>
  );
};
