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
  { id: 'laugh', emoji: '😂', label: 'Haha!' },
  { id: 'clap', emoji: '👏', label: 'Boa!' },
  { id: 'sus', emoji: '🤔', label: 'Sei não...' },
  { id: 'objection', emoji: '🚫', label: 'Contesto!' },
  { id: 'fire', emoji: '🔥', label: 'Genial!' },
  { id: 'shock', emoji: '😱', label: 'Uau!' },
  { id: 'skull', emoji: '💀', label: 'Morri' },
  { id: 'party', emoji: '🎉', label: 'Festa!' },
] as const;

export function getReviewEmote(emoteId: string): ReviewEmoteOption | undefined {
  return REVIEW_EMOTES.find((e) => e.id === emoteId);
}
