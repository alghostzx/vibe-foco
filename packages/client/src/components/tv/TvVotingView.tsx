import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, X, Sparkles, HelpCircle, MapPin, Clock, Pencil, Vote } from 'lucide-react';
import type { ClientRoomSnapshot, ClientVotingView } from '@vibe-foco/shared';
import { useServerClock } from '../../hooks/useServerClock.js';
import { useViewportMetrics } from '../../hooks/useViewport.js';
import { AutoFitWord } from '../common/AutoFitWord.js';
import { LENS_ZOOM, selectNonOverlappingPins } from './votingLens.js';

interface TvVotingViewProps {
  snapshot: ClientRoomSnapshot;
  voting: ClientVotingView;
  resolvedImageSrc?: string | null;
  performanceMode?: boolean;
}

export const TvVotingView: React.FC<TvVotingViewProps> = ({
  snapshot,
  voting,
  resolvedImageSrc,
  performanceMode = false,
}) => {
  const round = snapshot.currentRound;
  const viewport = useViewportMetrics();
  const estimatedServerNow = useServerClock(snapshot.serverNow, 200);
  const [imageAspect, setImageAspect] = useState(4 / 3);
  const imageFrameRef = useRef<HTMLDivElement | null>(null);
  const [imageSize, setImageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  useEffect(() => {
    setImageAspect(4 / 3);
  }, [round?.imageUrl]);

  useEffect(() => {
    const el = imageFrameRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setImageSize((prev) =>
          Math.abs(prev.width - rect.width) < 0.5 && Math.abs(prev.height - rect.height) < 0.5
            ? prev
            : { width: rect.width, height: rect.height },
        );
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [imageAspect, viewport.width, viewport.height]);

  if (!round) return null;

  const isStacked = viewport.aspectRatio < 1.15 || viewport.width < 880;

  const effectiveElapsedMs =
    voting.subPhase === 'VOTING' && !voting.hostEditing && voting.votingResumedAt !== null
      ? voting.elapsedVotingMs + Math.max(0, estimatedServerNow - voting.votingResumedAt)
      : voting.elapsedVotingMs;

  const votingRemainingSec = Math.max(
    0,
    Math.ceil((voting.hardTimeoutMs - effectiveElapsedMs) / 1000),
  );
  const votingProgressPct = Math.min(
    100,
    Math.max(0, Math.round((effectiveElapsedMs / Math.max(1, voting.hardTimeoutMs)) * 100)),
  );
  const earlyMarkPct = Math.min(
    95,
    Math.max(5, Math.round((voting.earlyMajorityDelayMs / Math.max(1, voting.hardTimeoutMs)) * 100)),
  );

  const locateRemainingSec =
    voting.subPhase === 'LOCATING' && voting.subPhaseEndsAt
      ? Math.max(0, Math.ceil((voting.subPhaseEndsAt - estimatedServerNow) / 1000))
      : 0;

  const visibleLensPins = selectNonOverlappingPins(voting.revealedPins, imageAspect);
  const hasAuthorPins = visibleLensPins.some((p) => p.isAuthor);
  const hasGuessPins = visibleLensPins.some((p) => !p.isAuthor);

  return (
    <div
      data-testid="tv-voting-view"
      className="flex-1 min-h-0 flex flex-col gap-3.5 overflow-hidden"
    >
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-brand-tangerine font-display text-2xl font-bold flex items-center justify-center text-white shrink-0">
            {round.letter}
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-xl xl:text-3xl font-bold text-cream flex items-center gap-2">
              <Vote className="w-6 h-6 text-brand-gold shrink-0" />
              Votação Coletiva — Rodada {round.roundNumber}
            </h1>
            <p className="text-xs sm:text-sm text-cream/70 font-semibold">
              Palavras embaralhadas e anônimas • Equipes reveladas só na contagem de pontos!
            </p>
          </div>
        </div>

        <div
          data-testid="tv-voting-progress-pill"
          className="rounded-full bg-white/10 border border-white/20 px-4 py-1.5 font-display text-sm xl:text-base font-bold text-brand-gold shrink-0"
        >
          Palavra {voting.currentIndex + 1} de {voting.totalWords}
        </div>
      </header>

      {/* Main Split: Full-Height 4:3 Image with Pin Overlay + Anonymous Voting Column */}
      <div className={`flex-1 min-h-0 flex gap-3.5 ${isStacked ? 'flex-col' : 'flex-row'}`}>
        {/* Left: Proof Image + Anonymous Pins Overlay (matches full-height TvReview geometry) */}
        <div
          style={{
            containerType: 'size',
            ...(isStacked ? {} : { aspectRatio: String(imageAspect) }),
          }}
          className={`flex items-center justify-center min-h-0 min-w-0 ${
            isStacked ? 'h-[42%] w-full shrink-0' : 'h-full max-w-[68%] shrink-0'
          }`}
        >
          <div
            ref={imageFrameRef}
            style={{
              width: `min(100cqw, calc(100cqh * ${imageAspect}))`,
              height: `min(100cqh, calc(100cqw / ${imageAspect}))`,
            }}
            className="relative rounded-3xl overflow-hidden border-4 border-white/20 bg-plum-950/90 flex items-center justify-center shadow-2xl"
          >
            {round.imageUrl && (
              <img
                src={resolvedImageSrc ?? round.imageUrl}
                alt="Imagem de conferência da votação"
                onLoad={(e) => {
                  const { naturalWidth, naturalHeight } = e.currentTarget;
                  if (naturalWidth > 0 && naturalHeight > 0) {
                    setImageAspect(naturalWidth / naturalHeight);
                  }
                }}
                className="w-full h-full block select-none"
                draggable={false}
              />
            )}

            {/* LOCATING banner */}
            {voting.subPhase === 'LOCATING' && (
              <div
                data-testid="tv-voting-locating-banner"
                className="absolute inset-x-3 top-3 rounded-2xl bg-plum-950/90 border-2 border-brand-gold px-4 py-2.5 flex items-center justify-between gap-3 shadow-xl"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <MapPin className="w-5 h-5 text-brand-gold shrink-0" />
                  <span className="font-display text-sm xl:text-base font-bold text-cream truncate">
                    Onde você acha que está? Todos marquem no celular!
                  </span>
                </div>
                <span className="rounded-xl bg-brand-gold text-plum-950 font-display font-extrabold text-sm px-2.5 py-0.5 tabular-nums shrink-0">
                  {locateRemainingSec}s
                </span>
              </div>
            )}

            {/* Author timed out notice */}
            {voting.authorTimedOut && voting.subPhase !== 'LOCATING' && (
              <div
                data-testid="tv-voting-author-timeout"
                className="absolute inset-x-3 top-3 rounded-2xl bg-red-950/90 border border-red-400/70 px-4 py-2 text-center text-xs xl:text-sm font-bold text-red-100"
              >
                ⏰ O autor não apontou a tempo!
              </div>
            )}

            {/* Revealed Anonymous Pins (Non-overlapping 2.5x Magnifying Lenses, clear center) */}
            {visibleLensPins.length > 0 && voting.subPhase !== 'LOCATING' && round.imageUrl && (
              <div
                data-testid="tv-voting-pins-overlay"
                className="pointer-events-none absolute inset-0"
              >
                {visibleLensPins.map(({ pin, diameterRatio, isAuthor }, idx) => {
                  const frameW = imageSize.width || 640;
                  const frameH = imageSize.height || 640 / imageAspect;
                  const diameter = Math.min(frameW, frameH) * diameterRatio;
                  const scaledW = frameW * LENS_ZOOM;
                  const scaledH = frameH * LENS_ZOOM;
                  const imgLeft = diameter / 2 - pin.x * scaledW;
                  const imgTop = diameter / 2 - pin.y * scaledH;

                  return (
                    <div
                      key={`${pin.kind}-${idx}`}
                      data-testid={isAuthor ? 'tv-pin-author' : 'tv-pin-guess'}
                      data-lens-zoom={String(LENS_ZOOM)}
                      style={{
                        left: `${(pin.x * 100).toFixed(2)}%`,
                        top: `${(pin.y * 100).toFixed(2)}%`,
                        width: `${diameter.toFixed(1)}px`,
                        height: `${diameter.toFixed(1)}px`,
                      }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full overflow-hidden bg-plum-950 ${
                        isAuthor
                          ? 'z-20 border-4 border-brand-gold shadow-[0_0_24px_rgba(255,209,102,0.92)]'
                          : 'z-10 border-[3px] border-black shadow-[0_0_0_1px_rgba(255,255,255,0.5),0_4px_14px_rgba(0,0,0,0.65)]'
                      }`}
                    >
                      <img
                        src={resolvedImageSrc ?? round.imageUrl!}
                        alt=""
                        aria-hidden="true"
                        draggable={false}
                        className="absolute max-w-none max-h-none select-none pointer-events-none"
                        style={{
                          width: `${scaledW.toFixed(1)}px`,
                          height: `${scaledH.toFixed(1)}px`,
                          left: `${imgLeft.toFixed(1)}px`,
                          top: `${imgTop.toFixed(1)}px`,
                        }}
                      />
                    </div>
                  );
                })}

                <div className="z-30 absolute bottom-2.5 left-2.5 right-2.5 flex flex-wrap items-center justify-center gap-3 rounded-xl bg-plum-950/85 border border-white/15 px-3 py-1.5 text-[11px] xl:text-xs font-bold text-cream/90">
                  {hasAuthorPins && (
                    <span className="inline-flex items-center gap-1.5 text-brand-gold">
                      <span className="w-3.5 h-3.5 rounded-full bg-transparent border-2 border-brand-gold inline-block" />
                      Autor (anônimo)
                    </span>
                  )}
                  {hasGuessPins && (
                    <span className="inline-flex items-center gap-1.5 text-cream/85">
                      <span className="w-3 h-3 rounded-full bg-transparent border-2 border-black ring-1 ring-white/60 inline-block" />
                      Chutes da sala
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Current Word Card + Anonymous Tally + Decided Queue */}
        <div className="flex-1 min-h-0 min-w-0 flex flex-col gap-3">
          {/* Active Word Spotlight Card (100% Team-Neutral) */}
          <motion.div
            key={voting.currentWordId}
            initial={performanceMode ? false : { scale: 0.94, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            data-testid="tv-voting-current-word"
            className="party-card rounded-3xl p-4 xl:p-5 border-2 border-brand-gold/80 flex flex-col items-center text-center gap-2 shrink-0"
          >
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-extrabold uppercase tracking-widest text-brand-gold">
              <span>Em Votação Anônima</span>
              {voting.wasCorrected && (
                <span className="rounded-full bg-cyan-500/25 border border-cyan-300/60 px-2.5 py-0.5 text-[10px] text-cyan-100 normal-case tracking-normal inline-flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  Corrigida
                </span>
              )}
              {voting.hostEditing && (
                <span
                  data-testid="tv-voting-host-editing"
                  className="rounded-full bg-amber-500/25 border border-amber-300/70 px-2.5 py-0.5 text-[10px] text-amber-100 normal-case tracking-normal inline-flex items-center gap-1"
                >
                  <Pencil className="w-3 h-3" />
                  Anfitrião corrigindo texto...
                </span>
              )}
            </div>

            <div className="w-full flex items-center justify-center py-0.5">
              <AutoFitWord
                text={voting.currentWordText}
                className="font-display text-2xl xl:text-4xl font-bold text-cream"
              />
            </div>

            {voting.subPhase === 'VERDICT' && voting.lastVerdict ? (
              <div
                data-testid="tv-voting-verdict"
                className={`w-full rounded-2xl p-4 border-2 flex flex-col items-center gap-1.5 ${
                  voting.lastVerdict.status === 'APPROVED'
                    ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                    : 'bg-red-500/25 border-red-400 text-red-100'
                }`}
              >
                <div className="font-display text-2xl xl:text-3xl font-extrabold flex items-center gap-2">
                  {voting.lastVerdict.status === 'APPROVED' ? (
                    <>
                      <Check className="w-7 h-7 stroke-[3]" />
                      APROVADA!
                    </>
                  ) : (
                    <>
                      <X className="w-7 h-7 stroke-[3]" />
                      REPROVADA!
                    </>
                  )}
                </div>
                <div className="text-sm xl:text-base font-bold opacity-90">
                  ✔️ {voting.lastVerdict.approveCount} × {voting.lastVerdict.rejectCount} ❌
                  {voting.lastVerdict.approveCount === voting.lastVerdict.rejectCount &&
                    ' (empate aprova)'}
                </div>
              </div>
            ) : voting.subPhase === 'LOCATING' ? (
              <div className="w-full rounded-2xl bg-brand-gold/15 border border-brand-gold/60 p-3.5 text-center space-y-1">
                <div className="font-display text-lg font-bold text-brand-gold">
                  📍 Onde você acha que está?
                </div>
                <p className="text-xs xl:text-sm font-semibold text-cream/85">
                  Votação pausada ({locateRemainingSec}s) — todos apontem na imagem pelo celular!
                </p>
              </div>
            ) : (
              <div className="w-full space-y-2.5">
                {/* Vote participation stats (anonymous) */}
                <div className="flex flex-wrap items-center justify-center gap-2.5 text-xs xl:text-sm font-bold">
                  <span
                    data-testid="tv-voting-tally"
                    className="rounded-xl bg-plum-950/75 border border-white/15 px-3 py-1.5 text-cream"
                  >
                    🗳️ {voting.votedCount} / {voting.eligibleCount} votaram
                  </span>
                  {!voting.whereIsUsed && (
                    <span
                      data-testid="tv-voting-where-is-count"
                      className="rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-cream/85 inline-flex items-center gap-1"
                    >
                      <HelpCircle className="w-4 h-4 text-cream/70" />
                      Onde está?: {voting.whereIsCount}/{voting.whereIsThreshold}
                    </span>
                  )}
                  <span className="rounded-xl bg-plum-950/75 border border-white/15 px-3 py-1.5 text-brand-gold inline-flex items-center gap-1 tabular-nums">
                    <Clock className="w-4 h-4" />
                    {voting.hostEditing ? 'Pausado' : `${votingRemainingSec}s`}
                  </span>
                </div>

                {/* Progress bar with 10s early-majority tick mark */}
                <div className="relative w-full h-2.5 rounded-full bg-plum-950/90 overflow-hidden border border-white/15">
                  <div
                    className="h-full bg-gradient-to-r from-brand-teal via-brand-gold to-brand-tangerine transition-all duration-200"
                    style={{ width: `${votingProgressPct}%` }}
                  />
                  <div
                    title="Após 10s, maioria matemática irreversível fecha automaticamente"
                    style={{ left: `${earlyMarkPct}%` }}
                    className="absolute top-0 bottom-0 w-0.5 bg-white/75"
                  />
                </div>
                <p className="text-[11px] text-cream/60 font-semibold">
                  Maioria simples aprova (empate = aprovado) • Após{' '}
                  {Math.round(voting.earlyMajorityDelayMs / 1000)}s fecha ao atingir maioria
                  irreversível
                </p>
              </div>
            )}
          </motion.div>

          {/* Anonymous Already-Decided Queue */}
          <div className="flex-1 min-h-0 rounded-2xl bg-plum-950/55 border border-white/10 p-2.5 flex flex-col gap-1.5 overflow-hidden">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-cream/65 shrink-0 px-0.5">
              <span>Já julgadas nesta rodada</span>
              <span>{voting.decidedWords.length}</span>
            </div>
            <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
              {voting.decidedWords.length === 0 ? (
                <div className="text-center text-cream/45 text-xs font-semibold py-4">
                  As palavras julgadas aparecerão aqui (equipes só serão reveladas no placar!).
                </div>
              ) : (
                [...voting.decidedWords].reverse().map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-xl px-2.5 py-1 flex items-center justify-between gap-2 border ${
                      item.status === 'BLOCKED'
                        ? 'bg-red-950/35 border-red-400/30 opacity-70'
                        : 'bg-plum-900/60 border-white/10'
                    }`}
                  >
                    <span
                      className={`font-display font-bold text-xs xl:text-sm truncate ${
                        item.status === 'BLOCKED' ? 'line-through text-red-200/80' : 'text-cream'
                      }`}
                    >
                      {item.text}
                    </span>
                    {item.status === 'BLOCKED' ? (
                      <span
                        aria-label="Reprovada"
                        className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-red-500/25 border border-red-400 text-red-200 shrink-0"
                      >
                        <X className="w-3 h-3 stroke-[3]" />
                      </span>
                    ) : item.status === 'CORRECTED' ? (
                      <span
                        aria-label="Corrigida e Aprovada"
                        className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-cyan-500/25 border border-cyan-300 text-cyan-100 shrink-0"
                      >
                        <Sparkles className="w-3 h-3 stroke-[2.5]" />
                      </span>
                    ) : (
                      <span
                        aria-label="Aprovada"
                        className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-500/25 border border-emerald-400 text-emerald-200 shrink-0"
                      >
                        <Check className="w-3 h-3 stroke-[3]" />
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
