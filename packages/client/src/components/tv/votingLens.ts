import type { ImagePin } from '@vibe-foco/shared';

export const AUTHOR_LENS_RATIO = 0.18;
export const GUESS_LENS_RATIO = 0.14;
export const LENS_ZOOM = 2.5;
export const LENS_MIN_GAP_RATIO = 0.008;

export interface PlacedLensPin {
  pin: ImagePin;
  diameterRatio: number;
  isAuthor: boolean;
}

/**
 * Selects non-overlapping magnifying lens pins in priority order:
 * 1. Author pins first (golden rim, 18% of image's smaller dimension)
 * 2. Guess pins in arrival order (compact black rim, 14% of image's smaller dimension)
 * Any lower-priority pin that would overlap an already-accepted lens is omitted.
 */
export function selectNonOverlappingPins(
  pins: readonly ImagePin[],
  imageAspect: number,
): PlacedLensPin[] {
  const safeAspect = Number.isFinite(imageAspect) && imageAspect > 0 ? imageAspect : 4 / 3;
  const minDim = Math.min(safeAspect, 1);
  const gap = LENS_MIN_GAP_RATIO * minDim;

  const authors = pins.filter((p) => p.kind === 'author');
  const guesses = pins.filter((p) => p.kind !== 'author');
  const ordered = [...authors, ...guesses];

  const accepted: PlacedLensPin[] = [];
  for (const pin of ordered) {
    const isAuthor = pin.kind === 'author';
    const diameterRatio = isAuthor ? AUTHOR_LENS_RATIO : GUESS_LENS_RATIO;
    const radius = (diameterRatio * minDim) / 2;

    let overlaps = false;
    for (const other of accepted) {
      const otherRadius = (other.diameterRatio * minDim) / 2;
      const dx = (pin.x - other.pin.x) * safeAspect;
      const dy = pin.y - other.pin.y;
      const dist = Math.hypot(dx, dy);
      if (dist < radius + otherRadius + gap) {
        overlaps = true;
        break;
      }
    }

    if (!overlaps) {
      accepted.push({ pin, diameterRatio, isAuthor });
    }
  }

  return accepted;
}
