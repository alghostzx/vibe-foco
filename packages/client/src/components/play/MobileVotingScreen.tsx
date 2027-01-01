import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  X,
  HelpCircle,
  MapPin,
  Pencil,
  FastForward,
  Clock,
  Sparkles,
  Lock,
  Pause,
} from 'lucide-react';
import {
  buildImageVariantUrl,
  EMOTE_COOLDOWN_MS,
  MAX_WORD_LENGTH,
  REVIEW_EMOTES,
  validateWordSubmission,
  type ClientRoomSnapshot,
  type VoteChoice,
} from '@vibe-foco/shared';
import { useServerClock } from '../../hooks/useServerClock.js';
import { AutoFitWord } from '../common/AutoFitWord.js';
import { SheriffBadge } from '../common/BrandLogo.js';
import { FullscreenButton } from '../common/FullscreenButton.js';

interface MobileVotingScreenProps {
  snapshot: ClientRoomSnapshot;
  isHost: boolean;
  onCastVote: (wordId: string, choice: VoteChoice) => Promise<string | null>;
  onPlacePin: (wordId: string, x: number, y: number) => Promise<string | null>;
  onSetEditing: (editing: boolean) => Promise<string | null>;
  onCorrectWord: (wordId: string, correctedText: string) => Promise<{ error?: string; removedAsDuplicate?: boolean }>;
  onForceClose: (wordId: string) => Promise<string | null>;
  onSendEmote: (emoteId: string) => Promise<string | null>;
  onPause?: () => void;
}

export const MobileVotingScreen: React.FC<MobileVotingScreenProps> = ({
  snapshot,
  isHost,
  onCastVote,
  onPlacePin,
  onSetEditing,
  onCorrectWord,
  onForceClose,
  onSendEmote,
  onPause,
}) => {
  const round = snapshot.currentRound;
  const voting = round?.voting ?? null;

  const estimatedServerNow = useServerClock(snapshot.serverNow, 200);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [localEditing, setLocalEditing] = useState(false);
  const [correctionInput, setCorrectionInput] = useState('');
  const [myLocalPin, setMyLocalPin] = useState<{ x: number; y: number } | null>(null);
  const [imageAspect, setImageAspect] = useState(4 / 3);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [lastEmote, setLastEmote] = useState<string | null>(null);

  const imgRef = useRef<HTMLImageElement | null>(null);

  // Reset local editing / local pin when moving to a new word
  useEffect(() => {
    setLocalEditing(false);
    setCorrectionInput('');
    setMyLocalPin(null);
    setNotice(null);
  }, [voting?.currentWordId]);

  useEffect(() => {
    setImageAspect(4 / 3);
  }, [round?.imageUrl]);

  // Clear local pin marker once LOCATING ends, and close live edit when leaving VOTING
  useEffect(() => {
    if (voting?.subPhase !== 'LOCATING') {
      setMyLocalPin(null);
    }
    if (voting?.subPhase !== 'VOTING') {
      setLocalEditing(false);
      setCorrectionInput('');
    }
  }, [voting?.subPhase]);

  if (!round || !voting) return null;

  const effectiveElapsedMs =
    voting.subPhase === 'VOTING' && !voting.hostEditing && voting.votingResumedAt !== null
      ? voting.elapsedVotingMs + Math.max(0, estimatedServerNow - voting.votingResumedAt)
      : voting.elapsedVotingMs;

  const votingRemainingSec = Math.max(
    0,
    Math.ceil((voting.hardTimeoutMs - effectiveElapsedMs) / 1000),
  );
  const locateRemainingSec =
    voting.subPhase === 'LOCATING' && voting.subPhaseEndsAt
      ? Math.max(0, Math.ceil((voting.subPhaseEndsAt - estimatedServerNow) / 1000))
      : 0;

  const handleVote = async (choice: VoteChoice) => {
    if (busy || !voting.canVote || voting.subPhase !== 'VOTING') return;
    if (voting.myVote === choice) return;
    setNotice(null);
    setBusy(true);
    const err = await onCastVote(voting.currentWordId, choice);
    setBusy(false);
    if (err) setNotice(err);
  };

  const handleImageTap = async (e: React.MouseEvent<HTMLImageElement>) => {
    if (voting.subPhase !== 'LOCATING' || !imgRef.current) return;
    const rect = imgRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setMyLocalPin({ x, y });
    setNotice(null);
    const err = await onPlacePin(voting.currentWordId, x, y);
    if (err) setNotice(err);
  };

  const handleOpenEdit = async () => {
    setNotice(null);
    setCorrectionInput(voting.currentWordText);
    setLocalEditing(true);
    const err = await onSetEditing(true);
    if (err) {
      setLocalEditing(false);
      setCorrectionInput('');
      setNotice(err);
    }
  };

  const handleCancelEdit = async () => {
    setLocalEditing(false);
    setCorrectionInput('');
    await onSetEditing(false);
  };

  const handleSaveEdit = async () => {
    const check = validateWordSubmission(correctionInput, round.letter);
    if (!check.ok) {
      setNotice(check.message);
      return;
    }
    setBusy(true);
    setNotice(null);
    const res = await onCorrectWord(voting.currentWordId, correctionInput);
    setBusy(false);
    if (res.error) {
      setNotice(res.error);
      return;
    }
    setLocalEditing(false);
    setCorrectionInput('');
    if (res.removedAsDuplicate) {
      setNotice('Duplicata da mesma equipe detectada após correção — removida automaticamente!');
    }
  };

  const handleForceClose = async () => {
    if (busy) return;
    setBusy(true);
    const err = await onForceClose(voting.currentWordId);
    setBusy(false);
    if (err) setNotice(err);
  };

  const handleEmote = async (emoteId: string) => {
    if (Date.now() < cooldownUntil) return;
    setLastEmote(emoteId);
    const err = await onSendEmote(emoteId);
    setCooldownUntil(Date.now() + EMOTE_COOLDOWN_MS);
    if (err) {
      setNotice(err);
      window.setTimeout(() => {
        setNotice((cur) => (cur === err ? null : cur));
      }, 2500);
    }
    window.setTimeout(() => setLastEmote(null), 500);
  };

  const ecoImageUrl = round.imageUrl ? buildImageVariantUrl(round.imageUrl, 'eco') : null;

  return (
    <div
      data-testid="mobile-voting-screen"
      className="mobile-fixed-viewport stage-spotlight px-3.5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] flex flex-col gap-2.5 overflow-hidden"
    >
      {/* Header */}
      <header className="party-card rounded-2xl px-3.5 py-2 flex items-center justify-between gap-2 border-brand-gold/50 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {isHost && <SheriffBadge className="w-5 h-5 shrink-0" />}
          <div className="min-w-0">
            <div className="font-display text-sm font-bold text-brand-gold leading-tight truncate">
              Votação Coletiva • {voting.currentIndex + 1}/{voting.totalWords}
            </div>
            <div className="text-[11px] text-cream/70 font-bold">
              Rodada {round.roundNumber} • Letra {round.letter}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="rounded-xl bg-plum-950/80 border border-white/15 px-2.5 py-1 text-xs font-extrabold text-brand-gold inline-flex items-center gap-1 tabular-nums">
            <Clock className="w-3.5 h-3.5" />
            {voting.subPhase === 'LOCATING'
              ? `${locateRemainingSec}s`
              : voting.hostEditing
                ? 'Pausa'
                : `${votingRemainingSec}s`}
          </span>
          {isHost && onPause && (
            <button
              type="button"
              data-testid="btn-voting-host-pause"
              aria-label="Pausar votação"
              title="Pausar votação"
              onClick={onPause}
              className="cursor-pointer rounded-xl bg-brand-gold/20 hover:bg-brand-gold/35 border border-brand-gold/60 p-1.5 text-brand-gold flex items-center justify-center shrink-0"
            >
              <Pause className="w-4 h-4" />
            </button>
          )}
          <FullscreenButton variant="mobile" />
        </div>
      </header>

      {notice && (
        <div
          role="alert"
          data-testid="voting-notice"
          className="rounded-2xl bg-amber-500/20 border border-amber-400/60 px-3 py-1.5 text-xs font-bold text-amber-100 shrink-0"
        >
          {notice}
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2.5">
        {/* Word Spotlight Card (100% Team-Neutral) */}
        <div className="party-card rounded-2xl p-3.5 border-2 border-brand-gold/75 text-center space-y-1.5 shrink-0">
          <div className="flex items-center justify-center gap-2 text-[10px] font-extrabold uppercase tracking-widest text-brand-gold">
            <span>Palavra em julgamento</span>
            {voting.wasCorrected && (
              <span className="rounded-full bg-cyan-500/25 border border-cyan-300/60 px-2 py-0.5 text-[10px] text-cyan-100 normal-case tracking-normal inline-flex items-center gap-0.5">
                <Sparkles className="w-3 h-3" />
                Corrigida
              </span>
            )}
          </div>

          <div data-testid="voting-current-word" className="px-1">
            <AutoFitWord
              text={voting.currentWordText}
              className="font-display text-3xl font-bold text-cream"
            />
          </div>

          {/* Host-only live edit / force-close toolbar */}
          {isHost && voting.subPhase !== 'VERDICT' && !localEditing && (
            <div className="flex items-center justify-center gap-2 pt-1">
              {voting.subPhase === 'VOTING' && voting.hostEditing ? (
                <button
                  type="button"
                  data-testid="btn-voting-host-resume"
                  onClick={() => void handleCancelEdit()}
                  className="cursor-pointer rounded-xl bg-brand-gold/25 hover:bg-brand-gold/40 border border-brand-gold/70 px-3 py-1.5 text-xs font-bold text-brand-gold inline-flex items-center gap-1"
                >
                  Retomar votação
                </button>
              ) : (
                voting.subPhase === 'VOTING' && (
                  <button
                    type="button"
                    data-testid="btn-voting-host-edit"
                    onClick={() => void handleOpenEdit()}
                    className="cursor-pointer rounded-xl bg-brand-teal/25 hover:bg-brand-teal/40 border border-brand-teal/60 px-3 py-1.5 text-xs font-bold text-cyan-100 inline-flex items-center gap-1"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Corrigir texto
                  </button>
                )
              )}
              <button
                type="button"
                disabled={busy}
                data-testid="btn-voting-host-force-close"
                onClick={() => void handleForceClose()}
                className="cursor-pointer rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 px-3 py-1.5 text-xs font-bold text-cream/85 inline-flex items-center gap-1"
              >
                <FastForward className="w-3.5 h-3.5" />
                Encerrar agora
              </button>
            </div>
          )}

          {isHost && localEditing && voting.subPhase === 'VOTING' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSaveEdit();
              }}
              className="pt-2 space-y-2 text-left"
            >
              <input
                type="text"
                data-testid="input-voting-host-correction"
                value={correctionInput}
                onChange={(e) => setCorrectionInput(e.target.value)}
                maxLength={MAX_WORD_LENGTH}
                autoFocus
                className="w-full rounded-xl bg-plum-950/90 border-2 border-brand-gold px-3 py-2 font-display text-lg font-bold text-cream"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleCancelEdit()}
                  className="cursor-pointer rounded-xl bg-white/15 py-2 text-xs font-bold text-cream"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  data-testid="btn-voting-host-save-correction"
                  className="cursor-pointer rounded-xl bg-brand-teal py-2 font-display text-sm font-bold text-white"
                >
                  Salvar (mantém votos)
                </button>
              </div>
            </form>
          )}
        </div>

        {/* SUB-PHASE: LOCATING ("Onde você acha que está?") */}
        {voting.subPhase === 'LOCATING' && (
          <section
            data-testid="mobile-voting-locating"
            className="party-card rounded-2xl p-3 border-2 border-brand-gold space-y-2 flex-1 flex flex-col justify-center"
          >
            <div className="text-center space-y-0.5">
              <div className="font-display text-lg font-bold text-brand-gold flex items-center justify-center gap-1.5">
                <MapPin className="w-5 h-5 shrink-0" />
                Onde você acha que está?
              </div>
              <p className="text-xs font-bold text-cream/85">
                {voting.isAuthor
                  ? '🎯 Você mandou essa! Toque exatamente onde está (disfarce o rosto!).'
                  : '👀 Toque na imagem onde você acha que está!'}
              </p>
            </div>

            {ecoImageUrl && (
              <div
                style={{ containerType: 'size' }}
                className="w-full h-[36vh] min-h-[12rem] max-h-[24rem] flex items-center justify-center"
              >
                <div
                  style={{
                    width: `min(100cqw, calc(100cqh * ${imageAspect}))`,
                    height: `min(100cqh, calc(100cqw / ${imageAspect}))`,
                  }}
                  className="relative rounded-2xl overflow-hidden border-2 border-white/25 bg-plum-950"
                >
                  <img
                    ref={imgRef}
                    src={ecoImageUrl}
                    alt="Toque para apontar na imagem"
                    data-testid="voting-locate-image"
                    onLoad={(e) => {
                      const { naturalWidth, naturalHeight } = e.currentTarget;
                      if (naturalWidth > 0 && naturalHeight > 0) {
                        setImageAspect(naturalWidth / naturalHeight);
                      }
                    }}
                    onClick={(e) => void handleImageTap(e)}
                    className="w-full h-full block cursor-crosshair select-none"
                    draggable={false}
                  />
                  {myLocalPin && (
                    <div
                      data-testid="voting-local-pin"
                      style={{
                        left: `${(myLocalPin.x * 100).toFixed(2)}%`,
                        top: `${(myLocalPin.y * 100).toFixed(2)}%`,
                      }}
                      className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full border-4 flex items-center justify-center font-black text-sm shadow-lg ${
                        voting.isAuthor
                          ? 'bg-brand-gold/40 border-brand-gold text-brand-gold'
                          : 'bg-white/35 border-white text-white'
                      }`}
                    >
                      {voting.isAuthor ? '★' : '●'}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="text-center text-[11px] font-bold text-cream/75">
              {voting.hasPlacedPin || myLocalPin
                ? '✓ Ponto marcado! Toque novamente se quiser ajustar.'
                : `Toque na cena acima (${locateRemainingSec}s restantes).`}
            </div>
          </section>
        )}

        {/* SUB-PHASE: VERDICT */}
        {voting.subPhase === 'VERDICT' && voting.lastVerdict && (
          <section
            data-testid="mobile-voting-verdict"
            className={`rounded-3xl p-5 border-2 text-center space-y-2 flex-1 flex flex-col items-center justify-center ${
              voting.lastVerdict.status === 'APPROVED'
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                : 'bg-red-500/20 border-red-400 text-red-100'
            }`}
          >
            <div className="font-display text-3xl font-extrabold flex items-center gap-2">
              {voting.lastVerdict.status === 'APPROVED' ? (
                <>
                  <Check className="w-8 h-8 stroke-[3]" />
                  APROVADA!
                </>
              ) : (
                <>
                  <X className="w-8 h-8 stroke-[3]" />
                  REPROVADA!
                </>
              )}
            </div>
            <div className="text-base font-bold">
              ✔️ {voting.lastVerdict.approveCount} × {voting.lastVerdict.rejectCount} ❌
            </div>
            <p className="text-xs font-semibold opacity-80">Próxima palavra em instantes...</p>
          </section>
        )}

        {/* SUB-PHASE: VOTING */}
        {voting.subPhase === 'VOTING' && (
          <section className="flex-1 flex flex-col justify-center gap-2.5">
            {voting.isAuthor ? (
              <div
                data-testid="mobile-voting-author-locked"
                className="party-card rounded-3xl p-5 border-2 border-brand-gold/50 text-center space-y-2"
              >
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-brand-gold/20 text-brand-gold mx-auto">
                  <Lock className="w-6 h-6" />
                </div>
                <div className="font-display text-xl font-bold text-brand-gold">
                  🤫 Palavra sua — disfarce!
                </div>
                <p className="text-xs font-semibold text-cream/80">
                  Quem enviou esta palavra (original ou repetida na equipe) não pode votar nela.
                  Fique ligado caso peçam “Onde está?” — e mande emojis abaixo!
                </p>
                <div className="text-xs font-bold text-cream/65 pt-1">
                  🗳️ {voting.votedCount} / {voting.eligibleCount} votaram
                </div>
              </div>
            ) : (
              <>
                {/* 3 Big Voting Buttons: ✔️ Green, ❌ Red, ❔ Gray */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={busy || !voting.canVote}
                    data-testid="btn-vote-approve"
                    onClick={() => void handleVote('approve')}
                    className={`cursor-pointer rounded-3xl py-6 px-3 font-display text-xl font-extrabold flex flex-col items-center justify-center gap-1.5 border-3 transition tile-shadow ${
                      voting.myVote === 'approve'
                        ? 'bg-emerald-500 border-white text-plum-950 scale-[1.02] ring-4 ring-emerald-300/50'
                        : 'bg-emerald-600/85 hover:bg-emerald-500 border-emerald-300/60 text-white'
                    }`}
                  >
                    <Check className="w-9 h-9 stroke-[3.5]" />
                    <span>Aprovado</span>
                  </button>

                  <button
                    type="button"
                    disabled={busy || !voting.canVote}
                    data-testid="btn-vote-reject"
                    onClick={() => void handleVote('reject')}
                    className={`cursor-pointer rounded-3xl py-6 px-3 font-display text-xl font-extrabold flex flex-col items-center justify-center gap-1.5 border-3 transition tile-shadow ${
                      voting.myVote === 'reject'
                        ? 'bg-red-500 border-white text-white scale-[1.02] ring-4 ring-red-300/50'
                        : 'bg-red-600/85 hover:bg-red-500 border-red-300/60 text-white'
                    }`}
                  >
                    <X className="w-9 h-9 stroke-[3.5]" />
                    <span>Reprovado</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={busy || !voting.canVote || voting.whereIsUsed}
                  data-testid="btn-vote-where-is"
                  onClick={() => void handleVote('where_is')}
                  className={`w-full cursor-pointer rounded-2xl py-3.5 px-4 font-display text-lg font-extrabold flex items-center justify-center gap-2 border-2 transition ${
                    voting.whereIsUsed
                      ? 'bg-zinc-800/60 border-white/10 text-cream/40 cursor-not-allowed'
                      : voting.myVote === 'where_is'
                        ? 'bg-zinc-500 border-brand-gold text-white ring-2 ring-brand-gold/50'
                        : 'bg-zinc-600/85 hover:bg-zinc-500 border-zinc-300/40 text-cream'
                  }`}
                >
                  <HelpCircle className="w-6 h-6" />
                  <span>
                    {voting.whereIsUsed
                      ? 'Já localizado na TV'
                      : `Onde está? (${voting.whereIsCount}/${voting.whereIsThreshold})`}
                  </span>
                </button>

                <div className="text-center text-[11px] font-bold text-cream/70">
                  🗳️ {voting.votedCount}/{voting.eligibleCount} votaram • Você pode trocar seu voto
                  até encerrar
                </div>
              </>
            )}
          </section>
        )}
      </main>

      {/* Bottom Emote Bar (Pure Emojis) */}
      <footer className="party-card rounded-2xl p-2 shrink-0">
        <div className="grid grid-cols-4 gap-1.5">
          {REVIEW_EMOTES.map((em) => {
            const onCooldown = Date.now() < cooldownUntil;
            return (
              <button
                key={em.id}
                type="button"
                aria-label={em.label}
                disabled={onCooldown}
                data-testid={`voting-emote-${em.id}`}
                onClick={() => void handleEmote(em.id)}
                className={`cursor-pointer rounded-xl py-2 flex items-center justify-center transition border ${
                  lastEmote === em.id
                    ? 'bg-brand-gold/30 border-brand-gold scale-105'
                    : 'bg-plum-950/75 hover:bg-white/15 border-white/10'
                } ${onCooldown ? 'opacity-50' : ''}`}
              >
                <span className="text-2xl leading-none">{em.emoji}</span>
              </button>
            );
          })}
        </div>
      </footer>
    </div>
  );
};
