import {
  DEFAULT_DRAW_ALPHABET,
  DEFAULT_HOUSE_RULES_TEXT,
  FULL_ALPHABET,
  getWordScoringWeights,
  groupImagesByCollection,
  MAX_HOUSE_RULES_LENGTH,
  MAX_ROUND_SECONDS,
  MAX_WHERE_IS_THRESHOLD,
  MIN_ROUND_SECONDS,
  MIN_WHERE_IS_THRESHOLD,
  MIN_WORDS_FOR_SPEED_MVP,
  pickInitialTeamsConfig,
  sanitizeAllowedLetters,
  sanitizeDefaultRoomSettings,
  validateVotingModeEligibility,
  validateWordSubmission,
  type ActiveRoundState,
  type AnnihilationPair,
  type ClientRoomSnapshot,
  type ClientRoundView,
  type DefaultRoomSettings,
  type DeviceEntity,
  type DeviceStatSummary,
  type ImageAsset,
  type MatchMvpStats,
  type MatchScoringMode,
  type ReviewCursor,
  type RoomPreviewResponse,
  type ScoringBreakdown,
  type ServerRoomState,
  type SubmittedWord,
  type TeamId,
  type TriageDecisionAction,
  type TriagePair,
  type TvImageQuality,
  type ViewerRole,
  type WordScoringMode,
} from '@vibe-foco/shared';
import {
  findCrossTeamTriagePairs,
  findSameTeamTriagePairs,
} from '../services/wordSimilarity.js';
import { generateId, generateToken } from '../utils/crypto.js';
import { computeMatchAwards, computeRoundAwards } from './awards.js';
import {
  addWordAuthorDeviceId,
  clearVotingHostEditing,
  createInitialVotingState,
  DEFAULT_VOTING_TIMING,
  mergeWordAuthors,
  projectClientVotingView,
  type VotingTimingConfig,
} from './votingEngine.js';

export class EngineError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'EngineError';
  }
}

export function createInitialRoomState(
  code: string,
  availableImages: ImageAsset[],
  now = Date.now(),
  rng: () => number = Math.random,
  defaultSettings?: Partial<DefaultRoomSettings>,
): ServerRoomState {
  const collections = groupImagesByCollection(availableImages);
  const initialSelectedIds =
    collections.length > 0
      ? collections[0]!.images.map((img) => img.id)
      : availableImages.slice(0, 12).map((img) => img.id);

  const initialTeams = pickInitialTeamsConfig(rng);
  const resolvedDefaults = sanitizeDefaultRoomSettings(defaultSettings);

  return {
    code,
    tvToken: generateToken(32),
    tvConnected: false,
    hostDeviceId: null,
    phase: 'LOBBY',
    teams: {
      A: {
        id: 'A',
        name: initialTeams.teamA.name,
        colorId: initialTeams.teamA.colorId,
        score: 0,
      },
      B: {
        id: 'B',
        name: initialTeams.teamB.name,
        colorId: initialTeams.teamB.colorId,
        score: 0,
      },
    },
    devices: {},
    deviceTokens: {},
    settings: {
      roundDurationSeconds: resolvedDefaults.roundDurationSeconds,
      selectedImageIds: initialSelectedIds,
      showRulesReminder: resolvedDefaults.showRulesReminder,
      houseRulesText: resolvedDefaults.houseRulesText,
      tvImageQuality: 'auto',
      scoringMode: resolvedDefaults.scoringMode,
      wordScoringMode: resolvedDefaults.wordScoringMode,
      votingModeEnabled: resolvedDefaults.votingModeEnabled,
      whereIsThreshold: resolvedDefaults.whereIsThreshold,
      showTeamWordsInVotingMode: resolvedDefaults.showTeamWordsInVotingMode,
      allowedLetters: [...resolvedDefaults.allowedLetters],
    },
    defaultHouseRulesText: resolvedDefaults.houseRulesText,
    usedLetters: [],
    usedImageIds: [],
    currentRound: null,
    history: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function getTeamPeopleCount(room: ServerRoomState, teamId: TeamId): number {
  let count = 0;
  for (const dev of Object.values(room.devices)) {
    if (dev.teamId === teamId) {
      count += dev.playerNames.length;
    }
  }
  return count;
}

export function joinNewDevice(
  room: ServerRoomState,
  params: { iconId: string; playerNames: string[]; teamId: TeamId },
  maxDevices: number,
  now = Date.now(),
): { device: DeviceEntity; deviceToken: string } {
  if (room.phase !== 'LOBBY') {
    throw new EngineError(
      'MATCH_ALREADY_STARTED',
      'A partida já começou! Você só pode reconectar ou adotar um aparelho já cadastrado.',
    );
  }
  if (Object.keys(room.devices).length >= maxDevices) {
    throw new EngineError('ROOM_FULL', 'Esta sala atingiu o limite máximo de aparelhos.');
  }

  const deviceId = generateId('dev');
  const deviceToken = generateToken(32);
  const device: DeviceEntity = {
    id: deviceId,
    iconId: params.iconId,
    playerNames: params.playerNames.map((n) => n.trim()).filter(Boolean),
    teamId: params.teamId,
    connected: true,
    joinedAt: now,
    lastSeenAt: now,
  };

  room.devices[deviceId] = device;
  room.deviceTokens[deviceId] = deviceToken;
  if (!room.hostDeviceId) {
    room.hostDeviceId = deviceId;
  }
  room.updatedAt = now;
  return { device, deviceToken };
}

export function adoptExistingDevice(
  room: ServerRoomState,
  deviceId: string,
  force: boolean,
  now = Date.now(),
): { device: DeviceEntity; newDeviceToken: string; replacedOnlineSession: boolean } {
  const device = room.devices[deviceId];
  if (!device) {
    throw new EngineError('DEVICE_NOT_FOUND', 'Aparelho não encontrado nesta sala.');
  }
  if (device.connected && !force) {
    throw new EngineError(
      'DEVICE_ONLINE',
      'Este aparelho ainda aparece como conectado. Use "Forçar retomada" se ele travou.',
    );
  }

  const replacedOnlineSession = device.connected;
  const newDeviceToken = generateToken(32);
  room.deviceTokens[deviceId] = newDeviceToken;
  device.connected = true;
  device.lastSeenAt = now;
  room.updatedAt = now;

  return { device, newDeviceToken, replacedOnlineSession };
}

export function leaveDevice(
  room: ServerRoomState,
  deviceId: string,
  now = Date.now(),
): void {
  if (!room.devices[deviceId]) {
    throw new EngineError('DEVICE_NOT_FOUND', 'Aparelho não encontrado na sala.');
  }
  delete room.devices[deviceId];
  delete room.deviceTokens[deviceId];

  // If the host voluntarily leaves, unfreeze live voting edit & hand off to oldest remaining device
  if (room.hostDeviceId === deviceId) {
    clearVotingHostEditing(room, now);
    const remaining = Object.values(room.devices).sort((a, b) => a.joinedAt - b.joinedAt);
    room.hostDeviceId = remaining[0]?.id ?? null;
  }
  room.updatedAt = now;
}

export function assertHost(room: ServerRoomState, deviceId: string | null): void {
  if (!deviceId || room.hostDeviceId !== deviceId) {
    throw new EngineError('NOT_HOST', 'Apenas o anfitrião pode executar esta ação.');
  }
}

export function updateTeamConfig(
  room: ServerRoomState,
  actorDeviceId: string,
  params: { teamId: TeamId; name: string; colorId: string },
  now = Date.now(),
): void {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'LOBBY') {
    throw new EngineError('INVALID_PHASE', 'Só é possível editar equipes no pré-partida.');
  }
  const otherTeamId: TeamId = params.teamId === 'A' ? 'B' : 'A';
  if (room.teams[otherTeamId].colorId === params.colorId) {
    throw new EngineError(
      'DUPLICATE_TEAM_COLOR',
      'As duas equipes precisam ter cores temáticas diferentes.',
    );
  }
  room.teams[params.teamId].name = params.name.trim();
  room.teams[params.teamId].colorId = params.colorId;
  room.updatedAt = now;
}

export function updateRoomSettings(
  room: ServerRoomState,
  actorDeviceId: string,
  patch: {
    roundDurationSeconds?: number;
    selectedImageIds?: string[];
    showRulesReminder?: boolean;
    houseRulesText?: string;
    tvImageQuality?: TvImageQuality;
    scoringMode?: MatchScoringMode;
    wordScoringMode?: WordScoringMode;
    tvPerformanceMode?: boolean;
    votingModeEnabled?: boolean;
    whereIsThreshold?: number;
    showTeamWordsInVotingMode?: boolean;
    allowedLetters?: string[];
  },
  validImageIds: ReadonlySet<string>,
  now = Date.now(),
): void {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'LOBBY') {
    throw new EngineError('INVALID_PHASE', 'Só é possível alterar configurações no pré-partida.');
  }
  if (patch.roundDurationSeconds !== undefined) {
    if (
      patch.roundDurationSeconds < MIN_ROUND_SECONDS ||
      patch.roundDurationSeconds > MAX_ROUND_SECONDS
    ) {
      throw new EngineError(
        'INVALID_DURATION',
        `A duração da rodada deve ficar entre ${MIN_ROUND_SECONDS}s e ${MAX_ROUND_SECONDS}s.`,
      );
    }
    room.settings.roundDurationSeconds = patch.roundDurationSeconds;
  }
  if (patch.selectedImageIds !== undefined) {
    const deduped = Array.from(new Set(patch.selectedImageIds)).filter((id) =>
      validImageIds.has(id),
    );
    room.settings.selectedImageIds = deduped;
  }
  if (patch.showRulesReminder !== undefined) {
    room.settings.showRulesReminder = patch.showRulesReminder;
  }
  if (patch.houseRulesText !== undefined) {
    room.settings.houseRulesText = patch.houseRulesText
      .replace(/\r\n/g, '\n')
      .slice(0, MAX_HOUSE_RULES_LENGTH);
  }
  if (patch.tvImageQuality !== undefined) {
    room.settings.tvImageQuality = patch.tvImageQuality;
  }
  if (patch.scoringMode !== undefined) {
    room.settings.scoringMode = patch.scoringMode;
  }
  if (patch.wordScoringMode !== undefined) {
    room.settings.wordScoringMode = patch.wordScoringMode;
  }
  if (patch.tvPerformanceMode !== undefined) {
    room.settings.tvPerformanceMode = patch.tvPerformanceMode;
  }
  if (patch.votingModeEnabled !== undefined) {
    room.settings.votingModeEnabled = patch.votingModeEnabled;
  }
  if (patch.whereIsThreshold !== undefined) {
    if (
      patch.whereIsThreshold < MIN_WHERE_IS_THRESHOLD ||
      patch.whereIsThreshold > MAX_WHERE_IS_THRESHOLD
    ) {
      throw new EngineError(
        'INVALID_WHERE_IS_THRESHOLD',
        `O mínimo de votos para "Onde está?" deve ficar entre ${MIN_WHERE_IS_THRESHOLD} e ${MAX_WHERE_IS_THRESHOLD}.`,
      );
    }
    room.settings.whereIsThreshold = patch.whereIsThreshold;
  }
  if (patch.showTeamWordsInVotingMode !== undefined) {
    room.settings.showTeamWordsInVotingMode = patch.showTeamWordsInVotingMode;
  }
  if (patch.allowedLetters !== undefined) {
    const validSet = new Set<string>(FULL_ALPHABET);
    const cleaned = FULL_ALPHABET.filter((l) =>
      patch.allowedLetters!.some((raw) => raw.trim().toUpperCase() === l && validSet.has(l)),
    );
    if (cleaned.length < 1) {
      throw new EngineError(
        'INVALID_ALLOWED_LETTERS',
        'Selecione pelo menos 1 letra para o sorteio.',
      );
    }
    room.settings.allowedLetters = cleaned;
  }
  room.updatedAt = now;
}

export function moveDeviceTeam(
  room: ServerRoomState,
  actorDeviceId: string,
  deviceId: string,
  targetTeamId: TeamId,
  now = Date.now(),
): void {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'LOBBY') {
    throw new EngineError(
      'CANNOT_MOVE_DURING_MATCH',
      'Não é permitido trocar jogadores de equipe com a partida em andamento.',
    );
  }
  const device = room.devices[deviceId];
  if (!device) {
    throw new EngineError('DEVICE_NOT_FOUND', 'Aparelho não encontrado.');
  }
  device.teamId = targetTeamId;
  room.updatedAt = now;
}

export function transferHostRole(
  room: ServerRoomState,
  actorDeviceId: string,
  targetDeviceId: string,
  now = Date.now(),
): void {
  assertHost(room, actorDeviceId);
  const target = room.devices[targetDeviceId];
  if (!target) {
    throw new EngineError('DEVICE_NOT_FOUND', 'Aparelho de destino não encontrado.');
  }
  if (!target.connected) {
    throw new EngineError(
      'TARGET_OFFLINE',
      'Só é possível transferir o papel de anfitrião para um aparelho conectado.',
    );
  }
  clearVotingHostEditing(room, now);
  room.hostDeviceId = targetDeviceId;
  room.updatedAt = now;
}

export function pickRandomLetter(
  usedLetters: string[],
  avoidLetter?: string,
  rng: () => number = Math.random,
  allowedLetters?: readonly string[],
): string {
  const used = new Set(usedLetters.map((l) => l.toUpperCase()));
  const hasCustomPool = Array.isArray(allowedLetters) && allowedLetters.length > 0;
  const basePool = hasCustomPool ? sanitizeAllowedLetters(allowedLetters) : DEFAULT_DRAW_ALPHABET;

  let pool = basePool.filter((l) => !used.has(l));
  if (pool.length === 0 && !hasCustomPool) {
    pool = FULL_ALPHABET.filter((l) => !used.has(l));
  }
  if (pool.length === 0) {
    pool = [...basePool];
  }
  if (avoidLetter && pool.length > 1) {
    const filtered = pool.filter((l) => l !== avoidLetter.toUpperCase());
    if (filtered.length > 0) pool = filtered;
  }
  const idx = Math.floor(rng() * pool.length);
  return pool[idx] ?? basePool[0] ?? 'A';
}

export function pickRandomImageId(
  selectedImageIds: string[],
  usedImageIds: string[],
  avoidImageId?: string,
  rng: () => number = Math.random,
): string {
  const used = new Set(usedImageIds);
  let pool = selectedImageIds.filter((id) => !used.has(id));
  if (pool.length === 0) {
    throw new EngineError('NO_IMAGES_LEFT', 'Não há mais imagens disponíveis no pool selecionado.');
  }
  if (avoidImageId && pool.length > 1) {
    const filtered = pool.filter((id) => id !== avoidImageId);
    if (filtered.length > 0) pool = filtered;
  }
  const idx = Math.floor(rng() * pool.length);
  return pool[idx]!;
}

function createPreparedRound(
  room: ServerRoomState,
  validImageIds: ReadonlySet<string>,
  rng: () => number,
): ActiveRoundState {
  const validSelected = room.settings.selectedImageIds.filter((id) => validImageIds.has(id));
  if (validSelected.length === 0) {
    throw new EngineError('NO_IMAGES_SELECTED', 'Selecione pelo menos 1 imagem para jogar.');
  }
  const imageId = pickRandomImageId(validSelected, room.usedImageIds, undefined, rng);
  const letter = pickRandomLetter(
    room.usedLetters,
    undefined,
    rng,
    room.settings.allowedLetters,
  );
  const durationMs = room.settings.roundDurationSeconds * 1000;

  return {
    roundNumber: room.history.length + 1,
    letter,
    imageId,
    durationMs,
    remainingMs: durationMs,
    phaseEndsAt: null,
    wordsA: [],
    wordsB: [],
    graceSubmittedDeviceIds: [],
    emoteLog: [],
    reviewCursor: null,
    scoring: null,
    letterRollNonce: 1,
    imageRollNonce: 1,
  };
}

export function startMatch(
  room: ServerRoomState,
  actorDeviceId: string,
  validImageIds: ReadonlySet<string>,
  now = Date.now(),
  rng: () => number = Math.random,
): void {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'LOBBY') {
    throw new EngineError('INVALID_PHASE', 'A partida só pode ser iniciada a partir do lobby.');
  }
  if (getTeamPeopleCount(room, 'A') < 1 || getTeamPeopleCount(room, 'B') < 1) {
    throw new EngineError(
      'TEAMS_INCOMPLETE',
      'É necessário pelo menos 1 jogador em cada equipe para iniciar a partida.',
    );
  }
  if (room.settings.votingModeEnabled) {
    const eligibility = validateVotingModeEligibility(Object.values(room.devices));
    if (!eligibility.eligible) {
      throw new EngineError(
        'VOTING_INELIGIBLE',
        eligibility.reason ?? 'A sala não atende aos requisitos do Modo Votação.',
      );
    }
  }
  const validSelected = room.settings.selectedImageIds.filter((id) => validImageIds.has(id));
  if (validSelected.length < 1) {
    throw new EngineError(
      'NO_IMAGES_SELECTED',
      'Selecione pelo menos 1 imagem antes de iniciar a partida.',
    );
  }
  room.settings.selectedImageIds = validSelected;
  room.teams.A.score = 0;
  room.teams.B.score = 0;
  room.usedLetters = [];
  room.usedImageIds = [];
  room.history = [];
  room.currentRound = createPreparedRound(room, validImageIds, rng);
  room.phase = 'ROUND_PREP';
  room.updatedAt = now;
}

export function pickRoundLetter(
  room: ServerRoomState,
  actorDeviceId: string,
  mode: 'random' | 'manual',
  manualLetter?: string,
  now = Date.now(),
  rng: () => number = Math.random,
): string {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'ROUND_PREP' || !room.currentRound) {
    throw new EngineError('INVALID_PHASE', 'A letra só pode ser escolhida antes da rodada começar.');
  }
  if (mode === 'manual') {
    const clean = manualLetter?.trim().toUpperCase();
    if (!clean || !(FULL_ALPHABET as readonly string[]).includes(clean)) {
      throw new EngineError('INVALID_LETTER', 'Escolha uma letra válida de A a Z.');
    }
    room.currentRound.letter = clean;
  } else {
    room.currentRound.letter = pickRandomLetter(
      room.usedLetters,
      room.currentRound.letter,
      rng,
      room.settings.allowedLetters,
    );
  }
  room.currentRound.letterRollNonce += 1;
  room.updatedAt = now;
  return room.currentRound.letter;
}

export function pickRoundImage(
  room: ServerRoomState,
  actorDeviceId: string,
  mode: 'random' | 'manual',
  validImageIds: ReadonlySet<string>,
  manualImageId?: string,
  now = Date.now(),
  rng: () => number = Math.random,
): string {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'ROUND_PREP' || !room.currentRound) {
    throw new EngineError('INVALID_PHASE', 'A imagem só pode ser escolhida antes da rodada começar.');
  }
  const availablePool = room.settings.selectedImageIds.filter(
    (id) => validImageIds.has(id) && !room.usedImageIds.includes(id),
  );
  if (availablePool.length === 0) {
    throw new EngineError('NO_IMAGES_LEFT', 'Não restam imagens disponíveis no pool.');
  }
  if (mode === 'manual') {
    if (!manualImageId || !availablePool.includes(manualImageId)) {
      throw new EngineError('INVALID_IMAGE', 'Imagem indisponível ou já utilizada nesta partida.');
    }
    room.currentRound.imageId = manualImageId;
  } else {
    room.currentRound.imageId = pickRandomImageId(
      availablePool,
      room.usedImageIds,
      room.currentRound.imageId,
      rng,
    );
  }
  room.currentRound.imageRollNonce += 1;
  room.updatedAt = now;
  return room.currentRound.imageId;
}

export function startCountdown(
  room: ServerRoomState,
  actorDeviceId: string,
  countdownMs: number,
  now = Date.now(),
): void {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'ROUND_PREP' || !room.currentRound) {
    throw new EngineError('INVALID_PHASE', 'Não é possível iniciar a contagem nesta fase.');
  }
  if (!room.usedLetters.includes(room.currentRound.letter)) {
    room.usedLetters.push(room.currentRound.letter);
  }
  if (!room.usedImageIds.includes(room.currentRound.imageId)) {
    room.usedImageIds.push(room.currentRound.imageId);
  }
  room.phase = 'COUNTDOWN';
  room.currentRound.phaseEndsAt = now + countdownMs;
  room.updatedAt = now;
}

export function beginPlaying(room: ServerRoomState, now = Date.now()): void {
  if (room.phase !== 'COUNTDOWN' || !room.currentRound) {
    throw new EngineError('INVALID_PHASE', 'Rodada não está em contagem regressiva.');
  }
  room.phase = 'PLAYING';
  room.currentRound.remainingMs = room.currentRound.durationMs;
  room.currentRound.phaseEndsAt = now + room.currentRound.durationMs;
  room.updatedAt = now;
}

export function pauseRound(
  room: ServerRoomState,
  actorDeviceId: string,
  now = Date.now(),
): void {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'PLAYING' || !room.currentRound) {
    throw new EngineError('INVALID_PHASE', 'Só é possível pausar durante a rodada ativa.');
  }
  const remaining = room.currentRound.phaseEndsAt
    ? Math.max(500, room.currentRound.phaseEndsAt - now)
    : room.currentRound.remainingMs;
  room.currentRound.remainingMs = remaining;
  room.currentRound.phaseEndsAt = null;
  room.phase = 'PAUSED';
  room.updatedAt = now;
}

export function resumeRound(
  room: ServerRoomState,
  actorDeviceId: string,
  now = Date.now(),
): void {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'PAUSED' || !room.currentRound) {
    throw new EngineError('INVALID_PHASE', 'A rodada não está pausada.');
  }
  room.phase = 'PLAYING';
  room.currentRound.phaseEndsAt = now + room.currentRound.remainingMs;
  room.updatedAt = now;
}

export function enterGracePeriod(
  room: ServerRoomState,
  graceTimeMs: number,
  now = Date.now(),
): void {
  if (room.phase !== 'PLAYING' || !room.currentRound) {
    throw new EngineError('INVALID_PHASE', 'A rodada não está em andamento.');
  }
  room.phase = 'GRACE_PERIOD';
  room.currentRound.remainingMs = 0;
  room.currentRound.phaseEndsAt = now + graceTimeMs;
  room.updatedAt = now;
}

export function submitWord(
  room: ServerRoomState,
  deviceId: string,
  rawText: string,
  typingDurationMs: number,
  now = Date.now(),
): SubmittedWord {
  const device = room.devices[deviceId];
  if (!device) {
    throw new EngineError('DEVICE_NOT_FOUND', 'Aparelho não encontrado na sala.');
  }
  if (!room.currentRound) {
    throw new EngineError('NO_ACTIVE_ROUND', 'Nenhuma rodada ativa no momento.');
  }
  if (room.phase === 'PAUSED') {
    throw new EngineError('ROUND_PAUSED', 'A rodada está pausada.');
  }
  if (room.phase !== 'PLAYING' && room.phase !== 'GRACE_PERIOD') {
    throw new EngineError('SUBMISSIONS_CLOSED', 'O envio de palavras está encerrado.');
  }
  if (room.phase === 'GRACE_PERIOD') {
    if (room.currentRound.graceSubmittedDeviceIds.includes(deviceId)) {
      throw new EngineError(
        'GRACE_LIMIT_REACHED',
        'No tempo extra você só pode finalizar e enviar a palavra que já estava digitando.',
      );
    }
  }

  const validation = validateWordSubmission(rawText, room.currentRound.letter);
  if (!validation.ok) {
    throw new EngineError(validation.code, validation.message);
  }

  const teamWords = device.teamId === 'A' ? room.currentRound.wordsA : room.currentRound.wordsB;
  const duplicateWord = teamWords.find((w) => w.normalizedKey === validation.normalizedKey);
  if (duplicateWord) {
    // Track teammate who also attempted this exact word so they cannot vote on it in Voting Mode
    addWordAuthorDeviceId(duplicateWord, deviceId);
    throw new EngineError(
      'DUPLICATE_WORD',
      `A palavra "${validation.displayText}" já foi enviada pela sua equipe!`,
    );
  }

  const clampedTypingMs = Math.max(150, Math.min(600_000, Math.round(typingDurationMs)));
  const remainingPlayingMs =
    room.phase === 'PLAYING' && room.currentRound.phaseEndsAt
      ? room.currentRound.phaseEndsAt - now
      : null;
  const submittedInLastSeconds =
    room.phase === 'GRACE_PERIOD' ||
    (remainingPlayingMs !== null && remainingPlayingMs <= 5000);

  const word: SubmittedWord = {
    id: generateId('w'),
    teamId: device.teamId,
    deviceId,
    authorDeviceIds: [deviceId],
    originalText: validation.displayText,
    displayText: validation.displayText,
    normalizedKey: validation.normalizedKey,
    status: 'PENDING',
    submittedAt: now,
    typingDurationMs: clampedTypingMs,
    charCount: validation.displayText.length,
    ...(submittedInLastSeconds ? { submittedInLastSeconds: true } : {}),
  };

  teamWords.push(word);
  if (room.phase === 'GRACE_PERIOD') {
    room.currentRound.graceSubmittedDeviceIds.push(deviceId);
  }
  device.lastSeenAt = now;
  room.updatedAt = now;
  return word;
}

function findNextPendingCursor(
  round: ActiveRoundState,
  teamOrder: [TeamId, TeamId],
  startTeamIndex: 0 | 1,
  startWordIndex: number,
): ReviewCursor | null {
  for (let ti = startTeamIndex; ti <= 1; ti++) {
    const teamIdx = ti as 0 | 1;
    const list = getTeamWordList(round, teamOrder[teamIdx]);
    const wStart = ti === startTeamIndex ? startWordIndex : 0;
    for (let wi = wStart; wi < list.length; wi++) {
      if (list[wi]?.status === 'PENDING') {
        return { teamOrder, teamIndex: teamIdx, wordIndex: wi };
      }
    }
  }
  return null;
}

function findWordById(round: ActiveRoundState, wordId: string): SubmittedWord | null {
  return (
    round.wordsA.find((w) => w.id === wordId) ??
    round.wordsB.find((w) => w.id === wordId) ??
    null
  );
}

function isTriagePairStillValid(round: ActiveRoundState, pair: TriagePair): boolean {
  const wordA = findWordById(round, pair.wordAId);
  const wordB = findWordById(round, pair.wordBId);
  if (!wordA || !wordB) return false;
  if (wordA.status === 'BLOCKED' || wordB.status === 'BLOCKED') return false;

  if (pair.kind === 'SAME_TEAM') {
    return wordA.status === 'PENDING' || wordB.status === 'PENDING';
  }
  return (
    !wordA.autoConfirmedMatch &&
    !wordB.autoConfirmedMatch &&
    wordA.normalizedKey !== wordB.normalizedKey
  );
}

function enterPostTriageReview(
  room: ServerRoomState,
  now: number,
  rng: () => number = Math.random,
): 'REVIEW' | 'FINAL_TOUCHES' {
  const round = room.currentRound!;
  round.triagePairs = [];
  round.triageIndex = 0;

  if (room.settings.votingModeEnabled) {
    const voting = createInitialVotingState(room, round, now, rng);
    round.reviewCursor = null;
    if (!voting) {
      round.voting = null;
      room.phase = 'FINAL_TOUCHES';
      room.updatedAt = now;
      return 'FINAL_TOUCHES';
    }
    round.voting = voting;
    room.phase = 'REVIEW';
    room.updatedAt = now;
    return 'REVIEW';
  }

  round.voting = null;
  const teamOrder: [TeamId, TeamId] =
    round.roundNumber % 2 === 1 ? ['A', 'B'] : ['B', 'A'];
  const firstPending = findNextPendingCursor(round, teamOrder, 0, 0);

  if (!firstPending) {
    round.reviewCursor = null;
    room.phase = 'FINAL_TOUCHES';
    room.updatedAt = now;
    return 'FINAL_TOUCHES';
  }
  round.reviewCursor = firstPending;
  room.phase = 'REVIEW';
  room.updatedAt = now;
  return 'REVIEW';
}

export function endGracePeriod(room: ServerRoomState, now = Date.now()): void {
  if (room.phase !== 'GRACE_PERIOD' || !room.currentRound) {
    throw new EngineError('INVALID_PHASE', 'A rodada não está no tempo extra.');
  }
  const round = room.currentRound;
  round.phaseEndsAt = null;

  if (round.wordsA.length === 0 && round.wordsB.length === 0) {
    const emptyScoring: ScoringBreakdown = {
      annihilatedPairs: [],
      uniqueWordsA: [],
      uniqueWordsB: [],
      roundPointsA: 0,
      roundPointsB: 0,
      roundMvpA: null,
      roundMvpB: null,
    };
    round.scoring = emptyScoring;
    room.history.push({
      roundNumber: round.roundNumber,
      letter: round.letter,
      imageId: round.imageId,
      pointsA: 0,
      pointsB: 0,
      words: [],
      scoring: emptyScoring,
    });
    room.phase = 'INTER_ROUND';
    room.updatedAt = now;
    return;
  }

  // Auto-confirm identical words submitted by both teams (same normalizedKey)
  const keysA = new Set(round.wordsA.map((w) => w.normalizedKey));
  const keysB = new Set(round.wordsB.map((w) => w.normalizedKey));
  const sharedKeys = new Set<string>();
  for (const key of keysA) {
    if (keysB.has(key)) sharedKeys.add(key);
  }
  for (const w of round.wordsA) {
    if (sharedKeys.has(w.normalizedKey)) {
      w.status = 'APPROVED';
      w.autoConfirmedMatch = true;
    }
  }
  for (const w of round.wordsB) {
    if (sharedKeys.has(w.normalizedKey)) {
      w.status = 'APPROVED';
      w.autoConfirmedMatch = true;
    }
  }

  // Stage 1A: Suspected same-team duplicates/variations
  const sameTeamPairs = findSameTeamTriagePairs(round.wordsA, round.wordsB);
  if (sameTeamPairs.length > 0) {
    round.triagePairs = sameTeamPairs;
    round.triageIndex = 0;
    round.reviewCursor = null;
    room.phase = 'TRIAGE';
    room.updatedAt = now;
    return;
  }

  // Stage 1B: Suspected cross-team equivalents
  const crossTeamPairs = findCrossTeamTriagePairs(round.wordsA, round.wordsB);
  if (crossTeamPairs.length > 0) {
    round.triagePairs = crossTeamPairs;
    round.triageIndex = 0;
    round.reviewCursor = null;
    room.phase = 'TRIAGE';
    room.updatedAt = now;
    return;
  }

  // No suspect pairs -> jump directly to Stage 2 (word-by-word REVIEW or FINAL_TOUCHES)
  enterPostTriageReview(room, now);
}

export function resolveTriagePair(
  room: ServerRoomState,
  actorDeviceId: string,
  params: { pairId: string; action: TriageDecisionAction },
  now = Date.now(),
): { movedToReview: boolean; movedToFinalTouches: boolean } {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'TRIAGE' || !room.currentRound) {
    throw new EngineError('INVALID_PHASE', 'A sala não está na etapa de triagem.');
  }

  const round = room.currentRound;
  const pairs = round.triagePairs ?? [];
  const idx = round.triageIndex ?? 0;
  const activePair = pairs[idx];
  if (!activePair || activePair.id !== params.pairId) {
    throw new EngineError('TRIAGE_PAIR_MISMATCH', 'Este par não é o que está em triagem.');
  }

  const wordA = findWordById(round, activePair.wordAId);
  const wordB = findWordById(round, activePair.wordBId);
  if (!wordA || !wordB) {
    throw new EngineError('WORD_NOT_FOUND', 'Palavra não encontrada na rodada.');
  }

  if (activePair.kind === 'SAME_TEAM') {
    if (
      params.action !== 'keep_first' &&
      params.action !== 'keep_second' &&
      params.action !== 'keep_both'
    ) {
      throw new EngineError('INVALID_ACTION', 'Ação inválida para triagem da mesma equipe.');
    }
    if (params.action === 'keep_first') {
      mergeWordAuthors(wordA, wordB);
      wordB.status = 'BLOCKED';
      wordB.autoConfirmedMatch = false;
      wordB.removedInSameTeamTriage = true;
    } else if (params.action === 'keep_second') {
      mergeWordAuthors(wordB, wordA);
      wordA.status = 'BLOCKED';
      wordA.autoConfirmedMatch = false;
      wordA.removedInSameTeamTriage = true;
    }
  } else {
    if (params.action !== 'same' && params.action !== 'different') {
      throw new EngineError('INVALID_ACTION', 'Ação inválida para triagem entre equipes.');
    }
    if (params.action === 'same') {
      wordB.normalizedKey = wordA.normalizedKey;
      wordA.status = 'APPROVED';
      wordB.status = 'APPROVED';
      wordA.autoConfirmedMatch = true;
      wordB.autoConfirmedMatch = true;
    }
  }

  // Advance to next still-valid pair in current triage stage
  let nextIdx = idx + 1;
  while (nextIdx < pairs.length && !isTriagePairStillValid(round, pairs[nextIdx]!)) {
    nextIdx += 1;
  }

  if (nextIdx < pairs.length) {
    round.triageIndex = nextIdx;
    room.updatedAt = now;
    return { movedToReview: false, movedToFinalTouches: false };
  }

  // If Stage 1A (SAME_TEAM) just finished, compute Stage 1B (CROSS_TEAM) on remaining live words
  if (activePair.kind === 'SAME_TEAM') {
    const crossTeamPairs = findCrossTeamTriagePairs(round.wordsA, round.wordsB);
    if (crossTeamPairs.length > 0) {
      round.triagePairs = crossTeamPairs;
      round.triageIndex = 0;
      room.updatedAt = now;
      return { movedToReview: false, movedToFinalTouches: false };
    }
  }

  // Triage finished -> transition to REVIEW or FINAL_TOUCHES
  const nextPhase = enterPostTriageReview(room, now);
  return {
    movedToReview: nextPhase === 'REVIEW',
    movedToFinalTouches: nextPhase === 'FINAL_TOUCHES',
  };
}

function getTeamWordList(round: ActiveRoundState, teamId: TeamId): SubmittedWord[] {
  return teamId === 'A' ? round.wordsA : round.wordsB;
}

function applyWordDecision(
  round: ActiveRoundState,
  wordId: string,
  action: 'approve' | 'block' | 'correct',
  correctedText?: string,
): { teamId: TeamId; index: number; removedAsDuplicate: boolean } {
  let teamId: TeamId | null = null;
  let index = round.wordsA.findIndex((w) => w.id === wordId);
  if (index >= 0) {
    teamId = 'A';
  } else {
    index = round.wordsB.findIndex((w) => w.id === wordId);
    if (index >= 0) teamId = 'B';
  }
  if (!teamId || index < 0) {
    throw new EngineError('WORD_NOT_FOUND', 'Palavra não encontrada nesta rodada.');
  }

  const list = getTeamWordList(round, teamId);
  const word = list[index]!;

  if (action === 'approve') {
    word.status = 'APPROVED';
    return { teamId, index, removedAsDuplicate: false };
  }
  if (action === 'block') {
    word.status = 'BLOCKED';
    return { teamId, index, removedAsDuplicate: false };
  }

  // action === 'correct'
  if (!correctedText) {
    throw new EngineError('CORRECTION_REQUIRED', 'Informe o texto corrigido da palavra.');
  }
  const validation = validateWordSubmission(correctedText, round.letter);
  if (!validation.ok) {
    throw new EngineError(validation.code, validation.message);
  }
  const hasDuplicateInTeam = list.some(
    (other) =>
      other.id !== word.id &&
      other.status !== 'BLOCKED' &&
      other.normalizedKey === validation.normalizedKey,
  );
  if (hasDuplicateInTeam) {
    list.splice(index, 1);
    return { teamId, index, removedAsDuplicate: true };
  }

  word.displayText = validation.displayText;
  word.normalizedKey = validation.normalizedKey;
  word.status = 'CORRECTED';
  return { teamId, index, removedAsDuplicate: false };
}

export function reviewCurrentWord(
  room: ServerRoomState,
  actorDeviceId: string,
  params: { wordId: string; action: 'approve' | 'block' | 'correct'; correctedText?: string },
  now = Date.now(),
): { removedAsDuplicate: boolean; movedToFinalTouches: boolean } {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'REVIEW' || !room.currentRound || !room.currentRound.reviewCursor) {
    throw new EngineError('INVALID_PHASE', 'A sala não está em etapa de apuração.');
  }

  const round = room.currentRound;
  const cursor = round.reviewCursor!;
  const expectedTeamId = cursor.teamOrder[cursor.teamIndex];
  const expectedList = getTeamWordList(round, expectedTeamId);
  const currentWord = expectedList[cursor.wordIndex];

  if (!currentWord || currentWord.id !== params.wordId) {
    throw new EngineError(
      'OUT_OF_ORDER_REVIEW',
      'Avalie a palavra atualmente em destaque na apuração.',
    );
  }

  const { removedAsDuplicate } = applyWordDecision(
    round,
    params.wordId,
    params.action,
    params.correctedText,
  );

  // Advance cursor to next PENDING word (skipping auto-confirmed matches)
  const nextWordIdx = removedAsDuplicate ? cursor.wordIndex : cursor.wordIndex + 1;
  const nextPending = findNextPendingCursor(round, cursor.teamOrder, cursor.teamIndex, nextWordIdx);

  let movedToFinalTouches = false;
  if (nextPending) {
    round.reviewCursor = nextPending;
  } else {
    round.reviewCursor = null;
    room.phase = 'FINAL_TOUCHES';
    movedToFinalTouches = true;
  }

  room.updatedAt = now;
  return { removedAsDuplicate, movedToFinalTouches };
}

export function finalTouchWord(
  room: ServerRoomState,
  actorDeviceId: string,
  params: { wordId: string; action: 'approve' | 'block' | 'correct'; correctedText?: string },
  now = Date.now(),
): { removedAsDuplicate: boolean } {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'FINAL_TOUCHES' || !room.currentRound) {
    throw new EngineError(
      'INVALID_PHASE',
      'Ajustes finais só podem ser feitos antes da contagem de pontos.',
    );
  }
  const { removedAsDuplicate } = applyWordDecision(
    room.currentRound,
    params.wordId,
    params.action,
    params.correctedText,
  );
  room.updatedAt = now;
  return { removedAsDuplicate };
}

function computeRoundTeamMvp(
  uniqueWords: SubmittedWord[],
  collidedWords: SubmittedWord[],
  uniquePoints: number,
  collisionPoints: number,
): { deviceId: string; scoredCount: number } | null {
  const counts = new Map<string, number>();
  for (const w of uniqueWords) {
    counts.set(w.deviceId, (counts.get(w.deviceId) ?? 0) + uniquePoints);
  }
  if (collisionPoints > 0) {
    for (const w of collidedWords) {
      counts.set(w.deviceId, (counts.get(w.deviceId) ?? 0) + collisionPoints);
    }
  }
  let best: { deviceId: string; scoredCount: number } | null = null;
  for (const [deviceId, scoredCount] of counts.entries()) {
    if (scoredCount > 0 && (!best || scoredCount > best.scoredCount)) {
      best = { deviceId, scoredCount };
    }
  }
  return best;
}

export function computeScoringBreakdown(
  wordsA: SubmittedWord[],
  wordsB: SubmittedWord[],
  wordScoringMode: WordScoringMode = 'standard_1_0',
): ScoringBreakdown {
  const isValid = (w: SubmittedWord) => w.status === 'APPROVED' || w.status === 'CORRECTED';
  const validA = wordsA.filter(isValid);
  const validB = wordsB.filter(isValid);

  const mapB = new Map<string, SubmittedWord>();
  for (const wb of validB) {
    if (!mapB.has(wb.normalizedKey)) {
      mapB.set(wb.normalizedKey, wb);
    }
  }

  const annihilatedPairs: AnnihilationPair[] = [];
  const annihilatedKeys = new Set<string>();

  for (const wa of validA) {
    const matchB = mapB.get(wa.normalizedKey);
    if (matchB && !annihilatedKeys.has(wa.normalizedKey)) {
      annihilatedKeys.add(wa.normalizedKey);
      wa.annihilated = true;
      matchB.annihilated = true;
      annihilatedPairs.push({
        normalizedKey: wa.normalizedKey,
        wordA: wa,
        wordB: matchB,
      });
    }
  }

  const uniqueWordsA = validA.filter((w) => !annihilatedKeys.has(w.normalizedKey));
  const uniqueWordsB = validB.filter((w) => !annihilatedKeys.has(w.normalizedKey));

  for (const w of uniqueWordsA) w.annihilated = false;
  for (const w of uniqueWordsB) w.annihilated = false;

  const { uniquePoints, collisionPoints } = getWordScoringWeights(wordScoringMode);
  const collidedA = annihilatedPairs.map((p) => p.wordA);
  const collidedB = annihilatedPairs.map((p) => p.wordB);

  return {
    annihilatedPairs,
    uniqueWordsA,
    uniqueWordsB,
    roundPointsA: uniqueWordsA.length * uniquePoints + annihilatedPairs.length * collisionPoints,
    roundPointsB: uniqueWordsB.length * uniquePoints + annihilatedPairs.length * collisionPoints,
    roundMvpA: computeRoundTeamMvp(uniqueWordsA, collidedA, uniquePoints, collisionPoints),
    roundMvpB: computeRoundTeamMvp(uniqueWordsB, collidedB, uniquePoints, collisionPoints),
    wordScoringMode,
    uniqueWordPoints: uniquePoints,
    collisionWordPoints: collisionPoints,
  };
}

export function startScoring(
  room: ServerRoomState,
  actorDeviceId: string,
  now = Date.now(),
): ScoringBreakdown {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'FINAL_TOUCHES' || !room.currentRound) {
    throw new EngineError('INVALID_PHASE', 'A contagem só pode começar após os ajustes finais.');
  }

  const round = room.currentRound;
  const wordScoringMode = room.settings.wordScoringMode ?? 'standard_1_0';
  const breakdown = computeScoringBreakdown(round.wordsA, round.wordsB, wordScoringMode);
  round.scoring = breakdown;

  const scoringMode = room.settings.scoringMode ?? 'total_points';
  if (scoringMode === 'round_wins') {
    if (breakdown.roundPointsA > breakdown.roundPointsB) {
      room.teams.A.score += 1;
    } else if (breakdown.roundPointsB > breakdown.roundPointsA) {
      room.teams.B.score += 1;
    }
  } else {
    room.teams.A.score += breakdown.roundPointsA;
    room.teams.B.score += breakdown.roundPointsB;
  }

  room.history.push({
    roundNumber: round.roundNumber,
    letter: round.letter,
    imageId: round.imageId,
    pointsA: breakdown.roundPointsA,
    pointsB: breakdown.roundPointsB,
    words: [...round.wordsA, ...round.wordsB].map((w) => ({ ...w })),
    scoring: breakdown,
    emoteLog: [...(round.emoteLog ?? [])],
  });

  room.phase = 'SCORING';
  room.updatedAt = now;
  return breakdown;
}

export function recordReviewEmote(
  room: ServerRoomState,
  senderDeviceId: string,
  emoteId: string,
): void {
  const round = room.currentRound;
  if (!round) return;
  if (
    room.phase !== 'TRIAGE' &&
    room.phase !== 'REVIEW' &&
    room.phase !== 'FINAL_TOUCHES'
  ) {
    return;
  }

  let targetDeviceId: string | null = null;
  let targetWordId: string | null = null;

  if (room.phase === 'REVIEW' && round.voting) {
    const activeWordId = round.voting.queueWordIds[round.voting.currentIndex];
    const activeWord = activeWordId ? findWordById(round, activeWordId) : null;
    if (activeWord) {
      targetDeviceId = activeWord.deviceId;
      targetWordId = activeWord.id;
    }
  } else if (room.phase === 'REVIEW' && round.reviewCursor) {
    const teamId = round.reviewCursor.teamOrder[round.reviewCursor.teamIndex];
    const list = getTeamWordList(round, teamId);
    const activeWord = list[round.reviewCursor.wordIndex];
    if (activeWord) {
      targetDeviceId = activeWord.deviceId;
      targetWordId = activeWord.id;
    }
  }

  if (!round.emoteLog) {
    round.emoteLog = [];
  }
  // Cap per-round emote log defensively to avoid unbounded growth
  if (round.emoteLog.length < 2000) {
    round.emoteLog.push({
      emoteId,
      senderDeviceId,
      targetDeviceId,
      targetWordId,
    });
  }
}

export function finishScoring(
  room: ServerRoomState,
  now = Date.now(),
): void {
  if (room.phase !== 'SCORING') {
    throw new EngineError('INVALID_PHASE', 'A sala não está na fase de contagem.');
  }
  room.phase = 'INTER_ROUND';
  room.updatedAt = now;
}

export function prepareNextRound(
  room: ServerRoomState,
  actorDeviceId: string,
  validImageIds: ReadonlySet<string>,
  now = Date.now(),
  rng: () => number = Math.random,
): void {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'INTER_ROUND') {
    throw new EngineError('INVALID_PHASE', 'Só é possível iniciar a próxima rodada entre rodadas.');
  }
  const remaining = room.settings.selectedImageIds.filter(
    (id) => validImageIds.has(id) && !room.usedImageIds.includes(id),
  );
  if (remaining.length === 0) {
    throw new EngineError(
      'NO_IMAGES_LEFT',
      'Todas as imagens selecionadas já foram jogadas! Encerre a partida para ver o placar final.',
    );
  }
  room.currentRound = createPreparedRound(room, validImageIds, rng);
  room.phase = 'ROUND_PREP';
  room.updatedAt = now;
}

export function computeMatchMvpStats(room: ServerRoomState): MatchMvpStats {
  interface Accumulator {
    deviceId: string;
    teamId: TeamId;
    iconId: string;
    playerNames: string[];
    totalTyped: number;
    totalScored: number;
    cpsSamples: number[];
  }

  const accMap = new Map<string, Accumulator>();

  // Seed with current devices
  for (const dev of Object.values(room.devices)) {
    accMap.set(dev.id, {
      deviceId: dev.id,
      teamId: dev.teamId,
      iconId: dev.iconId,
      playerNames: [...dev.playerNames],
      totalTyped: 0,
      totalScored: 0,
      cpsSamples: [],
    });
  }

  for (const round of room.history) {
    const { uniquePoints, collisionPoints } = getWordScoringWeights(
      round.scoring.wordScoringMode ?? room.settings.wordScoringMode,
    );
    for (const word of round.words) {
      let acc = accMap.get(word.deviceId);
      if (!acc) {
        acc = {
          deviceId: word.deviceId,
          teamId: word.teamId,
          iconId: 'ghost',
          playerNames: ['Jogador (saiu)'],
          totalTyped: 0,
          totalScored: 0,
          cpsSamples: [],
        };
        accMap.set(word.deviceId, acc);
      }
      acc.totalTyped += 1;
      const isValidWord = word.status === 'APPROVED' || word.status === 'CORRECTED';
      if (isValidWord) {
        acc.totalScored += word.annihilated ? collisionPoints : uniquePoints;
      }
      const durationSec = Math.max(0.15, word.typingDurationMs / 1000);
      acc.cpsSamples.push(word.charCount / durationSec);
    }
  }

  const allDevices: DeviceStatSummary[] = Array.from(accMap.values()).map((acc) => {
    const avgCps =
      acc.totalTyped >= MIN_WORDS_FOR_SPEED_MVP && acc.cpsSamples.length > 0
        ? Math.round(
            (acc.cpsSamples.reduce((sum, v) => sum + v, 0) / acc.cpsSamples.length) * 100,
          ) / 100
        : null;
    return {
      deviceId: acc.deviceId,
      teamId: acc.teamId,
      iconId: acc.iconId,
      playerNames: acc.playerNames,
      totalTyped: acc.totalTyped,
      totalScored: acc.totalScored,
      avgCps,
    };
  });

  const pickMax = (
    items: DeviceStatSummary[],
    selector: (d: DeviceStatSummary) => number | null,
  ): DeviceStatSummary[] => {
    const eligible = items.filter((d) => {
      const v = selector(d);
      return v !== null && v > 0;
    });
    if (eligible.length === 0) return [];
    const maxVal = Math.max(...eligible.map((d) => selector(d)!));
    return eligible.filter((d) => selector(d) === maxVal);
  };

  const pickMin = (
    items: DeviceStatSummary[],
    selector: (d: DeviceStatSummary) => number | null,
  ): DeviceStatSummary[] => {
    const eligible = items.filter((d) => {
      const v = selector(d);
      return v !== null && v > 0;
    });
    if (eligible.length === 0) return [];
    const minVal = Math.min(...eligible.map((d) => selector(d)!));
    return eligible.filter((d) => selector(d) === minVal);
  };

  const mostTyped = pickMax(allDevices, (d) => d.totalTyped);
  const mostScored = pickMax(allDevices, (d) => d.totalScored);
  const fastestTypist = pickMax(allDevices, (d) => d.avgCps);
  const slowestTypist = pickMin(allDevices, (d) => d.avgCps);

  return {
    mostTyped,
    mostScored,
    fastestTypist,
    slowestTypist,
    allDevices,
    awards: computeMatchAwards(room, {
      mostTyped,
      mostScored,
      fastestTypist,
      slowestTypist,
      allDevices,
    }),
  };
}

export function endMatch(
  room: ServerRoomState,
  actorDeviceId: string,
  now = Date.now(),
): MatchMvpStats {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'INTER_ROUND') {
    throw new EngineError('INVALID_PHASE', 'A partida só pode ser encerrada entre rodadas.');
  }
  room.phase = 'GAME_OVER';
  room.currentRound = null;
  room.updatedAt = now;
  return computeMatchMvpStats(room);
}

export function restartRoomToLobby(
  room: ServerRoomState,
  actorDeviceId: string,
  now = Date.now(),
): void {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'GAME_OVER' && room.phase !== 'INTER_ROUND') {
    throw new EngineError(
      'INVALID_PHASE',
      'Reinicie a sala a partir do fim de jogo ou do resumo entre rodadas.',
    );
  }
  room.phase = 'LOBBY';
  room.teams.A.score = 0;
  room.teams.B.score = 0;
  room.usedLetters = [];
  room.usedImageIds = [];
  room.currentRound = null;
  room.history = [];
  room.updatedAt = now;
}

/**
 * Builds a role-sanitized snapshot so no client receives secret data:
 * - PAUSED: hides image from TV and hides ALL words from ALL clients (including Host!)
 * - GRACE_PERIOD: hides image immediately from TV
 * - PLAYING: TV gets counts only; mobile gets ONLY its own team's words
 * - REVIEW / FINAL_TOUCHES / SCORING / INTER_ROUND: both lists public + static image visible
 */
export function projectRoomSnapshot(
  room: ServerRoomState,
  viewerRole: ViewerRole,
  selfDeviceId: string | null,
  availableImages: ImageAsset[],
  now = Date.now(),
  votingTiming: VotingTimingConfig = DEFAULT_VOTING_TIMING,
): ClientRoomSnapshot {
  const imageMap = new Map(availableImages.map((img) => [img.id, img]));
  const selfDevice = selfDeviceId ? room.devices[selfDeviceId] ?? null : null;

  let currentRoundView: ClientRoundView | null = null;
  if (room.currentRound) {
    const r = room.currentRound;
    const hideImage =
      room.phase === 'PAUSED' ||
      room.phase === 'GRACE_PERIOD' ||
      room.phase === 'COUNTDOWN';
    const imageAsset = hideImage ? null : imageMap.get(r.imageId) ?? null;

    let wordsA: SubmittedWord[] = [];
    let wordsB: SubmittedWord[] = [];

    if (room.phase === 'PAUSED') {
      // Strictly empty for everyone (including host) so nobody can read words during pause
      wordsA = [];
      wordsB = [];
    } else if (room.phase === 'PLAYING' || room.phase === 'GRACE_PERIOD') {
      if (viewerRole !== 'TV' && selfDevice) {
        const hideTeammateWords =
          Boolean(room.settings.votingModeEnabled) && !room.settings.showTeamWordsInVotingMode;
        const filterOwn = (list: SubmittedWord[]) =>
          hideTeammateWords ? list.filter((w) => w.deviceId === selfDevice.id) : list;
        if (selfDevice.teamId === 'A') wordsA = filterOwn(r.wordsA);
        else wordsB = filterOwn(r.wordsB);
      }
    } else if (room.phase === 'TRIAGE' && room.settings.votingModeEnabled) {
      // In Voting Mode TRIAGE, expose ONLY the two words of the active triage pair so full lists stay hidden
      const pair = (r.triagePairs ?? [])[r.triageIndex ?? 0] ?? null;
      const pairIds = pair ? new Set([pair.wordAId, pair.wordBId]) : new Set<string>();
      wordsA = r.wordsA.filter((w) => pairIds.has(w.id));
      wordsB = r.wordsB.filter((w) => pairIds.has(w.id));
    } else if (room.phase === 'REVIEW' && r.voting) {
      // Strictly anonymous in Voting Mode: hide both team lists until FINAL_TOUCHES / SCORING
      wordsA = [];
      wordsB = [];
    } else if (
      room.phase === 'TRIAGE' ||
      room.phase === 'REVIEW' ||
      room.phase === 'FINAL_TOUCHES' ||
      room.phase === 'SCORING' ||
      room.phase === 'INTER_ROUND'
    ) {
      wordsA = r.wordsA;
      wordsB = r.wordsB;
    }

    const triagePairs = room.phase === 'TRIAGE' ? r.triagePairs ?? [] : [];
    const triageIdx = room.phase === 'TRIAGE' ? r.triageIndex ?? 0 : 0;
    const activeTriagePair = triagePairs[triageIdx] ?? null;
    const triageRemainingCount =
      room.phase === 'TRIAGE'
        ? triagePairs.slice(triageIdx).filter((p) => isTriagePairStillValid(r, p)).length
        : 0;

    currentRoundView = {
      roundNumber: r.roundNumber,
      letter: r.letter,
      imageId: imageAsset?.id ?? null,
      imageUrl: imageAsset?.url ?? null,
      durationMs: r.durationMs,
      remainingMs: r.remainingMs,
      phaseEndsAt: r.phaseEndsAt,
      wordCountA: r.wordsA.length,
      wordCountB: r.wordsB.length,
      wordsA,
      wordsB,
      graceSubmittedDeviceIds: r.graceSubmittedDeviceIds,
      triagePair: activeTriagePair,
      triageRemainingCount,
      reviewCursor: r.reviewCursor,
      voting:
        room.phase === 'REVIEW' && r.voting
          ? projectClientVotingView(room, r, selfDeviceId, votingTiming)
          : null,
      scoring: r.scoring,
      letterRollNonce: r.letterRollNonce,
      imageRollNonce: r.imageRollNonce,
    };
  }

  const lastHistory = room.history[room.history.length - 1] ?? null;
  const remainingImagesCount = room.settings.selectedImageIds.filter(
    (id) => imageMap.has(id) && !room.usedImageIds.includes(id),
  ).length;

  return {
    code: room.code,
    phase: room.phase,
    viewerRole,
    selfDeviceId,
    tvConnected: room.tvConnected,
    hostDeviceId: room.hostDeviceId,
    teams: {
      A: { ...room.teams.A },
      B: { ...room.teams.B },
    },
    devices: Object.values(room.devices).sort((a, b) => a.joinedAt - b.joinedAt),
    settings: { ...room.settings },
    defaultHouseRulesText: room.defaultHouseRulesText ?? DEFAULT_HOUSE_RULES_TEXT,
    availableImages,
    usedLetters: [...room.usedLetters],
    usedImageIds: [...room.usedImageIds],
    remainingImagesCount,
    currentRound: currentRoundView,
    lastRoundSummary: lastHistory
      ? {
          roundNumber: lastHistory.roundNumber,
          letter: lastHistory.letter,
          pointsA: lastHistory.pointsA,
          pointsB: lastHistory.pointsB,
          scoring: lastHistory.scoring,
          awards: computeRoundAwards(room, lastHistory),
        }
      : null,
    mvpStats: room.phase === 'GAME_OVER' ? computeMatchMvpStats(room) : null,
    serverNow: now,
  };
}

export function buildRoomPreview(room: ServerRoomState | undefined, code: string): RoomPreviewResponse {
  if (!room) {
    return { exists: false, code };
  }
  return {
    exists: true,
    code: room.code,
    phase: room.phase,
    canJoinNew: room.phase === 'LOBBY',
    teams: {
      A: {
        id: 'A',
        name: room.teams.A.name,
        colorId: room.teams.A.colorId,
      },
      B: {
        id: 'B',
        name: room.teams.B.name,
        colorId: room.teams.B.colorId,
      },
    },
    devices: Object.values(room.devices)
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((d) => ({
        id: d.id,
        iconId: d.iconId,
        playerNames: d.playerNames,
        teamId: d.teamId,
        connected: d.connected,
        isHost: room.hostDeviceId === d.id,
      })),
  };
}
