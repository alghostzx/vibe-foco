import { describe, expect, it } from 'vitest';
import {
  CastVotePayloadSchema,
  COOL_TEAM_NAMES,
  DEFAULT_DRAW_ALPHABET,
  DEFAULT_HOUSE_RULES_LINES,
  DEFAULT_HOUSE_RULES_TEXT,
  DEVICE_ICONS,
  EASY_DRAW_ALPHABET,
  FACTORY_DEFAULT_ROOM_SETTINGS,
  FULL_ALPHABET,
  getActiveTeamIds,
  getDeviceIcon,
  getReviewEmote,
  getTeamColor,
  getWordScoringWeights,
  groupImagesByCollection,
  JoinRoomPayloadSchema,
  LOOSE_IMAGES_COLLECTION_ID,
  LOOSE_IMAGES_COLLECTION_NAME,
  MAX_HOUSE_RULES_LENGTH,
  MAX_ROUND_SECONDS,
  MAX_TEAM_NAME_LENGTH,
  MAX_WHERE_IS_THRESHOLD,
  MIN_ROUND_SECONDS,
  MIN_WHERE_IS_THRESHOLD,
  parseHouseRulesLines,
  pickAdditionalTeamConfig,
  pickInitialTeamsConfig,
  pickTeamNamePair,
  PlaceVotePinPayloadSchema,
  REVIEW_EMOTES,
  ROOM_CODE_ALPHABET,
  sanitizeAllowedLetters,
  sanitizeDefaultRoomSettings,
  SendEmotePayloadSchema,
  SILLY_TEAM_NAMES,
  SubmitWordPayloadSchema,
  TEAM_COLORS,
  TriageDecisionPayloadSchema,
  TvPreloadStatusPayloadSchema,
  UpdateSettingsPayloadSchema,
  validateVotingModeEligibility,
  VotingCorrectWordPayloadSchema,
  VotingForceClosePayloadSchema,
  VotingSetEditingPayloadSchema,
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
    // Default draw alphabet excludes K, W, Y; full alphabet has all 26; easy preset excludes H/K/Q/U/V/W/X/Y/Z
    expect(FULL_ALPHABET).toHaveLength(26);
    expect(DEFAULT_DRAW_ALPHABET).not.toContain('K');
    expect(DEFAULT_DRAW_ALPHABET).not.toContain('W');
    expect(DEFAULT_DRAW_ALPHABET).not.toContain('Y');
    expect(EASY_DRAW_ALPHABET).not.toContain('Z');
    expect(EASY_DRAW_ALPHABET).not.toContain('V');
    expect(EASY_DRAW_ALPHABET).toContain('A');
    expect(FACTORY_DEFAULT_ROOM_SETTINGS.allowedLetters).toEqual(DEFAULT_DRAW_ALPHABET);

    // sanitizeAllowedLetters deduplicates, uppercases, sorts A-Z, and falls back safely on empty/invalid
    expect(sanitizeAllowedLetters(['c', 'a', 'A', '1', 'b'])).toEqual(['A', 'B', 'C']);
    expect(sanitizeAllowedLetters([])).toEqual(DEFAULT_DRAW_ALPHABET);
    expect(sanitizeAllowedLetters(undefined)).toEqual(DEFAULT_DRAW_ALPHABET);
    expect(sanitizeDefaultRoomSettings({ allowedLetters: ['m', 'a'] }).allowedLetters).toEqual([
      'A',
      'M',
    ]);
    expect(UpdateSettingsPayloadSchema.safeParse({ allowedLetters: [] }).success).toBe(false);
    expect(UpdateSettingsPayloadSchema.safeParse({ allowedLetters: ['A', 'B'] }).success).toBe(true);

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
    expect(UpdateSettingsPayloadSchema.safeParse({ wordScoringMode: 'standard_1_0' }).success).toBe(true);
    expect(UpdateSettingsPayloadSchema.safeParse({ wordScoringMode: 'classic_5_1' }).success).toBe(true);
    expect(UpdateSettingsPayloadSchema.safeParse({ wordScoringMode: 'invalid_word_mode' }).success).toBe(false);
    expect(getWordScoringWeights('standard_1_0')).toEqual({ uniquePoints: 1, collisionPoints: 0 });
    expect(getWordScoringWeights('classic_5_1')).toEqual({ uniquePoints: 5, collisionPoints: 1 });
    expect(getWordScoringWeights(undefined)).toEqual({ uniquePoints: 1, collisionPoints: 0 });
    expect(sanitizeDefaultRoomSettings({ wordScoringMode: 'classic_5_1' }).wordScoringMode).toBe(
      'classic_5_1',
    );
    expect(FACTORY_DEFAULT_ROOM_SETTINGS.wordScoringMode).toBe('standard_1_0');

    // Multi-team helpers: getActiveTeamIds & pickAdditionalTeamConfig
    expect(getActiveTeamIds(undefined)).toEqual(['A', 'B']);
    expect(getActiveTeamIds({ activeTeamIds: ['A', 'B', 'C', 'D'] })).toEqual(['A', 'B', 'C', 'D']);
    const init = pickInitialTeamsConfig();
    const extraC = pickAdditionalTeamConfig(
      init.vibe,
      [init.teamA.name, init.teamB.name],
      [init.teamA.colorId, init.teamB.colorId],
    );
    expect(extraC.colorId).not.toBe(init.teamA.colorId);
    expect(extraC.colorId).not.toBe(init.teamB.colorId);
    expect(extraC.name).not.toBe(init.teamA.name);
    expect(extraC.name).not.toBe(init.teamB.name);
    expect(extraC.name.length).toBeLessThanOrEqual(MAX_TEAM_NAME_LENGTH);
    expect(UpdateSettingsPayloadSchema.safeParse({ houseRulesText: 'Vale gíria\nSem diminutivo' }).success).toBe(true);
    expect(
      UpdateSettingsPayloadSchema.safeParse({
        houseRulesText: 'a'.repeat(MAX_HOUSE_RULES_LENGTH + 1),
      }).success,
    ).toBe(false);

    expect(parseHouseRulesLines(undefined)).toEqual([...DEFAULT_HOUSE_RULES_LINES]);
    expect(parseHouseRulesLines('')).toEqual([]);
    expect(parseHouseRulesLines('• Regra 1\n- Regra 2\n\n  Regra 3  ')).toEqual([
      'Regra 1',
      'Regra 2',
      'Regra 3',
    ]);
    expect(DEFAULT_HOUSE_RULES_TEXT.length).toBeLessThanOrEqual(MAX_HOUSE_RULES_LENGTH);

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

  it('generates randomized distinct initial team colors and hybrid PT-BR matched cool-or-silly team names with zero component overlap', () => {
    for (const name of [...COOL_TEAM_NAMES, ...SILLY_TEAM_NAMES]) {
      expect(name.length).toBeGreaterThan(0);
      expect(name.length).toBeLessThanOrEqual(MAX_TEAM_NAME_LENGTH);
    }

    const validColorIds = new Set(TEAM_COLORS.map((c) => c.id));
    const tokensOf = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 4);

    // Sample 120 random draws to verify distinctness, max length, high variety, and zero noun/modifier overlap
    const uniqueGenerated = new Set<string>();
    let sawCool = false;
    let sawSilly = false;
    for (let i = 0; i < 120; i++) {
      const picked = pickInitialTeamsConfig();
      expect(picked.teamA.colorId).not.toBe(picked.teamB.colorId);
      expect(validColorIds.has(picked.teamA.colorId)).toBe(true);
      expect(validColorIds.has(picked.teamB.colorId)).toBe(true);
      expect(picked.teamA.name).not.toBe(picked.teamB.name);
      expect(picked.teamA.name.length).toBeLessThanOrEqual(MAX_TEAM_NAME_LENGTH);
      expect(picked.teamB.name.length).toBeLessThanOrEqual(MAX_TEAM_NAME_LENGTH);

      const tokA = new Set(tokensOf(picked.teamA.name));
      for (const tok of tokensOf(picked.teamB.name)) {
        expect(tokA.has(tok)).toBe(false);
      }

      uniqueGenerated.add(picked.teamA.name);
      uniqueGenerated.add(picked.teamB.name);
      if (picked.vibe === 'cool') sawCool = true;
      else sawSilly = true;
    }

    expect(sawCool).toBe(true);
    expect(sawSilly).toBe(true);
    // Hybrid combinatorial generator produces far more than the original 36 curated names
    expect(uniqueGenerated.size).toBeGreaterThan(80);

    // Forced vibe never mixes cool and silly pools
    const coolPair = pickTeamNamePair(Math.random, 'cool');
    expect(coolPair.vibe).toBe('cool');
    const sillyPair = pickTeamNamePair(Math.random, 'silly');
    expect(sillyPair.vibe).toBe('silly');
  });

  it('sanitizes global DefaultRoomSettings defensively and validates Voting Mode schemas & eligibility edge cases', () => {
    // Null / undefined -> factory defaults
    expect(sanitizeDefaultRoomSettings(undefined)).toEqual(FACTORY_DEFAULT_ROOM_SETTINGS);
    expect(sanitizeDefaultRoomSettings(null)).toEqual(FACTORY_DEFAULT_ROOM_SETTINGS);

    // Clamping, CRLF normalization, 400-char cap, invalid enum fallback, NaN handling
    const sanitized = sanitizeDefaultRoomSettings({
      houseRulesText: `${'x'.repeat(MAX_HOUSE_RULES_LENGTH + 25)}\r\nextra`,
      showRulesReminder: false,
      roundDurationSeconds: 9999,
      scoringMode: 'bogus',
      votingModeEnabled: true,
      whereIsThreshold: 99,
      showTeamWordsInVotingMode: true,
    });
    expect(sanitized.houseRulesText).toHaveLength(MAX_HOUSE_RULES_LENGTH);
    expect(sanitized.showRulesReminder).toBe(false);
    expect(sanitized.roundDurationSeconds).toBe(MAX_ROUND_SECONDS);
    expect(sanitized.scoringMode).toBe('total_points');
    expect(sanitized.votingModeEnabled).toBe(true);
    expect(sanitized.whereIsThreshold).toBe(MAX_WHERE_IS_THRESHOLD);
    expect(sanitized.showTeamWordsInVotingMode).toBe(true);

    const lowClamp = sanitizeDefaultRoomSettings({
      houseRulesText: 'Linha 1\r\nLinha 2',
      roundDurationSeconds: 5,
      whereIsThreshold: 0,
      scoringMode: 'round_wins',
    });
    expect(lowClamp.houseRulesText).toBe('Linha 1\nLinha 2');
    expect(lowClamp.roundDurationSeconds).toBe(MIN_ROUND_SECONDS);
    expect(lowClamp.whereIsThreshold).toBe(MIN_WHERE_IS_THRESHOLD);
    expect(lowClamp.scoringMode).toBe('round_wins');

    const nanFallback = sanitizeDefaultRoomSettings({
      roundDurationSeconds: Number.NaN,
      whereIsThreshold: Number.POSITIVE_INFINITY,
    });
    expect(nanFallback.roundDurationSeconds).toBe(FACTORY_DEFAULT_ROOM_SETTINGS.roundDurationSeconds);
    expect(nanFallback.whereIsThreshold).toBe(FACTORY_DEFAULT_ROOM_SETTINGS.whereIsThreshold);

    // Voting Mode Zod schemas
    expect(
      UpdateSettingsPayloadSchema.safeParse({
        votingModeEnabled: true,
        whereIsThreshold: 3,
        showTeamWordsInVotingMode: true,
      }).success,
    ).toBe(true);
    expect(UpdateSettingsPayloadSchema.safeParse({ whereIsThreshold: 0 }).success).toBe(false);
    expect(UpdateSettingsPayloadSchema.safeParse({ whereIsThreshold: 6 }).success).toBe(false);

    expect(CastVotePayloadSchema.safeParse({ wordId: 'w1', choice: 'approve' }).success).toBe(true);
    expect(CastVotePayloadSchema.safeParse({ wordId: 'w1', choice: 'reject' }).success).toBe(true);
    expect(CastVotePayloadSchema.safeParse({ wordId: 'w1', choice: 'where_is' }).success).toBe(true);
    expect(CastVotePayloadSchema.safeParse({ wordId: 'w1', choice: 'abstain' }).success).toBe(false);

    expect(PlaceVotePinPayloadSchema.safeParse({ wordId: 'w1', x: 0, y: 1 }).success).toBe(true);
    expect(PlaceVotePinPayloadSchema.safeParse({ wordId: 'w1', x: -0.1, y: 0.5 }).success).toBe(false);
    expect(PlaceVotePinPayloadSchema.safeParse({ wordId: 'w1', x: 0.5, y: 1.2 }).success).toBe(false);

    expect(VotingSetEditingPayloadSchema.safeParse({ editing: true }).success).toBe(true);
    expect(VotingCorrectWordPayloadSchema.safeParse({ wordId: 'w1', correctedText: 'abacate' }).success).toBe(true);
    expect(VotingCorrectWordPayloadSchema.safeParse({ wordId: 'w1', correctedText: '' }).success).toBe(false);
    expect(VotingForceClosePayloadSchema.safeParse({ wordId: 'w1' }).success).toBe(true);

    // Eligibility edge cases: 0 devices, 1 device, 2:5 ratio
    expect(validateVotingModeEligibility([]).eligible).toBe(false);
    expect(validateVotingModeEligibility([{ playerNames: ['A'] }]).eligible).toBe(false);
    const ratio5to2 = validateVotingModeEligibility([
      { playerNames: ['A', 'B'] },
      { playerNames: ['C', 'D', 'E', 'F', 'G'] },
      { playerNames: ['H', 'I'] },
    ]);
    expect(ratio5to2.eligible).toBe(false);
    expect(ratio5to2.maxPeoplePerDevice).toBe(5);
    expect(ratio5to2.minPeoplePerDevice).toBe(2);
  });
});
