import { z } from 'zod';
import {
  DEVICE_ICONS,
  FULL_ALPHABET,
  MAX_HOUSE_RULES_LENGTH,
  MAX_PLAYER_NAME_LENGTH,
  MAX_PLAYERS_PER_DEVICE,
  MAX_ROUND_SECONDS,
  MAX_TEAM_NAME_LENGTH,
  MAX_WHERE_IS_THRESHOLD,
  MAX_WORD_LENGTH,
  MIN_ROUND_SECONDS,
  MIN_WHERE_IS_THRESHOLD,
  REVIEW_EMOTES,
  TEAM_COLORS,
} from './constants.js';
import type { ClientRoomSnapshot, EmoteBurstEvent, TeamId, TvPreloadStatus } from './types.js';

const teamIdSchema = z.enum(['A', 'B', 'C', 'D']);
const iconIdSchema = z.enum(
  DEVICE_ICONS.map((i) => i.id) as [string, ...string[]],
);
const colorIdSchema = z.enum(
  TEAM_COLORS.map((c) => c.id) as [string, ...string[]],
);
const emoteIdSchema = z.enum(
  REVIEW_EMOTES.map((e) => e.id) as [string, ...string[]],
);
const letterSchema = z.enum(FULL_ALPHABET as unknown as [string, ...string[]]);

export const JoinRoomPayloadSchema = z.object({
  code: z.string().min(1).max(16),
  iconId: iconIdSchema,
  playerNames: z
    .array(z.string().trim().min(1).max(MAX_PLAYER_NAME_LENGTH))
    .min(1)
    .max(MAX_PLAYERS_PER_DEVICE),
  teamId: teamIdSchema,
});

export const ReconnectDevicePayloadSchema = z.object({
  code: z.string().min(1).max(16),
  deviceToken: z.string().min(16).max(128),
});

export const AdoptDevicePayloadSchema = z.object({
  code: z.string().min(1).max(16),
  deviceId: z.string().min(1).max(64),
  force: z.boolean().default(false),
});

export const TvAttachPayloadSchema = z.object({
  code: z.string().min(1).max(16),
  tvToken: z.string().min(16).max(128).optional(),
  isSmartTv: z.boolean().optional(),
});

export const UpdateTeamConfigPayloadSchema = z.object({
  teamId: teamIdSchema,
  name: z.string().trim().min(1).max(MAX_TEAM_NAME_LENGTH),
  colorId: colorIdSchema,
});

export const UpdateSettingsPayloadSchema = z.object({
  roundDurationSeconds: z
    .number()
    .int()
    .min(MIN_ROUND_SECONDS)
    .max(MAX_ROUND_SECONDS)
    .optional(),
  selectedImageIds: z.array(z.string().min(1).max(128)).optional(),
  showRulesReminder: z.boolean().optional(),
  houseRulesText: z.string().max(MAX_HOUSE_RULES_LENGTH).optional(),
  tvImageQuality: z.enum(['auto', 'eco', 'hd', 'uhd', 'original']).optional(),
  scoringMode: z.enum(['total_points', 'round_wins']).optional(),
  wordScoringMode: z.enum(['standard_1_0', 'classic_5_1']).optional(),
  tvPerformanceMode: z.boolean().optional(),
  votingModeEnabled: z.boolean().optional(),
  whereIsThreshold: z
    .number()
    .int()
    .min(MIN_WHERE_IS_THRESHOLD)
    .max(MAX_WHERE_IS_THRESHOLD)
    .optional(),
  showTeamWordsInVotingMode: z.boolean().optional(),
  allowedLetters: z.array(letterSchema).min(1).max(FULL_ALPHABET.length).optional(),
});

export const MoveDevicePayloadSchema = z.object({
  deviceId: z.string().min(1).max(64),
  targetTeamId: teamIdSchema,
});

export const TransferHostPayloadSchema = z.object({
  targetDeviceId: z.string().min(1).max(64),
});

export const PickLetterPayloadSchema = z.object({
  mode: z.enum(['random', 'manual']),
  letter: letterSchema.optional(),
});

export const PickImagePayloadSchema = z.object({
  mode: z.enum(['random', 'manual']),
  imageId: z.string().min(1).max(128).optional(),
});

export const SubmitWordPayloadSchema = z.object({
  text: z.string().min(1).max(MAX_WORD_LENGTH + 10),
  typingDurationMs: z.number().int().min(50).max(600000).default(1000),
});

export const ReviewDecisionPayloadSchema = z.object({
  wordId: z.string().min(1).max(64),
  action: z.enum(['approve', 'block', 'correct']),
  correctedText: z.string().min(1).max(MAX_WORD_LENGTH + 10).optional(),
});

export const TriageDecisionPayloadSchema = z.object({
  pairId: z.string().min(1).max(64),
  action: z.enum(['keep_first', 'keep_second', 'keep_both', 'same', 'different']),
});

export const SendEmotePayloadSchema = z.object({
  emoteId: emoteIdSchema,
});

export const CastVotePayloadSchema = z.object({
  wordId: z.string().min(1).max(64),
  choice: z.enum(['approve', 'reject', 'where_is']),
});

export const PlaceVotePinPayloadSchema = z.object({
  wordId: z.string().min(1).max(64),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});

export const VotingSetEditingPayloadSchema = z.object({
  editing: z.boolean(),
});

export const VotingCorrectWordPayloadSchema = z.object({
  wordId: z.string().min(1).max(64),
  correctedText: z.string().min(1).max(MAX_WORD_LENGTH + 10),
});

export const VotingForceClosePayloadSchema = z.object({
  wordId: z.string().min(1).max(64),
});

export const TvPreloadStatusPayloadSchema = z.object({
  activeImageId: z.string().min(1).max(128).nullable(),
  activePercent: z.number().min(0).max(100),
  activeReady: z.boolean(),
  preloadedCount: z.number().int().min(0).max(10000),
  totalSelectedCount: z.number().int().min(0).max(10000),
  resolvedVariant: z.enum(['thumb', 'eco', 'hd', 'uhd', 'original']).optional(),
});

export type JoinRoomPayload = z.infer<typeof JoinRoomPayloadSchema>;
export type ReconnectDevicePayload = z.infer<typeof ReconnectDevicePayloadSchema>;
export type AdoptDevicePayload = z.infer<typeof AdoptDevicePayloadSchema>;
export type TvAttachPayload = z.infer<typeof TvAttachPayloadSchema>;
export type UpdateTeamConfigPayload = z.infer<typeof UpdateTeamConfigPayloadSchema>;
export type UpdateSettingsPayload = z.infer<typeof UpdateSettingsPayloadSchema>;
export type MoveDevicePayload = z.infer<typeof MoveDevicePayloadSchema>;
export type TransferHostPayload = z.infer<typeof TransferHostPayloadSchema>;
export type PickLetterPayload = z.infer<typeof PickLetterPayloadSchema>;
export type PickImagePayload = z.infer<typeof PickImagePayloadSchema>;
export type SubmitWordPayload = z.infer<typeof SubmitWordPayloadSchema>;
export type ReviewDecisionPayload = z.infer<typeof ReviewDecisionPayloadSchema>;
export type TriageDecisionPayload = z.infer<typeof TriageDecisionPayloadSchema>;
export type SendEmotePayload = z.infer<typeof SendEmotePayloadSchema>;
export type CastVotePayload = z.infer<typeof CastVotePayloadSchema>;
export type PlaceVotePinPayload = z.infer<typeof PlaceVotePinPayloadSchema>;
export type VotingSetEditingPayload = z.infer<typeof VotingSetEditingPayloadSchema>;
export type VotingCorrectWordPayload = z.infer<typeof VotingCorrectWordPayloadSchema>;
export type VotingForceClosePayload = z.infer<typeof VotingForceClosePayloadSchema>;

export type AckResult<T = undefined> =
  | (T extends undefined ? { ok: true } : { ok: true } & T)
  | { ok: false; code: string; message: string };

export interface ClientToServerEvents {
  'tv:attach': (
    payload: TvAttachPayload,
    ack: (res: AckResult<{ code: string; tvToken: string }>) => void,
  ) => void;
  'tv:preloadStatus': (payload: TvPreloadStatus) => void;
  'player:join': (
    payload: JoinRoomPayload,
    ack: (res: AckResult<{ deviceId: string; deviceToken: string; teamId: TeamId }>) => void,
  ) => void;
  'player:reconnect': (
    payload: ReconnectDevicePayload,
    ack: (res: AckResult<{ deviceId: string; teamId: TeamId }>) => void,
  ) => void;
  'player:adopt': (
    payload: AdoptDevicePayload,
    ack: (res: AckResult<{ deviceId: string; deviceToken: string; teamId: TeamId }>) => void,
  ) => void;
  'player:leave': (ack: (res: AckResult) => void) => void;
  'host:updateTeam': (
    payload: UpdateTeamConfigPayload,
    ack: (res: AckResult) => void,
  ) => void;
  'host:addTeam': (ack: (res: AckResult<{ teamId: TeamId }>) => void) => void;
  'host:removeTeam': (ack: (res: AckResult<{ removedTeamId: TeamId }>) => void) => void;
  'host:updateSettings': (
    payload: UpdateSettingsPayload,
    ack: (res: AckResult) => void,
  ) => void;
  'host:moveDevice': (
    payload: MoveDevicePayload,
    ack: (res: AckResult) => void,
  ) => void;
  'host:transferHost': (
    payload: TransferHostPayload,
    ack: (res: AckResult) => void,
  ) => void;
  'host:startMatch': (ack: (res: AckResult) => void) => void;
  'host:pickLetter': (
    payload: PickLetterPayload,
    ack: (res: AckResult<{ letter: string }>) => void,
  ) => void;
  'host:pickImage': (
    payload: PickImagePayload,
    ack: (res: AckResult<{ imageId: string }>) => void,
  ) => void;
  'host:startCountdown': (ack: (res: AckResult) => void) => void;
  'host:pauseRound': (ack: (res: AckResult) => void) => void;
  'host:resumeRound': (ack: (res: AckResult) => void) => void;
  'word:submit': (
    payload: SubmitWordPayload,
    ack: (res: AckResult<{ wordId: string; displayText: string }>) => void,
  ) => void;
  'host:resolveTriage': (
    payload: TriageDecisionPayload,
    ack: (res: AckResult<{ movedToReview?: boolean; movedToFinalTouches?: boolean }>) => void,
  ) => void;
  'host:reviewWord': (
    payload: ReviewDecisionPayload,
    ack: (res: AckResult<{ removedAsDuplicate?: boolean }>) => void,
  ) => void;
  'host:finalTouchWord': (
    payload: ReviewDecisionPayload,
    ack: (res: AckResult<{ removedAsDuplicate?: boolean }>) => void,
  ) => void;
  'vote:cast': (
    payload: CastVotePayload,
    ack: (res: AckResult<{ triggeredLocating?: boolean; closedWord?: boolean }>) => void,
  ) => void;
  'vote:placePin': (
    payload: PlaceVotePinPayload,
    ack: (res: AckResult<{ isAuthor?: boolean }>) => void,
  ) => void;
  'host:votingSetEditing': (
    payload: VotingSetEditingPayload,
    ack: (res: AckResult) => void,
  ) => void;
  'host:votingCorrectWord': (
    payload: VotingCorrectWordPayload,
    ack: (res: AckResult<{ removedAsDuplicate?: boolean }>) => void,
  ) => void;
  'host:votingForceClose': (
    payload: VotingForceClosePayload,
    ack: (res: AckResult) => void,
  ) => void;
  'host:startScoring': (ack: (res: AckResult) => void) => void;
  'host:finishScoring': (ack: (res: AckResult) => void) => void;
  'host:nextRound': (ack: (res: AckResult) => void) => void;
  'host:endMatch': (ack: (res: AckResult) => void) => void;
  'host:restartRoom': (ack: (res: AckResult) => void) => void;
  'host:disbandRoom': (ack: (res: AckResult) => void) => void;
  'review:emote': (
    payload: SendEmotePayload,
    ack: (res: AckResult) => void,
  ) => void;
}

export interface ServerToClientEvents {
  'room:state': (snapshot: ClientRoomSnapshot) => void;
  'room:closed': (payload: { reason: string }) => void;
  'session:replaced': (payload: { reason: string }) => void;
  'review:emoteBurst': (emote: EmoteBurstEvent) => void;
  'tv:preloadStatus': (status: TvPreloadStatus) => void;
  'sfx:cue': (payload: {
    cue:
      | 'round_end'
      | 'countdown_tick'
      | 'countdown_go'
      | 'word_approved'
      | 'word_blocked'
      | 'word_corrected'
      | 'word_duplicate_removed'
      | 'roulette_spin';
  }) => void;
}
