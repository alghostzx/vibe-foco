export type TeamId = 'A' | 'B' | 'C' | 'D';

export type RoomTeamsMap = Record<'A' | 'B', TeamConfig> & Partial<Record<'C' | 'D', TeamConfig>>;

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

export type MatchScoringMode = 'total_points' | 'round_wins';
export type WordScoringMode = 'standard_1_0' | 'classic_5_1';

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
  /**
   * All deviceIds on the same team that submitted this word (original + rejected same-team
   * duplicates + merged SAME_TEAM triage variants). Used in Voting Mode so none of them can vote
   * on their own team's known word, and any of them can place the author pin in "Onde está?".
   */
  authorDeviceIds?: string[];
  /** True if the word's text was corrected live during Voting Mode before final approval */
  wasCorrectedText?: boolean;
}

export type VoteChoice = 'approve' | 'reject' | 'where_is';
export type VotingSubPhase = 'VOTING' | 'LOCATING' | 'VERDICT';

export interface ImagePin {
  /** Normalized 0..1 coordinates relative to image dimensions */
  x: number;
  y: number;
  kind: 'author' | 'guess';
  /** Internal server timestamp (ms) when first placed; stripped before broadcast */
  placedAt?: number;
  /** Internal server timestamp (ms) when this pin becomes visible on TV (anti-sync jitter); stripped before broadcast */
  revealAt?: number;
}

export interface VotingVerdictSummary {
  status: 'APPROVED' | 'BLOCKED';
  approveCount: number;
  rejectCount: number;
}

export interface ServerVotingState {
  /** Shuffled queue of primary word IDs to vote on (excludes all-team autoConfirmedMatch & removedInSameTeamTriage) */
  queueWordIds: string[];
  /**
   * Maps a primary wordId in `queueWordIds` to ALL wordIds across different teams that share the
   * same normalized word (e.g. when 2 of 4 teams submitted the same word). All their authors are
   * excluded from voting and any verdict/correction applies to every linked word together.
   */
  linkedWordIdsByPrimary?: Record<string, string[]>;
  currentIndex: number;
  subPhase: VotingSubPhase;
  /** Device IDs allowed to vote on the current word (all devices except authorDeviceIds) */
  eligibleVoterIds: string[];
  /** Active votes per deviceId */
  votes: Record<string, VoteChoice>;
  /** True once "Onde está?" has already been triggered for this word (max 1x per word) */
  whereIsUsed: boolean;
  /** True while Host is live-editing the current word text (pauses voting countdown) */
  hostEditing: boolean;
  /** Accumulated active VOTING duration in ms (excludes LOCATING & hostEditing pauses) */
  elapsedVotingMs: number;
  /** Timestamp when active VOTING timer last resumed (null while paused/LOCATING/hostEditing/VERDICT) */
  votingResumedAt: number | null;
  /** Absolute deadline for LOCATING or VERDICT subPhases */
  subPhaseEndsAt: number | null;
  /** Pins placed during LOCATING keyed by deviceId (stripped before broadcasting!) */
  pinsByDevice: Record<string, ImagePin>;
  /** True once at least one author placed a pin and anti-sync reveal delay was scheduled */
  authorPinScheduled: boolean;
  /** Anonymized pins shown on TV once LOCATING concludes */
  revealedPins: ImagePin[];
  /** True when LOCATING timed out with zero author pins */
  authorTimedOut: boolean;
  /** Final verdict for the current word during VERDICT subPhase */
  lastVerdict: VotingVerdictSummary | null;
  /** Extra hard-timeout ms granted once when author reveals a pin in the last 5s (+10_000ms) */
  extraHardTimeoutMs?: number;
  /** True once the one-time author pin reveal bonus has been evaluated for this word */
  authorBonusApplied?: boolean;
  /** Effective elapsed voting ms at the moment the author's pin was first revealed on TV */
  authorRevealElapsedMs?: number | null;
}

export interface ClientVotingView {
  currentIndex: number;
  totalWords: number;
  currentWordId: string;
  currentWordText: string;
  wasCorrected: boolean;
  subPhase: VotingSubPhase;
  /** True for devices that authored/duplicated this word (cannot vote; marks author pin) */
  isAuthor: boolean;
  /** True if viewing device is allowed to vote on this word */
  canVote: boolean;
  /** Current viewer's own vote, if any */
  myVote: VoteChoice | null;
  /** True if viewing device already submitted a pin in LOCATING */
  hasPlacedPin: boolean;
  eligibleCount: number;
  votedCount: number;
  approveCount: number;
  rejectCount: number;
  whereIsCount: number;
  whereIsThreshold: number;
  whereIsUsed: boolean;
  hostEditing: boolean;
  elapsedVotingMs: number;
  votingResumedAt: number | null;
  earlyMajorityDelayMs: number;
  hardTimeoutMs: number;
  subPhaseEndsAt: number | null;
  /** Anonymized pins rendered on TV after LOCATING (no deviceId/teamId) */
  revealedPins: ImagePin[];
  authorTimedOut: boolean;
  lastVerdict: VotingVerdictSummary | null;
  /** Anonymous list of already-decided words in this queue (no teamId/deviceId) */
  decidedWords: Array<{
    id: string;
    text: string;
    status: 'APPROVED' | 'BLOCKED' | 'CORRECTED';
  }>;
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
  /** Optional per-winner metric label (used by unified multi-team Round MVPs card) */
  metricLabel?: string;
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
  teamOrder: TeamId[];
  teamIndex: number;
  wordIndex: number;
}

export interface AnnihilationPair {
  normalizedKey: string;
  wordA: SubmittedWord;
  wordB: SubmittedWord;
}

export interface CollisionGroup {
  normalizedKey: string;
  words: SubmittedWord[];
}

export interface ScoringBreakdown {
  annihilatedPairs: AnnihilationPair[];
  collisionGroups?: CollisionGroup[];
  uniqueWordsA: SubmittedWord[];
  uniqueWordsB: SubmittedWord[];
  uniqueWordsByTeam?: Partial<Record<TeamId, SubmittedWord[]>>;
  roundPointsA: number;
  roundPointsB: number;
  roundPointsByTeam?: Partial<Record<TeamId, number>>;
  roundMvpA: { deviceId: string; scoredCount: number } | null;
  roundMvpB: { deviceId: string; scoredCount: number } | null;
  roundMvpByTeam?: Partial<Record<TeamId, { deviceId: string; scoredCount: number } | null>>;
  wordScoringMode?: WordScoringMode;
  uniqueWordPoints?: number;
  collisionWordPoints?: number;
}

export interface RoundHistoryEntry {
  roundNumber: number;
  letter: string;
  imageId: string;
  pointsA: number;
  pointsB: number;
  pointsByTeam?: Partial<Record<TeamId, number>>;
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
  /** Set when PAUSED so resuming restores the exact prior phase (default 'PLAYING') */
  pausedFromPhase?: 'PLAYING' | 'REVIEW';
  /** Server timestamp when room entered PAUSED (used to shift pending anti-sync pin reveals on resume) */
  pausedAt?: number | null;
  /** Frozen remaining ms for LOCATING or VERDICT subPhase when paused from Voting Mode */
  pausedVotingSubPhaseRemainingMs?: number | null;
  wordsA: SubmittedWord[];
  wordsB: SubmittedWord[];
  wordsByTeam?: Partial<Record<TeamId, SubmittedWord[]>>;
  /** Devices that already used their single grace-period submission slot */
  graceSubmittedDeviceIds: string[];
  emoteLog?: RoundEmoteRecord[];
  triagePairs?: TriagePair[];
  triageIndex?: number;
  reviewCursor: ReviewCursor | null;
  voting?: ServerVotingState | null;
  scoring: ScoringBreakdown | null;
  /** Roulettes animation trigger token so TV replays spin on reroll */
  letterRollNonce: number;
  imageRollNonce: number;
}

export interface RoomSettings {
  roundDurationSeconds: number;
  selectedImageIds: string[];
  showRulesReminder: boolean;
  /** Editable house rules (one per line) displayed in TV lobby footer */
  houseRulesText?: string;
  tvImageQuality?: TvImageQuality;
  scoringMode?: MatchScoringMode;
  /** Per-word scoring rule: standard 1x0 (unique=1, collision=0) or classic Focus 5x1 (unique=5, collision=1) */
  wordScoringMode?: WordScoringMode;
  /** Explicit host override for TV Performance Mode (undefined = auto-detect Smart TV) */
  tvPerformanceMode?: boolean;
  /** Opt-in collective voting mode replacing single-host REVIEW approval */
  votingModeEnabled?: boolean;
  /** Number of "Onde está?" votes required to trigger image pin locator (1-5, default 2) */
  whereIsThreshold?: number;
  /** Whether players see teammates' submitted words during PLAYING in Voting Mode (default false) */
  showTeamWordsInVotingMode?: boolean;
  /** Custom A-Z letters allowed during random round letter draws (default excludes K, W, Y) */
  allowedLetters?: string[];
}

/** Global server-wide defaults applied when creating new rooms (configured in /admin) */
export interface DefaultRoomSettings {
  houseRulesText: string;
  showRulesReminder: boolean;
  roundDurationSeconds: number;
  scoringMode: MatchScoringMode;
  wordScoringMode: WordScoringMode;
  votingModeEnabled: boolean;
  whereIsThreshold: number;
  showTeamWordsInVotingMode: boolean;
  allowedLetters: string[];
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
  /** Ordered active teams in this room (2..4: ['A','B'], ['A','B','C'], or ['A','B','C','D']) */
  activeTeamIds?: TeamId[];
  /** Name vibe ('cool' | 'silly') chosen when the room was created, reused when adding Team C/D */
  teamNameVibe?: 'cool' | 'silly';
  teams: RoomTeamsMap;
  devices: Record<string, DeviceEntity>;
  deviceTokens: Record<string, string>;
  settings: RoomSettings;
  /** Server-configured default house rules active when this room was created */
  defaultHouseRulesText?: string;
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
  /** Set when PAUSED so UI shows accurate voting vs round pause copy */
  pausedFromPhase?: 'PLAYING' | 'REVIEW';
  wordCountA: number;
  wordCountB: number;
  wordCountsByTeam?: Partial<Record<TeamId, number>>;
  /** Populated based on viewer role & phase; always empty during PAUSED */
  wordsA: SubmittedWord[];
  wordsB: SubmittedWord[];
  wordsByTeam?: Partial<Record<TeamId, SubmittedWord[]>>;
  graceSubmittedDeviceIds: string[];
  triagePair: TriagePair | null;
  triageRemainingCount: number;
  reviewCursor: ReviewCursor | null;
  voting?: ClientVotingView | null;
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
  /** True when the attached TV browser auto-detected a Smart TV / low-power environment */
  tvAutoPerformanceMode?: boolean;
  hostDeviceId: string | null;
  activeTeamIds?: TeamId[];
  teams: RoomTeamsMap;
  devices: DeviceEntity[];
  settings: RoomSettings;
  /** Server-configured default house rules for this room (used by Host "Restaurar padrão") */
  defaultHouseRulesText?: string;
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
    pointsByTeam?: Partial<Record<TeamId, number>>;
    scoring: ScoringBreakdown;
    awards?: AwardItem[];
  } | null;
  mvpStats: MatchMvpStats | null;
  serverNow: number;
  /** Runtime release version of the server (used by clients to detect stale frontend bundles) */
  serverVersion?: string;
}

export interface RoomPreviewResponse {
  exists: boolean;
  code: string;
  phase?: RoomPhase;
  canJoinNew?: boolean;
  activeTeamIds?: TeamId[];
  teams?: Partial<Record<TeamId, Pick<TeamConfig, 'id' | 'name' | 'colorId'>>>;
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
