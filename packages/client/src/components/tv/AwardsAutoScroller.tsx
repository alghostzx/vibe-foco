import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Sparkles, Award } from 'lucide-react';
import {
  getDeviceIcon,
  type AwardItem,
  type AwardTone,
} from '@vibe-foco/shared';

interface AwardsAutoScrollerProps {
  awards: AwardItem[];
  heading: string;
  /** Initial pause before starting auto-scroll so everyone celebrates the MVPs first */
  initialPauseMs?: number;
  /** Seconds per award card during the continuous smooth scroll */
  secondsPerCard?: number;
  /** Number of visible cards side by side before scrolling kicks in */
  visibleSlots?: 2 | 3;
  /** Changing this resets the initial celebration pause (e.g. roundNumber) */
  resetKey?: string | number;
  /** In TV Performance Mode, swaps pages every ~5.5s instead of continuous GPU marquee */
  performanceMode?: boolean;
  testId?: string;
}

const TONE_STYLES: Record<
  AwardTone,
  { border: string; iconBg: string; metricBg: string; metricText: string }
> = {
  gold: {
    border: 'border-brand-gold/45',
    iconBg: 'bg-brand-gold/20',
    metricBg: 'bg-brand-gold/20 border-brand-gold/45',
    metricText: 'text-brand-gold',
  },
  teal: {
    border: 'border-brand-teal/45',
    iconBg: 'bg-brand-teal/20',
    metricBg: 'bg-brand-teal/20 border-brand-teal/45',
    metricText: 'text-cyan-200',
  },
  tangerine: {
    border: 'border-brand-tangerine/45',
    iconBg: 'bg-brand-tangerine/20',
    metricBg: 'bg-brand-tangerine/20 border-brand-tangerine/45',
    metricText: 'text-orange-200',
  },
  magenta: {
    border: 'border-brand-magenta/45',
    iconBg: 'bg-brand-magenta/20',
    metricBg: 'bg-brand-magenta/20 border-brand-magenta/45',
    metricText: 'text-pink-200',
  },
  emerald: {
    border: 'border-emerald-400/45',
    iconBg: 'bg-emerald-500/20',
    metricBg: 'bg-emerald-500/20 border-emerald-400/45',
    metricText: 'text-emerald-200',
  },
  red: {
    border: 'border-red-400/45',
    iconBg: 'bg-red-500/20',
    metricBg: 'bg-red-500/20 border-red-400/45',
    metricText: 'text-red-200',
  },
  violet: {
    border: 'border-violet-400/45',
    iconBg: 'bg-violet-500/20',
    metricBg: 'bg-violet-500/20 border-violet-400/45',
    metricText: 'text-violet-200',
  },
};

const AwardCard: React.FC<{
  award: AwardItem;
  isClone?: boolean;
  cardWidthClass: string;
}> = ({ award, isClone = false, cardWidthClass }) => {
  const tone = TONE_STYLES[award.tone] ?? TONE_STYLES.gold;

  return (
    <div
      data-testid={isClone ? undefined : `award-card-${award.id}`}
      className={`party-card rounded-3xl p-4 xl:p-5 border-2 ${tone.border} ${cardWidthClass} shrink-0 flex flex-col justify-between gap-3`}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-11 h-11 rounded-2xl ${tone.iconBg} flex items-center justify-center text-2xl shrink-0`}
          >
            {award.emoji}
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-lg xl:text-xl font-bold text-cream leading-tight truncate">
              {award.title}
            </h3>
            <p className="text-xs text-cream/65 leading-snug line-clamp-1">{award.subtitle}</p>
          </div>
        </div>
        <span
          className={`rounded-full border px-2.5 py-0.5 font-display text-xs xl:text-sm font-bold shrink-0 ${tone.metricBg} ${tone.metricText}`}
        >
          {award.metricLabel}
        </span>
      </div>

      {award.highlightText && (
        <div className="rounded-xl bg-white/8 border border-white/10 px-3 py-1.5 text-center font-display text-base font-bold text-brand-gold truncate">
          “{award.highlightText}”
        </div>
      )}

      <div className="space-y-1.5">
        {award.winners.slice(0, 3).map((w) => {
          const icon = getDeviceIcon(w.iconId);
          const partnerIcon = w.partner ? getDeviceIcon(w.partner.iconId) : null;
          return (
            <div
              key={w.partner ? `${w.deviceId}-${w.partner.deviceId}` : w.deviceId}
              className="flex items-center justify-between gap-2 rounded-2xl bg-plum-950/75 px-3.5 py-2 border border-white/10"
            >
              {w.partner && partnerIcon ? (
                <div className="flex items-center gap-1.5 min-w-0 w-full justify-between text-sm xl:text-base font-display font-bold text-cream">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <span className="text-xl leading-none">{icon.emoji}</span>
                    <span className="truncate">{w.playerNames.join(' & ')}</span>
                  </span>
                  <span className="text-brand-magenta shrink-0 px-1">🤝</span>
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <span className="text-xl leading-none">{partnerIcon.emoji}</span>
                    <span className="truncate">{w.partner.playerNames.join(' & ')}</span>
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-2xl leading-none shrink-0">{icon.emoji}</span>
                  <span className="font-display font-bold text-base xl:text-lg text-cream truncate">
                    {w.playerNames.join(' & ')}
                  </span>
                </div>
              )}
            </div>
          );
        })}
        {award.winners.length > 3 && (
          <div className="text-[0.6875rem] font-bold text-cream/55 text-center">
            +{award.winners.length - 3} empatado(s)
          </div>
        )}
      </div>
    </div>
  );
};

export const AwardsAutoScroller: React.FC<AwardsAutoScrollerProps> = ({
  awards,
  heading,
  initialPauseMs = 5500,
  secondsPerCard = 5,
  visibleSlots = 2,
  resetKey = 0,
  performanceMode = false,
  testId = 'awards-auto-scroller',
}) => {
  const shouldScroll = awards.length > visibleSlots;
  const totalPages = Math.max(1, Math.ceil(awards.length / visibleSlots));
  const [isScrolling, setIsScrolling] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);

  useEffect(() => {
    setIsScrolling(false);
    setPageIndex(0);
    if (!shouldScroll) return;

    if (performanceMode) {
      let intervalId: number | null = null;
      const startTimer = window.setTimeout(() => {
        setIsScrolling(true);
        setPageIndex((p) => (p + 1) % totalPages);
        intervalId = window.setInterval(() => {
          setPageIndex((p) => (p + 1) % totalPages);
        }, 5500);
      }, initialPauseMs);
      return () => {
        window.clearTimeout(startTimer);
        if (intervalId !== null) window.clearInterval(intervalId);
      };
    }

    const timer = window.setTimeout(() => {
      setIsScrolling(true);
    }, initialPauseMs);
    return () => window.clearTimeout(timer);
  }, [shouldScroll, initialPauseMs, resetKey, awards.length, performanceMode, totalPages]);

  if (awards.length === 0) return null;

  const durationSeconds = Math.max(12, awards.length * secondsPerCard);
  const cardWidthClass =
    visibleSlots === 3
      ? 'w-[20rem] sm:w-[22rem] xl:w-[24rem]'
      : 'w-[21rem] sm:w-[24rem] xl:w-[27rem]';

  const visiblePagedAwards = performanceMode && shouldScroll
    ? awards.slice(pageIndex * visibleSlots, pageIndex * visibleSlots + visibleSlots)
    : awards;

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.15 }}
      data-testid={testId}
      data-scrolling={isScrolling ? 'true' : 'false'}
      data-mode={performanceMode && shouldScroll ? 'paginated' : 'marquee'}
      className="w-full max-w-6xl mx-auto space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="inline-flex items-center gap-2 font-display text-base xl:text-lg font-bold text-brand-gold">
          <Award className="w-5 h-5" />
          <span>{heading}</span>
          <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs text-cream/85">
            {awards.length} {awards.length === 1 ? 'prêmio' : 'prêmios'}
          </span>
        </div>

        {shouldScroll && (
          <div className="inline-flex items-center gap-1.5 rounded-full bg-plum-950/70 border border-white/10 px-3 py-1 text-xs font-bold text-cream/75">
            <Sparkles className="w-3.5 h-3.5 text-brand-gold" />
            {performanceMode
              ? `Página ${pageIndex + 1}/${totalPages}`
              : isScrolling
                ? 'Deslizando todos os prêmios'
                : 'Celebrando o MVP • rolando em instantes'}
          </div>
        )}
      </div>

      {!shouldScroll || performanceMode ? (
        <div
          className={`grid grid-cols-1 ${
            visiblePagedAwards.length === 1
              ? 'max-w-md mx-auto'
              : visibleSlots === 3 && visiblePagedAwards.length >= 3
                ? 'md:grid-cols-3'
                : 'md:grid-cols-2'
          } gap-4`}
        >
          {visiblePagedAwards.map((award) => (
            <AwardCard key={award.id} award={award} cardWidthClass="w-full" />
          ))}
        </div>
      ) : (
        <div
          className={`relative overflow-hidden py-1 ${isScrolling ? 'awards-marquee-mask' : ''}`}
        >
          <div
            className={`awards-marquee-track ${isScrolling ? 'awards-marquee-running' : ''}`}
            style={
              isScrolling
                ? { animationDuration: `${durationSeconds}s` }
                : undefined
            }
          >
            {/* Primary track */}
            <div className="flex gap-4 pr-4 shrink-0">
              {awards.map((award) => (
                <AwardCard
                  key={award.id}
                  award={award}
                  cardWidthClass={cardWidthClass}
                />
              ))}
            </div>

            {/* Seamless clone track mounted once scrolling begins (zero jump!) */}
            {isScrolling && (
              <div aria-hidden="true" className="flex gap-4 pr-4 shrink-0">
                {awards.map((award) => (
                  <AwardCard
                    key={`clone-${award.id}`}
                    award={award}
                    isClone
                    cardWidthClass={cardWidthClass}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </motion.section>
  );
};
