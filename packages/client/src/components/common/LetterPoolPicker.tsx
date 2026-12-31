import React from 'react';
import { Type } from 'lucide-react';
import {
  DEFAULT_DRAW_ALPHABET,
  EASY_DRAW_ALPHABET,
  FULL_ALPHABET,
  sanitizeAllowedLetters,
} from '@vibe-foco/shared';

interface LetterPoolPickerProps {
  value?: string[];
  onChange: (nextLetters: string[]) => void;
  testIdPrefix: string;
  compact?: boolean;
}

function sameLetterSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export const LetterPoolPicker: React.FC<LetterPoolPickerProps> = ({
  value,
  onChange,
  testIdPrefix,
  compact = false,
}) => {
  const activeLetters = sanitizeAllowedLetters(value);
  const activeSet = new Set(activeLetters);

  const isDefaultPreset = sameLetterSet(activeLetters, DEFAULT_DRAW_ALPHABET);
  const isEasyPreset = sameLetterSet(activeLetters, EASY_DRAW_ALPHABET);
  const isAllPreset = sameLetterSet(activeLetters, FULL_ALPHABET);

  const toggleLetter = (letter: string) => {
    const next = new Set(activeSet);
    if (next.has(letter)) {
      if (next.size <= 1) return; // Always keep at least 1 letter active
      next.delete(letter);
    } else {
      next.add(letter);
    }
    onChange(FULL_ALPHABET.filter((l) => next.has(l)));
  };

  return (
    <div data-testid={`${testIdPrefix}-letter-pool`} className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-cream">
          <Type className="w-4 h-4 text-brand-teal shrink-0" />
          Letras no sorteio aleatório
        </div>
        <span
          data-testid={`${testIdPrefix}-letter-count`}
          className="rounded-full bg-white/10 border border-white/15 px-2.5 py-0.5 text-[11px] font-extrabold text-brand-gold tabular-nums shrink-0"
        >
          {activeLetters.length}/{FULL_ALPHABET.length}
        </span>
      </div>

      {/* Quick Presets */}
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          data-testid={`${testIdPrefix}-preset-default`}
          onClick={() => onChange([...DEFAULT_DRAW_ALPHABET])}
          className={`cursor-pointer rounded-lg py-1.5 px-2 text-[11px] font-bold transition ${
            isDefaultPreset
              ? 'bg-brand-gold text-plum-950'
              : 'bg-plum-950/80 text-cream/75 border border-white/10 hover:border-white/25'
          }`}
        >
          Padrão ({DEFAULT_DRAW_ALPHABET.length})
        </button>
        <button
          type="button"
          data-testid={`${testIdPrefix}-preset-easy`}
          onClick={() => onChange([...EASY_DRAW_ALPHABET])}
          title="Exclui H, K, Q, U, V, W, X, Y e Z"
          className={`cursor-pointer rounded-lg py-1.5 px-2 text-[11px] font-bold transition ${
            isEasyPreset
              ? 'bg-brand-gold text-plum-950'
              : 'bg-plum-950/80 text-cream/75 border border-white/10 hover:border-white/25'
          }`}
        >
          Sem difíceis ({EASY_DRAW_ALPHABET.length})
        </button>
        <button
          type="button"
          data-testid={`${testIdPrefix}-preset-all`}
          onClick={() => onChange([...FULL_ALPHABET])}
          className={`cursor-pointer rounded-lg py-1.5 px-2 text-[11px] font-bold transition ${
            isAllPreset
              ? 'bg-brand-gold text-plum-950'
              : 'bg-plum-950/80 text-cream/75 border border-white/10 hover:border-white/25'
          }`}
        >
          Todas (A–Z)
        </button>
      </div>

      {/* A-Z Interactive Grid */}
      <div
        className={`grid gap-1.5 ${compact ? 'grid-cols-7' : 'grid-cols-7 sm:grid-cols-9'}`}
      >
        {FULL_ALPHABET.map((letter) => {
          const selected = activeSet.has(letter);
          const lockedLast = selected && activeSet.size <= 1;
          return (
            <button
              key={letter}
              type="button"
              disabled={lockedLast}
              aria-pressed={selected}
              data-testid={`${testIdPrefix}-letter-${letter}`}
              title={
                lockedLast
                  ? 'Mantenha ao menos 1 letra ativa'
                  : selected
                    ? `Remover letra ${letter} do sorteio`
                    : `Incluir letra ${letter} no sorteio`
              }
              onClick={() => toggleLetter(letter)}
              className={`cursor-pointer rounded-lg py-1.5 font-display text-sm font-bold border transition ${
                selected
                  ? 'bg-brand-teal/85 hover:bg-brand-teal border-cyan-300/60 text-white'
                  : 'bg-plum-950/75 hover:bg-white/10 border-white/10 text-cream/35 line-through'
              } ${lockedLast ? 'opacity-70 cursor-not-allowed' : ''}`}
            >
              {letter}
            </button>
          );
        })}
      </div>

      <p className="text-[11px] font-semibold text-cream/60 leading-snug">
        Toque nas letras para incluir ou excluir (como Z, V, X, Q, K, W, Y) do sorteio aleatório.
        Você ainda poderá escolher qualquer letra manualmente antes da rodada.
      </p>
    </div>
  );
};
