import { describe, expect, it } from 'vitest';
import type { ImageAsset } from '@vibe-foco/shared';
import {
  addRoomTeam,
  adoptExistingDevice,
  beginPlaying,
  computeMatchMvpStats,
  computeScoringBreakdown,
  createInitialRoomState,
  endGracePeriod,
  endMatch,
  EngineError,
  enterGracePeriod,
  finalTouchWord,
  finishScoring,
  joinNewDevice,
  leaveDevice,
  moveDeviceTeam,
  pauseRound,
  pickRandomLetter,
  pickRoundImage,
  pickRoundLetter,
  prepareNextRound,
  projectRoomSnapshot,
  removeRoomTeam,
  restartRoomToLobby,
  resumeRound,
  reviewCurrentWord,
  startCountdown,
  startMatch,
  startScoring,
  submitWord,
  transferHostRole,
  updateRoomSettings,
  updateTeamConfig,
} from './gameEngine.js';

const MOCK_IMAGES: ImageAsset[] = Array.from({ length: 4 }, (_, i) => ({
  id: `img-${i + 1}`,
  filename: `0${i + 1}-scene.png`,
  label: `Cena ${i + 1}`,
  url: `/api/images/img-${i + 1}`,
  collectionId: 'colecao-demo',
  collectionName: 'Coleção de Demonstração',
}));
const VALID_IMG_IDS = new Set(MOCK_IMAGES.map((i) => i.id));

function setupRoomWithTwoPlayers() {
  const room = createInitialRoomState('A7K9M2', MOCK_IMAGES, 1000);
  const host = joinNewDevice(
    room,
    { iconId: 'fox', playerNames: ['Alice', 'Ana'], teamId: 'A' },
    30,
    1010,
  );
  const p2 = joinNewDevice(
    room,
    { iconId: 'robot', playerNames: ['Bruno'], teamId: 'B' },
    30,
    1020,
  );
  return { room, host: host.device, p2: p2.device };
}

describe('gameEngine — Lobby, Teams, Host & Session Adoption', () => {
  it('assigns first joined device as host and keeps subsequent devices as normal players', () => {
    const { room, host, p2 } = setupRoomWithTwoPlayers();
    expect(room.hostDeviceId).toBe(host.id);
    expect(p2.id).not.toBe(room.hostDeviceId);
  });

  it('enforces host permissions, unique team colors, and min players/images before starting', () => {
    const room = createInitialRoomState('A7K9M2', MOCK_IMAGES);
    const { device: host } = joinNewDevice(
      room,
      { iconId: 'fox', playerNames: ['Alice'], teamId: 'A' },
      30,
    );

    // Cannot start with Team B empty
    expect(() => startMatch(room, host.id, VALID_IMG_IDS)).toThrowError(EngineError);

    const { device: p2 } = joinNewDevice(
      room,
      { iconId: 'cat', playerNames: ['Bob'], teamId: 'B' },
      30,
    );

    // Non-host cannot update settings or start
    expect(() =>
      updateRoomSettings(room, p2.id, { roundDurationSeconds: 90 }, VALID_IMG_IDS),
    ).toThrowError(/anfitrião/i);

    // Duplicate team color rejected
    expect(() =>
      updateTeamConfig(room, host.id, {
        teamId: 'A',
        name: 'Time A',
        colorId: room.teams.B.colorId,
      }),
    ).toThrowError(/cor(es)? temática(s)? diferente(s)?/i);

    // Zero images selected rejected
    updateRoomSettings(room, host.id, { selectedImageIds: [] }, VALID_IMG_IDS);
    expect(() => startMatch(room, host.id, VALID_IMG_IDS)).toThrowError(/pelo menos 1 imagem/i);

    // Move device works in LOBBY
    moveDeviceTeam(room, host.id, p2.id, 'A');
    expect(room.devices[p2.id]!.teamId).toBe('A');
    moveDeviceTeam(room, host.id, p2.id, 'B');

    // Transfer host works for connected device
    transferHostRole(room, host.id, p2.id);
    expect(room.hostDeviceId).toBe(p2.id);
  });

  it('blocks new devices after match starts and supports orphan adoption + force takeover', () => {
    const { room, host, p2 } = setupRoomWithTwoPlayers();
    startMatch(room, host.id, VALID_IMG_IDS);

    // Late join strictly blocked
    expect(() =>
      joinNewDevice(room, { iconId: 'dino', playerNames: ['Carlos'], teamId: 'A' }, 30),
    ).toThrowError(/já começou/i);

    // Cannot move teams once match started
    expect(() => moveDeviceTeam(room, host.id, p2.id, 'A')).toThrowError(/andamento/i);

    // Online device adoption requires force=true
    expect(() => adoptExistingDevice(room, p2.id, false)).toThrowError(/conectado/i);

    const oldToken = room.deviceTokens[p2.id];
    const forced = adoptExistingDevice(room, p2.id, true);
    expect(forced.replacedOnlineSession).toBe(true);
    expect(forced.newDeviceToken).not.toBe(oldToken);

    // Disconnected device adopts directly with force=false
    room.devices[host.id]!.connected = false;
    const adoptedHost = adoptExistingDevice(room, host.id, false);
    expect(adoptedHost.replacedOnlineSession).toBe(false);
    expect(room.hostDeviceId).toBe(host.id);
  });

  it('allows leaving mid-game leaving team short-handed and hands off host if host leaves', () => {
    const { room, host, p2 } = setupRoomWithTwoPlayers();
    startMatch(room, host.id, VALID_IMG_IDS);

    leaveDevice(room, host.id);
    expect(room.devices[host.id]).toBeUndefined();
    expect(room.hostDeviceId).toBe(p2.id);
  });
});

describe('gameEngine — Letters, Images, Round Flow, Pause & Grace Period', () => {
  it('excludes K/W/Y on random draw and allows manual A-Z selection', () => {
    const picked = new Set<string>();
    for (let i = 0; i < 60; i++) {
      picked.add(pickRandomLetter([]));
    }
    expect(picked.has('K')).toBe(false);
    expect(picked.has('W')).toBe(false);
    expect(picked.has('Y')).toBe(false);

    // Falls back to K/W/Y only when all 23 standard letters are already used
    const all23 = 'ABCDEFGHIJLMNOPQRSTUVXZ'.split('');
    const fallback = pickRandomLetter(all23);
    expect(['K', 'W', 'Y']).toContain(fallback);

    const { room, host } = setupRoomWithTwoPlayers();
    startMatch(room, host.id, VALID_IMG_IDS);
    expect(pickRoundLetter(room, host.id, 'manual', 'K')).toBe('K');
    expect(pickRoundImage(room, host.id, 'manual', VALID_IMG_IDS, 'img-2')).toBe('img-2');

    // Custom allowedLetters strictly excludes disliked letters (e.g. Z, V) even after pool wrap-around
    const { room: customRoom, host: customHost } = setupRoomWithTwoPlayers();
    expect(() =>
      updateRoomSettings(customRoom, customHost.id, { allowedLetters: [] }, VALID_IMG_IDS),
    ).toThrow(/pelo menos 1 letra/i);

    updateRoomSettings(customRoom, customHost.id, { allowedLetters: ['A', 'B', 'C'] }, VALID_IMG_IDS);
    expect(customRoom.settings.allowedLetters).toEqual(['A', 'B', 'C']);

    for (let i = 0; i < 30; i++) {
      const drawn = pickRandomLetter(['A', 'B', 'C'], 'A', Math.random, customRoom.settings.allowedLetters);
      expect(['B', 'C']).toContain(drawn);
      expect(drawn).not.toBe('Z');
      expect(drawn).not.toBe('V');
    }

    startMatch(customRoom, customHost.id, VALID_IMG_IDS);
    expect(['A', 'B', 'C']).toContain(customRoom.currentRound!.letter);
    for (let i = 0; i < 15; i++) {
      const next = pickRoundLetter(customRoom, customHost.id, 'random');
      expect(['A', 'B', 'C']).toContain(next);
    }
    // Manual override still allows picking any A-Z letter explicitly
    expect(pickRoundLetter(customRoom, customHost.id, 'manual', 'Z')).toBe('Z');
  });

  it('preserves remainingMs across pause/resume and hides words & image in projected snapshots', () => {
    const { room, host, p2 } = setupRoomWithTwoPlayers();
    startMatch(room, host.id, VALID_IMG_IDS, 1000);
    pickRoundLetter(room, host.id, 'manual', 'A', 1000);
    startCountdown(room, host.id, 3000, 1000);
    beginPlaying(room, 4000);

    submitWord(room, host.id, 'árvore', 1200, 5000);
    submitWord(room, p2.id, 'avião', 900, 5200);

    // During PLAYING: TV gets counts only; players only get their own team words
    const tvPlaying = projectRoomSnapshot(room, 'TV', null, MOCK_IMAGES, 5500);
    expect(tvPlaying.currentRound?.imageUrl).toBeTruthy();
    expect(tvPlaying.currentRound?.wordCountA).toBe(1);
    expect(tvPlaying.currentRound?.wordCountB).toBe(1);
    expect(tvPlaying.currentRound?.wordsA).toHaveLength(0);
    expect(tvPlaying.currentRound?.wordsB).toHaveLength(0);

    const hostPlaying = projectRoomSnapshot(room, 'HOST', host.id, MOCK_IMAGES, 5500);
    expect(hostPlaying.currentRound?.wordsA).toHaveLength(1);
    expect(hostPlaying.currentRound?.wordsB).toHaveLength(0);

    // Pause 10 seconds in
    pauseRound(room, host.id, 14_000);
    expect(room.phase).toBe('PAUSED');
    expect(room.currentRound?.remainingMs).toBe(110_000);

    // During PAUSED: EVERYONE (TV, Player, AND Host!) receives NO image and NO words
    const tvPaused = projectRoomSnapshot(room, 'TV', null, MOCK_IMAGES, 15_000);
    const hostPaused = projectRoomSnapshot(room, 'HOST', host.id, MOCK_IMAGES, 15_000);
    const p2Paused = projectRoomSnapshot(room, 'PLAYER', p2.id, MOCK_IMAGES, 15_000);
    expect(tvPaused.currentRound?.imageUrl).toBeNull();
    expect(hostPaused.currentRound?.wordsA).toHaveLength(0);
    expect(hostPaused.currentRound?.wordsB).toHaveLength(0);
    expect(p2Paused.currentRound?.wordsB).toHaveLength(0);

    // Submissions blocked while paused
    expect(() => submitWord(room, host.id, 'abacaxi', 1000, 16_000)).toThrowError(/pausada/i);

    // Resume restores remainingMs
    resumeRound(room, host.id, 20_000);
    expect(room.phase).toBe('PLAYING');
    expect(room.currentRound?.phaseEndsAt).toBe(130_000);
  });

  it('deduplicates accent/hyphen equivalents within the same team and limits grace period to 1 word per device', () => {
    const { room, host, p2 } = setupRoomWithTwoPlayers();
    startMatch(room, host.id, VALID_IMG_IDS, 1000);
    pickRoundLetter(room, host.id, 'manual', 'A', 1000);
    startCountdown(room, host.id, 3000, 1000);
    beginPlaying(room, 4000);

    submitWord(room, host.id, 'Água', 1000, 5000);
    expect(() => submitWord(room, host.id, 'agua', 800, 5100)).toThrowError(/já foi enviada/i);

    submitWord(room, host.id, 'arco-íris', 1500, 5200);
    expect(() => submitWord(room, host.id, 'arco iris', 1200, 5300)).toThrowError(
      /já foi enviada/i,
    );

    // Opposite team CAN submit the same word
    expect(submitWord(room, p2.id, 'agua', 900, 5400).displayText).toBe('agua');

    // Enter grace period: image hidden immediately on TV; max 1 submission per device
    enterGracePeriod(room, 5000, 124_000);
    const tvGrace = projectRoomSnapshot(room, 'TV', null, MOCK_IMAGES, 124_100);
    expect(tvGrace.currentRound?.imageUrl).toBeNull();

    submitWord(room, host.id, 'abacate', 1100, 125_000);
    expect(() => submitWord(room, host.id, 'amora', 900, 126_000)).toThrowError(
      /tempo extra/i,
    );
  });

  it('skips review straight to INTER_ROUND if 0 words were submitted', () => {
    const { room, host } = setupRoomWithTwoPlayers();
    startMatch(room, host.id, VALID_IMG_IDS, 1000);
    startCountdown(room, host.id, 3000, 1000);
    beginPlaying(room, 4000);
    enterGracePeriod(room, 5000, 124_000);
    endGracePeriod(room, 129_000);

    expect(room.phase).toBe('INTER_ROUND');
    expect(room.history).toHaveLength(1);
    expect(room.history[0]!.pointsA).toBe(0);
    expect(room.history[0]!.pointsB).toBe(0);
  });
});

describe('gameEngine — Review, Corrections, Final Touches, Antimatter Scoring & MVPs', () => {
  it('handles alternating review order, correction duplicate removal, final touches, antimatter annihilation, MVPs, and restart', () => {
    const { room, host, p2 } = setupRoomWithTwoPlayers();
    startMatch(room, host.id, VALID_IMG_IDS, 1000);
    pickRoundLetter(room, host.id, 'manual', 'A', 1000);
    startCountdown(room, host.id, 3000, 1000);
    beginPlaying(room, 4000);

    // Host (Team A): 4 words (fast typist ~ 10 CPS)
    const wA1 = submitWord(room, host.id, 'água', 400, 5000); // 4 chars / 0.4s = 10 CPS
    const wA2 = submitWord(room, host.id, 'arv', 300, 5500); // typo -> will correct to 'árvore'
    const wA3 = submitWord(room, host.id, 'arvor', 500, 6000); // typo -> correcting to 'arvore' removes as duplicate!
    const wA4 = submitWord(room, host.id, 'abacaxi', 700, 6500); // 7 chars / 0.7s = 10 CPS

    // Player 2 (Team B): 3 words (slower typist ~ 2 CPS)
    const wB1 = submitWord(room, p2.id, 'agua', 2000, 5100); // matches Team A 'água' -> ANNIHILATED!
    const wB2 = submitWord(room, p2.id, 'anel', 2000, 5600); // unique -> +1
    const wB3 = submitWord(room, p2.id, 'alface', 3000, 6100); // will be blocked -> 0

    enterGracePeriod(room, 5000, 124_000);
    endGracePeriod(room, 129_000);

    // Round 1 starts with Team A — identical 'água'/'agua' are auto-confirmed & skipped!
    expect(room.phase).toBe('REVIEW');
    expect(room.currentRound?.reviewCursor?.teamOrder).toEqual(['A', 'B']);
    expect(wA1.status).toBe('APPROVED');
    expect(wA1.autoConfirmedMatch).toBe(true);
    expect(wB1.status).toBe('APPROVED');
    expect(wB1.autoConfirmedMatch).toBe(true);
    // Cursor automatically starts at wA2 (index 1) skipping auto-confirmed wA1
    expect(room.currentRound?.reviewCursor?.wordIndex).toBe(1);

    // Review Team A remaining pending words (wA2, wA3, wA4)
    // Correction must keep starting letter 'A'
    expect(() =>
      reviewCurrentWord(room, host.id, {
        wordId: wA2.id,
        action: 'correct',
        correctedText: 'banana',
      }),
    ).toThrowError(/começar com a letra/i);

    reviewCurrentWord(room, host.id, {
      wordId: wA2.id,
      action: 'correct',
      correctedText: 'árvore',
    });
    const dupRes = reviewCurrentWord(room, host.id, {
      wordId: wA3.id,
      action: 'correct',
      correctedText: 'arvore',
    });
    expect(dupRes.removedAsDuplicate).toBe(true);
    reviewCurrentWord(room, host.id, { wordId: wA4.id, action: 'approve' });

    // Review Team B remaining pending words (wB1 was auto-confirmed & skipped -> wB2, wB3)
    reviewCurrentWord(room, host.id, { wordId: wB2.id, action: 'approve' });
    const lastRes = reviewCurrentWord(room, host.id, { wordId: wB3.id, action: 'block' });
    expect(lastRes.movedToFinalTouches).toBe(true);
    expect(room.phase).toBe('FINAL_TOUCHES');

    // Final touches: flip wB3 to approved, then back to blocked
    finalTouchWord(room, host.id, { wordId: wB3.id, action: 'approve' });
    finalTouchWord(room, host.id, { wordId: wB3.id, action: 'block' });

    // Scoring & Antimatter Annihilation
    const breakdown = startScoring(room, host.id);
    expect(room.phase).toBe('SCORING');
    expect(breakdown.annihilatedPairs).toHaveLength(1);
    expect(breakdown.annihilatedPairs[0]!.normalizedKey).toBe('agua');
    expect(breakdown.roundPointsA).toBe(2); // árvore + abacaxi
    expect(breakdown.roundPointsB).toBe(1); // anel (agua annihilated, alface blocked)
    expect(room.teams.A.score).toBe(2);
    expect(room.teams.B.score).toBe(1);

    finishScoring(room);
    expect(room.phase).toBe('INTER_ROUND');

    // End match & verify MVPs (device entity stats & CPS >= 3 words)
    const mvps = endMatch(room, host.id);
    expect(room.phase).toBe('GAME_OVER');
    expect(mvps.mostTyped.map((d) => d.deviceId)).toEqual([host.id, p2.id]); // both had 3 remaining words in history
    expect(mvps.mostScored.map((d) => d.deviceId)).toEqual([host.id]);
    expect(mvps.fastestTypist.map((d) => d.deviceId)).toEqual([host.id]);
    expect(mvps.slowestTypist.map((d) => d.deviceId)).toEqual([p2.id]);

    // Restart room preserves all logged-in devices & teams
    restartRoomToLobby(room, host.id);
    expect(room.phase).toBe('LOBBY');
    expect(room.teams.A.score).toBe(0);
    expect(room.teams.B.score).toBe(0);
    expect(Object.keys(room.devices)).toHaveLength(2);
    expect(room.hostDeviceId).toBe(host.id);
  });

  it('alternates starting review team on round 2 and excludes <3 word devices from speed MVPs', () => {
    const { room, host, p2 } = setupRoomWithTwoPlayers();
    startMatch(room, host.id, VALID_IMG_IDS, 1000);
    pickRoundLetter(room, host.id, 'manual', 'B', 1000);
    startCountdown(room, host.id, 3000, 1000);
    beginPlaying(room, 4000);
    // Only 1 word from host (< 3 words)
    const w1 = submitWord(room, host.id, 'bola', 400, 5000);
    enterGracePeriod(room, 5000, 124_000);
    endGracePeriod(room, 129_000);
    reviewCurrentWord(room, host.id, { wordId: w1.id, action: 'approve' });
    startScoring(room, host.id);
    finishScoring(room);

    // Round 2
    prepareNextRound(room, host.id, VALID_IMG_IDS, 130_000);
    pickRoundLetter(room, host.id, 'manual', 'C', 130_000);
    startCountdown(room, host.id, 3000, 130_000);
    beginPlaying(room, 133_000);
    submitWord(room, host.id, 'casa', 500, 134_000);
    submitWord(room, p2.id, 'carro', 1000, 134_200);
    enterGracePeriod(room, 5000, 250_000);
    endGracePeriod(room, 255_000);

    // Round 2 must start reviewing Team B first!
    expect(room.currentRound?.reviewCursor?.teamOrder).toEqual(['B', 'A']);

    // Check MVP speed exclusion directly (< 3 words => avgCps is null)
    const mvps = computeMatchMvpStats(room);
    expect(mvps.fastestTypist).toHaveLength(0);
    expect(mvps.slowestTypist).toHaveLength(0);
  });

  it('does not let a blocked word annihilate a valid opponent word', () => {
    const breakdown = computeScoringBreakdown(
      [
        {
          id: '1',
          teamId: 'A',
          deviceId: 'd1',
          originalText: 'guarda-chuva',
          displayText: 'guarda-chuva',
          normalizedKey: 'guarda chuva',
          status: 'APPROVED',
          submittedAt: 1,
          typingDurationMs: 1000,
          charCount: 12,
        },
      ],
      [
        {
          id: '2',
          teamId: 'B',
          deviceId: 'd2',
          originalText: 'guarda chuva',
          displayText: 'guarda chuva',
          normalizedKey: 'guarda chuva',
          status: 'BLOCKED',
          submittedAt: 2,
          typingDurationMs: 1000,
          charCount: 12,
        },
      ],
    );

    expect(breakdown.annihilatedPairs).toHaveLength(0);
    expect(breakdown.roundPointsA).toBe(1);
    expect(breakdown.roundPointsB).toBe(0);
  });

  it('auto-confirms identical words across both teams and jumps straight to FINAL_TOUCHES when none are pending', () => {
    const { room, host, p2 } = setupRoomWithTwoPlayers();
    startMatch(room, host.id, VALID_IMG_IDS, 1000);
    pickRoundLetter(room, host.id, 'manual', 'G', 1000);
    startCountdown(room, host.id, 3000, 1000);
    beginPlaying(room, 4000);

    const wA = submitWord(room, host.id, 'guarda-chuva', 1000, 5000);
    const wB = submitWord(room, p2.id, 'guarda chuva', 1100, 5100);

    enterGracePeriod(room, 5000, 124_000);
    endGracePeriod(room, 129_000);

    expect(wA.status).toBe('APPROVED');
    expect(wA.autoConfirmedMatch).toBe(true);
    expect(wB.status).toBe('APPROVED');
    expect(wB.autoConfirmedMatch).toBe(true);
    expect(room.phase).toBe('FINAL_TOUCHES');
    expect(room.currentRound?.reviewCursor).toBeNull();
  });

  it('tracks round victories (+1 per round won, 0 on tie) when scoringMode is round_wins while keeping round word points in history', () => {
    const { room, host, p2 } = setupRoomWithTwoPlayers();
    expect(room.settings.scoringMode).toBe('total_points');

    updateRoomSettings(room, host.id, { scoringMode: 'round_wins' }, VALID_IMG_IDS, 500);
    expect(room.settings.scoringMode).toBe('round_wins');

    // Helper to play a round with manual letter & auto-approve all pending words
    const playRound = (letter: string, wordsA: string[], wordsB: string[], baseTs: number) => {
      pickRoundLetter(room, host.id, 'manual', letter, baseTs);
      startCountdown(room, host.id, 3000, baseTs);
      beginPlaying(room, baseTs + 3000);
      for (const [idx, word] of wordsA.entries()) {
        submitWord(room, host.id, word, 800, baseTs + 4000 + idx * 100);
      }
      for (const [idx, word] of wordsB.entries()) {
        submitWord(room, p2.id, word, 800, baseTs + 5000 + idx * 100);
      }
      enterGracePeriod(room, 5000, baseTs + 10_000);
      endGracePeriod(room, baseTs + 15_000);

      while (room.phase === 'REVIEW' && room.currentRound?.reviewCursor) {
        const cur = room.currentRound.reviewCursor;
        const list =
          cur.teamOrder[cur.teamIndex] === 'A'
            ? room.currentRound.wordsA
            : room.currentRound.wordsB;
        const word = list[cur.wordIndex]!;
        reviewCurrentWord(room, host.id, { wordId: word.id, action: 'approve' }, baseTs + 20_000);
      }
      const breakdown = startScoring(room, host.id, baseTs + 25_000);
      finishScoring(room, baseTs + 26_000);
      return breakdown;
    };

    // Round 1: Team A wins 3 x 1 -> +1 victory for Team A
    startMatch(room, host.id, VALID_IMG_IDS, 1000);
    const r1 = playRound('B', ['bola', 'barco', 'bule'], ['banana'], 1000);
    expect(r1.roundPointsA).toBe(3);
    expect(r1.roundPointsB).toBe(1);
    expect(room.teams.A.score).toBe(1);
    expect(room.teams.B.score).toBe(0);
    expect(room.history[0]!.pointsA).toBe(3);
    expect(room.history[0]!.pointsB).toBe(1);

    // Round 2: Tie 1 x 1 -> neither team gets a victory
    prepareNextRound(room, host.id, VALID_IMG_IDS, 30_000);
    const r2 = playRound('C', ['casa'], ['carro'], 31_000);
    expect(r2.roundPointsA).toBe(1);
    expect(r2.roundPointsB).toBe(1);
    expect(room.teams.A.score).toBe(1);
    expect(room.teams.B.score).toBe(0);

    // Round 3: Team B wins 0 x 2 -> +1 victory for Team B (1 x 1 overall)
    prepareNextRound(room, host.id, VALID_IMG_IDS, 60_000);
    const r3 = playRound('D', [], ['dado', 'dente'], 61_000);
    expect(r3.roundPointsA).toBe(0);
    expect(r3.roundPointsB).toBe(2);
    expect(room.teams.A.score).toBe(1);
    expect(room.teams.B.score).toBe(1);

    // Restarting resets score to 0 x 0 while preserving scoringMode preference
    restartRoomToLobby(room, host.id, 90_000);
    expect(room.teams.A.score).toBe(0);
    expect(room.teams.B.score).toBe(0);
    expect(room.settings.scoringMode).toBe('round_wins');
  });

  it('persists explicit tvPerformanceMode override when Host toggles it in LOBBY', () => {
    const room = createInitialRoomState('PERF01', MOCK_IMAGES, 1000);
    const { device: host } = joinNewDevice(room, { iconId: 'fox', playerNames: ['Ana'], teamId: 'A' }, 12, 1001);

    expect(room.settings.tvPerformanceMode).toBeUndefined();
    updateRoomSettings(room, host.id, { tvPerformanceMode: true }, VALID_IMG_IDS, 1002);
    expect(room.settings.tvPerformanceMode).toBe(true);

    updateRoomSettings(room, host.id, { tvPerformanceMode: false }, VALID_IMG_IDS, 1003);
    expect(room.settings.tvPerformanceMode).toBe(false);

    // Custom house rules persist in room settings and normalize CRLF
    updateRoomSettings(
      room,
      host.id,
      { houseRulesText: 'Vale gíria regional\r\nSem plural' },
      VALID_IMG_IDS,
      1004,
    );
    expect(room.settings.houseRulesText).toBe('Vale gíria regional\nSem plural');
  });

  it('scores Focus Classic 5x1 mode (+5 unique, +1 collision) across round points, round MVPs, and match MVPs', () => {
    const room = createInitialRoomState('CLS510', MOCK_IMAGES, 1000);
    const { device: host } = joinNewDevice(room, { iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }, 12, 1001);
    const { device: pB } = joinNewDevice(room, { iconId: 'robot', playerNames: ['Bruno'], teamId: 'B' }, 12, 1002);

    updateRoomSettings(room, host.id, { wordScoringMode: 'classic_5_1' }, VALID_IMG_IDS, 1003);
    expect(room.settings.wordScoringMode).toBe('classic_5_1');

    startMatch(room, host.id, VALID_IMG_IDS, 2000);
    pickRoundLetter(room, host.id, 'manual', 'B', 2001);
    startCountdown(room, host.id, 3000, 2002);
    beginPlaying(room, 5000);

    // Team A: 1 unique ('bicicleta') + 1 collided ('bola') -> 5 + 1 = 6 pts
    submitWord(room, host.id, 'bicicleta', 800, 6000);
    submitWord(room, host.id, 'bola', 600, 6500);
    // Team B: 1 collided ('bola') -> 1 pt
    submitWord(room, pB.id, 'bola', 700, 7000);

    enterGracePeriod(room, 5000, 8000);
    endGracePeriod(room, 13_000);

    // 'bola' is auto-confirmed by exact cross-team collision; only 'bicicleta' needs manual approval
    expect(room.phase).toBe('REVIEW');
    reviewCurrentWord(room, host.id, { wordId: room.currentRound!.wordsA[0]!.id, action: 'approve' });
    expect(room.phase).toBe('FINAL_TOUCHES');

    const scoring = startScoring(room, host.id, 20_000);
    expect(scoring.wordScoringMode).toBe('classic_5_1');
    expect(scoring.uniqueWordPoints).toBe(5);
    expect(scoring.collisionWordPoints).toBe(1);
    expect(scoring.annihilatedPairs).toHaveLength(1);
    expect(scoring.uniqueWordsA).toHaveLength(1);
    expect(scoring.uniqueWordsB).toHaveLength(0);
    expect(scoring.roundPointsA).toBe(6);
    expect(scoring.roundPointsB).toBe(1);
    expect(scoring.roundMvpA?.scoredCount).toBe(6);
    expect(scoring.roundMvpB?.scoredCount).toBe(1);

    finishScoring(room, 25_000);
    expect(room.teams.A.score).toBe(6);
    expect(room.teams.B.score).toBe(1);

    const mvp = endMatch(room, host.id, 30_000);
    expect(mvp.mostScored[0]?.deviceId).toBe(host.id);
    expect(mvp.mostScored[0]?.totalScored).toBe(6);
    const brunoStats = mvp.allDevices.find((d) => d.deviceId === pB.id);
    expect(brunoStats?.totalScored).toBe(1);
  });

  it('supports 3 and 4 teams: add/remove with auto-redistribution, round-robin review, subset collisions in 5x1, and round_wins co-winners', () => {
    const room = createInitialRoomState('TEAM34', MOCK_IMAGES, 1000);
    const { device: host } = joinNewDevice(room, { iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }, 12, 1001);
    const { device: pB } = joinNewDevice(room, { iconId: 'robot', playerNames: ['Bruno'], teamId: 'B' }, 12, 1002);

    // Add Team C & Team D -> unique colors & names
    const addedC = addRoomTeam(room, host.id, 1003);
    const addedD = addRoomTeam(room, host.id, 1004);
    expect(addedC).toBe('C');
    expect(addedD).toBe('D');
    expect(room.activeTeamIds).toEqual(['A', 'B', 'C', 'D']);
    const colorSet = new Set([
      room.teams.A.colorId,
      room.teams.B.colorId,
      room.teams.C!.colorId,
      room.teams.D!.colorId,
    ]);
    expect(colorSet.size).toBe(4);
    expect(() => addRoomTeam(room, host.id, 1005)).toThrow(/limite máximo/i);

    // Join players onto C and D, then remove D -> player on D moves to team with fewest people!
    const { device: pC } = joinNewDevice(room, { iconId: 'cat', playerNames: ['Carla', 'Caio'], teamId: 'C' }, 12, 1006);
    const { device: pD } = joinNewDevice(room, { iconId: 'dog', playerNames: ['Diego'], teamId: 'D' }, 12, 1007);
    const removed = removeRoomTeam(room, host.id, 1008);
    expect(removed).toBe('D');
    expect(room.activeTeamIds).toEqual(['A', 'B', 'C']);
    expect(room.teams.D).toBeUndefined();
    // A has 1 person, B has 1, C has 2 -> Diego moves to A (first min-people tie)
    expect(pD.teamId).toBe('A');

    // Empty team blocks startMatch
    moveDeviceTeam(room, host.id, pC.id, 'B', 1009);
    expect(() => startMatch(room, host.id, VALID_IMG_IDS, 1010)).toThrow(/cada equipe ativa/i);
    moveDeviceTeam(room, host.id, pC.id, 'C', 1011);

    // Enable Focus Classic 5x1 + round_wins to test co-winners & subset collision
    updateRoomSettings(
      room,
      host.id,
      { wordScoringMode: 'classic_5_1', scoringMode: 'round_wins' },
      VALID_IMG_IDS,
      1012,
    );
    startMatch(room, host.id, VALID_IMG_IDS, 2000);
    pickRoundLetter(room, host.id, 'manual', 'B', 2001);
    startCountdown(room, host.id, 3000, 2002);
    beginPlaying(room, 5000);

    // A & B both write 'bola' (subset collision of 2 of 3 teams -> +1 pt each, C unaffected)
    // A writes unique 'bicicleta' (+5), B writes unique 'barco' (+5), C writes nothing (0)
    submitWord(room, host.id, 'bola', 600, 6000);
    submitWord(room, host.id, 'bicicleta', 700, 6100);
    submitWord(room, pB.id, 'bola', 600, 6200);
    submitWord(room, pB.id, 'barco', 700, 6300);

    enterGracePeriod(room, 5000, 8000);
    endGracePeriod(room, 13_000);

    // Round 1 review order: A -> B -> C
    expect(room.phase).toBe('REVIEW');
    expect(room.currentRound!.reviewCursor!.teamOrder).toEqual(['A', 'B', 'C']);

    while (room.phase === 'REVIEW' && room.currentRound?.reviewCursor) {
      const cur = room.currentRound.reviewCursor;
      const tid = cur.teamOrder[cur.teamIndex]!;
      const list = room.currentRound.wordsByTeam![tid]!;
      reviewCurrentWord(room, host.id, { wordId: list[cur.wordIndex]!.id, action: 'approve' });
    }

    const scoring = startScoring(room, host.id, 20_000);
    expect(scoring.collisionGroups).toHaveLength(1);
    expect(scoring.roundPointsByTeam).toEqual({ A: 6, B: 6, C: 0 });
    // Co-winners A and B tie at 6 (> C=0) -> both earn +1 win!
    expect(room.teams.A.score).toBe(1);
    expect(room.teams.B.score).toBe(1);
    expect(room.teams.C!.score).toBe(0);
  });
});
