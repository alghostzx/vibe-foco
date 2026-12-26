import { describe, expect, it } from 'vitest';
import type { SubmittedWord } from '@vibe-foco/shared';
import {
  assessWordSimilarity,
  damerauLevenshtein,
  findCrossTeamTriagePairs,
  findSameTeamTriagePairs,
  isValidPtWord,
  phoneticKeyPt,
} from './wordSimilarity.js';

function makeWord(
  id: string,
  teamId: 'A' | 'B',
  displayText: string,
  status: SubmittedWord['status'] = 'PENDING',
  autoConfirmedMatch = false,
): SubmittedWord {
  const normalizedKey = displayText
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ');
  return {
    id,
    teamId,
    deviceId: teamId === 'A' ? 'dev_a' : 'dev_b',
    originalText: displayText,
    displayText,
    normalizedKey,
    status,
    submittedAt: 1,
    typingDurationMs: 500,
    charCount: displayText.length,
    autoConfirmedMatch,
  };
}

describe('PT-BR Word Similarity Engine', () => {
  it('detects regular and irregular Portuguese plurals', () => {
    const cases: Array<[string, string]> = [
      ['roda', 'rodas'],
      ['avião', 'aviões'],
      ['pão', 'pães'],
      ['mão', 'mãos'],
      ['anel', 'anéis'],
      ['farol', 'faróis'],
      ['animal', 'animais'],
      ['barril', 'barris'],
      ['jardim', 'jardins'],
      ['flor', 'flores'],
      ['luz', 'luzes'],
      ['roda gigante', 'rodas gigantes'],
    ];
    for (const [a, b] of cases) {
      const res = assessWordSimilarity(a, b);
      expect(res?.reason, `${a} vs ${b}`).toBe('PLURAL');
    }
  });

  it('detects diminutives and augmentatives while blocking false-augmentative and false-diminutive traps', () => {
    const positives: Array<[string, string]> = [
      ['roda', 'rodinha'],
      ['roda', 'rodão'],
      ['gato', 'gatinho'],
      ['flor', 'florzinha'],
      ['barco', 'barquinho'],
      ['faca', 'faquinha'],
      ['bola', 'bolinha'],
      ['bolo', 'bolinho'],
      ['mesa', 'mesinha'],
    ];
    for (const [a, b] of positives) {
      const res = assessWordSimilarity(a, b);
      expect(res?.reason, `${a} vs ${b}`).toBe('MORPHOLOGY');
    }

    const falsePositives: Array<[string, string]> = [
      ['bola', 'bolo'],
      ['bolinha', 'bolo'],
      ['bolinho', 'bola'],
      ['balão', 'bala'],
      ['limão', 'lima'],
      ['botão', 'bota'],
      ['portão', 'porta'],
      ['galinha', 'gala'],
      ['farinha', 'fara'],
      ['cozinha', 'coza'],
    ];
    for (const [a, b] of falsePositives) {
      expect(assessWordSimilarity(a, b), `${a} should NOT match ${b}`).toBeNull();
    }
  });

  it('detects compound head-noun refinements while protecting indivisible Portuguese compounds', () => {
    const positives: Array<[string, string]> = [
      ['roda', 'roda da bicicleta'],
      ['rodas', 'roda da bicicleta'],
      ['rodinha', 'roda da bicicleta'],
      ['chapéu', 'chapéu de bruxa'],
      ['mesa', 'mesa de madeira'],
    ];
    for (const [a, b] of positives) {
      const res = assessWordSimilarity(a, b);
      expect(res?.reason, `${a} vs ${b}`).toBe('COMPOUND_HEAD');
    }

    const indivisible: Array<[string, string]> = [
      ['roda', 'roda-gigante'],
      ['guarda', 'guarda-chuva'],
      ['beija', 'beija-flor'],
      ['cachorro', 'cachorro-quente'],
      ['cavalo', 'cavalo-marinho'],
      ['estrela', 'estrela-do-mar'],
      ['pão', 'pão de queijo'],
    ];
    for (const [a, b] of indivisible) {
      expect(assessWordSimilarity(a, b), `${a} should NOT match ${b}`).toBeNull();
    }
  });

  it('detects phonetic & typo variations while using the PT-BR dictionary to avoid valid-word false positives', () => {
    expect(isValidPtWord('bola')).toBe(true);
    expect(isValidPtWord('bolo')).toBe(true);
    expect(isValidPtWord('bicicleta')).toBe(true);
    expect(isValidPtWord('bicicreta')).toBe(false);
    expect(isValidPtWord('abacachi')).toBe(false);

    const phoneticCases: Array<[string, string]> = [
      ['abacaxi', 'abacachi'],
      ['tesoura', 'tezoura'],
      ['xícara', 'chícara'],
      ['girassol', 'girasol'],
      ['berinjela', 'beringela'],
    ];
    for (const [a, b] of phoneticCases) {
      const res = assessWordSimilarity(a, b);
      expect(res?.reason, `${a} vs ${b}`).toBe('PHONETIC_TYPO');
    }

    const typoCases: Array<[string, string]> = [
      ['bicicleta', 'bicicreta'],
      ['elefante', 'elefnte'],
      ['televisão', 'teelvisao'],
      ['árvore', 'arvre'],
    ];
    for (const [a, b] of typoCases) {
      const res = assessWordSimilarity(a, b);
      expect(res?.reason, `${a} vs ${b}`).toBe('TYPO');
    }

    // Valid distinct Portuguese words must NEVER be flagged as typos!
    const validDistinctPairs: Array<[string, string]> = [
      ['pato', 'gato'],
      ['gato', 'rato'],
      ['bola', 'bolo'],
      ['porta', 'porca'],
      ['cesta', 'sexta'],
      ['prato', 'pato'],
      ['mesa', 'meia'],
      ['cama', 'capa'],
      ['livro', 'livre'],
    ];
    for (const [a, b] of validDistinctPairs) {
      expect(assessWordSimilarity(a, b), `${a} should NOT match ${b}`).toBeNull();
    }
  });

  it('computes phonetic keys and Damerau-Levenshtein transpositions accurately', () => {
    expect(phoneticKeyPt('abacaxi')).toBe(phoneticKeyPt('abacachi'));
    expect(phoneticKeyPt('hotel')).toBe(phoneticKeyPt('otel'));
    expect(damerauLevenshtein('televisao', 'teelvisao')).toBe(1);
    expect(damerauLevenshtein('gato', 'gato')).toBe(0);
    expect(damerauLevenshtein('', 'abc')).toBe(3);
  });

  it('builds Stage 1A (same-team) and Stage 1B (cross-team) triage queues cleanly', () => {
    const wordsA = [
      makeWord('a1', 'A', 'roda'),
      makeWord('a2', 'A', 'rodinha'),
      makeWord('a3', 'A', 'relógio', 'BLOCKED'),
    ];
    const wordsB = [
      makeWord('b1', 'B', 'roda da bicicleta'),
      makeWord('b2', 'B', 'relógios'),
      makeWord('b3', 'B', 'rádio', 'APPROVED', true),
    ];

    const stage1A = findSameTeamTriagePairs(wordsA, wordsB);
    expect(stage1A).toHaveLength(1);
    expect(stage1A[0]?.kind).toBe('SAME_TEAM');
    expect(stage1A[0]?.wordAId).toBe('a1');
    expect(stage1A[0]?.wordBId).toBe('a2');

    // Stage 1B ignores blocked words (a3) and auto-confirmed words (b3)
    const stage1B = findCrossTeamTriagePairs(wordsA, wordsB);
    expect(stage1B.every((p) => p.kind === 'CROSS_TEAM')).toBe(true);
    expect(stage1B.some((p) => p.wordAId === 'a1' && p.wordBId === 'b1')).toBe(true);
    expect(stage1B.some((p) => p.wordAId === 'a3')).toBe(false);
    expect(stage1B.some((p) => p.wordBId === 'b3')).toBe(false);
  });
});
