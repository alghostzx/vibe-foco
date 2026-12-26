import React from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { useFullscreen } from '../../hooks/useViewport.js';

interface FullscreenButtonProps {
  variant?: 'tv' | 'mobile' | 'light';
  className?: string;
}

export const FullscreenButton: React.FC<FullscreenButtonProps> = ({
  variant = 'mobile',
  className = '',
}) => {
  const { isFullscreen, isSupported, toggleFullscreen } = useFullscreen();
  if (!isSupported) return null;

  const label = isFullscreen ? 'Sair da tela cheia' : 'Tela cheia';

  if (variant === 'tv') {
    return (
      <button
        type="button"
        onClick={() => void toggleFullscreen()}
        data-testid="btn-fullscreen-tv"
        aria-label={label}
        title={label}
        className={`fixed bottom-4 right-4 z-50 cursor-pointer rounded-2xl bg-plum-950/75 hover:bg-plum-900 border border-white/20 px-3.5 py-2 text-xs font-bold text-cream/85 hover:text-cream opacity-45 hover:opacity-100 focus:opacity-100 transition flex items-center gap-1.5 shadow-lg backdrop-blur-md ${className}`}
      >
        {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        <span className="hidden sm:inline">{isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}</span>
      </button>
    );
  }

  if (variant === 'light') {
    return (
      <button
        type="button"
        onClick={() => void toggleFullscreen()}
        data-testid="btn-fullscreen-mobile"
        aria-label={label}
        title={label}
        className={`cursor-pointer rounded-xl bg-black/20 hover:bg-black/30 p-2 text-white transition shrink-0 ${className}`}
      >
        {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void toggleFullscreen()}
      data-testid="btn-fullscreen-mobile"
      aria-label={label}
      title={label}
      className={`cursor-pointer rounded-xl bg-white/10 hover:bg-white/20 p-2 text-cream/85 hover:text-cream transition shrink-0 ${className}`}
    >
      {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
    </button>
  );
};
