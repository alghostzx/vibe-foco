import dictionaryPt from 'dictionary-pt';
import {
  normalizeWordKey,
  type SimilarityReason,
  type SubmittedWord,
  type TriagePair,
} from '@vibe-foco/shared';
import { generateId } from '../utils/crypto.js';

export interface SimilarityMatch {
  reason: SimilarityReason;
  reasonLabel: string;
}

const PT_STOPWORDS = new Set([
  'de',
  'da',
  'do',
  'das',
  'dos',
  'com',
  'em',
  'na',
  'no',
  'nas',
  'nos',
  'para',
  'pra',
  'pro',
  'e',
  'a',
  'o',
  'as',
  'os',
  'um',
  'uma',
  'uns',
  'umas',
  'ao',
  'aos',
  'a',
  'pelo',
  'pela',
  'pelos',
  'pelas',
]);

/**
 * Indivisible Portuguese compound nouns whose meaning differs fundamentally
 * from their first token (e.g., "guarda-chuva" ≠ "guarda", "roda-gigante" ≠ "roda").
 */
const INDIVISIBLE_COMPOUNDS = new Set([
  'guarda chuva',
  'guarda sol',
  'guarda roupa',
  'guarda corpo',
  'guarda louca',
  'guarda florestal',
  'beija flor',
  'arco iris',
  'pao de queijo',
  'pao de lo',
  'pao de alho',
  'pao de forma',
  'cachorro quente',
  'cavalo marinho',
  'estrela do mar',
  'peixe boi',
  'peixe espada',
  'peixe palhaco',
  'pe de cabra',
  'pe de moleque',
  'pe de pato',
  'porta retrato',
  'porta copos',
  'porta malas',
  'porta chaves',
  'porta joias',
  'porta moedas',
  'porta luvas',
  'saca rolhas',
  'quebra cabeca',
  'roda gigante',
  'montanha russa',
  'algodao doce',
  'batata frita',
  'pica pau',
  'joao de barro',
  'bem te vi',
  'bicho preguica',
  'mico leao',
  'tatu bola',
  'porco espinho',
  'cobra cega',
  'louva a deus',
  'vaga lume',
  'maria fumaca',
  'meia noite',
  'meio dia',
  'olho magico',
  'boca de lobo',
  'bola de neve',
  'bola de cristal',
  'lua de mel',
  'caixa dagua',
  'agua viva',
  'erva doce',
  'erva mate',
  'couve flor',
  'fruta pao',
  'cana de acucar',
  'copo de leite',
  'dente de leao',
  'pe de meia',
  'guarda chuvas',
  'rodas gigantes',
  'montanhas russas',
  'beija flores',
  'cachorros quentes',
  'batatas fritas',
  'estrelas do mar',
  'cavalos marinhos',
]);

/** Words ending in -inho/-inha that are standalone nouns, NOT diminutives */
const NOT_DIMINUTIVE = new Set([
  'vinho',
  'ninho',
  'caminho',
  'espinho',
  'vizinho',
  'vizinha',
  'farinha',
  'galinha',
  'sardinha',
  'sobrinha',
  'sobrinho',
  'madrinha',
  'padrinho',
  'rainha',
  'cozinha',
  'carinho',
  'moinho',
  'bainha',
  'linha',
  'pinha',
  'espinha',
  'marinho',
  'marinha',
  'pergaminho',
  'golfinho',
  'pinguim',
  'tangerina',
  'campainha',
  'latinha',
]);

/** Words ending in -ao/-ona that are standalone nouns, NOT augmentatives */
const NOT_AUGMENTATIVE = new Set([
  'balao',
  'limao',
  'aviao',
  'feijao',
  'coracao',
  'sabao',
  'camarao',
  'macarrao',
  'botao',
  'cartao',
  'fogao',
  'salao',
  'chao',
  'cao',
  'pao',
  'mao',
  'leao',
  'dragao',
  'pavao',
  'melao',
  'mamao',
  'violao',
  'caixao',
  'caminhao',
  'portao',
  'calcao',
  'cordao',
  'escorpiao',
  'tubarao',
  'furacao',
  'vulcao',
  'algodao',
  'colchao',
  'papelao',
  'cidadao',
  'campeao',
  'capitao',
  'ladrao',
  'peao',
  'piao',
  'leilao',
  'estacao',
  'canhao',
  'pavilhao',
  'lampiao',
  'galao',
  'salmao',
  'pimentao',
  'pinhao',
  'vagao',
  'irmao',
  'grao',
  'sotao',
  'orgao',
  'orfao',
  'bencao',
  'coroa',
  'corona',
  'lona',
  'zona',
  'dona',
  'sanfona',
  'poltrona',
  'carona',
  'azeitona',
]);

/** Words ending in -s that are invariant in singular/plural */
const INVARIANT_S = new Set([
  'lapis',
  'onibus',
  'tenis',
  'oculos',
  'atlas',
  'virus',
  'cactus',
  'cais',
  'pires',
  'torax',
  'oasis',
  'arco iris',
]);

// Lazy singleton fast reverse-SFX Hunspell PT-BR dictionary (~230ms init, <0.3ms/query)
interface SfxRule {
  flag: string;
  strip: string;
  cond: RegExp | null;
}

interface PtDictionary {
  dicMap: Map<string, string>;
  unaccentedDicMap: Map<string, string>;
  sfxByAdd: Map<string, SfxRule[]>;
  unaccentedSfxByAdd: Map<string, SfxRule[]>;
}

let cachedDict: PtDictionary | null = null;

function stripDiacriticsLower(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function getPtDictionary(): PtDictionary {
  if (cachedDict) return cachedDict;

  const affText = Buffer.from(dictionaryPt.aff).toString('utf8');
  const dicText = Buffer.from(dictionaryPt.dic).toString('utf8');

  const sfxByAdd = new Map<string, SfxRule[]>();
  const unaccentedSfxByAdd = new Map<string, SfxRule[]>();

  for (const line of affText.split(/\r?\n/)) {
    if (!line.startsWith('SFX ')) continue;
    const parts = line.trim().split(/\s+/);
    if (parts.length < 5) continue;
    const flag = parts[1]!;
    const stripRaw = parts[2]!;
    const addRaw = parts[3]!;
    const condRaw = parts[4]!;
    if (addRaw === 'Y' || addRaw === 'N') continue;

    const addPart = addRaw.split('/')[0] ?? '';
    if (addPart.includes('-')) continue;
    const add = addPart === '0' ? '' : addPart.toLowerCase();
    const strip = stripRaw === '0' ? '' : stripRaw.toLowerCase();

    let cond: RegExp | null = null;
    let unaccentedCond: RegExp | null = null;
    if (condRaw && condRaw !== '.') {
      try {
        cond = new RegExp(`${condRaw}$`, 'i');
        unaccentedCond = new RegExp(`${stripDiacriticsLower(condRaw)}$`, 'i');
      } catch {
        continue;
      }
    }

    const rule: SfxRule = { flag, strip, cond };
    const existing = sfxByAdd.get(add);
    if (existing) existing.push(rule);
    else sfxByAdd.set(add, [rule]);

    const uAdd = stripDiacriticsLower(add);
    const uRule: SfxRule = {
      flag,
      strip: stripDiacriticsLower(strip),
      cond: unaccentedCond,
    };
    const uExisting = unaccentedSfxByAdd.get(uAdd);
    if (uExisting) uExisting.push(uRule);
    else unaccentedSfxByAdd.set(uAdd, [uRule]);
  }

  const dicMap = new Map<string, string>();
  const unaccentedDicMap = new Map<string, string>();
  const dicLines = dicText.split(/\r?\n/);

  for (let i = 1; i < dicLines.length; i++) {
    const raw = dicLines[i];
    if (!raw) continue;
    const slashIdx = raw.indexOf('/');
    const word = (slashIdx >= 0 ? raw.slice(0, slashIdx) : raw).trim().toLowerCase();
    if (!word || word.length < 2) continue;
    const flags = slashIdx >= 0 ? raw.slice(slashIdx + 1).trim() : '';

    const prev = dicMap.get(word);
    dicMap.set(word, prev ? prev + flags : flags);

    const uWord = stripDiacriticsLower(word);
    const uPrev = unaccentedDicMap.get(uWord);
    unaccentedDicMap.set(uWord, uPrev ? uPrev + flags : flags);
  }

  cachedDict = { dicMap, unaccentedDicMap, sfxByAdd, unaccentedSfxByAdd };
  return cachedDict;
}

function checkDictWithSfx(
  word: string,
  map: Map<string, string>,
  sfxMap: Map<string, SfxRule[]>,
): boolean {
  if (map.has(word)) return true;
  const maxAdd = Math.min(word.length - 1, 8);
  for (let len = 0; len <= maxAdd; len++) {
    const suffix = len === 0 ? '' : word.slice(word.length - len);
    const rules = sfxMap.get(suffix);
    if (!rules) continue;
    const stem = len === 0 ? word : word.slice(0, word.length - len);
    for (const r of rules) {
      const cand = stem + r.strip;
      const flags = map.get(cand);
      if (flags && flags.includes(r.flag) && (!r.cond || r.cond.test(cand))) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Checks whether a single word is a valid Portuguese word in dictionary-pt (Vero)
 * using reverse-SFX lookup (~0.25ms per query, supporting both accented and unaccented input).
 */
export function isValidPtWord(displayWord: string, normalizedToken?: string): boolean {
  const dict = getPtDictionary();
  const trimmed = displayWord.trim();
  if (!trimmed) return false;

  const lower = trimmed.toLowerCase();
  if (checkDictWithSfx(lower, dict.dicMap, dict.sfxByAdd)) {
    return true;
  }

  // Only fall back to accent-insensitive lookup when the player omitted accents altogether;
  // if they explicitly typed diacritics (e.g. "chícara"), do not match unrelated unaccented verbs.
  const norm = normalizedToken ?? normalizeWordKey(trimmed);
  if (norm && lower === norm && checkDictWithSfx(norm, dict.unaccentedDicMap, dict.unaccentedSfxByAdd)) {
    return true;
  }

  return false;
}

/** Generates conservative Portuguese singular base candidates for a normalized token */
export function getSingularCandidates(token: string): Set<string> {
  const out = new Set<string>([token]);
  if (token.length < 4 || INVARIANT_S.has(token)) return out;

  if (token.endsWith('oes') || token.endsWith('aes') || token.endsWith('aos')) {
    out.add(token.slice(0, -3) + 'ao');
  }
  if (token.endsWith('eis') && token.length >= 5) {
    out.add(token.slice(0, -3) + 'el');
  }
  if (token.endsWith('ois') && token.length >= 5) {
    out.add(token.slice(0, -3) + 'ol');
  }
  if (token.endsWith('ais') && token.length >= 5) {
    out.add(token.slice(0, -3) + 'al');
  }
  if (token.endsWith('uis') && token.length >= 5) {
    out.add(token.slice(0, -3) + 'ul');
  }
  if (token.endsWith('is') && token.length >= 5) {
    out.add(token.slice(0, -2) + 'il');
  }
  if (token.endsWith('ns') && token.length >= 4) {
    out.add(token.slice(0, -2) + 'm');
  }
  if (
    (token.endsWith('res') || token.endsWith('zes') || token.endsWith('ses')) &&
    token.length >= 5
  ) {
    out.add(token.slice(0, -2));
  }
  if (token.endsWith('s') && !token.endsWith('ss')) {
    out.add(token.slice(0, -1));
  }

  return out;
}

/** Generates conservative base forms by stripping PT-BR diminutives/augmentatives */
export function getMorphologyRoots(token: string): Set<string> {
  const singulars = getSingularCandidates(token);
  const roots = new Set<string>(singulars);

  for (const word of singulars) {
    // Diminutives: -zinho / -zinha
    if ((word.endsWith('zinho') || word.endsWith('zinha')) && word.length >= 7) {
      const stem = word.slice(0, -5);
      if (stem.length >= 2) {
        roots.add(stem);
        if (stem.endsWith('r') || stem.endsWith('l') || stem.endsWith('ao')) {
          roots.add(stem);
        }
      }
    }

    // Diminutives: -inho / -inha (respecting gender so bolinha -> bola, bolinho -> bolo)
    if (!NOT_DIMINUTIVE.has(word) && word.length >= 6) {
      if (word.endsWith('quinho')) {
        roots.add(word.slice(0, -6) + 'co');
      } else if (word.endsWith('quinha')) {
        roots.add(word.slice(0, -6) + 'ca');
      } else if (word.endsWith('guinho')) {
        roots.add(word.slice(0, -6) + 'go');
      } else if (word.endsWith('guinha')) {
        roots.add(word.slice(0, -6) + 'ga');
      } else if (word.endsWith('cinho')) {
        roots.add(word.slice(0, -5) + 'co');
      } else if (word.endsWith('cinha')) {
        roots.add(word.slice(0, -5) + 'ca');
      } else if (word.endsWith('inho')) {
        const stem = word.slice(0, -4);
        if (stem.length >= 3) {
          roots.add(stem);
          roots.add(stem + 'o');
          roots.add(stem + 'e');
        }
      } else if (word.endsWith('inha')) {
        const stem = word.slice(0, -4);
        if (stem.length >= 3) {
          roots.add(stem);
          roots.add(stem + 'a');
          roots.add(stem + 'e');
        }
      }
    }

    // Augmentatives: -zao / -zona / -ao / -ona
    if (!NOT_AUGMENTATIVE.has(word)) {
      if (word.endsWith('zao') && word.length >= 5) {
        const stem = word.slice(0, -3);
        if (stem.length >= 2) roots.add(stem);
      } else if (word.endsWith('zona') && word.length >= 6) {
        const stem = word.slice(0, -4);
        if (stem.length >= 2) {
          roots.add(stem);
          roots.add(stem + 'a');
        }
      } else if (word.endsWith('ao') && word.length >= 5) {
        const stem = word.slice(0, -2);
        if (stem.length >= 3) {
          roots.add(stem);
          roots.add(stem + 'o');
          roots.add(stem + 'a');
          roots.add(stem + 'e');
        }
      } else if (word.endsWith('ona') && word.length >= 6) {
        const stem = word.slice(0, -3);
        if (stem.length >= 3) {
          roots.add(stem);
          roots.add(stem + 'a');
          roots.add(stem + 'e');
        }
      }
    }
  }

  return roots;
}

/** High-precision PT-BR phonetic key for classic spelling confusions */
export function phoneticKeyPt(normalizedToken: string): string {
  let s = normalizedToken;
  if (!s) return '';
  // Silent initial h
  s = s.replace(/^h+/, '');
  // Classic Portuguese sound equivalences
  s = s.replace(/ch/g, 'x');
  s = s.replace(/qu(?=[ei])/g, 'k');
  s = s.replace(/gu(?=[ei])/g, 'g');
  s = s.replace(/sc(?=[ei])/g, 's');
  s = s.replace(/c(?=[ei])/g, 's');
  s = s.replace(/c/g, 'k');
  s = s.replace(/g(?=[ei])/g, 'j');
  s = s.replace(/ss/g, 's');
  s = s.replace(/z/g, 's');
  s = s.replace(/rr/g, 'r');
  s = s.replace(/m(?=[pb])/g, 'n');
  s = s.replace(/y/g, 'i');
  s = s.replace(/w/g, 'v');
  // Collapse consecutive identical letters
  s = s.replace(/(.)\1+/g, '$1');
  return s;
}

/** Optimal String Alignment / Damerau-Levenshtein edit distance */
export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const d: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) d[i]![0] = i;
  for (let j = 0; j <= n; j++) d[0]![j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        d[i - 1]![j]! + 1,
        d[i]![j - 1]! + 1,
        d[i - 1]![j - 1]! + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, d[i - 2]![j - 2]! + cost);
      }
      d[i]![j] = val;
    }
  }
  return d[m]![n]!;
}

function setsIntersect(a: Set<string>, b: Set<string>): boolean {
  for (const item of a) {
    if (b.has(item)) return true;
  }
  return false;
}

function extractContentTokens(normalizedPhrase: string): string[] {
  const parts = normalizedPhrase.split(' ').filter(Boolean);
  const filtered = parts.filter((t, idx) => idx === 0 || !PT_STOPWORDS.has(t));
  return filtered.length > 0 ? filtered : parts;
}

function areSingleTokensPluralOrMorph(
  tokA: string,
  tokB: string,
): SimilarityMatch | null {
  if (tokA === tokB) {
    return { reason: 'PLURAL', reasonLabel: 'Plural / singular' };
  }
  const singA = getSingularCandidates(tokA);
  const singB = getSingularCandidates(tokB);
  if (setsIntersect(singA, singB)) {
    return { reason: 'PLURAL', reasonLabel: 'Plural / singular' };
  }
  const morphA = getMorphologyRoots(tokA);
  const morphB = getMorphologyRoots(tokB);
  if (setsIntersect(morphA, morphB)) {
    return { reason: 'MORPHOLOGY', reasonLabel: 'Diminutivo / aumentativo' };
  }
  return null;
}

/**
 * Evaluates whether two non-identical Portuguese words/phrases are likely
 * variations of the same object (plurals, diminutives/augmentatives,
 * compound head-noun refinements, phonetic confusions, or dictionary-guarded typos).
 *
 * Returns null for exact matches (handled separately) and unrelated words.
 */
export function assessWordSimilarity(
  displayA: string,
  displayB: string,
): SimilarityMatch | null {
  const normA = normalizeWordKey(displayA);
  const normB = normalizeWordKey(displayB);
  if (!normA || !normB || normA === normB) return null;

  const tokensA = extractContentTokens(normA);
  const tokensB = extractContentTokens(normB);
  if (tokensA.length === 0 || tokensB.length === 0) return null;

  // 1. Multi-word exact token-by-token plural/morphology (e.g. "rodas gigantes" vs "roda gigante")
  if (tokensA.length > 1 && tokensA.length === tokensB.length) {
    let allClose = true;
    let sawMorph = false;
    for (let i = 0; i < tokensA.length; i++) {
      const m = areSingleTokensPluralOrMorph(tokensA[i]!, tokensB[i]!);
      if (!m) {
        allClose = false;
        break;
      }
      if (m.reason === 'MORPHOLOGY') sawMorph = true;
    }
    if (allClose) {
      return sawMorph
        ? { reason: 'MORPHOLOGY', reasonLabel: 'Variação da mesma palavra' }
        : { reason: 'PLURAL', reasonLabel: 'Plural / singular' };
    }
  }

  // 2. Compound head-noun match (e.g. "roda" vs "roda da bicicleta", "rodinha" vs "roda da bicicleta")
  if (tokensA.length !== tokensB.length) {
    const isIndivisibleA = INDIVISIBLE_COMPOUNDS.has(normA);
    const isIndivisibleB = INDIVISIBLE_COMPOUNDS.has(normB);
    if (!isIndivisibleA && !isIndivisibleB) {
      const headA = tokensA[0]!;
      const headB = tokensB[0]!;
      if (headA.length >= 3 && headB.length >= 3) {
        const headMatch = areSingleTokensPluralOrMorph(headA, headB);
        if (headMatch) {
          return { reason: 'COMPOUND_HEAD', reasonLabel: 'Mesmo núcleo' };
        }
      }
    }
    return null;
  }

  // Remaining rules apply to single-word pairs
  if (tokensA.length !== 1 || tokensB.length !== 1) return null;

  const tokA = tokensA[0]!;
  const tokB = tokensB[0]!;

  // 3. Plural & Diminutive / Augmentative
  const morphMatch = areSingleTokensPluralOrMorph(tokA, tokB);
  if (morphMatch) return morphMatch;

  // Guard phonetic & edit-distance checks with the PT-BR dictionary to crush false positives:
  // If BOTH words are valid distinct Portuguese words (e.g. "bola" vs "bolo", "pato" vs "gato",
  // "cesta" vs "sexta", "porta" vs "porca"), do NOT flag them as typos!
  const validA = isValidPtWord(displayA, tokA);
  const validB = isValidPtWord(displayB, tokB);
  const bothValidDistinct = validA && validB;

  if (bothValidDistinct) {
    return null;
  }

  const minLen = Math.min(tokA.length, tokB.length);

  // 4. PT-BR phonetic confusion (e.g. "abacaxi" vs "abacachi", "tesoura" vs "tezoura", "girasol" vs "girassol")
  if (minLen >= 4 && phoneticKeyPt(tokA) === phoneticKeyPt(tokB)) {
    return { reason: 'PHONETIC_TYPO', reasonLabel: 'Grafia parecida' };
  }

  // 5. Damerau-Levenshtein typo check (calibrated by length + dictionary-guarded)
  if (minLen >= 5) {
    const maxDist = minLen >= 8 ? 2 : 1;
    const dist = damerauLevenshtein(tokA, tokB);
    if (dist <= maxDist) {
      // Extra guard: first letter matches in Vibe-Foco anyway, require length delta <= maxDist
      if (Math.abs(tokA.length - tokB.length) <= maxDist) {
        return { reason: 'TYPO', reasonLabel: 'Possível erro de digitação' };
      }
    }
  }

  return null;
}

/**
 * Stage 1A: Finds suspected duplicate/variant pairs inside each team's own list.
 * Only compares non-blocked words where at least one word is still PENDING.
 */
export function findSameTeamTriagePairs(
  wordsAOrLists: SubmittedWord[] | SubmittedWord[][],
  wordsB?: SubmittedWord[],
): TriagePair[] {
  const teamLists: SubmittedWord[][] =
    wordsB !== undefined
      ? [wordsAOrLists as SubmittedWord[], wordsB]
      : (wordsAOrLists as SubmittedWord[][]);

  const pairs: TriagePair[] = [];

  const scanTeam = (list: SubmittedWord[]) => {
    for (let i = 0; i < list.length; i++) {
      const a = list[i]!;
      if (a.status === 'BLOCKED') continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j]!;
        if (b.status === 'BLOCKED') continue;
        if (a.status !== 'PENDING' && b.status !== 'PENDING') continue;

        const match = assessWordSimilarity(a.displayText, b.displayText);
        if (match) {
          pairs.push({
            id: generateId('tr'),
            kind: 'SAME_TEAM',
            wordAId: a.id,
            wordBId: b.id,
            teamA: a.teamId,
            teamB: b.teamId,
            reason: match.reason,
            reasonLabel: match.reasonLabel,
          });
        }
      }
    }
  };

  for (const list of teamLists) {
    scanTeam(list);
  }
  return pairs;
}

/**
 * Stage 1B: Finds suspected equivalent pairs across any two distinct teams
 * among non-blocked, non-already-matched words.
 */
export function findCrossTeamTriagePairs(
  wordsAOrLists: SubmittedWord[] | SubmittedWord[][],
  wordsB?: SubmittedWord[],
): TriagePair[] {
  const teamLists: SubmittedWord[][] =
    wordsB !== undefined
      ? [wordsAOrLists as SubmittedWord[], wordsB]
      : (wordsAOrLists as SubmittedWord[][]);

  const pairs: TriagePair[] = [];
  const seenKeyPairs = new Set<string>();

  for (let ti = 0; ti < teamLists.length; ti++) {
    const listA = teamLists[ti]!;
    for (let tj = ti + 1; tj < teamLists.length; tj++) {
      const listB = teamLists[tj]!;
      for (const a of listA) {
        if (a.status === 'BLOCKED' || a.autoConfirmedMatch) continue;
        for (const b of listB) {
          if (b.status === 'BLOCKED' || b.autoConfirmedMatch) continue;
          if (a.normalizedKey === b.normalizedKey) continue;

          // Deduplicate by unordered normalizedKey pair so 3-4 team rooms never ask the Host twice
          // about the same pair of normalized words (resolveTriagePair unifies transitively by key).
          const pairKey =
            a.normalizedKey < b.normalizedKey
              ? `${a.normalizedKey}::${b.normalizedKey}`
              : `${b.normalizedKey}::${a.normalizedKey}`;
          if (seenKeyPairs.has(pairKey)) continue;

          const match = assessWordSimilarity(a.displayText, b.displayText);
          if (match) {
            seenKeyPairs.add(pairKey);
            pairs.push({
              id: generateId('tr'),
              kind: 'CROSS_TEAM',
              wordAId: a.id,
              wordBId: b.id,
              teamA: a.teamId,
              teamB: b.teamId,
              reason: match.reason,
              reasonLabel: match.reasonLabel,
            });
          }
        }
      }
    }
  }

  return pairs;
}
