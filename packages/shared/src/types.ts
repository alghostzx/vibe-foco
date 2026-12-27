export type TeamId = 'A' | 'B';

export type RoomPhase =
  | 'LOBBY'
  | 'ROUND_PREP'
  | 'COUNTDOWN'
  | 'PLAYING'
  | 'PAUSED'
  | 'GRACE_PERIOD'
  | 'TRIAGE'
  | 'REVIEW'
  | 'FINAL_TOUCHES'
  | 'SCORING'
  | 'INTER_ROUND'
  | 'GAME_OVER';

export type TriagePairKind = 'SAME_TEAM' | 'CROSS_TEAM';

export type SimilarityReason =
  | 'PLURAL'
  | 'MORPHOLOGY'
  | 'COMPOUND_HEAD'
  | 'PHONETIC_TYPO'
  | 'TYPO';

export interface TriagePair {
  id: string;
  kind: TriagePairKind;
  wordAId: string;
  wordBId: string;
  teamA: TeamId;
  teamB: TeamId;
  reason: SimilarityReason;
  reasonLabel: string;
}

export type TriageDecisionAction =
  | 'keep_first'
  | 'keep_second'
  | 'keep_both'
  | 'same'
  | 'different';

export type WordStatus = 'PENDING' | 'APPROVED' | 'BLOCKED' | 'CORRECTED';

export const DEFAULT_DEMO_COLLECTION_FOLDER = 'Coleção-de-Demonstração';
export const LOOSE_IMAGES_COLLECTION_ID = 'imagens-avulsas';
export const LOOSE_IMAGES_COLLECTION_NAME = 'Imagens Avulsas';

export type ImageVariant = 'thumb' | 'eco' | 'hd' | 'uhd' | 'original';

export type TvImageQuality = 'auto' | 'eco' | 'hd' | 'uhd' | 'original';

export type TvRenderMode = 'native' | 'stream';

export type TvStreamResolution = '720p' | '1080p' | '4k';

export type TvStreamStatus = 'idle' | 'starting' | 'live' | 'error';

export type MatchScoringMode = 'total_points' | 'round_wins';

export interface RoomStreamState {
  mode: TvRenderMode;
  resolution: TvStreamResolution;
  status: TvStreamStatus;
  stageLabel?: string;
  error?: string;
  codec?: string;
  viewers?: number;
}

export interface StreamAvailabilityInfo {
  configured: boolean;
  enabled: boolean;
  online: boolean;
  maxConcurrent: number;
  activeCount: number;
  availableSeats: number;
  encoder?: string;
}

export interface AdminStreamSessionInfo {
  code: string;
  resolution: TvStreamResolution;
  status: TvStreamStatus;
  stageLabel: string;
  encoder: string;
  viewers: number;
  startedAt: number;
  kbps: number;
  fps: number;
  error?: string;
}

export interface AdminStreamStatus {
  configured: boolean;
  enabled: boolean;
  online: boolean;
  streamerUrl: string | null;
  maxConcurrent: number;
  defaultResolution: TvStreamResolution;
  activeCount: number;
  encoder: string;
  sessions: AdminStreamSessionInfo[];
}

export interface ImageAsset {
  id: string;
  filename: string;
  label: string;
  url: string;
  /** Lightweight 400px thumbnail URL for mobile pickers and admin browser */
  thumbUrl?: string;
  collectionId: string;
  collectionName: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
}

export interface ImageCacheStats {
  cacheDir: string;
  totalFiles: number;
  totalBytes: number;
  queuePending: number;
  queueProcessed: number;
  queueTotal: number;
  processing: boolean;
  lastCompletedAt: number | null;
}

export interface AdminImageDetail extends ImageAsset {
  cachedBytes: number;
  cachedVariants: Exclude<ImageVariant, 'original'>[];
}

export interface ImageCollectionGroup {
  id: string;
  name: string;
  isLoose: boolean;
  images: ImageAsset[];
}

export interface TvPreloadStatus {
  activeImageId: string | null;
  /** 0..100 byte-download + GPU decode progress for the active round image */
  activePercent: number;
  activeReady: boolean;
  /** Number of selected pool images currently cached & decoded in TV memory */
  preloadedCount: number;
  totalSelectedCount: number;
  /** Effective variant selected by the TV (e.g. eco, hd, uhd, original) */
  resolvedVariant?: ImageVariant;
}

export interface TeamConfig {
  id: TeamId;
  name: string;
  colorId: string;
  score: number;
}

export interface DeviceEntity {
  id: string;
  iconId: string;
  playerNames: string[];
  teamId: TeamId;
  connected: boolean;
  joinedAt: number;
  lastSeenAt: number;
}

export interface SubmittedWord {
  id: string;
  teamId: TeamId;
  deviceId: string;
  originalText: string;
  displayText: string;
  normalizedKey: string;
  status: WordStatus;
  submittedAt: number;
  /** Duration from first keystroke to submit in milliseconds (used for CPS MVP) */
  typingDurationMs: number;
  charCount: number;
  /** True when both teams submitted the exact same normalized word and it was auto-confirmed */
  autoConfirmedMatch?: boolean;
  annihilated?: boolean;
  /** True when submitted in the last 5s of PLAYING or during GRACE_PERIOD */
  submittedInLastSeconds?: boolean;
  /** True when discarded as a near-duplicate of a teammate's word in SAME_TEAM triage */
  removedInSameTeamTriage?: boolean;
}

export interface RoundEmoteRecord {
  emoteId: string;
  senderDeviceId: string;
  targetDeviceId: string | null;
  targetWordId: string | null;
}

export type AwardTone =
  | 'gold'
  | 'teal'
  | 'tangerine'
  | 'magenta'
  | 'emerald'
  | 'red'
  | 'violet';

export interface AwardWinnerEntry {
  deviceId: string;
  iconId: string;
  playerNames: string[];
  teamId: TeamId;
  partner?: {
    deviceId: string;
    iconId: string;
    playerNames: string[];
    teamId: TeamId;
  };
}

export interface AwardItem {
  id: string;
  emoji: string;
  title: string;
  subtitle: string;
  tone: AwardTone;
  metricLabel: string;
  highlightText?: string;
  winners: AwardWinnerEntry[];
}

export interface ReviewCursor {
  teamOrder: [TeamId, TeamId];
  teamIndex: 0 | 1;
  wordIndex: number;
}

export interface AnnihilationPair {
  normalizedKey: string;
  wordA: SubmittedWord;
  wordB: SubmittedWord;
}

export interface ScoringBreakdown {
  annihilatedPairs: AnnihilationPair[];
  uniqueWordsA: SubmittedWord[];
  uniqueWordsB: SubmittedWord[];
  roundPointsA: number;
  roundPointsB: number;
  roundMvpA: { deviceId: string; scoredCount: number } | null;
  roundMvpB: { deviceId: string; scoredCount: number } | null;
}

export interface RoundHistoryEntry {
  roundNumber: number;
  letter: string;
  imageId: string;
  pointsA: number;
  pointsB: number;
  words: SubmittedWord[];
  scoring: ScoringBreakdown;
  emoteLog?: RoundEmoteRecord[];
}

export interface ActiveRoundState {
  roundNumber: number;
  letter: string;
  imageId: string;
  durationMs: number;
  remainingMs: number;
  phaseEndsAt: number | null;
  wordsA: SubmittedWord[];
  wordsB: SubmittedWord[];
  /** Devices that already used their single grace-period submission slot */
  graceSubmittedDeviceIds: string[];
  emoteLog?: RoundEmoteRecord[];
  triagePairs?: TriagePair[];
  triageIndex?: number;
  reviewCursor: ReviewCursor | null;
  scoring: ScoringBreakdown | null;
  /** Roulettes animation trigger token so TV replays spin on reroll */
  letterRollNonce: number;
  imageRollNonce: number;
}

export interface RoomSettings {
  roundDurationSeconds: number;
  selectedImageIds: string[];
  showRulesReminder: boolean;
  tvImageQuality?: TvImageQuality;
  tvRenderMode?: TvRenderMode;
  tvStreamResolution?: TvStreamResolution;
  scoringMode?: MatchScoringMode;
}

export interface DeviceStatSummary {
  deviceId: string;
  teamId: TeamId;
  iconId: string;
  playerNames: string[];
  totalTyped: number;
  totalScored: number;
  avgCps: number | null;
}

export interface MatchMvpStats {
  mostTyped: DeviceStatSummary[];
  mostScored: DeviceStatSummary[];
  fastestTypist: DeviceStatSummary[];
  slowestTypist: DeviceStatSummary[];
  allDevices: DeviceStatSummary[];
  awards?: AwardItem[];
}

export interface EmoteBurstEvent {
  id: string;
  emoteId: string;
  emoji: string;
  label: string;
  deviceId: string;
  iconId: string;
  teamId: TeamId;
  timestamp: number;
}

/** Internal server-side room state (persisted in SQLite) */
export interface ServerRoomState {
  code: string;
  tvToken: string;
  tvConnected: boolean;
  hostDeviceId: string | null;
  phase: RoomPhase;
  teams: Record<TeamId, TeamConfig>;
  devices: Record<string, DeviceEntity>;
  deviceTokens: Record<string, string>;
  settings: RoomSettings;
  usedLetters: string[];
  usedImageIds: string[];
  currentRound: ActiveRoundState | null;
  history: RoundHistoryEntry[];
  createdAt: number;
  updatedAt: number;
}

/** Sanitized view of ActiveRoundState sent to clients */
export interface ClientRoundView {
  roundNumber: number;
  letter: string;
  /** Null when PAUSED or GRACE_PERIOD so TV cannot display/leak the image */
  imageId: string | null;
  imageUrl: string | null;
  durationMs: number;
  remainingMs: number;
  phaseEndsAt: number | null;
  wordCountA: number;
  wordCountB: number;
  /** Populated based on viewer role & phase; always empty during PAUSED */
  wordsA: SubmittedWord[];
  wordsB: SubmittedWord[];
  graceSubmittedDeviceIds: string[];
  triagePair: TriagePair | null;
  triageRemainingCount: number;
  reviewCursor: ReviewCursor | null;
  scoring: ScoringBreakdown | null;
  letterRollNonce: number;
  imageRollNonce: number;
}

export type ViewerRole = 'TV' | 'PLAYER' | 'HOST';

/** Sanitized snapshot pushed to TV, Players, and Host */
export interface ClientRoomSnapshot {
  code: string;
  phase: RoomPhase;
  viewerRole: ViewerRole;
  selfDeviceId: string | null;
  tvConnected: boolean;
  hostDeviceId: string | null;
  teams: Record<TeamId, TeamConfig>;
  devices: DeviceEntity[];
  settings: RoomSettings;
  availableImages: ImageAsset[];
  usedLetters: string[];
  usedImageIds: string[];
  remainingImagesCount: number;
  currentRound: ClientRoundView | null;
  lastRoundSummary: {
    roundNumber: number;
    letter: string;
    pointsA: number;
    pointsB: number;
    scoring: ScoringBreakdown;
    awards?: AwardItem[];
  } | null;
  mvpStats: MatchMvpStats | null;
  streamState?: RoomStreamState;
  streamAvailability?: StreamAvailabilityInfo;
  /** Public base origin for QR codes when rendered inside internal GPU streamer */
  publicOrigin?: string;
  serverNow: number;
}

export interface RoomPreviewResponse {
  exists: boolean;
  code: string;
  phase?: RoomPhase;
  canJoinNew?: boolean;
  teams?: Record<TeamId, Pick<TeamConfig, 'id' | 'name' | 'colorId'>>;
  devices?: Array<{
    id: string;
    iconId: string;
    playerNames: string[];
    teamId: TeamId;
    connected: boolean;
    isHost: boolean;
  }>;
}

export interface AdminRoomSummary {
  code: string;
  phase: RoomPhase;
  tvConnected: boolean;
  connectedDevices: number;
  totalDevices: number;
  totalPeople: number;
  roundNumber: number;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
}

export type SceneArchetype = 'interior' | 'cabinet' | 'panorama' | 'street' | 'collage';

export interface ScenePlan {
  theme: string;
  title: string;
  archetype: SceneArchetype;
  settingDescription: string;
  thematicObjects: string[];
  surrealObjects: string[];
  lettersCovered: string[];
  imagePrompt: string;
}

export type FactoryItemStatus =
  | 'queued'
  | 'planning'
  | 'generating'
  | 'ready'
  | 'error'
  | 'published';

export interface FactoryStagingItem {
  id: string;
  batchId: string | null;
  theme: string;
  title: string;
  targetCollection: string | null;
  status: FactoryItemStatus;
  error?: string;
  plan?: ScenePlan;
  imageFile?: string;
  previewUrl?: string;
  thumbUrl?: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
  textModel: string;
  imageModel: string;
  createdAt: number;
  updatedAt: number;
  publishedCollection?: string;
  publishedFilename?: string;
  publishedImageId?: string;
}

export type FactoryBatchStatus = 'running' | 'completed' | 'cancelled' | 'failed';

export interface FactoryBatchJob {
  id: string;
  name: string;
  targetCollection: string;
  status: FactoryBatchStatus;
  itemIds: string[];
  total: number;
  completed: number;
  failed: number;
  createdAt: number;
  updatedAt: number;
}

export interface FactoryImageMetadata {
  imageId: string;
  filename: string;
  collectionFolder: string;
  theme: string;
  title: string;
  plan: ScenePlan;
  textModel: string;
  imageModel: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
  createdAt: number;
  publishedAt: number;
}

export interface FactoryStatusResponse {
  configured: boolean;
  textModel: string;
  imageModel: string;
  stagingItems: FactoryStagingItem[];
  batches: FactoryBatchJob[];
}
