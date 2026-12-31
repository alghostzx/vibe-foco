import React, { useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { useFullscreen } from '../../hooks/useViewport.js';
import { isIosDevice, isStandalonePwa } from '../../hooks/useWakeLock.js';
import { IosFullscreenGuideModal } from '../play/MobileFullscreenTip.js';

interface FullscreenButtonProps {
  variant?: 'tv' | 'mobile' | 'light';
  className?: string;
}

export const FullscreenButton: React.FC<FullscreenButtonProps> = ({
  variant = 'mobile',
  className = '',
}) => {
  const { isFullscreen, isSupported, toggleFullscreen } = useFullscreen();
  const [showIosGuide, setShowIosGuide] = useState(false);

  const showIosFallback =
    !isSupported && variant !== 'tv' && isIosDevice() && !isStandalonePwa();

  if (!isSupported && !showIosFallback) return null;

  const label = showIosFallback
    ? 'Como usar tela cheia no iPhone'
    : isFullscreen
      ? 'Sair da tela cheia'
      : 'Tela cheia';

  const handleClick = () => {
    if (showIosFallback) {
      setShowIosGuide(true);
    } else {
      void toggleFullscreen();
    }
  };

  if (variant === 'tv') {
    return (
      <button
        type="button"
        onClick={handleClick}
        data-testid="btn-fullscreen-tv"
        aria-label={label}
        title={label}
        className={`fixed bottom-4 right-4 z-50 cursor-pointer rounded-2xl bg-plum-950/75 hover:bg-plum-900 border border-white/20 p-2.5 text-cream/85 hover:text-cream opacity-45 hover:opacity-100 focus:opacity-100 transition flex items-center justify-center shadow-lg backdrop-blur-md ${className}`}
      >
        {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
      </button>
    );
  }

  if (variant === 'light') {
    return (
      <>
        <button
          type="button"
          onClick={handleClick}
          data-testid="btn-fullscreen-mobile"
          aria-label={label}
          title={label}
          className={`cursor-pointer rounded-xl bg-black/20 hover:bg-black/30 p-2 text-white transition shrink-0 ${className}`}
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
        {showIosFallback && (
          <IosFullscreenGuideModal open={showIosGuide} onClose={() => setShowIosGuide(false)} />
        )}
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        data-testid="btn-fullscreen-mobile"
        aria-label={label}
        title={label}
        className={`cursor-pointer rounded-xl bg-white/10 hover:bg-white/20 p-2 text-cream/85 hover:text-cream transition shrink-0 ${className}`}
      >
        {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
      </button>
      {showIosFallback && (
        <IosFullscreenGuideModal open={showIosGuide} onClose={() => setShowIosGuide(false)} />
      )}
    </>
  );
};
