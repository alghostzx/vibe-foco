import {
  ALL_TEAM_IDS,
  DEFAULT_DRAW_ALPHABET,
  DEFAULT_HOUSE_RULES_TEXT,
  FULL_ALPHABET,
  getActiveTeamIds,
  getWordScoringWeights,
  groupImagesByCollection,
  inferTeamNameVibe,
  MAX_HOUSE_RULES_LENGTH,
  MAX_ROUND_SECONDS,
  MAX_TEAMS,
  MAX_WHERE_IS_THRESHOLD,
  MIN_ROUND_SECONDS,
  MIN_TEAMS,
  MIN_WHERE_IS_THRESHOLD,
  MIN_WORDS_FOR_SPEED_MVP,
  pickAdditionalTeamConfig,
  pickInitialTeamsConfig,
  sanitizeAllowedLetters,
  sanitizeDefaultRoomSettings,
  validateVotingModeEligibility,
  validateWordSubmission,
  type ActiveRoundState,
  type AnnihilationPair,
  type ClientRoomSnapshot,
  type ClientRoundView,
  type CollisionGroup,
  type DefaultRoomSettings,
  type DeviceEntity,
  type DeviceStatSummary,
  type ImageAsset,
  type MatchMvpStats,
  type MatchScoringMode,
  type ReviewCursor,
  type RoomPreviewResponse,
  type RoomTeamsMap,
  type ScoringBreakdown,
  type ServerRoomState,
  type SubmittedWord,
  type TeamConfig,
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
  getVotingSlotAuthorDeviceIds,
  mergeWordAuthors,
  pauseVotingClock,
  projectClientVotingView,
  resumeVotingClock,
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
    activeTeamIds: ['A', 'B'],
    teamNameVibe: initialTeams.vibe,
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
  const activeTeamIds = getActiveTeamIds(room);
  if (!activeTeamIds.includes(params.teamId) || !room.teams[params.teamId]) {
    throw new EngineError('INVALID_TEAM', 'Esta equipe não está ativa nesta sala.');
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

  // If the host voluntarily leaves, unfreeze live voting edit & hand off to oldest remaining connected device
  if (room.hostDeviceId === deviceId) {
    clearVotingHostEditing(room, now);
    const remaining = Object.values(room.devices).sort(
      (a, b) => Number(b.connected) - Number(a.connected) || a.joinedAt - b.joinedAt,
    );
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
  const activeTeamIds = getActiveTeamIds(room);
  const team = room.teams[params.teamId];
  if (!activeTeamIds.includes(params.teamId) || !team) {
    throw new EngineError('INVALID_TEAM', 'Equipe não encontrada nesta sala.');
  }
  for (const otherId of activeTeamIds) {
    if (otherId === params.teamId) continue;
    if (room.teams[otherId]?.colorId === params.colorId) {
      throw new EngineError(
        'DUPLICATE_TEAM_COLOR',
        'Cada equipe precisa ter uma cor temática diferente.',
      );
    }
  }
  team.name = params.name.trim();
  team.colorId = params.colorId;
  room.updatedAt = now;
}

export function addRoomTeam(
  room: ServerRoomState,
  actorDeviceId: string,
  now = Date.now(),
  rng: () => number = Math.random,
): TeamId {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'LOBBY') {
    throw new EngineError('INVALID_PHASE', 'Só é possível adicionar equipes no pré-partida.');
  }
  const activeTeamIds = getActiveTeamIds(room);
  if (activeTeamIds.length >= MAX_TEAMS) {
    throw new EngineError('MAX_TEAMS_REACHED', `O limite máximo é de ${MAX_TEAMS} equipes.`);
  }
  const nextTeamId = ALL_TEAM_IDS[activeTeamIds.length]!;
  const existingNames = activeTeamIds
    .map((tid) => room.teams[tid]?.name)
    .filter((n): n is string => Boolean(n));
  const existingColorIds = activeTeamIds
    .map((tid) => room.teams[tid]?.colorId)
    .filter((c): c is string => Boolean(c));

  const vibe = inferTeamNameVibe(existingNames, room.teamNameVibe ?? 'cool');
  room.teamNameVibe = vibe;
  const picked = pickAdditionalTeamConfig(vibe, existingNames, existingColorIds, rng);
  room.teams[nextTeamId] = {
    id: nextTeamId,
    name: picked.name,
    colorId: picked.colorId,
    score: 0,
  };
  room.activeTeamIds = [...activeTeamIds, nextTeamId];
  room.updatedAt = now;
  return nextTeamId;
}

export function removeRoomTeam(
  room: ServerRoomState,
  actorDeviceId: string,
  now = Date.now(),
): TeamId {
  assertHost(room, actorDeviceId);
  if (room.phase !== 'LOBBY') {
    throw new EngineError('INVALID_PHASE', 'Só é possível remover equipes no pré-partida.');
  }
  const activeTeamIds = getActiveTeamIds(room);
  if (activeTeamIds.length <= MIN_TEAMS) {
    throw new EngineError('MIN_TEAMS_REACHED', `A sala precisa ter pelo menos ${MIN_TEAMS} equipes.`);
  }

  const removedTeamId = activeTeamIds[activeTeamIds.length - 1]!;
  const remainingTeamIds = activeTeamIds.slice(0, -1);

  // Automatically redistribute any devices on the removed team to the remaining team with fewest people
  const displaced = Object.values(room.devices)
    .filter((d) => d.teamId === removedTeamId)
    .sort((a, b) => a.joinedAt - b.joinedAt);

  for (const dev of displaced) {
    let targetId = remainingTeamIds[0]!;
    let minPeople = getTeamPeopleCount(room, targetId);
    for (const candidateId of remainingTeamIds.slice(1)) {
      const count = getTeamPeopleCount(room, candidateId);
      if (count < minPeople) {
        minPeople = count;
        targetId = candidateId;
      }
    }
    dev.teamId = targetId;
  }

  if (removedTeamId === 'C' || removedTeamId === 'D') {
    delete room.teams[removedTeamId];
  }
  room.activeTeamIds = remainingTeamIds;
  room.updatedAt = now;
  return removedTeamId;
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
  const activeTeamIds = getActiveTeamIds(room);
  if (!activeTeamIds.includes(targetTeamId) || !room.teams[targetTeamId]) {
    throw new EngineError('INVALID_TEAM', 'Equipe de destino não está ativa.');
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
  const activeTeamIds = getActiveTeamIds(room);
  const wordsByTeam: Partial<Record<TeamId, SubmittedWord[]>> = {};
  for (const tid of activeTeamIds) {
    wordsByTeam[tid] = [];
  }
  const wordsA = wordsByTeam.A ?? (wordsByTeam.A = []);
  const wordsB = wordsByTeam.B ?? (wordsByTeam.B = []);

  return {
    roundNumber: room.history.length + 1,
    letter,
    imageId,
    durationMs,
    remainingMs: durationMs,
    phaseEndsAt: null,
    wordsA,
    wordsB,
    wordsByTeam,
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
  const activeTeamIds = getActiveTeamIds(room);
  const hasIncompleteTeam = activeTeamIds.some((tid) => getTeamPeopleCount(room, tid) < 1);
  if (hasIncompleteTeam) {
    throw new EngineError(
      'TEAMS_INCOMPLETE',
      'É necessário pelo menos 1 jogador em cada equipe ativa para iniciar a partida.',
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
  for (const tid of activeTeamIds) {
    if (room.teams[tid]) {
      room.teams[tid]!.score = 0;
    }
  }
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
  room.phase = 'COUNTDOWN';
  room.currentRound.phaseEndsAt = now + countdownMs;
  room.updatedAt = now;
}

export function beginPlaying(room: ServerRoomState, now = Date.now()): void {
  if (room.phase !== 'COUNTDOWN' || !room.currentRound) {
    throw new EngineError('INVALID_PHASE', 'Rodada não está em contagem regressiva.');
  }
  if (!room.usedLetters.includes(room.currentRound.letter)) {
    room.usedLetters.push(room.currentRound.letter);
  }
  if (!room.usedImageIds.includes(room.currentRound.imageId)) {
    room.usedImageIds.push(room.currentRound.imageId);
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
  if (!room.currentRound) {
    throw new EngineError('INVALID_PHASE', 'Só é possível pausar durante uma rodada ativa.');
  }

  if (room.phase === 'PLAYING') {
    const remaining = room.currentRound.phaseEndsAt
      ? Math.max(500, room.currentRound.phaseEndsAt - now)
      : room.currentRound.remainingMs;
    room.currentRound.remainingMs = remaining;
    room.currentRound.phaseEndsAt = null;
    room.currentRound.pausedFromPhase = 'PLAYING';
    room.currentRound.pausedVotingSubPhaseRemainingMs = null;
    room.phase = 'PAUSED';
    room.updatedAt = now;
    return;
  }

  if (room.phase === 'REVIEW' && room.currentRound.voting) {
    const voting = room.currentRound.voting;
    room.currentRound.pausedFromPhase = 'REVIEW';
    room.currentRound.pausedAt = now;
    if (voting.subPhase === 'VOTING') {
      pauseVotingClock(voting, now);
      voting.hostEditing = false;
      room.currentRound.pausedVotingSubPhaseRemainingMs = null;
    } else if (voting.subPhase === 'LOCATING') {
      room.currentRound.pausedVotingSubPhaseRemainingMs = voting.subPhaseEndsAt
        ? Math.max(500, voting.subPhaseEndsAt - now)
        : 15_000;
      voting.subPhaseEndsAt = null;
    } else {
      // VERDICT
      room.currentRound.pausedVotingSubPhaseRemainingMs = voting.subPhaseEndsAt
        ? Math.max(300, voting.subPhaseEndsAt - now)
        : 1_600;
      voting.subPhaseEndsAt = null;
    }
    room.phase = 'PAUSED';
    room.updatedAt = now;
    return;
  }

  throw new EngineError('INVALID_PHASE', 'Só é possível pausar durante a rodada ou votação ativa.');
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

  if (room.currentRound.pausedFromPhase === 'REVIEW' && room.currentRound.voting) {
    const voting = room.currentRound.voting;
    const savedRemainingMs = room.currentRound.pausedVotingSubPhaseRemainingMs;
    const pausedAt = room.currentRound.pausedAt;
    room.currentRound.pausedFromPhase = undefined;
    room.currentRound.pausedAt = null;
    room.currentRound.pausedVotingSubPhaseRemainingMs = null;
    room.phase = 'REVIEW';

    if (voting.subPhase === 'VOTING') {
      if (typeof pausedAt === 'number' && now > pausedAt) {
        const pausedDuration = now - pausedAt;
        for (const pin of Object.values(voting.pinsByDevice)) {
          if (typeof pin.revealAt === 'number' && pin.revealAt > pausedAt) {
            pin.revealAt += pausedDuration;
          }
        }
      }
      voting.hostEditing = false;
      resumeVotingClock(voting, now);
    } else if (voting.subPhase === 'LOCATING') {
      voting.subPhaseEndsAt = now + (savedRemainingMs ?? 15_000);
    } else {
      // VERDICT
      voting.subPhaseEndsAt = now + (savedRemainingMs ?? 1_600);
    }
    room.updatedAt = now;
    return;
  }

  room.currentRound.pausedFromPhase = undefined;
  room.currentRound.pausedVotingSubPhaseRemainingMs = null;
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

  const teamWords = getTeamWordList(room.currentRound, device.teamId);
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
  teamOrder: TeamId[],
  startTeamIndex: number,
  startWordIndex: number,
): ReviewCursor | null {
  for (let ti = startTeamIndex; ti < teamOrder.length; ti++) {
    const list = getTeamWordList(round, teamOrder[ti]!);
    const wStart = ti === startTeamIndex ? startWordIndex : 0;
    for (let wi = wStart; wi < list.length; wi++) {
      if (list[wi]?.status === 'PENDING') {
        return { teamOrder, teamIndex: ti, wordIndex: wi };
      }
    }
  }
  return null;
}

function findWordById(round: ActiveRoundState, wordId: string): SubmittedWord | null {
  for (const tid of ALL_TEAM_IDS) {
    const found = getTeamWordList(round, tid).find((w) => w.id === wordId);
    if (found) return found;
  }
  return null;
}

function wouldCollapseSameTeamDuplicate(
  round: ActiveRoundState,
  keyA: string,
  keyB: string,
): boolean {
  if (keyA === keyB) return false;
  for (const tid of ALL_TEAM_IDS) {
    const list = getTeamWordList(round, tid);
    let hasA = false;
    let hasB = false;
    for (const w of list) {
      if (w.status === 'BLOCKED') continue;
      if (w.normalizedKey === keyA) hasA = true;
      else if (w.normalizedKey === keyB) hasB = true;
      if (hasA && hasB) return true;
    }
  }
  return false;
}

function isTriagePairStillValid(round: ActiveRoundState, pair: TriagePair): boolean {
  const wordA = findWordById(round, pair.wordAId);
  const wordB = findWordById(round, pair.wordBId);
  if (!wordA || !wordB) return false;
  if (wordA.status === 'BLOCKED' || wordB.status === 'BLOCKED') return false;

  if (pair.kind === 'SAME_TEAM') {
    return wordA.teamId === wordB.teamId;
  }
  return (
    !wordA.autoConfirmedMatch &&
    !wordB.autoConfirmedMatch &&
    wordA.normalizedKey !== wordB.normalizedKey &&
    !wouldCollapseSameTeamDuplicate(round, wordA.normalizedKey, wordB.normalizedKey)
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
  const activeTeamIds = getActiveTeamIds(room);
  const shift = (round.roundNumber - 1) % activeTeamIds.length;
  const teamOrder: TeamId[] = [
    ...activeTeamIds.slice(shift),
    ...activeTeamIds.slice(0, shift),
  ];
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
  const activeTeamIds = getActiveTeamIds(room);
  const activeLists = activeTeamIds.map((tid) => getTeamWordList(round, tid));
  const totalWords = activeLists.reduce((sum, list) => sum + list.length, 0);

  if (totalWords === 0) {
    const emptyPointsByTeam: Partial<Record<TeamId, number>> = {};
    const emptyUniqueByTeam: Partial<Record<TeamId, SubmittedWord[]>> = {};
    const emptyMvpByTeam: Partial<Record<TeamId, null>> = {};
    for (const tid of activeTeamIds) {
      emptyPointsByTeam[tid] = 0;
      emptyUniqueByTeam[tid] = [];
      emptyMvpByTeam[tid] = null;
    }
    const emptyScoring: ScoringBreakdown = {
      annihilatedPairs: [],
      collisionGroups: [],
      uniqueWordsA: [],
      uniqueWordsB: [],
      uniqueWordsByTeam: emptyUniqueByTeam,
      roundPointsA: 0,
      roundPointsB: 0,
      roundPointsByTeam: emptyPointsByTeam,
      roundMvpA: null,
      roundMvpB: null,
      roundMvpByTeam: emptyMvpByTeam,
    };
    round.scoring = emptyScoring;
    room.history.push({
      roundNumber: round.roundNumber,
      letter: round.letter,
      imageId: round.imageId,
      pointsA: 0,
      pointsB: 0,
      pointsByTeam: emptyPointsByTeam,
      words: [],
      scoring: emptyScoring,
    });
    room.phase = 'INTER_ROUND';
    room.updatedAt = now;
    return;
  }

  // Auto-confirm identical words submitted by ALL active teams (same normalizedKey).
  // When only a subset of teams (e.g. 2 of 4) submitted the word, keep PENDING so Voting Mode
  // votes on it once with all submitting authors excluded (and Classic Review judges it normally).
  const keyToTeams = new Map<string, Set<TeamId>>();
  for (const tid of activeTeamIds) {
    for (const w of getTeamWordList(round, tid)) {
      let set = keyToTeams.get(w.normalizedKey);
      if (!set) {
        set = new Set<TeamId>();
        keyToTeams.set(w.normalizedKey, set);
      }
      set.add(tid);
    }
  }
  const allTeamSharedKeys = new Set<string>();
  for (const [key, teamSet] of keyToTeams.entries()) {
    if (teamSet.size >= activeTeamIds.length) {
      allTeamSharedKeys.add(key);
    }
  }
  if (allTeamSharedKeys.size > 0) {
    for (const tid of activeTeamIds) {
      for (const w of getTeamWordList(round, tid)) {
        if (allTeamSharedKeys.has(w.normalizedKey)) {
          w.status = 'APPROVED';
          w.autoConfirmedMatch = true;
        }
      }
    }
  }

  // Stage 1A: Suspected same-team duplicates/variations across all active teams
  const sameTeamPairs = findSameTeamTriagePairs(activeLists);
  if (sameTeamPairs.length > 0) {
    round.triagePairs = sameTeamPairs;
    round.triageIndex = 0;
    round.reviewCursor = null;
    room.phase = 'TRIAGE';
    room.updatedAt = now;
    return;
  }

  // Stage 1B: Suspected cross-team equivalents across all pairs of active teams
  const crossTeamPairs = findCrossTeamTriagePairs(activeLists);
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
    let discardedWord: SubmittedWord | null = null;
    if (params.action === 'keep_first') {
      mergeWordAuthors(wordA, wordB);
      discardedWord = wordB;
    } else if (params.action === 'keep_second') {
      mergeWordAuthors(wordB, wordA);
      discardedWord = wordA;
    }
    if (discardedWord) {
      const wasAutoConfirmed = Boolean(discardedWord.autoConfirmedMatch);
      const discardedKey = discardedWord.normalizedKey;
      discardedWord.status = 'BLOCKED';
      discardedWord.autoConfirmedMatch = false;
      discardedWord.removedInSameTeamTriage = true;

      // If the discarded word had participated in an all-team auto-confirm, revert the other teams'
      // words back to PENDING whenever all active teams no longer hold that normalizedKey.
      if (wasAutoConfirmed) {
        const activeTeamIds = getActiveTeamIds(room);
        const teamsStillHoldingKey = new Set<TeamId>();
        for (const tid of activeTeamIds) {
          for (const w of getTeamWordList(round, tid)) {
            if (w.status !== 'BLOCKED' && w.normalizedKey === discardedKey) {
              teamsStillHoldingKey.add(tid);
            }
          }
        }
        if (teamsStillHoldingKey.size < activeTeamIds.length) {
          for (const tid of activeTeamIds) {
            for (const w of getTeamWordList(round, tid)) {
              if (w.autoConfirmedMatch && w.normalizedKey === discardedKey) {
                w.status = 'PENDING';
                w.autoConfirmedMatch = false;
              }
            }
          }
        }
      }
    }
  } else {
    if (params.action !== 'same' && params.action !== 'different') {
      throw new EngineError('INVALID_ACTION', 'Ação inválida para triagem entre equipes.');
    }
    if (params.action === 'same') {
      const oldKey = wordB.normalizedKey;
      const targetKey = wordA.normalizedKey;
      const activeTeamIds = getActiveTeamIds(room);
      if (!wouldCollapseSameTeamDuplicate(round, oldKey, targetKey)) {
        // Unify any words already sharing wordB's key across teams (transitive equivalence)
        for (const tid of activeTeamIds) {
          for (const w of getTeamWordList(round, tid)) {
            if (w.status !== 'BLOCKED' && w.normalizedKey === oldKey) {
              w.normalizedKey = targetKey;
            }
          }
        }
        wordB.normalizedKey = targetKey;
      } else {
        // Guard against transitive collision on the same team: keep first word per team and mark duplicate
        for (const tid of activeTeamIds) {
          const teamList = getTeamWordList(round, tid);
          const keeper = teamList.find(
            (w) => w.status !== 'BLOCKED' && w.normalizedKey === targetKey,
          );
          for (const w of teamList) {
            if (w.status !== 'BLOCKED' && w.normalizedKey === oldKey) {
              if (keeper && keeper.id !== w.id) {
                mergeWordAuthors(keeper, w);
                w.status = 'BLOCKED';
                w.autoConfirmedMatch = false;
                w.removedInSameTeamTriage = true;
              } else {
                w.normalizedKey = targetKey;
              }
            }
          }
        }
      }

      // Auto-confirm ONLY if ALL active teams now hold a non-blocked word with this normalizedKey
      const matchingWords: SubmittedWord[] = [];
      const matchingTeams = new Set<TeamId>();
      for (const tid of activeTeamIds) {
        for (const w of getTeamWordList(round, tid)) {
          if (w.status !== 'BLOCKED' && w.normalizedKey === targetKey) {
            matchingWords.push(w);
            matchingTeams.add(tid);
          }
        }
      }
      if (matchingTeams.size >= activeTeamIds.length) {
        for (const w of matchingWords) {
          w.status = 'APPROVED';
          w.autoConfirmedMatch = true;
        }
      }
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
    const activeLists = getActiveTeamIds(room).map((tid) => getTeamWordList(round, tid));
    const crossTeamPairs = findCrossTeamTriagePairs(activeLists);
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
  if (!round.wordsByTeam) {
    round.wordsByTeam = { A: round.wordsA, B: round.wordsB };
  }
  if (teamId === 'A') {
    if (!round.wordsByTeam.A) round.wordsByTeam.A = round.wordsA;
    return round.wordsByTeam.A;
  }
  if (teamId === 'B') {
    if (!round.wordsByTeam.B) round.wordsByTeam.B = round.wordsB;
    return round.wordsByTeam.B;
  }
  if (!round.wordsByTeam[teamId]) {
    round.wordsByTeam[teamId] = [];
  }
  return round.wordsByTeam[teamId]!;
}

function applyWordDecision(
  round: ActiveRoundState,
  wordId: string,
  action: 'approve' | 'block' | 'correct',
  correctedText?: string,
): { teamId: TeamId; index: number; removedAsDuplicate: boolean } {
  let teamId: TeamId | null = null;
  let index = -1;
  for (const tid of ALL_TEAM_IDS) {
    const list = getTeamWordList(round, tid);
    const foundIdx = list.findIndex((w) => w.id === wordId);
    if (foundIdx >= 0) {
      teamId = tid;
      index = foundIdx;
      break;
    }
  }
  if (!teamId || index < 0) {
    throw new EngineError('WORD_NOT_FOUND', 'Palavra não encontrada nesta rodada.');
  }

  const list = getTeamWordList(round, teamId);
  const word = list[index]!;

  if (action === 'approve') {
    const duplicateInTeam = list.find(
      (other) =>
        other.id !== word.id &&
        other.status !== 'BLOCKED' &&
        other.normalizedKey === word.normalizedKey,
    );
    if (duplicateInTeam) {
      mergeWordAuthors(duplicateInTeam, word);
      list.splice(index, 1);
      return { teamId, index, removedAsDuplicate: true };
    }
    word.status = 'APPROVED';
    word.removedInSameTeamTriage = false;
    return { teamId, index, removedAsDuplicate: false };
  }
  if (action === 'block') {
    word.status = 'BLOCKED';
    word.autoConfirmedMatch = false;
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

  const keyChanged = word.normalizedKey !== validation.normalizedKey;
  word.displayText = validation.displayText;
  word.normalizedKey = validation.normalizedKey;
  word.status = 'CORRECTED';
  word.removedInSameTeamTriage = false;
  if (keyChanged) {
    word.autoConfirmedMatch = false;
  }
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
  const expectedTeamId = cursor.teamOrder[cursor.teamIndex]!;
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

export function computeMultiTeamScoringBreakdown(
  wordsByTeam: Partial<Record<TeamId, SubmittedWord[]>>,
  activeTeamIds: readonly TeamId[],
  wordScoringMode: WordScoringMode = 'standard_1_0',
): ScoringBreakdown {
  const isValid = (w: SubmittedWord) => w.status === 'APPROVED' || w.status === 'CORRECTED';
  const validByTeam = new Map<TeamId, SubmittedWord[]>();
  const keyToTeamWord = new Map<string, Map<TeamId, SubmittedWord>>();

  for (const tid of activeTeamIds) {
    // Defensively deduplicate per (team, normalizedKey) so double points are structurally impossible
    const seenKeys = new Set<string>();
    const valid: SubmittedWord[] = [];
    for (const w of wordsByTeam[tid] ?? []) {
      if (!isValid(w)) continue;
      if (seenKeys.has(w.normalizedKey)) {
        w.annihilated = false;
        continue;
      }
      seenKeys.add(w.normalizedKey);
      valid.push(w);
    }
    validByTeam.set(tid, valid);
    for (const w of valid) {
      let teamMap = keyToTeamWord.get(w.normalizedKey);
      if (!teamMap) {
        teamMap = new Map<TeamId, SubmittedWord>();
        keyToTeamWord.set(w.normalizedKey, teamMap);
      }
      if (!teamMap.has(tid)) {
        teamMap.set(tid, w);
      }
    }
  }

  const collisionGroups: CollisionGroup[] = [];
  const annihilatedPairs: AnnihilationPair[] = [];
  const collidedKeys = new Set<string>();

  for (const [normalizedKey, teamMap] of keyToTeamWord.entries()) {
    if (teamMap.size >= 2) {
      collidedKeys.add(normalizedKey);
      const groupWords = activeTeamIds
        .map((tid) => teamMap.get(tid))
        .filter((w): w is SubmittedWord => Boolean(w));
      for (const w of groupWords) {
        w.annihilated = true;
      }
      collisionGroups.push({ normalizedKey, words: groupWords });
      if (groupWords.length >= 2) {
        annihilatedPairs.push({
          normalizedKey,
          wordA: groupWords[0]!,
          wordB: groupWords[1]!,
        });
      }
    }
  }

  const { uniquePoints, collisionPoints } = getWordScoringWeights(wordScoringMode);
  const uniqueWordsByTeam: Partial<Record<TeamId, SubmittedWord[]>> = {};
  const roundPointsByTeam: Partial<Record<TeamId, number>> = {};
  const roundMvpByTeam: Partial<Record<TeamId, { deviceId: string; scoredCount: number } | null>> = {};

  for (const tid of activeTeamIds) {
    const valid = validByTeam.get(tid) ?? [];
    const unique = valid.filter((w) => !collidedKeys.has(w.normalizedKey));
    for (const w of unique) w.annihilated = false;

    const collided = collisionGroups
      .map((g) => g.words.find((w) => w.teamId === tid))
      .filter((w): w is SubmittedWord => Boolean(w));

    uniqueWordsByTeam[tid] = unique;
    roundPointsByTeam[tid] = unique.length * uniquePoints + collided.length * collisionPoints;
    roundMvpByTeam[tid] = computeRoundTeamMvp(unique, collided, uniquePoints, collisionPoints);
  }

  return {
    annihilatedPairs,
    collisionGroups,
    uniqueWordsA: uniqueWordsByTeam.A ?? [],
    uniqueWordsB: uniqueWordsByTeam.B ?? [],
    uniqueWordsByTeam,
    roundPointsA: roundPointsByTeam.A ?? 0,
    roundPointsB: roundPointsByTeam.B ?? 0,
    roundPointsByTeam,
    roundMvpA: roundMvpByTeam.A ?? null,
    roundMvpB: roundMvpByTeam.B ?? null,
    roundMvpByTeam,
    wordScoringMode,
    uniqueWordPoints: uniquePoints,
    collisionWordPoints: collisionPoints,
  };
}

export function computeScoringBreakdown(
  wordsA: SubmittedWord[],
  wordsB: SubmittedWord[],
  wordScoringMode: WordScoringMode = 'standard_1_0',
): ScoringBreakdown {
  return computeMultiTeamScoringBreakdown({ A: wordsA, B: wordsB }, ['A', 'B'], wordScoringMode);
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
  const activeTeamIds = getActiveTeamIds(room);
  const wordsByTeam: Partial<Record<TeamId, SubmittedWord[]>> = {};
  for (const tid of activeTeamIds) {
    wordsByTeam[tid] = getTeamWordList(round, tid);
  }

  const wordScoringMode = room.settings.wordScoringMode ?? 'standard_1_0';
  const breakdown = computeMultiTeamScoringBreakdown(wordsByTeam, activeTeamIds, wordScoringMode);
  round.scoring = breakdown;

  const scoringMode = room.settings.scoringMode ?? 'total_points';
  if (scoringMode === 'round_wins') {
    const teamScores = activeTeamIds.map((tid) => ({
      tid,
      pts: breakdown.roundPointsByTeam?.[tid] ?? 0,
    }));
    const maxPts = Math.max(...teamScores.map((s) => s.pts));
    const leaders = teamScores.filter((s) => s.pts === maxPts).map((s) => s.tid);
    // Co-winners earn +1 win each unless ALL active teams tied each other
    if (leaders.length < activeTeamIds.length) {
      for (const tid of leaders) {
        if (room.teams[tid]) {
          room.teams[tid]!.score += 1;
        }
      }
    }
  } else {
    for (const tid of activeTeamIds) {
      if (room.teams[tid]) {
        room.teams[tid]!.score += breakdown.roundPointsByTeam?.[tid] ?? 0;
      }
    }
  }

  const allWords: SubmittedWord[] = [];
  for (const tid of activeTeamIds) {
    for (const w of getTeamWordList(round, tid)) {
      allWords.push({ ...w });
    }
  }

  room.history.push({
    roundNumber: round.roundNumber,
    letter: round.letter,
    imageId: round.imageId,
    pointsA: breakdown.roundPointsA,
    pointsB: breakdown.roundPointsB,
    pointsByTeam: { ...(breakdown.roundPointsByTeam ?? {}) },
    words: allWords,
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
    if (activeWord && activeWordId) {
      const slotAuthors = getVotingSlotAuthorDeviceIds(round, round.voting, activeWordId);
      // If any co-author (even from another team) sends a disguise emote, attribute target to self
      // so it never farms received-emote awards for another co-author!
      targetDeviceId = slotAuthors.includes(senderDeviceId)
        ? senderDeviceId
        : activeWord.deviceId;
      targetWordId = activeWord.id;
    }
  } else if (room.phase === 'REVIEW' && round.reviewCursor) {
    const teamId = round.reviewCursor.teamOrder[round.reviewCursor.teamIndex]!;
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
  for (const tid of getActiveTeamIds(room)) {
    if (room.teams[tid]) {
      room.teams[tid]!.score = 0;
    }
  }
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
  const activeTeamIds = getActiveTeamIds(room);

  let currentRoundView: ClientRoundView | null = null;
  if (room.currentRound) {
    const r = room.currentRound;
    const hideImage =
      room.phase === 'PAUSED' ||
      room.phase === 'GRACE_PERIOD' ||
      room.phase === 'COUNTDOWN' ||
      (room.phase === 'ROUND_PREP' && viewerRole === 'PLAYER');
    const imageAsset = hideImage ? null : imageMap.get(r.imageId) ?? null;

    const wordsByTeam: Partial<Record<TeamId, SubmittedWord[]>> = {};
    const wordCountsByTeam: Partial<Record<TeamId, number>> = {};
    for (const tid of activeTeamIds) {
      wordsByTeam[tid] = [];
      wordCountsByTeam[tid] = getTeamWordList(r, tid).length;
    }

    if (room.phase === 'PAUSED') {
      // Strictly empty for everyone (including host) so nobody can read words during pause
    } else if (room.phase === 'PLAYING' || room.phase === 'GRACE_PERIOD') {
      if (viewerRole !== 'TV' && selfDevice) {
        const hideTeammateWords =
          Boolean(room.settings.votingModeEnabled) && !room.settings.showTeamWordsInVotingMode;
        const ownTeamList = getTeamWordList(r, selfDevice.teamId);
        wordsByTeam[selfDevice.teamId] = hideTeammateWords
          ? ownTeamList.filter((w) => w.deviceId === selfDevice.id)
          : ownTeamList;
      }
    } else if (room.phase === 'TRIAGE' && room.settings.votingModeEnabled) {
      // In Voting Mode TRIAGE, expose ONLY the two words of the active triage pair so full lists stay hidden
      const pair = (r.triagePairs ?? [])[r.triageIndex ?? 0] ?? null;
      const pairIds = pair ? new Set([pair.wordAId, pair.wordBId]) : new Set<string>();
      for (const tid of activeTeamIds) {
        wordsByTeam[tid] = getTeamWordList(r, tid).filter((w) => pairIds.has(w.id));
      }
    } else if (room.phase === 'REVIEW' && r.voting) {
      // Strictly anonymous in Voting Mode: hide all team lists until FINAL_TOUCHES / SCORING
    } else if (
      room.phase === 'TRIAGE' ||
      room.phase === 'REVIEW' ||
      room.phase === 'FINAL_TOUCHES' ||
      room.phase === 'SCORING' ||
      room.phase === 'INTER_ROUND'
    ) {
      for (const tid of activeTeamIds) {
        wordsByTeam[tid] = getTeamWordList(r, tid);
      }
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
      pausedFromPhase: r.pausedFromPhase,
      wordCountA: wordCountsByTeam.A ?? 0,
      wordCountB: wordCountsByTeam.B ?? 0,
      wordCountsByTeam,
      wordsA: wordsByTeam.A ?? [],
      wordsB: wordsByTeam.B ?? [],
      wordsByTeam,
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

  const projectedTeams: RoomTeamsMap = {
    A: { ...room.teams.A },
    B: { ...room.teams.B },
  };
  if (activeTeamIds.includes('C') && room.teams.C) {
    projectedTeams.C = { ...room.teams.C };
  }
  if (activeTeamIds.includes('D') && room.teams.D) {
    projectedTeams.D = { ...room.teams.D };
  }

  return {
    code: room.code,
    phase: room.phase,
    viewerRole,
    selfDeviceId,
    tvConnected: room.tvConnected,
    hostDeviceId: room.hostDeviceId,
    activeTeamIds: [...activeTeamIds],
    teams: projectedTeams,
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
          pointsByTeam: lastHistory.pointsByTeam
            ? { ...lastHistory.pointsByTeam }
            : { A: lastHistory.pointsA, B: lastHistory.pointsB },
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
  const activeTeamIds = getActiveTeamIds(room);
  const previewTeams: Partial<Record<TeamId, Pick<TeamConfig, 'id' | 'name' | 'colorId'>>> = {};
  for (const tid of activeTeamIds) {
    const t = room.teams[tid];
    if (t) {
      previewTeams[tid] = { id: t.id, name: t.name, colorId: t.colorId };
    }
  }
  return {
    exists: true,
    code: room.code,
    phase: room.phase,
    canJoinNew: room.phase === 'LOBBY',
    activeTeamIds: [...activeTeamIds],
    teams: previewTeams,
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
