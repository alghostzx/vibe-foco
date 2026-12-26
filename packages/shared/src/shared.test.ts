import { describe, expect, it } from 'vitest';
import {
  COOL_TEAM_NAMES,
  DEFAULT_DRAW_ALPHABET,
  DEVICE_ICONS,
  FULL_ALPHABET,
  getDeviceIcon,
  getReviewEmote,
  getTeamColor,
  groupImagesByCollection,
  JoinRoomPayloadSchema,
  LOOSE_IMAGES_COLLECTION_ID,
  LOOSE_IMAGES_COLLECTION_NAME,
  MAX_TEAM_NAME_LENGTH,
  pickInitialTeamsConfig,
  REVIEW_EMOTES,
  ROOM_CODE_ALPHABET,
  SendEmotePayloadSchema,
  SILLY_TEAM_NAMES,
  SubmitWordPayloadSchema,
  TEAM_COLORS,
  TriageDecisionPayloadSchema,
  TvPreloadStatusPayloadSchema,
  UpdateSettingsPayloadSchema,
  type ImageAsset,
} from './index.js';

describe('@vibe-foco/shared — Collections, Constants & Event Schemas', () => {
  it('groups images by collection in pt-BR natural order with Imagens Avulsas last', () => {
    const images: ImageAsset[] = [
      {
        id: 'loose-1',
        filename: 'solta.jpg',
        label: 'Solta',
        url: '/api/images/loose-1',
        collectionId: LOOSE_IMAGES_COLLECTION_ID,
        collectionName: LOOSE_IMAGES_COLLECTION_NAME,
      },
      {
        id: 'col10-1',
        filename: '01.jpg',
        label: 'Um',
        url: '/api/images/col10-1',
        collectionId: 'col-10',
        collectionName: 'Coleção Autoral 10',
      },
      {
        id: 'col2-1',
        filename: '01.jpg',
        label: 'Um',
        url: '/api/images/col2-1',
        collectionId: 'col-2',
        collectionName: 'Coleção Autoral 2',
      },
      {
        id: 'col2-2',
        filename: '02.jpg',
        label: 'Dois',
        url: '/api/images/col2-2',
        collectionId: 'col-2',
        collectionName: 'Coleção Autoral 2',
      },
    ];

    const groups = groupImagesByCollection(images);
    expect(groups.map((g) => g.name)).toEqual([
      'Coleção Autoral 2',
      'Coleção Autoral 10',
      'Imagens Avulsas',
    ]);
    expect(groups[0]?.images).toHaveLength(2);
    expect(groups[2]?.isLoose).toBe(true);
    expect(groupImagesByCollection([])).toEqual([]);
  });

  it('enforces alphabet, room code, icon, team color, and pure-emoji emote invariants', () => {
    // Default draw alphabet excludes K, W, Y; full alphabet has all 26
    expect(FULL_ALPHABET).toHaveLength(26);
    expect(DEFAULT_DRAW_ALPHABET).not.toContain('K');
    expect(DEFAULT_DRAW_ALPHABET).not.toContain('W');
    expect(DEFAULT_DRAW_ALPHABET).not.toContain('Y');

    // Room code alphabet excludes visually ambiguous 0/O/1/I/L
    for (const ambiguous of ['0', 'O', '1', 'I', 'L']) {
      expect(ROOM_CODE_ALPHABET).not.toContain(ambiguous);
    }

    // Lookup helpers return exact match and safe fallback on unknown IDs
    expect(getDeviceIcon('robot').emoji).toBe('🤖');
    expect(getDeviceIcon('unknown-icon')).toEqual(DEVICE_ICONS[0]);

    expect(getTeamColor('tangerine').id).toBe('tangerine');
    expect(getTeamColor('unknown-color')).toEqual(TEAM_COLORS[0]);

    expect(getReviewEmote('clown')?.emoji).toBe('🤡');
    expect(getReviewEmote('rage')?.emoji).toBe('🤬');
    expect(getReviewEmote('brain')?.emoji).toBe('🧠');
    expect(getReviewEmote('poop')?.emoji).toBe('💩');
    expect(getReviewEmote('nonexistent')).toBeUndefined();
    expect(REVIEW_EMOTES).toHaveLength(8);
  });

  it('validates Socket.IO Zod payload schemas strictly', () => {
    expect(
      JoinRoomPayloadSchema.safeParse({
        code: 'A7K9M2',
        iconId: 'fox',
        playerNames: ['Alice', 'Ana'],
        teamId: 'A',
      }).success,
    ).toBe(true);

    expect(
      JoinRoomPayloadSchema.safeParse({
        code: 'A7K9M2',
        iconId: 'invalid-icon',
        playerNames: ['Alice'],
        teamId: 'A',
      }).success,
    ).toBe(false);

    expect(
      JoinRoomPayloadSchema.safeParse({
        code: 'A7K9M2',
        iconId: 'fox',
        playerNames: [],
        teamId: 'A',
      }).success,
    ).toBe(false);

    expect(UpdateSettingsPayloadSchema.safeParse({ roundDurationSeconds: 10 }).success).toBe(false);
    expect(UpdateSettingsPayloadSchema.safeParse({ roundDurationSeconds: 120 }).success).toBe(true);
    expect(UpdateSettingsPayloadSchema.safeParse({ scoringMode: 'total_points' }).success).toBe(true);
    expect(UpdateSettingsPayloadSchema.safeParse({ scoringMode: 'round_wins' }).success).toBe(true);
    expect(UpdateSettingsPayloadSchema.safeParse({ scoringMode: 'invalid_mode' }).success).toBe(false);

    expect(SubmitWordPayloadSchema.safeParse({ text: 'abacaxi', typingDurationMs: 450 }).success).toBe(true);
    expect(SubmitWordPayloadSchema.safeParse({ text: '', typingDurationMs: 450 }).success).toBe(false);

    expect(TriageDecisionPayloadSchema.safeParse({ pairId: 'tr_1', action: 'same' }).success).toBe(true);
    expect(TriageDecisionPayloadSchema.safeParse({ pairId: 'tr_1', action: 'invalid' }).success).toBe(false);

    expect(
      TvPreloadStatusPayloadSchema.safeParse({
        activeImageId: 'img-1',
        activePercent: 75,
        activeReady: false,
        preloadedCount: 2,
        totalSelectedCount: 12,
      }).success,
    ).toBe(true);
    expect(
      TvPreloadStatusPayloadSchema.safeParse({
        activeImageId: 'img-1',
        activePercent: 150,
        activeReady: false,
        preloadedCount: 0,
        totalSelectedCount: 12,
      }).success,
    ).toBe(false);

    expect(SendEmotePayloadSchema.safeParse({ emoteId: 'fire' }).success).toBe(true);
    expect(SendEmotePayloadSchema.safeParse({ emoteId: 'nope' }).success).toBe(false);
  });

  it('generates randomized distinct initial team colors and matched cool-or-silly team names', () => {
    for (const name of [...COOL_TEAM_NAMES, ...SILLY_TEAM_NAMES]) {
      expect(name.length).toBeGreaterThan(0);
      expect(name.length).toBeLessThanOrEqual(MAX_TEAM_NAME_LENGTH);
    }

    const validColorIds = new Set(TEAM_COLORS.map((c) => c.id));
    const coolSet = new Set(COOL_TEAM_NAMES);
    const sillySet = new Set(SILLY_TEAM_NAMES);

    // Sample 40 random draws to verify distinctness and vibe consistency (never mixed!)
    let sawCool = false;
    let sawSilly = false;
    for (let i = 0; i < 40; i++) {
      const picked = pickInitialTeamsConfig();
      expect(picked.teamA.colorId).not.toBe(picked.teamB.colorId);
      expect(validColorIds.has(picked.teamA.colorId)).toBe(true);
      expect(validColorIds.has(picked.teamB.colorId)).toBe(true);
      expect(picked.teamA.name).not.toBe(picked.teamB.name);

      if (picked.vibe === 'cool') {
        sawCool = true;
        expect(coolSet.has(picked.teamA.name)).toBe(true);
        expect(coolSet.has(picked.teamB.name)).toBe(true);
      } else {
        sawSilly = true;
        expect(sillySet.has(picked.teamA.name)).toBe(true);
        expect(sillySet.has(picked.teamB.name)).toBe(true);
      }
    }
    expect(sawCool).toBe(true);
    expect(sawSilly).toBe(true);
  });
});
