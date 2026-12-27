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

export const MAX_WORD_LENGTH = 25;
export const MAX_PLAYER_NAME_LENGTH = 24;
export const MAX_TEAM_NAME_LENGTH = 28;
export const MAX_PLAYERS_PER_DEVICE = 8;

export const MIN_ROUND_SECONDS = 30;
export const MAX_ROUND_SECONDS = 300;
export const DEFAULT_ROUND_SECONDS = 120;
export const ROUND_DURATION_PRESETS = [60, 90, 120, 180] as const;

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

function pickTwoDistinct<T>(items: readonly T[], rng: () => number): [T, T] {
  const firstIdx = Math.floor(rng() * items.length) % items.length;
  const secondOffset = 1 + (Math.floor(rng() * (items.length - 1)) % (items.length - 1));
  const secondIdx = (firstIdx + secondOffset) % items.length;
  return [items[firstIdx]!, items[secondIdx]!];
}

export function pickInitialTeamsConfig(rng: () => number = Math.random): {
  vibe: TeamNameVibe;
  teamA: { name: string; colorId: string };
  teamB: { name: string; colorId: string };
} {
  const vibe: TeamNameVibe = rng() < 0.5 ? 'cool' : 'silly';
  const namePool = vibe === 'cool' ? COOL_TEAM_NAMES : SILLY_TEAM_NAMES;
  const [nameA, nameB] = pickTwoDistinct(namePool, rng);
  const [colorA, colorB] = pickTwoDistinct(TEAM_COLORS, rng);
  return {
    vibe,
    teamA: { name: nameA, colorId: colorA.id },
    teamB: { name: nameB, colorId: colorB.id },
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
    hint: 'Ajusta pela tela da TV e velocidade da rede',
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

export interface TvStreamResolutionOption {
  id: '720p' | '1080p' | '4k';
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  fps: number;
  maxBitrateKbps: number;
  imageQuality: 'eco' | 'hd' | 'uhd';
  hint: string;
}

export const TV_STREAM_RESOLUTION_OPTIONS: readonly TvStreamResolutionOption[] = [
  {
    id: '720p',
    label: '720p30',
    shortLabel: '720p30',
    width: 1280,
    height: 720,
    fps: 30,
    maxBitrateKbps: 6000,
    imageQuality: 'eco',
    hint: 'Stream 720p30 (VBR até 6 Mbps) — imagens renderizadas em 720p',
  },
  {
    id: '1080p',
    label: '1080p30',
    shortLabel: '1080p30',
    width: 1920,
    height: 1080,
    fps: 30,
    maxBitrateKbps: 12000,
    imageQuality: 'hd',
    hint: 'Stream Full HD 1080p30 (VBR até 12 Mbps) — imagens renderizadas em 1080p',
  },
  {
    id: '4k',
    label: '4K30',
    shortLabel: '4K30',
    width: 3840,
    height: 2160,
    fps: 30,
    maxBitrateKbps: 22000,
    imageQuality: 'uhd',
    hint: 'Stream Ultra 4K30 (VBR inteligente até 22 Mbps) — imagens renderizadas em 4K',
  },
] as const;

export function streamResolutionToImageQuality(
  resolution: '720p' | '1080p' | '4k',
): 'eco' | 'hd' | 'uhd' {
  const found = TV_STREAM_RESOLUTION_OPTIONS.find((o) => o.id === resolution);
  return found ? found.imageQuality : 'hd';
}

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
    hint: 'O placar soma todos os pontos únicos feitos em cada rodada',
  },
  {
    id: 'round_wins',
    label: 'Vitórias de Rodada',
    shortLabel: 'Vitórias',
    hint: 'Quem fizer mais pontos na rodada ganha +1 vitória (empate = 0)',
  },
] as const;

export function buildImageVariantUrl(
  baseUrl: string,
  variant: 'thumb' | 'eco' | 'hd' | 'uhd' | 'original',
): string {
  const clean = baseUrl.split('?')[0] ?? baseUrl;
  return `${clean}?variant=${variant}`;
}
