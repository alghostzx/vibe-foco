export const ALL_TEAM_IDS = ['A', 'B', 'C', 'D'] as const;
export const MIN_TEAMS = 2;
export const MAX_TEAMS = 4;

export function getActiveTeamIds(source?: { activeTeamIds?: readonly ('A' | 'B' | 'C' | 'D')[] } | null): ('A' | 'B' | 'C' | 'D')[] {
  const raw = source?.activeTeamIds;
  if (Array.isArray(raw) && raw.length >= MIN_TEAMS) {
    const valid = raw.filter(
      (id): id is 'A' | 'B' | 'C' | 'D' => id === 'A' || id === 'B' || id === 'C' || id === 'D',
    );
    if (valid.length >= MIN_TEAMS) return [...valid];
  }
  return ['A', 'B'];
}

export const ROOM_CODE_LENGTH = 6;
/** Ambiguity-free alphanumeric alphabet (excludes 0/O, 1/I/L) */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export const FULL_ALPHABET = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z',
] as const;

export const EXCLUDED_RANDOM_LETTERS = new Set<string>(['K', 'W', 'Y']);

export const DEFAULT_DRAW_ALPHABET = FULL_ALPHABET.filter(
  (l) => !EXCLUDED_RANDOM_LETTERS.has(l),
);

/** Letters commonly skipped in casual PT-BR rounds (rare / low-yield letters) */
export const HARD_RANDOM_LETTERS = new Set<string>(['H', 'K', 'Q', 'U', 'V', 'W', 'X', 'Y', 'Z']);

export const EASY_DRAW_ALPHABET = FULL_ALPHABET.filter(
  (l) => !HARD_RANDOM_LETTERS.has(l),
);

const FULL_ALPHABET_SET = new Set<string>(FULL_ALPHABET);

/**
 * Normalizes a custom letter pool into a sorted, deduplicated list of A-Z letters.
 * Falls back to `DEFAULT_DRAW_ALPHABET` if input is absent or contains zero valid letters.
 */
export function sanitizeAllowedLetters(input?: unknown): string[] {
  if (!Array.isArray(input)) {
    return [...DEFAULT_DRAW_ALPHABET];
  }
  const picked = new Set<string>();
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const upper = item.trim().toUpperCase();
    if (FULL_ALPHABET_SET.has(upper)) {
      picked.add(upper);
    }
  }
  if (picked.size === 0) {
    return [...DEFAULT_DRAW_ALPHABET];
  }
  return FULL_ALPHABET.filter((l) => picked.has(l));
}

export const MAX_WORD_LENGTH = 25;
export const MAX_PLAYER_NAME_LENGTH = 24;
export const MAX_TEAM_NAME_LENGTH = 32;
export const MAX_PLAYERS_PER_DEVICE = 8;
export const MAX_HOUSE_RULES_LENGTH = 400;

export const DEFAULT_HOUSE_RULES_LINES: readonly string[] = [
  'Plural, diminutivo/aumentativo e gírias são combinados entre vocês',
  'Acentos e hífens são normalizados automaticamente',
  'Palavras iguais entre equipes entram em colisão!',
] as const;

export const DEFAULT_HOUSE_RULES_TEXT = DEFAULT_HOUSE_RULES_LINES.join('\n');

export function parseHouseRulesLines(rawText?: string): string[] {
  const source = rawText === undefined ? DEFAULT_HOUSE_RULES_TEXT : rawText;
  return source
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/^[•\-*]\s*/, '').trim())
    .filter(Boolean);
}

export const MIN_ROUND_SECONDS = 30;
export const MAX_ROUND_SECONDS = 300;
export const DEFAULT_ROUND_SECONDS = 120;
export const ROUND_DURATION_PRESETS = [60, 90, 120, 180] as const;

export const MIN_VOTING_DEVICES = 3;
export const MAX_VOTING_PEOPLE_RATIO = 2;
export const MIN_WHERE_IS_THRESHOLD = 1;
export const MAX_WHERE_IS_THRESHOLD = 5;
export const DEFAULT_WHERE_IS_THRESHOLD = 2;
export const VOTING_EARLY_MAJORITY_DELAY_MS = 10_000;
export const VOTING_HARD_TIMEOUT_MS = 30_000;
export const VOTING_LOCATE_TIMEOUT_MS = 15_000;
export const VOTING_LOCATE_REVEAL_MIN_DELAY_MS = 900;
export const VOTING_LOCATE_REVEAL_MAX_DELAY_MS = 1_500;
export const VOTING_VERDICT_HOLD_MS = 1_600;

export const FACTORY_DEFAULT_ROOM_SETTINGS = {
  houseRulesText: DEFAULT_HOUSE_RULES_TEXT,
  showRulesReminder: true,
  roundDurationSeconds: DEFAULT_ROUND_SECONDS,
  scoringMode: 'total_points' as const,
  wordScoringMode: 'standard_1_0' as const,
  votingModeEnabled: false,
  whereIsThreshold: DEFAULT_WHERE_IS_THRESHOLD,
  showTeamWordsInVotingMode: false,
  allowedLetters: [...DEFAULT_DRAW_ALPHABET] as string[],
};

export function sanitizeDefaultRoomSettings(
  input?: {
    houseRulesText?: unknown;
    showRulesReminder?: unknown;
    roundDurationSeconds?: unknown;
    scoringMode?: unknown;
    wordScoringMode?: unknown;
    votingModeEnabled?: unknown;
    whereIsThreshold?: unknown;
    showTeamWordsInVotingMode?: unknown;
    allowedLetters?: unknown;
  } | null,
): {
  houseRulesText: string;
  showRulesReminder: boolean;
  roundDurationSeconds: number;
  scoringMode: 'total_points' | 'round_wins';
  wordScoringMode: 'standard_1_0' | 'classic_5_1';
  votingModeEnabled: boolean;
  whereIsThreshold: number;
  showTeamWordsInVotingMode: boolean;
  allowedLetters: string[];
} {
  const rawRules =
    typeof input?.houseRulesText === 'string'
      ? input.houseRulesText.replace(/\r\n/g, '\n').slice(0, MAX_HOUSE_RULES_LENGTH)
      : FACTORY_DEFAULT_ROOM_SETTINGS.houseRulesText;

  const showRulesReminder =
    typeof input?.showRulesReminder === 'boolean'
      ? input.showRulesReminder
      : FACTORY_DEFAULT_ROOM_SETTINGS.showRulesReminder;

  const parsedDuration =
    typeof input?.roundDurationSeconds === 'number' && Number.isFinite(input.roundDurationSeconds)
      ? Math.round(input.roundDurationSeconds)
      : FACTORY_DEFAULT_ROOM_SETTINGS.roundDurationSeconds;
  const roundDurationSeconds = Math.min(
    MAX_ROUND_SECONDS,
    Math.max(MIN_ROUND_SECONDS, parsedDuration),
  );

  const scoringMode: 'total_points' | 'round_wins' =
    input?.scoringMode === 'round_wins' ? 'round_wins' : 'total_points';

  const wordScoringMode: 'standard_1_0' | 'classic_5_1' =
    input?.wordScoringMode === 'classic_5_1' ? 'classic_5_1' : 'standard_1_0';

  const votingModeEnabled =
    typeof input?.votingModeEnabled === 'boolean'
      ? input.votingModeEnabled
      : FACTORY_DEFAULT_ROOM_SETTINGS.votingModeEnabled;

  const parsedWhereIs =
    typeof input?.whereIsThreshold === 'number' && Number.isFinite(input.whereIsThreshold)
      ? Math.round(input.whereIsThreshold)
      : FACTORY_DEFAULT_ROOM_SETTINGS.whereIsThreshold;
  const whereIsThreshold = Math.min(
    MAX_WHERE_IS_THRESHOLD,
    Math.max(MIN_WHERE_IS_THRESHOLD, parsedWhereIs),
  );

  const showTeamWordsInVotingMode =
    typeof input?.showTeamWordsInVotingMode === 'boolean'
      ? input.showTeamWordsInVotingMode
      : FACTORY_DEFAULT_ROOM_SETTINGS.showTeamWordsInVotingMode;

  const allowedLetters = sanitizeAllowedLetters(input?.allowedLetters);

  return {
    houseRulesText: rawRules,
    showRulesReminder,
    roundDurationSeconds,
    scoringMode,
    wordScoringMode,
    votingModeEnabled,
    whereIsThreshold,
    showTeamWordsInVotingMode,
    allowedLetters,
  };
}

export interface VotingEligibilityResult {
  eligible: boolean;
  reason: string | null;
  deviceCount: number;
  minPeoplePerDevice: number;
  maxPeoplePerDevice: number;
}

/**
 * Validates whether a room's connected devices satisfy Collective Voting Mode requirements:
 * - At least 3 devices in the room
 * - Ratio between fullest device and smallest device <= 2:1 (maxPeople <= minPeople * 2)
 */
export function validateVotingModeEligibility(
  devices: ReadonlyArray<{ playerNames: readonly string[] }>,
): VotingEligibilityResult {
  const deviceCount = devices.length;
  if (deviceCount === 0) {
    return {
      eligible: false,
      reason: `O Modo Votação exige pelo menos ${MIN_VOTING_DEVICES} aparelhos na sala.`,
      deviceCount: 0,
      minPeoplePerDevice: 0,
      maxPeoplePerDevice: 0,
    };
  }
  const counts = devices.map((d) => Math.max(1, d.playerNames.length));
  const minPeoplePerDevice = Math.min(...counts);
  const maxPeoplePerDevice = Math.max(...counts);

  if (deviceCount < MIN_VOTING_DEVICES) {
    return {
      eligible: false,
      reason: `O Modo Votação exige pelo menos ${MIN_VOTING_DEVICES} aparelhos na sala (atual: ${deviceCount}).`,
      deviceCount,
      minPeoplePerDevice,
      maxPeoplePerDevice,
    };
  }

  if (maxPeoplePerDevice > minPeoplePerDevice * MAX_VOTING_PEOPLE_RATIO) {
    return {
      eligible: false,
      reason: `O Modo Votação exige proporção máxima de 2:1 pessoas por aparelho (atual: ${maxPeoplePerDevice}:${minPeoplePerDevice}).`,
      deviceCount,
      minPeoplePerDevice,
      maxPeoplePerDevice,
    };
  }

  return {
    eligible: true,
    reason: null,
    deviceCount,
    minPeoplePerDevice,
    maxPeoplePerDevice,
  };
}

export const COUNTDOWN_SECONDS = 3;
export const GRACE_TIME_MS = 5000;
export const MIN_WORDS_FOR_SPEED_MVP = 3;
export const EMOTE_COOLDOWN_MS = 1200;

export interface TeamColorPalette {
  id: string;
  name: string;
  primary: string;
  secondary: string;
  lightBg: string;
  lightSurface: string;
  lightBorder: string;
  textOnPrimary: string;
  textOnLight: string;
}

export const TEAM_COLORS: readonly TeamColorPalette[] = [
  {
    id: 'teal',
    name: 'Turquesa',
    primary: '#0EA5B7',
    secondary: '#06B6D4',
    lightBg: '#ECFEFF',
    lightSurface: '#CFFAFE',
    lightBorder: '#22D3EE',
    textOnPrimary: '#FFFFFF',
    textOnLight: '#0E4E5A',
  },
  {
    id: 'tangerine',
    name: 'Tangerina',
    primary: '#F97316',
    secondary: '#FB923C',
    lightBg: '#FFF7ED',
    lightSurface: '#FFEDD5',
    lightBorder: '#FB923C',
    textOnPrimary: '#FFFFFF',
    textOnLight: '#7C2D12',
  },
  {
    id: 'magenta',
    name: 'Magenta',
    primary: '#EC4899',
    secondary: '#F472B6',
    lightBg: '#FDF2F8',
    lightSurface: '#FCE7F3',
    lightBorder: '#F472B6',
    textOnPrimary: '#FFFFFF',
    textOnLight: '#831843',
  },
  {
    id: 'cobalt',
    name: 'Azul Royal',
    primary: '#3B82F6',
    secondary: '#60A5FA',
    lightBg: '#EFF6FF',
    lightSurface: '#DBEAFE',
    lightBorder: '#60A5FA',
    textOnPrimary: '#FFFFFF',
    textOnLight: '#1E3A8A',
  },
  {
    id: 'emerald',
    name: 'Esmeralda',
    primary: '#10B981',
    secondary: '#34D399',
    lightBg: '#ECFDF5',
    lightSurface: '#D1FAE5',
    lightBorder: '#34D399',
    textOnPrimary: '#FFFFFF',
    textOnLight: '#064E3B',
  },
  {
    id: 'crimson',
    name: 'Vermelho',
    primary: '#EF4444',
    secondary: '#F87171',
    lightBg: '#FEF2F2',
    lightSurface: '#FEE2E2',
    lightBorder: '#F87171',
    textOnPrimary: '#FFFFFF',
    textOnLight: '#7F1D1D',
  },
  {
    id: 'violet',
    name: 'Roxo',
    primary: '#8B5CF6',
    secondary: '#A78BFA',
    lightBg: '#F5F3FF',
    lightSurface: '#EDE9FE',
    lightBorder: '#A78BFA',
    textOnPrimary: '#FFFFFF',
    textOnLight: '#4C1D95',
  },
  {
    id: 'amber',
    name: 'Dourado',
    primary: '#D97706',
    secondary: '#F59E0B',
    lightBg: '#FFFBEB',
    lightSurface: '#FEF3C7',
    lightBorder: '#FBBF24',
    textOnPrimary: '#FFFFFF',
    textOnLight: '#78350F',
  },
] as const;

export function getTeamColor(colorId: string): TeamColorPalette {
  return TEAM_COLORS.find((c) => c.id === colorId) ?? TEAM_COLORS[0]!;
}

export type TeamNameVibe = 'cool' | 'silly';

type GrammarForm = 'ms' | 'fs' | 'mp' | 'fp';

interface NameCoreSpec {
  id: string;
  text: string;
  form: GrammarForm;
}

type NameModifierSpec =
  | { id: string; kind: 'adj'; ms: string; fs: string; mp: string; fp: string }
  | { id: string; kind: 'phrase'; text: string };

export const COOL_TEAM_NAMES: readonly string[] = [
  'Olhos de Águia',
  'Esquadrão Lupa',
  'Foco Absoluto',
  'Mentes Brilhantes',
  'Caçadores de Detalhes',
  'Falcões Noturnos',
  'Guardiões do Zoom',
  'Mestres da Cena',
  'Detetives de Elite',
  'Tropa da Visão',
  'Radar Infalível',
  'Relâmpagos do Sofá',
  'Oráculo da Sala',
  'Sniper de Palavras',
  'Lendas da Sala',
  'Cérebro Turbo',
  'Vanguarda Focal',
  'Sombra & Astúcia',
] as const;

export const SILLY_TEAM_NAMES: readonly string[] = [
  'Capivaras Míopes',
  'Pombos Detetives',
  'Batatas com Lupa',
  'Tubarões de Pantufa',
  'Gatos Sem Óculos',
  'Calopsitas Caóticas',
  'Pudins Pensantes',
  'Farofeiros do Foco',
  'Patos de Binóculo',
  'Sapos Confusos',
  'Cachorros Caramelo',
  'Pinguins de Chinelo',
  'Nuggets Estrategistas',
  'Clube do Chute',
  'Biscoitos Investigadores',
  'Lhamas Distraídas',
  'Cuscuz Cósmico',
  'Jumentos Geniais',
] as const;

const COOL_NAME_CORES: readonly NameCoreSpec[] = [
  { id: 'falcoes', text: 'Falcões', form: 'mp' },
  { id: 'lobos', text: 'Lobos', form: 'mp' },
  { id: 'tigres', text: 'Tigres', form: 'mp' },
  { id: 'mestres', text: 'Mestres', form: 'mp' },
  { id: 'guardioes', text: 'Guardiões', form: 'mp' },
  { id: 'cacadores', text: 'Caçadores', form: 'mp' },
  { id: 'detetives', text: 'Detetives', form: 'mp' },
  { id: 'estrategistas', text: 'Estrategistas', form: 'mp' },
  { id: 'relampagos', text: 'Relâmpagos', form: 'mp' },
  { id: 'titas', text: 'Titãs', form: 'mp' },
  { id: 'samurais', text: 'Samurais', form: 'mp' },
  { id: 'corsarios', text: 'Corsários', form: 'mp' },
  { id: 'navegantes', text: 'Navegantes', form: 'mp' },
  { id: 'pioneiros', text: 'Pioneiros', form: 'mp' },
  { id: 'genios', text: 'Gênios', form: 'mp' },
  { id: 'oraculos', text: 'Oráculos', form: 'mp' },
  { id: 'dragoes', text: 'Dragões', form: 'mp' },
  { id: 'cavaleiros', text: 'Cavaleiros', form: 'mp' },
  { id: 'agentes', text: 'Agentes', form: 'mp' },
  { id: 'espectros', text: 'Espectros', form: 'mp' },
  { id: 'aguias', text: 'Águias', form: 'fp' },
  { id: 'panteras', text: 'Panteras', form: 'fp' },
  { id: 'lendas', text: 'Lendas', form: 'fp' },
  { id: 'mentes', text: 'Mentes', form: 'fp' },
  { id: 'sombras', text: 'Sombras', form: 'fp' },
  { id: 'fenixes', text: 'Fênixes', form: 'fp' },
  { id: 'valquirias', text: 'Valquírias', form: 'fp' },
  { id: 'estrelas', text: 'Estrelas', form: 'fp' },
  { id: 'tempestades', text: 'Tempestades', form: 'fp' },
  { id: 'laminas', text: 'Lâminas', form: 'fp' },
  { id: 'corujas', text: 'Corujas', form: 'fp' },
  { id: 'sentinelas', text: 'Sentinelas', form: 'fp' },
  { id: 'esquadrao', text: 'Esquadrão', form: 'ms' },
  { id: 'comando', text: 'Comando', form: 'ms' },
  { id: 'cla', text: 'Clã', form: 'ms' },
  { id: 'batalhao', text: 'Batalhão', form: 'ms' },
  { id: 'radar', text: 'Radar', form: 'ms' },
  { id: 'nucleo', text: 'Núcleo', form: 'ms' },
  { id: 'imperio', text: 'Império', form: 'ms' },
  { id: 'tropa', text: 'Tropa', form: 'fs' },
  { id: 'vanguarda', text: 'Vanguarda', form: 'fs' },
  { id: 'ordem', text: 'Ordem', form: 'fs' },
  { id: 'alianca', text: 'Aliança', form: 'fs' },
  { id: 'legiao', text: 'Legião', form: 'fs' },
  { id: 'brigada', text: 'Brigada', form: 'fs' },
];

const COOL_NAME_MODIFIERS: readonly NameModifierSpec[] = [
  { id: 'noturno', kind: 'adj', ms: 'Noturno', fs: 'Noturna', mp: 'Noturnos', fp: 'Noturnas' },
  { id: 'implacavel', kind: 'adj', ms: 'Implacável', fs: 'Implacável', mp: 'Implacáveis', fp: 'Implacáveis' },
  { id: 'absoluto', kind: 'adj', ms: 'Absoluto', fs: 'Absoluta', mp: 'Absolutos', fp: 'Absolutas' },
  { id: 'infalivel', kind: 'adj', ms: 'Infalível', fs: 'Infalível', mp: 'Infalíveis', fp: 'Infalíveis' },
  { id: 'brilhante', kind: 'adj', ms: 'Brilhante', fs: 'Brilhante', mp: 'Brilhantes', fp: 'Brilhantes' },
  { id: 'lendario', kind: 'adj', ms: 'Lendário', fs: 'Lendária', mp: 'Lendários', fp: 'Lendárias' },
  { id: 'dourado', kind: 'adj', ms: 'Dourado', fs: 'Dourada', mp: 'Dourados', fp: 'Douradas' },
  { id: 'estelar', kind: 'adj', ms: 'Estelar', fs: 'Estelar', mp: 'Estelares', fp: 'Estelares' },
  { id: 'supremo', kind: 'adj', ms: 'Supremo', fs: 'Suprema', mp: 'Supremos', fp: 'Supremas' },
  { id: 'audaz', kind: 'adj', ms: 'Audaz', fs: 'Audaz', mp: 'Audazes', fp: 'Audazes' },
  { id: 'veloz', kind: 'adj', ms: 'Veloz', fs: 'Veloz', mp: 'Velozes', fp: 'Velozes' },
  { id: 'preciso', kind: 'adj', ms: 'Preciso', fs: 'Precisa', mp: 'Precisos', fp: 'Precisas' },
  { id: 'invicto', kind: 'adj', ms: 'Invicto', fs: 'Invicta', mp: 'Invictos', fp: 'Invictas' },
  { id: 'sombrio', kind: 'adj', ms: 'Sombrio', fs: 'Sombria', mp: 'Sombrios', fp: 'Sombrias' },
  { id: 'astral', kind: 'adj', ms: 'Astral', fs: 'Astral', mp: 'Astrais', fp: 'Astrais' },
  { id: 'oculto', kind: 'adj', ms: 'Oculto', fs: 'Oculta', mp: 'Ocultos', fp: 'Ocultas' },
  { id: 'soberano', kind: 'adj', ms: 'Soberano', fs: 'Soberana', mp: 'Soberanos', fp: 'Soberanas' },
  { id: 'eletrico', kind: 'adj', ms: 'Elétrico', fs: 'Elétrica', mp: 'Elétricos', fp: 'Elétricas' },
  { id: 'astuto', kind: 'adj', ms: 'Astuto', fs: 'Astuta', mp: 'Astutos', fp: 'Astutas' },
  { id: 'incansavel', kind: 'adj', ms: 'Incansável', fs: 'Incansável', mp: 'Incansáveis', fp: 'Incansáveis' },
  { id: 'carmesim', kind: 'adj', ms: 'Carmesim', fs: 'Carmesim', mp: 'Carmesins', fp: 'Carmesins' },
  { id: 'celeste', kind: 'adj', ms: 'Celeste', fs: 'Celeste', mp: 'Celestes', fp: 'Celestes' },
  { id: 'da_lupa', kind: 'phrase', text: 'da Lupa' },
  { id: 'do_zoom', kind: 'phrase', text: 'do Zoom' },
  { id: 'do_eclipse', kind: 'phrase', text: 'do Eclipse' },
  { id: 'da_neblina', kind: 'phrase', text: 'da Neblina' },
  { id: 'de_obsidiana', kind: 'phrase', text: 'de Obsidiana' },
  { id: 'do_horizonte', kind: 'phrase', text: 'do Horizonte' },
  { id: 'da_aurora', kind: 'phrase', text: 'da Aurora' },
  { id: 'de_platina', kind: 'phrase', text: 'de Platina' },
  { id: 'do_labirinto', kind: 'phrase', text: 'do Labirinto' },
  { id: 'da_visao', kind: 'phrase', text: 'da Visão' },
  { id: 'da_meia_noite', kind: 'phrase', text: 'da Meia-Noite' },
  { id: 'de_jade', kind: 'phrase', text: 'de Jade' },
  { id: 'do_enigma', kind: 'phrase', text: 'do Enigma' },
  { id: 'da_centelha', kind: 'phrase', text: 'da Centelha' },
  { id: 'do_foco', kind: 'phrase', text: 'do Foco' },
  { id: 'do_cometa', kind: 'phrase', text: 'do Cometa' },
  { id: 'de_titanio', kind: 'phrase', text: 'de Titânio' },
  { id: 'do_trovão', kind: 'phrase', text: 'do Trovão' },
];

const SILLY_NAME_CORES: readonly NameCoreSpec[] = [
  { id: 'capivaras', text: 'Capivaras', form: 'fp' },
  { id: 'batatas', text: 'Batatas', form: 'fp' },
  { id: 'calopsitas', text: 'Calopsitas', form: 'fp' },
  { id: 'lhamas', text: 'Lhamas', form: 'fp' },
  { id: 'salsichas', text: 'Salsichas', form: 'fp' },
  { id: 'empadas', text: 'Empadas', form: 'fp' },
  { id: 'coxinhas', text: 'Coxinhas', form: 'fp' },
  { id: 'melancias', text: 'Melancias', form: 'fp' },
  { id: 'girafas', text: 'Girafas', form: 'fp' },
  { id: 'tartarugas', text: 'Tartarugas', form: 'fp' },
  { id: 'formigas', text: 'Formigas', form: 'fp' },
  { id: 'lontras', text: 'Lontras', form: 'fp' },
  { id: 'pipocas', text: 'Pipocas', form: 'fp' },
  { id: 'panquecas', text: 'Panquecas', form: 'fp' },
  { id: 'lagartixas', text: 'Lagartixas', form: 'fp' },
  { id: 'alpacas', text: 'Alpacas', form: 'fp' },
  { id: 'sardinhas', text: 'Sardinhas', form: 'fp' },
  { id: 'tapiocas', text: 'Tapiocas', form: 'fp' },
  { id: 'pombos', text: 'Pombos', form: 'mp' },
  { id: 'tubaroes', text: 'Tubarões', form: 'mp' },
  { id: 'gatos', text: 'Gatos', form: 'mp' },
  { id: 'pudins', text: 'Pudins', form: 'mp' },
  { id: 'patos', text: 'Patos', form: 'mp' },
  { id: 'sapos', text: 'Sapos', form: 'mp' },
  { id: 'pinguins', text: 'Pinguins', form: 'mp' },
  { id: 'nuggets', text: 'Nuggets', form: 'mp' },
  { id: 'biscoitos', text: 'Biscoitos', form: 'mp' },
  { id: 'jabutis', text: 'Jabutis', form: 'mp' },
  { id: 'quatis', text: 'Quatis', form: 'mp' },
  { id: 'tamanduas', text: 'Tamanduás', form: 'mp' },
  { id: 'camaroes', text: 'Camarões', form: 'mp' },
  { id: 'pandas', text: 'Pandas', form: 'mp' },
  { id: 'flamingos', text: 'Flamingos', form: 'mp' },
  { id: 'guaxinins', text: 'Guaxinins', form: 'mp' },
  { id: 'esquilos', text: 'Esquilos', form: 'mp' },
  { id: 'cachorros', text: 'Cachorros', form: 'mp' },
  { id: 'bolinhos', text: 'Bolinhos', form: 'mp' },
  { id: 'caranguejos', text: 'Caranguejos', form: 'mp' },
  { id: 'clube', text: 'Clube', form: 'ms' },
  { id: 'bonde', text: 'Bonde', form: 'ms' },
  { id: 'cuscuz', text: 'Cuscuz', form: 'ms' },
  { id: 'sindicato', text: 'Sindicato', form: 'ms' },
  { id: 'comite', text: 'Comitê', form: 'ms' },
  { id: 'turma', text: 'Turma', form: 'fs' },
  { id: 'gangue', text: 'Gangue', form: 'fs' },
  { id: 'patrulha', text: 'Patrulha', form: 'fs' },
];

const SILLY_NAME_MODIFIERS: readonly NameModifierSpec[] = [
  { id: 'miope', kind: 'adj', ms: 'Míope', fs: 'Míope', mp: 'Míopes', fp: 'Míopes' },
  { id: 'caotico', kind: 'adj', ms: 'Caótico', fs: 'Caótica', mp: 'Caóticos', fp: 'Caóticas' },
  { id: 'confuso', kind: 'adj', ms: 'Confuso', fs: 'Confusa', mp: 'Confusos', fp: 'Confusas' },
  { id: 'distraido', kind: 'adj', ms: 'Distraído', fs: 'Distraída', mp: 'Distraídos', fp: 'Distraídas' },
  { id: 'pensante', kind: 'adj', ms: 'Pensante', fs: 'Pensante', mp: 'Pensantes', fp: 'Pensantes' },
  { id: 'ansioso', kind: 'adj', ms: 'Ansioso', fs: 'Ansiosa', mp: 'Ansiosos', fp: 'Ansiosas' },
  { id: 'desconfiado', kind: 'adj', ms: 'Desconfiado', fs: 'Desconfiada', mp: 'Desconfiados', fp: 'Desconfiadas' },
  { id: 'desastrado', kind: 'adj', ms: 'Desastrado', fs: 'Desastrada', mp: 'Desastrados', fp: 'Desastradas' },
  { id: 'sonolento', kind: 'adj', ms: 'Sonolento', fs: 'Sonolenta', mp: 'Sonolentos', fp: 'Sonolentas' },
  { id: 'dramatico', kind: 'adj', ms: 'Dramático', fs: 'Dramática', mp: 'Dramáticos', fp: 'Dramáticas' },
  { id: 'preguicoso', kind: 'adj', ms: 'Preguiçoso', fs: 'Preguiçosa', mp: 'Preguiçosos', fp: 'Preguiçosas' },
  { id: 'teimoso', kind: 'adj', ms: 'Teimoso', fs: 'Teimosa', mp: 'Teimosos', fp: 'Teimosas' },
  { id: 'fofoqueiro', kind: 'adj', ms: 'Fofoqueiro', fs: 'Fofoqueira', mp: 'Fofoqueiros', fp: 'Fofoqueiras' },
  { id: 'suspeito', kind: 'adj', ms: 'Suspeito', fs: 'Suspeita', mp: 'Suspeitos', fp: 'Suspeitas' },
  { id: 'cosmico', kind: 'adj', ms: 'Cósmico', fs: 'Cósmica', mp: 'Cósmicos', fp: 'Cósmicas' },
  { id: 'turbinado', kind: 'adj', ms: 'Turbinado', fs: 'Turbinada', mp: 'Turbinados', fp: 'Turbinadas' },
  { id: 'rechonchudo', kind: 'adj', ms: 'Rechonchudo', fs: 'Rechonchuda', mp: 'Rechonchudos', fp: 'Rechonchudas' },
  { id: 'desesperado', kind: 'adj', ms: 'Desesperado', fs: 'Desesperada', mp: 'Desesperados', fp: 'Desesperadas' },
  { id: 'genial', kind: 'adj', ms: 'Genial', fs: 'Genial', mp: 'Geniais', fp: 'Geniais' },
  { id: 'malandro', kind: 'adj', ms: 'Malandro', fs: 'Malandra', mp: 'Malandros', fp: 'Malandras' },
  { id: 'curioso', kind: 'adj', ms: 'Curioso', fs: 'Curiosa', mp: 'Curiosos', fp: 'Curiosas' },
  { id: 'de_pantufa', kind: 'phrase', text: 'de Pantufa' },
  { id: 'de_chinelo', kind: 'phrase', text: 'de Chinelo' },
  { id: 'de_binoculo', kind: 'phrase', text: 'de Binóculo' },
  { id: 'sem_oculos', kind: 'phrase', text: 'Sem Óculos' },
  { id: 'com_lupa', kind: 'phrase', text: 'com Lupa' },
  { id: 'do_chute', kind: 'phrase', text: 'do Chute' },
  { id: 'de_pijama', kind: 'phrase', text: 'de Pijama' },
  { id: 'do_sofa', kind: 'phrase', text: 'do Sofá' },
  { id: 'sem_cafe', kind: 'phrase', text: 'Sem Café' },
  { id: 'em_panico', kind: 'phrase', text: 'em Pânico' },
  { id: 'do_zap', kind: 'phrase', text: 'do Zap' },
  { id: 'de_capacete', kind: 'phrase', text: 'de Capacete' },
  { id: 'no_escuro', kind: 'phrase', text: 'no Escuro' },
  { id: 'com_sono', kind: 'phrase', text: 'com Sono' },
  { id: 'de_bone', kind: 'phrase', text: 'de Boné' },
  { id: 'sem_wifi', kind: 'phrase', text: 'Sem Wi-Fi' },
  { id: 'de_cartola', kind: 'phrase', text: 'de Cartola' },
  { id: 'da_padaria', kind: 'phrase', text: 'da Padaria' },
  { id: 'de_regata', kind: 'phrase', text: 'de Regata' },
  { id: 'com_fome', kind: 'phrase', text: 'com Fome' },
  { id: 'de_meia', kind: 'phrase', text: 'de Meia Furada' },
  { id: 'em_chamas', kind: 'phrase', text: 'no Modo Avião' },
];

function pickOne<T>(items: readonly T[], rng: () => number): T {
  const idx = Math.floor(rng() * items.length) % items.length;
  return items[idx]!;
}

function pickTwoDistinct<T>(items: readonly T[], rng: () => number): [T, T] {
  const firstIdx = Math.floor(rng() * items.length) % items.length;
  const secondOffset = 1 + (Math.floor(rng() * (items.length - 1)) % (items.length - 1));
  const secondIdx = (firstIdx + secondOffset) % items.length;
  return [items[firstIdx]!, items[secondIdx]!];
}

function extractNameTokens(name: string): string[] {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 4);
}

function renderComponentName(core: NameCoreSpec, mod: NameModifierSpec): string {
  const suffix = mod.kind === 'phrase' ? mod.text : mod[core.form];
  return `${core.text} ${suffix}`;
}

function generateHybridTeamName(
  vibe: TeamNameVibe,
  rng: () => number,
  blockedCoreIds: ReadonlySet<string>,
  blockedModIds: ReadonlySet<string>,
  blockedTokens: ReadonlySet<string>,
): { name: string; coreId?: string; modId?: string; tokens: string[] } {
  const curated = vibe === 'cool' ? COOL_TEAM_NAMES : SILLY_TEAM_NAMES;
  const cores = vibe === 'cool' ? COOL_NAME_CORES : SILLY_NAME_CORES;
  const mods = vibe === 'cool' ? COOL_NAME_MODIFIERS : SILLY_NAME_MODIFIERS;

  const hasTokenOverlap = (tokens: string[]) => tokens.some((t) => blockedTokens.has(t));

  for (let attempt = 0; attempt < 40; attempt++) {
    // 25% classic curated name, 75% PT-BR combinatorial component generator
    const useCurated = rng() < 0.25;
    if (useCurated) {
      const candidate = pickOne(curated, rng);
      const tokens = extractNameTokens(candidate);
      if (candidate.length <= MAX_TEAM_NAME_LENGTH && !hasTokenOverlap(tokens)) {
        return { name: candidate, tokens };
      }
      continue;
    }

    const core = pickOne(cores, rng);
    if (blockedCoreIds.has(core.id)) continue;
    const mod = pickOne(mods, rng);
    if (blockedModIds.has(mod.id)) continue;

    const candidate = renderComponentName(core, mod);
    if (candidate.length > MAX_TEAM_NAME_LENGTH) continue;
    const tokens = extractNameTokens(candidate);
    if (hasTokenOverlap(tokens)) continue;

    return { name: candidate, coreId: core.id, modId: mod.id, tokens };
  }

  // Deterministic fallback guaranteed distinct
  const [fallbackA, fallbackB] = pickTwoDistinct(curated, rng);
  const chosen = hasTokenOverlap(extractNameTokens(fallbackA)) ? fallbackB : fallbackA;
  return { name: chosen, tokens: extractNameTokens(chosen) };
}

/**
 * Generates a matched pair of team names (both 'cool' or both 'silly', never mixed),
 * guaranteeing zero overlap of core nouns, modifiers, or significant words between A and B.
 */
export function pickTeamNamePair(
  rng: () => number = Math.random,
  forcedVibe?: TeamNameVibe,
): {
  vibe: TeamNameVibe;
  teamA: string;
  teamB: string;
} {
  const vibe: TeamNameVibe = forcedVibe ?? (rng() < 0.5 ? 'cool' : 'silly');
  const first = generateHybridTeamName(vibe, rng, new Set(), new Set(), new Set());
  const blockedCores = new Set<string>(first.coreId ? [first.coreId] : []);
  const blockedMods = new Set<string>(first.modId ? [first.modId] : []);
  const blockedTokens = new Set<string>(first.tokens);
  const second = generateHybridTeamName(vibe, rng, blockedCores, blockedMods, blockedTokens);

  return {
    vibe,
    teamA: first.name,
    teamB: second.name,
  };
}

export function pickInitialTeamsConfig(rng: () => number = Math.random): {
  vibe: TeamNameVibe;
  teamA: { name: string; colorId: string };
  teamB: { name: string; colorId: string };
} {
  const names = pickTeamNamePair(rng);
  const [colorA, colorB] = pickTwoDistinct(TEAM_COLORS, rng);
  return {
    vibe: names.vibe,
    teamA: { name: names.teamA, colorId: colorA.id },
    teamB: { name: names.teamB, colorId: colorB.id },
  };
}

/**
 * Infers whether existing team names belong to the 'cool' or 'silly' vibe (useful after a Host
 * rerolls names in Lobby), falling back to the room's stored vibe.
 */
export function inferTeamNameVibe(
  existingNames: readonly string[],
  fallback: TeamNameVibe = 'cool',
): TeamNameVibe {
  const coolSet = new Set(COOL_TEAM_NAMES.map((n) => n.toLowerCase()));
  const sillySet = new Set(SILLY_TEAM_NAMES.map((n) => n.toLowerCase()));
  const coolCores = new Set(COOL_NAME_CORES.map((c) => c.text.toLowerCase()));
  const sillyCores = new Set(SILLY_NAME_CORES.map((c) => c.text.toLowerCase()));

  let coolScore = 0;
  let sillyScore = 0;
  for (const raw of existingNames) {
    const lower = raw.trim().toLowerCase();
    if (coolSet.has(lower)) coolScore += 2;
    if (sillySet.has(lower)) sillyScore += 2;
    for (const c of coolCores) {
      if (lower.startsWith(`${c} `)) coolScore += 1;
    }
    for (const s of sillyCores) {
      if (lower.startsWith(`${s} `)) sillyScore += 1;
    }
  }
  if (sillyScore > coolScore) return 'silly';
  if (coolScore > sillyScore) return 'cool';
  return fallback;
}

/**
 * Picks a fresh random color (unused by existing teams) and a random team name matching the
 * room's vibe ('cool' or 'silly') without repeating words from existing teams.
 */
export function pickAdditionalTeamConfig(
  vibe: TeamNameVibe,
  existingNames: readonly string[],
  existingColorIds: readonly string[],
  rng: () => number = Math.random,
): { name: string; colorId: string } {
  const blockedTokens = new Set<string>();
  const existingLower = new Set<string>();
  for (const name of existingNames) {
    existingLower.add(name.trim().toLowerCase());
    for (const tok of extractNameTokens(name)) {
      blockedTokens.add(tok);
    }
  }

  let pickedName = '';
  for (let attempt = 0; attempt < 20; attempt++) {
    const generated = generateHybridTeamName(vibe, rng, new Set(), new Set(), blockedTokens);
    if (!existingLower.has(generated.name.trim().toLowerCase())) {
      pickedName = generated.name;
      break;
    }
  }
  if (!pickedName) {
    const curated = vibe === 'cool' ? COOL_TEAM_NAMES : SILLY_TEAM_NAMES;
    const unused = curated.filter((n) => !existingLower.has(n.trim().toLowerCase()));
    pickedName = unused.length > 0 ? pickOne(unused, rng) : pickOne(curated, rng);
  }

  const usedColors = new Set(existingColorIds);
  const availableColors = TEAM_COLORS.filter((c) => !usedColors.has(c.id));
  const chosenColor = availableColors.length > 0 ? pickOne(availableColors, rng) : pickOne(TEAM_COLORS, rng);

  return {
    name: pickedName,
    colorId: chosenColor.id,
  };
}

export interface DeviceIconOption {
  id: string;
  emoji: string;
  label: string;
}

export const DEVICE_ICONS: readonly DeviceIconOption[] = [
  { id: 'fox', emoji: '🦊', label: 'Raposa' },
  { id: 'octopus', emoji: '🐙', label: 'Polvo' },
  { id: 'rocket', emoji: '🚀', label: 'Foguete' },
  { id: 'pizza', emoji: '🍕', label: 'Pizza' },
  { id: 'cactus', emoji: '🌵', label: 'Cacto' },
  { id: 'unicorn', emoji: '🦄', label: 'Unicórnio' },
  { id: 'robot', emoji: '🤖', label: 'Robô' },
  { id: 'frog', emoji: '🐸', label: 'Sapo' },
  { id: 'taco', emoji: '🌮', label: 'Taco' },
  { id: 'dino', emoji: '🦖', label: 'Dino' },
  { id: 'ghost', emoji: '👻', label: 'Fantasma' },
  { id: 'owl', emoji: '🦉', label: 'Coruja' },
  { id: 'lightning', emoji: '⚡', label: 'Raio' },
  { id: 'cat', emoji: '🐱', label: 'Gato' },
  { id: 'dog', emoji: '🐶', label: 'Cachorro' },
  { id: 'penguin', emoji: '🐧', label: 'Pinguim' },
  { id: 'donut', emoji: '🍩', label: 'Donut' },
  { id: 'alien', emoji: '👽', label: 'Alien' },
  { id: 'monkey', emoji: '🐵', label: 'Macaco' },
  { id: 'butterfly', emoji: '🦋', label: 'Borboleta' },
  { id: 'pineapple', emoji: '🍍', label: 'Abacaxi' },
  { id: 'guitar', emoji: '🎸', label: 'Guitarra' },
  { id: 'shark', emoji: '🦈', label: 'Tubarão' },
  { id: 'star', emoji: '🌟', label: 'Estrela' },
] as const;

export function getDeviceIcon(iconId: string): DeviceIconOption {
  return DEVICE_ICONS.find((i) => i.id === iconId) ?? DEVICE_ICONS[0]!;
}

export interface ReviewEmoteOption {
  id: string;
  emoji: string;
  label: string;
}

export const REVIEW_EMOTES: readonly ReviewEmoteOption[] = [
  { id: 'laugh', emoji: '😂', label: 'Rindo' },
  { id: 'clap', emoji: '👏', label: 'Palmas' },
  { id: 'clown', emoji: '🤡', label: 'Palhaço' },
  { id: 'rage', emoji: '🤬', label: 'Revoltado' },
  { id: 'fire', emoji: '🔥', label: 'Fogo' },
  { id: 'shock', emoji: '😱', label: 'Chocado' },
  { id: 'brain', emoji: '🧠', label: 'Cérebro' },
  { id: 'poop', emoji: '💩', label: 'Cocô' },
] as const;

export const POSITIVE_EMOTE_IDS = new Set<string>(['clap', 'fire', 'brain', 'laugh']);
export const NEGATIVE_EMOTE_IDS = new Set<string>(['rage', 'clown', 'poop']);
export const VISIONARY_EMOTE_IDS = new Set<string>(['brain', 'shock']);

export function getReviewEmote(emoteId: string): ReviewEmoteOption | undefined {
  return REVIEW_EMOTES.find((e) => e.id === emoteId);
}

export interface TvImageQualityOption {
  id: 'auto' | 'eco' | 'hd' | 'uhd' | 'original';
  label: string;
  shortLabel: string;
  hint: string;
}

export const TV_IMAGE_QUALITY_OPTIONS: readonly TvImageQualityOption[] = [
  {
    id: 'auto',
    label: 'Automático',
    shortLabel: 'Auto',
    hint: 'Ajusta automaticamente pela resolução da tela da TV',
  },
  {
    id: 'eco',
    label: 'Econômico (720p)',
    shortLabel: '720p',
    hint: 'Ideal para TVs fracas ou internet lenta',
  },
  {
    id: 'hd',
    label: 'Full HD (1080p)',
    shortLabel: '1080p',
    hint: 'Equilíbrio ideal para a maioria das TVs',
  },
  {
    id: 'uhd',
    label: 'Ultra (4K)',
    shortLabel: '4K',
    hint: 'Máxima nitidez para telas 4K',
  },
  {
    id: 'original',
    label: 'Original',
    shortLabel: 'Original',
    hint: 'Arquivo bruto sem redução ou recompressão',
  },
] as const;

export const IMAGE_VARIANT_LABELS: Record<'thumb' | 'eco' | 'hd' | 'uhd' | 'original', string> = {
  thumb: 'Miniatura',
  eco: 'Econômico 720p',
  hd: 'Full HD 1080p',
  uhd: 'Ultra 4K',
  original: 'Original',
};

export interface MatchScoringModeOption {
  id: 'total_points' | 'round_wins';
  label: string;
  shortLabel: string;
  hint: string;
}

export const MATCH_SCORING_MODE_OPTIONS: readonly MatchScoringModeOption[] = [
  {
    id: 'total_points',
    label: 'Pontos Acumulados',
    shortLabel: 'Pontos',
    hint: 'O placar soma todos os pontos feitos em cada rodada',
  },
  {
    id: 'round_wins',
    label: 'Vitórias de Rodada',
    shortLabel: 'Vitórias',
    hint: 'Quem fizer mais pontos na rodada ganha +1 vitória (empate = 0)',
  },
] as const;

export interface WordScoringModeOption {
  id: 'standard_1_0' | 'classic_5_1';
  label: string;
  shortLabel: string;
  hint: string;
}

export const WORD_SCORING_MODE_OPTIONS: readonly WordScoringModeOption[] = [
  {
    id: 'standard_1_0',
    label: 'Padrão (1 × 0)',
    shortLabel: '1×0',
    hint: 'Palavra única vale +1 pt; palavras em colisão valem 0 pt',
  },
  {
    id: 'classic_5_1',
    label: 'Focus Clássico (5 × 1)',
    shortLabel: '5×1',
    hint: 'Palavra única vale +5 pts; palavras em colisão valem +1 pt para cada equipe participante',
  },
] as const;

export function getWordScoringWeights(mode?: 'standard_1_0' | 'classic_5_1'): {
  uniquePoints: number;
  collisionPoints: number;
} {
  if (mode === 'classic_5_1') {
    return { uniquePoints: 5, collisionPoints: 1 };
  }
  return { uniquePoints: 1, collisionPoints: 0 };
}

export function buildImageVariantUrl(
  baseUrl: string,
  variant: 'thumb' | 'eco' | 'hd' | 'uhd' | 'original',
): string {
  const clean = baseUrl.split('?')[0] ?? baseUrl;
  return `${clean}?variant=${variant}`;
}
