import React from 'react';
import { PauseCircle, Play } from 'lucide-react';
import { SheriffBadge } from '../common/BrandLogo.js';
import { FullscreenButton } from '../common/FullscreenButton.js';

interface MobilePauseScreenProps {
  isHost: boolean;
  pausedFromPhase?: 'PLAYING' | 'REVIEW';
  onResume: () => void;
}

/**
 * Strictly renders NO words, NO team word lists, NO pins, and NO input field —
 * even for the Host — so nobody can read, vote, or type during a pause.
 */
export const MobilePauseScreen: React.FC<MobilePauseScreenProps> = ({
  isHost,
  pausedFromPhase = 'PLAYING',
  onResume,
}) => {
  const isVotingPause = pausedFromPhase === 'REVIEW';
  return (
    <div
      data-testid="mobile-pause-screen"
      className="relative app-viewport stage-spotlight flex flex-col items-center justify-center p-6 text-center gap-6"
    >
      <div className="absolute top-4 right-4">
        <FullscreenButton variant="mobile" />
      </div>
      <div className="w-24 h-24 rounded-full bg-brand-gold/20 border-4 border-brand-gold flex items-center justify-center">
        <PauseCircle className="w-12 h-12 text-brand-gold" />
      </div>

      <div className="space-y-2 max-w-xs">
        <h1 className="font-display text-4xl font-bold text-cream">
          {isVotingPause ? 'Votação Pausada' : 'Jogo Pausado'}
        </h1>
        <p className="text-sm text-cream/75 font-semibold">
          {isVotingPause
            ? 'A palavra, a imagem e os botões de votação estão ocultos até a votação continuar.'
            : 'Todas as listas de palavras e campos de texto estão ocultos até a rodada continuar.'}
        </p>
      </div>

      {isHost && (
        <div className="w-full max-w-xs space-y-3 pt-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-gold">
            <SheriffBadge className="w-4 h-4" />
            Controles do Anfitrião
          </div>
          <button
            type="button"
            data-testid="btn-host-resume"
            onClick={onResume}
            className="w-full cursor-pointer rounded-2xl bg-emerald-500 hover:bg-emerald-400 py-4 font-display text-xl font-bold text-plum-950 tile-shadow flex items-center justify-center gap-2"
          >
            <Play className="w-6 h-6 fill-current" />
            {isVotingPause ? 'Retomar Votação' : 'Retomar Rodada'}
          </button>
        </div>
      )}
    </div>
  );
};
