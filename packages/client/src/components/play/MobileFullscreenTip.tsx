import React, { useState } from 'react';
import { Maximize2, Share, Smartphone, X } from 'lucide-react';
import { useFullscreen, useViewportMetrics } from '../../hooks/useViewport.js';
import { isIosDevice, isStandalonePwa } from '../../hooks/useWakeLock.js';

export const MOBILE_FULLSCREEN_TIP_STORAGE_KEY = 'vibe_foco_mobile_fs_tip_seen_v1';

export function hasSeenMobileFullscreenTip(): boolean {
  try {
    return window.localStorage.getItem(MOBILE_FULLSCREEN_TIP_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markMobileFullscreenTipSeen(): void {
  try {
    window.localStorage.setItem(MOBILE_FULLSCREEN_TIP_STORAGE_KEY, '1');
  } catch {
    // Ignore storage quota/privacy mode failures
  }
}

function isLikelyTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    isIosDevice() ||
    window.matchMedia?.('(pointer: coarse)')?.matches === true ||
    navigator.maxTouchPoints > 0
  );
}

interface IosFullscreenGuideModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Compact 2-step fullscreen micro-tutorial for iPhone/iOS Safari
 * (since iOS does not expose the web Fullscreen API on iPhone).
 */
export const IosFullscreenGuideModal: React.FC<IosFullscreenGuideModalProps> = ({
  open,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Como usar tela cheia no iPhone"
      data-testid="ios-fullscreen-modal"
      className="fixed inset-0 z-[70] bg-plum-950/80 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="party-card max-w-sm w-full rounded-3xl p-5 border-2 border-brand-gold/80 space-y-3.5 text-left"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-brand-gold/20 text-brand-gold flex items-center justify-center shrink-0">
              <Maximize2 className="w-4 h-4" />
            </span>
            <div>
              <h2 className="font-display text-lg font-bold text-brand-gold leading-tight">
                Tela Cheia no iPhone
              </h2>
              <p className="text-[11px] font-semibold text-cream/70">
                O Safari do iPhone esconde a barra em 2 toques
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar tutorial"
            className="cursor-pointer rounded-xl bg-white/10 hover:bg-white/20 p-1.5 text-cream/80"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <ol className="space-y-2.5 text-xs font-semibold text-cream/90 leading-relaxed">
          <li className="rounded-2xl bg-plum-950/75 border border-white/10 p-3 flex items-start gap-2.5">
            <span className="w-5 h-5 rounded-full bg-brand-teal text-white font-display font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
              1
            </span>
            <span>
              <strong>Modo App (melhor opção):</strong> toque em{' '}
              <span className="inline-flex items-center gap-0.5 text-cyan-200 font-bold">
                Compartilhar <Share className="w-3 h-3 inline" />
              </span>{' '}
              e depois em <strong>“Adicionar à Tela de Início”</strong>. Abre em tela cheia real e a aba não fecha se a tela apagar!
            </span>
          </li>
          <li className="rounded-2xl bg-plum-950/75 border border-white/10 p-3 flex items-start gap-2.5">
            <span className="w-5 h-5 rounded-full bg-brand-gold text-plum-950 font-display font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
              2
            </span>
            <span>
              <strong>Rápido no Safari:</strong> toque no menu da barra de endereço (
              <strong>AA</strong> ou ícone de página) e selecione{' '}
              <strong>“Ocultar Barra de Ferramentas”</strong>.
            </span>
          </li>
        </ol>

        <button
          type="button"
          data-testid="btn-ios-fs-modal-close"
          onClick={onClose}
          className="w-full cursor-pointer rounded-2xl bg-brand-gold hover:bg-yellow-300 py-2.5 font-display text-sm font-extrabold text-plum-950 transition"
        >
          Entendi!
        </button>
      </div>
    </div>
  );
};

/**
 * First-visit mobile micro-tutorial card teaching players how to activate
 * fullscreen on Android (1-tap Fullscreen API + ⛶ top-right icon) or iPhone (Safari steps).
 */
export const MobileFullscreenTip: React.FC = () => {
  const { isFullscreen, isSupported, toggleFullscreen } = useFullscreen();
  const viewport = useViewportMetrics();
  const [dismissed, setDismissed] = useState<boolean>(() => hasSeenMobileFullscreenTip());

  const ios = isIosDevice();
  const standalone = isStandalonePwa();
  const isMobileContext = viewport.width <= 768 || isLikelyTouchDevice();

  // Hide when already fullscreen/PWA, dismissed, desktop viewport, or unsupported non-iOS browser
  if (dismissed || isFullscreen || standalone || !isMobileContext) return null;
  if (!isSupported && !ios) return null;

  const handleDismiss = () => {
    markMobileFullscreenTipSeen();
    setDismissed(true);
  };

  const handleActivate = async () => {
    markMobileFullscreenTipSeen();
    setDismissed(true);
    await toggleFullscreen();
  };

  return (
    <section
      data-testid="mobile-fullscreen-tip"
      className="rounded-2xl bg-brand-teal/15 border border-brand-teal/55 px-3.5 py-3 space-y-2.5 text-left"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-brand-teal/25 border border-brand-teal/50 text-cyan-200 flex items-center justify-center shrink-0 mt-0.5">
            {isSupported ? <Maximize2 className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
          </span>
          <div className="min-w-0 space-y-0.5">
            <div className="font-display text-sm font-bold text-cyan-100 leading-tight">
              {isSupported ? 'Dica: Jogue em Tela Cheia!' : 'Dica: Tela Cheia no iPhone'}
            </div>
            {isSupported ? (
              <p className="text-xs font-semibold text-cream/85 leading-snug">
                Toque no ícone <strong className="text-brand-gold">⛶</strong> no canto superior
                direito (ou no botão abaixo) para esconder a barra do navegador e ganhar mais espaço
                com o teclado aberto.
              </p>
            ) : (
              <p className="text-xs font-semibold text-cream/85 leading-snug">
                No Safari, toque em <strong>Compartilhar (⬆️)</strong> →{' '}
                <strong>“Adicionar à Tela de Início”</strong> (ou toque em <strong>AA</strong> →{' '}
                <strong>“Ocultar Barra de Ferramentas”</strong>). Você pode rever esta dica no ícone{' '}
                <strong className="text-brand-gold">⛶</strong> acima.
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          data-testid="btn-fs-tip-dismiss"
          onClick={handleDismiss}
          aria-label="Fechar dica de tela cheia"
          className="cursor-pointer rounded-lg bg-white/10 hover:bg-white/20 p-1 text-cream/75 hover:text-cream shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {isSupported && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="btn-fs-tip-activate"
            onClick={() => void handleActivate()}
            className="flex-1 cursor-pointer rounded-xl bg-brand-teal hover:bg-cyan-500 py-2 px-3 font-display text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 transition"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Ativar Tela Cheia agora
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            className="cursor-pointer rounded-xl bg-white/10 hover:bg-white/20 py-2 px-3 text-xs font-bold text-cream/80 transition"
          >
            Agora não
          </button>
        </div>
      )}
    </section>
  );
};
