import React from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Check, Sparkles, X } from 'lucide-react';

export type HostLobbyTab = 'teams' | 'rules' | 'images';

export const HOST_LOBBY_TOUR_STORAGE_KEY = 'vibe_foco_host_lobby_tour_seen_v1';

export interface HostTourStepSpec {
  id: HostLobbyTab;
  badge: string;
  title: string;
  description: string;
  nextLabel: string;
  highlightNextTab?: HostLobbyTab;
}

export const HOST_TOUR_STEPS: readonly HostTourStepSpec[] = [
  {
    id: 'teams',
    badge: '1 de 3 • Equipes',
    title: 'Você é o Anfitrião! ⭐',
    description:
      'Aqui em Equipes você renomeia os times, troca as cores, move jogadores de lado ou passa o comando para outro celular. Toque em Opções acima ou em Próximo.',
    nextLabel: 'Próximo',
    highlightNextTab: 'rules',
  },
  {
    id: 'rules',
    badge: '2 de 3 • Opções',
    title: 'Configure a Partida em Segundos',
    description:
      'Em Opções você ajusta o tempo da rodada, escolhe placar por Pontos ou Vitórias de Rodada e controla a qualidade e o Modo Performance da TV.',
    nextLabel: 'Próximo',
    highlightNextTab: 'images',
  },
  {
    id: 'images',
    badge: '3 de 3 • Imagens',
    title: 'Escolha Coleções em 1 Clique',
    description:
      'Use "Só esta" para jogar uma coleção fechada na hora, "+ Todas" para misturar coleções ou toque em qualquer pasta para escolher cenas individuais.',
    nextLabel: 'Entendi!',
  },
] as const;

export function hasSeenHostLobbyTour(): boolean {
  try {
    return window.localStorage.getItem(HOST_LOBBY_TOUR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markHostLobbyTourSeen(): void {
  try {
    window.localStorage.setItem(HOST_LOBBY_TOUR_STORAGE_KEY, '1');
  } catch {
    // Ignore storage quota/privacy mode failures
  }
}

interface HostLobbyTourProps {
  stepIndex: number | null;
  onNext: () => void;
  onSkip: () => void;
}

export const HostLobbyTour: React.FC<HostLobbyTourProps> = ({
  stepIndex,
  onNext,
  onSkip,
}) => {
  const step = stepIndex !== null ? HOST_TOUR_STEPS[stepIndex] ?? null : null;
  if (!step || stepIndex === null) return null;
  const isLast = stepIndex >= HOST_TOUR_STEPS.length - 1;

  return (
    <>
      {/* Dimmed backdrop behind highlighted tab bar + active tab panel.
          Tapping outside intentionally does NOT dismiss to prevent accidental taps while holding phone. */}
      <div
        data-testid="host-lobby-tour-backdrop"
        aria-hidden="true"
        className="fixed inset-0 z-40 bg-plum-950/75 backdrop-blur-[2px]"
      />

      {/* Anchored bottom coachmark card within thumb reach */}
      <motion.div
        key={`host-tour-card-${step.id}`}
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16 }}
        role="dialog"
        aria-modal="false"
        aria-label={step.title}
        data-testid="host-lobby-tour-card"
        data-tour-step={step.id}
        className="fixed inset-x-0 bottom-3 z-50 px-3 pointer-events-none"
      >
        <div className="pointer-events-auto relative max-w-md mx-auto rounded-3xl bg-plum-900 border-2 border-brand-gold shadow-[0_14px_40px_rgba(0,0,0,0.65)] p-4 space-y-3">
          {/* Upward pointer arrow toward the illuminated tab panel */}
          <div
            aria-hidden="true"
            className="w-3.5 h-3.5 rotate-45 bg-plum-900 border-l-2 border-t-2 border-brand-gold absolute -top-2 left-1/2 -translate-x-1/2"
          />

          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-gold/20 border border-brand-gold/50 px-2.5 py-0.5 text-[11px] font-bold text-brand-gold">
              <Sparkles className="w-3 h-3 shrink-0" />
              {step.badge}
            </span>

            <div className="flex items-center gap-1.5" aria-hidden="true">
              {HOST_TOUR_STEPS.map((s, idx) => (
                <span
                  key={s.id}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === stepIndex
                      ? 'w-5 bg-brand-gold'
                      : idx < stepIndex
                        ? 'w-2 bg-brand-teal'
                        : 'w-2 bg-white/25'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <h3 className="font-display text-lg font-bold text-cream leading-snug">
              {step.title}
            </h3>
            <p className="text-xs sm:text-sm text-cream/85 font-semibold leading-relaxed">
              {step.description}
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <button
              type="button"
              data-testid="btn-host-tour-skip"
              onClick={onSkip}
              className="cursor-pointer rounded-xl bg-white/10 hover:bg-white/20 px-3.5 py-2 text-xs font-bold text-cream/80 hover:text-cream inline-flex items-center gap-1 transition"
            >
              <X className="w-3.5 h-3.5" />
              Pular
            </button>

            <button
              type="button"
              data-testid="btn-host-tour-next"
              onClick={onNext}
              className="cursor-pointer rounded-xl bg-brand-gold hover:bg-yellow-300 px-4 py-2 font-display text-sm font-bold text-plum-950 inline-flex items-center gap-1.5 transition"
            >
              {isLast ? (
                <>
                  <Check className="w-4 h-4 stroke-[3]" />
                  {step.nextLabel}
                </>
              ) : (
                <>
                  {step.nextLabel}
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </div>
      </motion.div>
    </>
  );
};
