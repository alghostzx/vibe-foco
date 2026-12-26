import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DRAW_ALPHABET,
  DEVICE_ICONS,
  FULL_ALPHABET,
  isValidRoomCode,
  MAX_WORD_LENGTH,
  normalizeRoomCode,
  normalizeWordKey,
  REVIEW_EMOTES,
  sanitizeDisplayWord,
  startsWithRoundLetter,
  TEAM_COLORS,
  validateWordSubmission,
} from './index.js';

describe('word normalization and validation', () => {
  it('normalizes accents, uppercase, hyphens, and extra spaces for comparison', () => {
    expect(normalizeWordKey('  Água  ')).toBe('agua');
    expect(normalizeWordKey('ÁRVORE')).toBe('arvore');
    expect(normalizeWordKey('Coração')).toBe('coracao');
    expect(normalizeWordKey('Guarda-Chuva')).toBe('guarda chuva');
    expect(normalizeWordKey('guarda   chuva')).toBe('guarda chuva');
    expect(normalizeWordKey('pé-de-moleque')).toBe('pe de moleque');
  });

  it('preserves accents and hyphens in display text while trimming and lowercasing', () => {
    expect(sanitizeDisplayWord('  Guarda-Chuva  ')).toBe('guarda-chuva');
    expect(sanitizeDisplayWord('  ÁGUA   FRESCA ')).toBe('agua fresca'.replace('agua', 'água'));
  });

  it('validates starting letter accent-insensitively', () => {
    expect(startsWithRoundLetter('árvore', 'A')).toBe(true);
    expect(startsWithRoundLetter('Égua', 'E')).toBe(true);
    expect(startsWithRoundLetter('Índio', 'I')).toBe(true);
    expect(startsWithRoundLetter('Óculos', 'O')).toBe(true);
    expect(startsWithRoundLetter('Úrsula', 'U')).toBe(true);
    expect(startsWithRoundLetter('çapato', 'C')).toBe(true);
    expect(startsWithRoundLetter('banana', 'A')).toBe(false);
    expect(startsWithRoundLetter('', 'A')).toBe(false);
  });

  it('accepts valid simple and compound words up to MAX_WORD_LENGTH', () => {
    const res = validateWordSubmission('  Guarda-Chuva  ', 'G');
    expect(res).toEqual({
      ok: true,
      displayText: 'guarda-chuva',
      normalizedKey: 'guarda chuva',
    });

    const exactLimit = 'a'.repeat(MAX_WORD_LENGTH);
    expect(validateWordSubmission(exactLimit, 'A').ok).toBe(true);
  });

  it('rejects empty, over-limit, invalid chars, and wrong starting letter', () => {
    expect(validateWordSubmission('   ', 'A')).toMatchObject({ ok: false, code: 'EMPTY' });
    expect(validateWordSubmission('a'.repeat(MAX_WORD_LENGTH + 1), 'A')).toMatchObject({
      ok: false,
      code: 'TOO_LONG',
    });
    expect(validateWordSubmission('banana', 'A')).toMatchObject({
      ok: false,
      code: 'WRONG_LETTER',
    });
    expect(validateWordSubmission('a<script>', 'A')).toMatchObject({
      ok: false,
      code: 'INVALID_CHARS',
    });
  });
});

describe('room codes and shared constants', () => {
  it('validates 6-char ambiguity-free alphanumeric room codes', () => {
    expect(normalizeRoomCode(' a7k-9m2 ')).toBe('A7K9M2');
    expect(isValidRoomCode('A7K9M2')).toBe(true);
    expect(isValidRoomCode('a7k9m2')).toBe(true);
    // Ambiguous characters (0, O, 1, I, L) must be rejected
    expect(isValidRoomCode('A0K9M2')).toBe(false);
    expect(isValidRoomCode('AOK9M2')).toBe(false);
    expect(isValidRoomCode('A1K9M2')).toBe(false);
    expect(isValidRoomCode('AIK9M2')).toBe(false);
    expect(isValidRoomCode('ALK9M2')).toBe(false);
    expect(isValidRoomCode('ABC12')).toBe(false);
    expect(isValidRoomCode('ABCDEFG')).toBe(false);
  });

  it('excludes K, W, Y from default draw alphabet while keeping A-Z in full alphabet', () => {
    expect(FULL_ALPHABET).toHaveLength(26);
    expect(DEFAULT_DRAW_ALPHABET).toHaveLength(23);
    expect(DEFAULT_DRAW_ALPHABET).not.toContain('K');
    expect(DEFAULT_DRAW_ALPHABET).not.toContain('W');
    expect(DEFAULT_DRAW_ALPHABET).not.toContain('Y');
    expect(TEAM_COLORS.length).toBeGreaterThanOrEqual(8);
    expect(DEVICE_ICONS.length).toBeGreaterThanOrEqual(20);
    expect(REVIEW_EMOTES.map((e) => e.emoji)).toEqual([
      '😂',
      '👏',
      '🤡',
      '🤬',
      '🔥',
      '😱',
      '🧠',
      '💩',
    ]);
  });
});
