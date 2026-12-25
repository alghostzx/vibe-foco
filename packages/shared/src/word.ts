import { MAX_WORD_LENGTH, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from './constants.js';

export type WordValidationError =
  | 'EMPTY'
  | 'TOO_LONG'
  | 'WRONG_LETTER'
  | 'INVALID_CHARS';

export type WordValidationResult =
  | { ok: true; displayText: string; normalizedKey: string }
  | { ok: false; code: WordValidationError; message: string };

/**
 * Normalizes a word for comparison (same-team deduplication, starting-letter check,
 * and cross-team antimatter annihilation):
 * - trim + lowercase
 * - strip diacritics via Unicode NFD ("árvore" -> "arvore", "água" -> "agua", "ç" -> "c")
 * - collapse hyphens, dashes, and whitespace into a single space ("guarda-chuva" -> "guarda chuva")
 */
export function normalizeWordKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-–—\s]+/g, ' ')
    .trim();
}

/**
 * Cleans user input for human display while preserving original accents and hyphens:
 * - trim outer whitespace
 * - lowercase
 * - collapse consecutive internal whitespace to a single space
 */
export function sanitizeDisplayWord(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Checks whether the word begins with the active round letter (accent-insensitive).
 */
export function startsWithRoundLetter(raw: string, roundLetter: string): boolean {
  const key = normalizeWordKey(raw);
  const letterKey = normalizeWordKey(roundLetter);
  if (key.length === 0 || letterKey.length !== 1) return false;
  return key.startsWith(letterKey);
}

/**
 * Validates and normalizes a word submission against the round letter and length limits.
 */
export function validateWordSubmission(
  raw: string,
  roundLetter: string,
): WordValidationResult {
  const displayText = sanitizeDisplayWord(raw);
  if (displayText.length === 0) {
    return { ok: false, code: 'EMPTY', message: 'Digite uma palavra antes de enviar.' };
  }
  if (displayText.length > MAX_WORD_LENGTH) {
    return {
      ok: false,
      code: 'TOO_LONG',
      message: `A palavra pode ter no máximo ${MAX_WORD_LENGTH} caracteres.`,
    };
  }
  const normalizedKey = normalizeWordKey(displayText);
  if (!/^[a-z0-9 ]+$/.test(normalizedKey)) {
    return {
      ok: false,
      code: 'INVALID_CHARS',
      message: 'Use apenas letras, espaços ou hífen na palavra.',
    };
  }
  if (!startsWithRoundLetter(displayText, roundLetter)) {
    return {
      ok: false,
      code: 'WRONG_LETTER',
      message: `A palavra precisa começar com a letra "${roundLetter.toUpperCase()}".`,
    };
  }
  return { ok: true, displayText, normalizedKey };
}

export function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

const ROOM_CODE_REGEX = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

export function isValidRoomCode(raw: string): boolean {
  return ROOM_CODE_REGEX.test(normalizeRoomCode(raw));
}
