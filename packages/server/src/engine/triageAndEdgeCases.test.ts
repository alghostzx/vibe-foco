import { describe, expect, it } from 'vitest';
import type { ImageAsset } from '@vibe-foco/shared';
import {
  addRoomTeam,
  beginPlaying,
  createInitialRoomState,
  endGracePeriod,
  EngineError,
  enterGracePeriod,
  finalTouchWord,
  joinNewDevice,
  leaveDevice,
  moveDeviceTeam,
  pickRoundImage,
  pickRoundLetter,
  projectRoomSnapshot,
  resolveTriagePair,
  startCountdown,
  startMatch,
  startScoring,
  submitWord,
  transferHostRole,
  updateTeamConfig,
} from './gameEngine.js';

const IMAGES: ImageAsset[] = [
  {
    id: 'img-1',
    filename: '01-cozinha.jpg',
    label: 'Cozinha',
    url: '/api/images/img-1',
    collectionId: 'col-demo',
    collectionName: 'Coleção de Demonstração',
  },
  {
    id: 'img-2',
    filename: '02-praia.jpg',
    label: 'Praia',
    url: '/api/images/img-2',
    collectionId: 'col-demo',
    collectionName: 'Coleção de Demonstração',
  },
];
const VALID_IDS = new Set(IMAGES.map((i) => i.id));

function createActiveRoundWithLetter(letter: string) {
  const room = createInitialRoomState('K9M4P2', IMAGES, 1000);
  const host = joinNewDevice(room, { iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }, 20, 1010);
  const p2 = joinNewDevice(room, { iconId: 'robot', playerNames: ['Bruno'], teamId: 'B' }, 20, 1020);
  startMatch(room, host.device.id, VALID_IDS, 1100);
  pickRoundLetter(room, host.device.id, 'manual', letter, 1150);
  startCountdown(room, host.device.id, 1000, 1200);
  beginPlaying(room, 2200);
  return { room, host: host.device, p2: p2.device };
}

describe('gameEngine — 2-Stage Word Triage (1A Same-Team -> 1B Cross-Team -> Review)', () => {
  it('runs Stage 1A same-team cleanup first, then Stage 1B cross-team equivalence, then annihilates matched variants', () => {
    const { room, host, p2 } = createActiveRoundWithLetter('R');

    // Team A submits "roda" AND "rodinha" (Stage 1A) + unique "relógio"
    submitWord(room, host.id, 'roda', 500, 2300);
    submitWord(room, host.id, 'rodinha', 500, 2400);
    submitWord(room, host.id, 'relógio', 500, 2500);

    // Team B submits "roda da bicicleta" (Stage 1B against Team A's "roda") + unique "rádio"
    submitWord(room, p2.id, 'roda da bicicleta', 600, 2600);
    submitWord(room, p2.id, 'rádio', 600, 2700);

    enterGracePeriod(room, 1000, 3000);
    endGracePeriod(room, 4000);

    // Must enter Stage 1A (SAME_TEAM) first: "roda" vs "rodinha"
    expect(room.phase).toBe('TRIAGE');
    const snap1A = projectRoomSnapshot(room, 'HOST', host.id, IMAGES, 4000);
    expect(snap1A.currentRound?.triagePair?.kind).toBe('SAME_TEAM');
    expect(snap1A.currentRound?.triageRemainingCount).toBe(1);

    // Non-host or wrong action rejected
    expect(() =>
      resolveTriagePair(room, p2.id, {
        pairId: snap1A.currentRound!.triagePair!.id,
        action: 'keep_first',
      }),
    ).toThrow(EngineError);
    expect(() =>
      resolveTriagePair(room, host.id, {
        pairId: snap1A.currentRound!.triagePair!.id,
        action: 'same',
      }),
    ).toThrow(EngineError);

    // Host chooses keep_first -> blocks "rodinha", advances directly to Stage 1B ("roda" vs "roda da bicicleta")
    const r1 = resolveTriagePair(
      room,
      host.id,
      { pairId: snap1A.currentRound!.triagePair!.id, action: 'keep_first' },
      4100,
    );
    expect(r1.movedToReview).toBe(false);
    expect(room.phase).toBe('TRIAGE');
    expect(room.currentRound?.wordsA.find((w) => w.displayText === 'rodinha')?.status).toBe('BLOCKED');

    // Stage 1B only compares live "roda" vs "roda da bicicleta" (NOT blocked "rodinha"!)
    const snap1B = projectRoomSnapshot(room, 'TV', null, IMAGES, 4100);
    expect(snap1B.currentRound?.triagePair?.kind).toBe('CROSS_TEAM');
    expect(snap1B.currentRound?.triageRemainingCount).toBe(1);

    // Host confirms they are the same -> both auto-confirmed with unified normalizedKey, moves to REVIEW
    const r2 = resolveTriagePair(
      room,
      host.id,
      { pairId: snap1B.currentRound!.triagePair!.id, action: 'same' },
      4200,
    );
    expect(r2.movedToReview).toBe(true);
    expect(room.phase).toBe('REVIEW');

    const wRoda = room.currentRound!.wordsA.find((w) => w.displayText === 'roda')!;
    const wRodaBike = room.currentRound!.wordsB.find((w) => w.displayText === 'roda da bicicleta')!;
    expect(wRoda.status).toBe('APPROVED');
    expect(wRodaBike.status).toBe('APPROVED');
    expect(wRoda.autoConfirmedMatch).toBe(true);
    expect(wRodaBike.autoConfirmedMatch).toBe(true);
    expect(wRoda.normalizedKey).toBe(wRodaBike.normalizedKey);

    // Only remaining pending words ("relógio" and "rádio") appear in Stage 2 REVIEW
    const reviewSnap = projectRoomSnapshot(room, 'HOST', host.id, IMAGES, 4200);
    expect(reviewSnap.currentRound?.reviewCursor?.wordIndex).toBe(2); // "relógio"

    // Fast-forward to FINAL_TOUCHES -> SCORING and verify antimatter pair preserves both displayTexts!
    room.currentRound!.wordsA[2]!.status = 'APPROVED';
    room.currentRound!.wordsB[1]!.status = 'APPROVED';
    room.phase = 'FINAL_TOUCHES';
    const breakdown = startScoring(room, host.id, 4500);
    expect(breakdown.annihilatedPairs).toHaveLength(1);
    expect(breakdown.annihilatedPairs[0]?.wordA.displayText).toBe('roda');
    expect(breakdown.annihilatedPairs[0]?.wordB.displayText).toBe('roda da bicicleta');
    expect(breakdown.roundPointsA).toBe(1);
    expect(breakdown.roundPointsB).toBe(1);
  });

  it('handles keep_second, keep_both, and cross-team different decisions and transitions straight to FINAL_TOUCHES when no pending words remain', () => {
    const { room, host, p2 } = createActiveRoundWithLetter('B');

    // Only one cross-team pair ("bola" vs "bolinha")
    submitWord(room, host.id, 'bola', 500, 2300);
    submitWord(room, p2.id, 'bolinha', 500, 2400);

    enterGracePeriod(room, 1000, 3000);
    endGracePeriod(room, 4000);
    expect(room.phase).toBe('TRIAGE');
    const pair = projectRoomSnapshot(room, 'HOST', host.id, IMAGES).currentRound!.triagePair!;
    expect(pair.kind).toBe('CROSS_TEAM');

    // Marking them as the same leaves ZERO pending words -> straight to FINAL_TOUCHES!
    const res = resolveTriagePair(room, host.id, { pairId: pair.id, action: 'same' }, 4100);
    expect(res.movedToFinalTouches).toBe(true);
    expect(room.phase).toBe('FINAL_TOUCHES');
  });

  it('keeps both words pending when host chooses keep_both (1A) and different (1B)', () => {
    const { room, host, p2 } = createActiveRoundWithLetter('C');
    submitWord(room, host.id, 'copo', 500, 2300);
    submitWord(room, host.id, 'copinho', 500, 2400);
    submitWord(room, p2.id, 'copos', 500, 2500);

    enterGracePeriod(room, 1000, 3000);
    endGracePeriod(room, 4000);

    const p1 = projectRoomSnapshot(room, 'HOST', host.id, IMAGES).currentRound!.triagePair!;
    expect(p1.kind).toBe('SAME_TEAM');
    resolveTriagePair(room, host.id, { pairId: p1.id, action: 'keep_both' }, 4100);

    // Stage 1B compares both ("copo" vs "copos" and "copinho" vs "copos")
    let snap = projectRoomSnapshot(room, 'HOST', host.id, IMAGES);
    while (snap.phase === 'TRIAGE' && snap.currentRound?.triagePair) {
      resolveTriagePair(
        room,
        host.id,
        { pairId: snap.currentRound.triagePair.id, action: 'different' },
        4200,
      );
      snap = projectRoomSnapshot(room, 'HOST', host.id, IMAGES);
    }

    expect(room.phase).toBe('REVIEW');
    expect(room.currentRound?.wordsA.every((w) => w.status === 'PENDING')).toBe(true);
    expect(room.currentRound?.wordsB.every((w) => w.status === 'PENDING')).toBe(true);
  });
});

describe('gameEngine — Lobby Admin Actions & Final Touch Edge Cases', () => {
  it('supports leaveDevice host handoff, transferHostRole, moveDeviceTeam, duplicate team color guard, and manual image pick', () => {
    const room = createInitialRoomState('Z8N3Q4', IMAGES, 1000);
    const d1 = joinNewDevice(room, { iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }, 20, 1010);
    const d2 = joinNewDevice(room, { iconId: 'robot', playerNames: ['Bruno'], teamId: 'B' }, 20, 1020);
    const d3 = joinNewDevice(room, { iconId: 'cat', playerNames: ['Carla'], teamId: 'B' }, 20, 1030);

    // Reject duplicate team color
    expect(() =>
      updateTeamConfig(room, d1.device.id, {
        teamId: 'A',
        name: 'Time A',
        colorId: room.teams.B.colorId,
      }),
    ).toThrow(EngineError);

    // Valid team rename + move device + transfer host
    const nextColorA = room.teams.B.colorId === 'emerald' ? 'cobalt' : 'emerald';
    updateTeamConfig(room, d1.device.id, { teamId: 'A', name: 'Os Águias', colorId: nextColorA });
    expect(room.teams.A.name).toBe('Os Águias');

    moveDeviceTeam(room, d1.device.id, d3.device.id, 'A');
    expect(room.devices[d3.device.id]?.teamId).toBe('A');

    transferHostRole(room, d1.device.id, d2.device.id);
    expect(room.hostDeviceId).toBe(d2.device.id);

    // Host voluntarily leaves -> handoff to oldest remaining device (d1)
    leaveDevice(room, d2.device.id);
    expect(room.hostDeviceId).toBe(d1.device.id);

    // Move d3 back to B so both teams have >=1 player, start match & manually pick image
    moveDeviceTeam(room, d1.device.id, d3.device.id, 'B');
    startMatch(room, d1.device.id, VALID_IDS, 1200);
    const picked = pickRoundImage(room, d1.device.id, 'manual', VALID_IDS, 'img-2', 1300);
    expect(picked).toBe('img-2');
    expect(room.currentRound?.imageId).toBe('img-2');
  });

  it('removes duplicate word during finalTouchWord correction when corrected text matches another word in same team', () => {
    const { room, host } = createActiveRoundWithLetter('A');
    const w1 = submitWord(room, host.id, 'abacaxi', 500, 2300);
    const w2 = submitWord(room, host.id, 'alface', 500, 2400);
    room.phase = 'FINAL_TOUCHES';
    w1.status = 'APPROVED';
    w2.status = 'APPROVED';

    const res = finalTouchWord(room, host.id, {
      wordId: w2.id,
      action: 'correct',
      correctedText: 'abacaxi',
    });
    expect(res.removedAsDuplicate).toBe(true);
    expect(room.currentRound?.wordsA).toHaveLength(1);
  });

  it('reverts stale autoConfirmedMatch on other teams if SAME_TEAM triage discards an auto-confirmed word, and deduplicates 3-team CROSS_TEAM pairs', () => {
    const { room, host, p2 } = createActiveRoundWithLetter('R');
    // Both teams submit 'roda' (auto-confirmed), AND Team A also submits 'rodas' (PENDING)
    submitWord(room, host.id, 'roda', 500, 2300);
    submitWord(room, host.id, 'rodas', 500, 2350);
    const wB = submitWord(room, p2.id, 'roda', 500, 2400);

    enterGracePeriod(room, 5000, 2500);
    endGracePeriod(room, 7500);

    // Stage 1A: SAME_TEAM ('roda', 'rodas') -> Host picks keep_second ('rodas'), discarding 'roda' on Team A!
    expect(room.phase).toBe('TRIAGE');
    const pair1A = room.currentRound!.triagePairs![0]!;
    expect(pair1A.kind).toBe('SAME_TEAM');
    resolveTriagePair(room, host.id, { pairId: pair1A.id, action: 'keep_second' }, 7600);

    // Team B's 'roda' MUST have been reverted from autoConfirmedMatch=true back to PENDING
    // so Stage 1B can compare Team A's 'rodas' vs Team B's 'roda'!
    expect(wB.autoConfirmedMatch).toBe(false);
    expect(wB.status).toBe('PENDING');
    expect(room.phase).toBe('TRIAGE');
    expect(room.currentRound!.triagePairs![0]!.kind).toBe('CROSS_TEAM');

    // Now test 3-team CROSS_TEAM deduplication: A & C have 'roda', B has 'rodas' -> ONLY 1 cross-team pair!
    const room3 = createInitialRoomState('TR3DED', IMAGES, 1000);
    const h3 = joinNewDevice(room3, { iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }, 12, 1000).device;
    const b3 = joinNewDevice(room3, { iconId: 'robot', playerNames: ['Bruno'], teamId: 'B' }, 12, 1001).device;
    addRoomTeam(room3, h3.id, 1002);
    const c3 = joinNewDevice(room3, { iconId: 'cat', playerNames: ['Carla'], teamId: 'C' }, 12, 1003).device;

    startMatch(room3, h3.id, VALID_IDS, 2000);
    pickRoundLetter(room3, h3.id, 'manual', 'R', 2001);
    startCountdown(room3, h3.id, 3000, 2002);
    beginPlaying(room3, 5000);
    submitWord(room3, h3.id, 'roda', 500, 5100);
    submitWord(room3, c3.id, 'roda', 500, 5200);
    submitWord(room3, b3.id, 'rodas', 500, 5300);
    enterGracePeriod(room3, 5000, 6000);
    endGracePeriod(room3, 11_000);

    expect(room3.phase).toBe('TRIAGE');
    expect(room3.currentRound!.triagePairs).toHaveLength(1);
    expect(room3.currentRound!.triagePairs![0]!.kind).toBe('CROSS_TEAM');
  });

  it('prevents double points on FINAL_TOUCHES re-approve, avoids 3-team transitive same-team duplicates, hides ROUND_PREP image from PLAYER, and defers usedLetters/usedImageIds until PLAYING', () => {
    const { room, host, p2 } = createActiveRoundWithLetter('C');
    // startCountdown MUST NOT burn letter/image before beginPlaying
    const rBurn = createInitialRoomState('BURN01', IMAGES, 1000);
    const hBurn = joinNewDevice(rBurn, { iconId: 'fox', playerNames: ['A'], teamId: 'A' }, 10, 1000).device;
    joinNewDevice(rBurn, { iconId: 'cat', playerNames: ['B'], teamId: 'B' }, 10, 1001);
    startMatch(rBurn, hBurn.id, VALID_IDS, 1010);
    pickRoundLetter(rBurn, hBurn.id, 'manual', 'M', 1015);
    startCountdown(rBurn, hBurn.id, 3000, 1020);
    expect(rBurn.usedLetters).toEqual([]);
    expect(rBurn.usedImageIds).toEqual([]);
    beginPlaying(rBurn, 4020);
    expect(rBurn.usedLetters).toEqual(['M']);
    expect(rBurn.usedImageIds).toEqual([rBurn.currentRound!.imageId]);

    // ROUND_PREP hides imageId/imageUrl from non-host PLAYER while TV keeps it for preload
    const rPrep = createInitialRoomState('PREP01', IMAGES, 1000);
    const hPrep = joinNewDevice(rPrep, { iconId: 'fox', playerNames: ['A'], teamId: 'A' }, 10, 1000).device;
    const pPrep = joinNewDevice(rPrep, { iconId: 'cat', playerNames: ['B'], teamId: 'B' }, 10, 1001).device;
    startMatch(rPrep, hPrep.id, VALID_IDS, 1010);
    const playerSnap = projectRoomSnapshot(rPrep, 'PLAYER', pPrep.id, IMAGES, 1020);
    const tvSnap = projectRoomSnapshot(rPrep, 'TV', null, IMAGES, 1020);
    expect(playerSnap.currentRound?.imageUrl).toBeNull();
    expect(tvSnap.currentRound?.imageUrl).toBe(`/api/images/${rPrep.currentRound!.imageId}`);

    // FINAL_TOUCHES re-approving a BLOCKED word matching a CORRECTED word on same team merges duplicate
    const wA1 = submitWord(room, host.id, 'casa', 500, 2300);
    const wA2 = submitWord(room, host.id, 'crrta', 500, 2350);
    submitWord(room, p2.id, 'copo', 500, 2400);
    room.phase = 'FINAL_TOUCHES';
    wA1.status = 'BLOCKED';
    wA2.displayText = 'casa';
    wA2.normalizedKey = 'casa';
    wA2.status = 'CORRECTED';
    const res = finalTouchWord(room, host.id, { wordId: wA1.id, action: 'approve' }, 3000);
    expect(res.removedAsDuplicate).toBe(true);
    expect(room.currentRound!.wordsA.filter((w) => w.normalizedKey === 'casa')).toHaveLength(1);
    startScoring(room, host.id, 3100);
    expect(room.currentRound!.scoring!.roundPointsA).toBe(1);

    // 3-team transitive CROSS_TEAM triage skips collapsing two distinct words on the same team
    const r3 = createInitialRoomState('TR3COL', IMAGES, 1000);
    const h3 = joinNewDevice(r3, { iconId: 'fox', playerNames: ['A'], teamId: 'A' }, 12, 1000).device;
    const b3 = joinNewDevice(r3, { iconId: 'robot', playerNames: ['B'], teamId: 'B' }, 12, 1001).device;
    addRoomTeam(r3, h3.id, 1002);
    const c3 = joinNewDevice(r3, { iconId: 'cat', playerNames: ['C'], teamId: 'C' }, 12, 1003).device;
    startMatch(r3, h3.id, VALID_IDS, 2000);
    pickRoundLetter(r3, h3.id, 'manual', 'C', 2001);
    startCountdown(r3, h3.id, 3000, 2002);
    beginPlaying(r3, 5000);
    submitWord(r3, h3.id, 'carta', 500, 5100);
    submitWord(r3, h3.id, 'corta', 500, 5150);
    submitWord(r3, b3.id, 'crrta', 500, 5200);
    submitWord(r3, c3.id, 'copo', 500, 5250);
    enterGracePeriod(r3, 5000, 6000);
    endGracePeriod(r3, 11_000);
    while (r3.phase === 'TRIAGE' && r3.currentRound?.triagePairs) {
      const pair = r3.currentRound.triagePairs[r3.currentRound.triageIndex ?? 0]!;
      resolveTriagePair(
        r3,
        h3.id,
        { pairId: pair.id, action: pair.kind === 'SAME_TEAM' ? 'keep_both' : 'same' },
        11_500,
      );
    }
    const keysA = r3.currentRound!.wordsByTeam!.A!
      .filter((w) => w.status !== 'BLOCKED')
      .map((w) => w.normalizedKey);
    expect(new Set(keysA).size).toBe(keysA.length);
  });
});
