import React, { useState } from 'react';
import { Maximize2, Smartphone, X } from 'lucide-react';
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
                <strong>“Adicionar à Tela de Início”</strong> para jogar em tela cheia real (ou
                toque em <strong>AA</strong> → <strong>“Ocultar Barra de Ferramentas”</strong>).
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
