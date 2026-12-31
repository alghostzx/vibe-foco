import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Sparkles, Award } from 'lucide-react';
import {
  getDeviceIcon,
  getTeamColor,
  type AwardItem,
  type AwardTone,
  type RoomTeamsMap,
} from '@vibe-foco/shared';

interface AwardsAutoScrollerProps {
  awards: AwardItem[];
  heading: string;
  teams?: RoomTeamsMap;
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
  teams?: RoomTeamsMap;
  isClone?: boolean;
  cardWidthClass: string;
}> = ({ award, teams, isClone = false, cardWidthClass }) => {
  const tone = TONE_STYLES[award.tone] ?? TONE_STYLES.gold;
  const isTeamGrouped = award.id === 'round_mvps' || award.winners.some((w) => Boolean(w.metricLabel));
  const maxVisibleWinners = isTeamGrouped ? 4 : 2;
  const useTwoColWinners = isTeamGrouped && award.winners.length >= 3;

  return (
    <div
      data-testid={isClone ? undefined : `award-card-${award.id}`}
      className={`party-card rounded-3xl p-3.5 xl:p-4 border-2 ${tone.border} ${cardWidthClass} shrink-0 flex flex-col justify-between gap-2`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl ${tone.iconBg} flex items-center justify-center text-xl shrink-0`}
          >
            {award.emoji}
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-base xl:text-lg font-bold text-cream leading-tight truncate">
              {award.title}
            </h3>
            <p className="text-[11px] text-cream/65 leading-snug line-clamp-1">{award.subtitle}</p>
          </div>
        </div>
        <span
          className={`rounded-full border px-2 py-0.5 font-display text-xs font-bold shrink-0 ${tone.metricBg} ${tone.metricText}`}
        >
          {award.metricLabel}
        </span>
      </div>

      {award.highlightText && (
        <div className="rounded-xl bg-white/8 border border-white/10 px-2.5 py-1 text-center font-display text-sm font-bold text-brand-gold truncate">
          “{award.highlightText}”
        </div>
      )}

      <div className={useTwoColWinners ? 'grid grid-cols-2 gap-1.5' : 'space-y-1'}>
        {award.winners.slice(0, maxVisibleWinners).map((w) => {
          const icon = getDeviceIcon(w.iconId);
          const partnerIcon = w.partner ? getDeviceIcon(w.partner.iconId) : null;
          const teamCfg = teams?.[w.teamId];
          const teamPal = teamCfg ? getTeamColor(teamCfg.colorId) : null;
          const rowStyle =
            isTeamGrouped && teamPal
              ? {
                  backgroundColor: `${teamPal.primary}28`,
                  borderColor: `${teamPal.primary}aa`,
                }
              : undefined;
          return (
            <div
              key={
                w.partner
                  ? `${w.deviceId}-${w.partner.deviceId}`
                  : isTeamGrouped
                    ? `${w.teamId}-${w.deviceId}`
                    : w.deviceId
              }
              style={rowStyle}
              className={`flex items-center justify-between gap-1.5 rounded-xl border ${
                useTwoColWinners ? 'px-2 py-1' : 'px-3 py-1.5'
              } ${rowStyle ? '' : 'bg-plum-950/75 border-white/10'}`}
            >
              {w.partner && partnerIcon ? (
                <div className="flex items-center gap-1.5 min-w-0 w-full justify-between text-xs xl:text-sm font-display font-bold text-cream">
                  <span className="inline-flex items-center gap-1 truncate">
                    <span className="text-lg leading-none">{icon.emoji}</span>
                    <span className="truncate">{w.playerNames.join(' & ')}</span>
                  </span>
                  <span className="text-brand-magenta shrink-0 px-1">🤝</span>
                  <span className="inline-flex items-center gap-1 truncate">
                    <span className="text-lg leading-none">{partnerIcon.emoji}</span>
                    <span className="truncate">{w.partner.playerNames.join(' & ')}</span>
                  </span>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`${useTwoColWinners ? 'text-base' : 'text-xl'} leading-none shrink-0`}>
                      {icon.emoji}
                    </span>
                    <span
                      className={`font-display font-bold ${
                        useTwoColWinners ? 'text-xs xl:text-sm' : 'text-sm xl:text-base'
                      } text-cream truncate`}
                    >
                      {w.playerNames.join(' & ')}
                    </span>
                  </div>
                  {w.metricLabel && (
                    <span
                      className="rounded-full px-1.5 py-0.5 font-display text-[10px] xl:text-xs font-bold shrink-0"
                      style={
                        teamPal
                          ? { backgroundColor: teamPal.primary, color: teamPal.textOnPrimary }
                          : undefined
                      }
                    >
                      {w.metricLabel}
                    </span>
                  )}
                </>
              )}
            </div>
          );
        })}
        {award.winners.length > maxVisibleWinners && (
          <div className="text-[0.6875rem] font-bold text-cream/55 text-center leading-tight col-span-full">
            +{award.winners.length - maxVisibleWinners} empatado(s)
          </div>
        )}
      </div>
    </div>
  );
};

export const AwardsAutoScroller: React.FC<AwardsAutoScrollerProps> = ({
  awards,
  heading,
  teams,
  initialPauseMs = 5500,
  secondsPerCard = 5,
  visibleSlots = 2,
  resetKey = 0,
  performanceMode = false,
  testId = 'awards-auto-scroller',
}) => {
  const shouldScroll = awards.length > visibleSlots;
  const totalPages = Math.max(1, Math.ceil(awards.length / visibleSlots));
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const usePaginated = performanceMode || prefersReducedMotion;
  const [isScrolling, setIsScrolling] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    setPrefersReducedMotion(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  useEffect(() => {
    setIsScrolling(false);
    setPageIndex(0);
    if (!shouldScroll) return;

    if (usePaginated) {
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
  }, [shouldScroll, initialPauseMs, resetKey, awards.length, usePaginated, totalPages]);

  if (awards.length === 0) return null;

  const durationSeconds = Math.max(12, awards.length * secondsPerCard);
  const cardWidthClass =
    visibleSlots === 3
      ? 'w-[20rem] sm:w-[21.5rem] xl:w-[23rem]'
      : 'w-[21rem] sm:w-[24rem] xl:w-[27rem]';

  const visiblePagedAwards = usePaginated && shouldScroll
    ? awards.slice(pageIndex * visibleSlots, pageIndex * visibleSlots + visibleSlots)
    : awards;

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.15 }}
      data-testid={testId}
      data-scrolling={isScrolling ? 'true' : 'false'}
      data-mode={usePaginated && shouldScroll ? 'paginated' : 'marquee'}
      className="w-full max-w-6xl mx-auto space-y-2 shrink-0"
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
            {usePaginated
              ? `Página ${pageIndex + 1}/${totalPages}`
              : isScrolling
                ? 'Deslizando todos os prêmios'
                : 'Celebrando o MVP • rolando em instantes'}
          </div>
        )}
      </div>

      {!shouldScroll || usePaginated ? (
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
            <AwardCard key={award.id} award={award} teams={teams} cardWidthClass="w-full" />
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
                  teams={teams}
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
                    teams={teams}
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
