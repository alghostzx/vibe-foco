import { describe, expect, it } from 'vitest';
import {
  validateVotingModeEligibility,
  type ImageAsset,
  type ServerRoomState,
} from '@vibe-foco/shared';
import {
  addRoomTeam,
  beginPlaying,
  createInitialRoomState,
  endGracePeriod,
  enterGracePeriod,
  joinNewDevice,
  leaveDevice,
  pauseRound,
  pickRoundLetter,
  projectRoomSnapshot,
  recordReviewEmote,
  resolveTriagePair,
  resumeRound,
  startCountdown,
  startMatch,
  submitWord,
  transferHostRole,
  updateRoomSettings,
} from './gameEngine.js';
import {
  advanceVotingWord,
  castWordVote,
  correctCurrentVotingWord,
  finishVotingLocating,
  forceCloseCurrentVotingWord,
  placeVotingPin,
  resolveCurrentVotingWord,
  setVotingHostEditing,
  shouldAutoCloseVoting,
  type VotingTimingConfig,
} from './votingEngine.js';

const IMAGES: ImageAsset[] = [
  {
    id: 'img-1',
    filename: '01-cozinha.png',
    label: 'Cozinha',
    url: '/api/images/img-1',
    collectionId: 'col-demo',
    collectionName: 'Demo',
  },
];
const VALID_IMG_IDS = new Set(IMAGES.map((i) => i.id));

const TIMING: VotingTimingConfig = {
  earlyMajorityDelayMs: 10_000,
  hardTimeoutMs: 30_000,
  locateTimeoutMs: 15_000,
  verdictHoldMs: 1_600,
};

function setupVotingRoom(opts?: {
  devices?: Array<{ teamId: 'A' | 'B'; playerNames: string[]; iconId: string }>;
  whereIsThreshold?: number;
  showTeamWordsInVotingMode?: boolean;
}) {
  const room = createInitialRoomState('VOT123', IMAGES, 1000, () => 0.1);
  const specs = opts?.devices ?? [
    { teamId: 'A', playerNames: ['Alice'], iconId: 'fox' },
    { teamId: 'A', playerNames: ['Bruno'], iconId: 'cat' },
    { teamId: 'B', playerNames: ['Carla'], iconId: 'dog' },
    { teamId: 'B', playerNames: ['Diego'], iconId: 'owl' },
    { teamId: 'B', playerNames: ['Eva'], iconId: 'frog' },
  ];
  const deviceIds = specs.map(
    (s) => joinNewDevice(room, s, 20, 1000).device.id,
  );
  const hostId = deviceIds[0]!;
  updateRoomSettings(
    room,
    hostId,
    {
      votingModeEnabled: true,
      whereIsThreshold: opts?.whereIsThreshold ?? 2,
      showTeamWordsInVotingMode: opts?.showTeamWordsInVotingMode ?? false,
    },
    VALID_IMG_IDS,
    1000,
  );
  return { room, hostId, deviceIds };
}

function advanceToPlaying(room: ServerRoomState, hostId: string, letter = 'A') {
  startMatch(room, hostId, VALID_IMG_IDS, 2000, () => 0.1);
  pickRoundLetter(room, hostId, 'manual', letter, 2000);
  startCountdown(room, hostId, 3000, 2000);
  beginPlaying(room, 5000);
}

describe('Collective Voting Mode — Eligibility, Anonymity & Rules', () => {
  it('enforces minimum 3 devices and max 2:1 people-per-device ratio', () => {
    expect(
      validateVotingModeEligibility([
        { playerNames: ['A'] },
        { playerNames: ['B'] },
      ]).eligible,
    ).toBe(false);

    expect(
      validateVotingModeEligibility([
        { playerNames: ['A'] },
        { playerNames: ['B', 'C'] },
        { playerNames: ['D'] },
      ]).eligible,
    ).toBe(true);

    expect(
      validateVotingModeEligibility([
        { playerNames: ['A', 'B'] },
        { playerNames: ['C', 'D', 'E', 'F'] },
        { playerNames: ['G', 'H'] },
      ]).eligible,
    ).toBe(true);

    const ratio3to1 = validateVotingModeEligibility([
      { playerNames: ['A'] },
      { playerNames: ['B', 'C', 'D'] },
      { playerNames: ['E'] },
    ]);
    expect(ratio3to1.eligible).toBe(false);
    expect(ratio3to1.reason).toContain('2:1');

    // startMatch rejects ineligible rooms when votingModeEnabled is true
    const { room, hostId } = setupVotingRoom({
      devices: [
        { teamId: 'A', playerNames: ['Alice'], iconId: 'fox' },
        { teamId: 'B', playerNames: ['Bruno', 'Carla', 'Diego'], iconId: 'cat' },
        { teamId: 'B', playerNames: ['Eva'], iconId: 'dog' },
      ],
    });
    expect(() => startMatch(room, hostId, VALID_IMG_IDS)).toThrow(/2:1/);
  });

  it('hides teammates words during PLAYING by default and exposes them only when switch is enabled', () => {
    const { room, hostId, deviceIds } = setupVotingRoom({ showTeamWordsInVotingMode: false });
    const [devA1, devA2] = deviceIds as [string, string];
    advanceToPlaying(room, hostId, 'A');

    submitWord(room, devA1, 'abacaxi', 800, 6000);
    submitWord(room, devA2, 'anel', 800, 7000);

    const snapA1 = projectRoomSnapshot(room, 'HOST', devA1, IMAGES, 8000);
    expect(snapA1.currentRound?.wordsA.map((w) => w.displayText)).toEqual(['abacaxi']);
    expect(snapA1.currentRound?.wordCountA).toBe(2);

    const snapA2 = projectRoomSnapshot(room, 'PLAYER', devA2, IMAGES, 8000);
    expect(snapA2.currentRound?.wordsA.map((w) => w.displayText)).toEqual(['anel']);

    // Regression: when A2 attempts a duplicate of A1's word ("abacaxi"), A2 is recorded as co-author
    // for voting exclusion, but "abacaxi" MUST NOT appear in A2's visible list when subsequent words arrive!
    expect(() => submitWord(room, devA2, 'abacaxi', 700, 8100)).toThrow(/já foi enviada/);
    submitWord(room, devA1, 'aviao', 700, 8200);
    const snapA2AfterDup = projectRoomSnapshot(room, 'PLAYER', devA2, IMAGES, 8300);
    expect(snapA2AfterDup.currentRound?.wordsA.map((w) => w.displayText)).toEqual(['anel']);

    // When opt-in switch is turned on, teammates see full team list
    room.settings.showTeamWordsInVotingMode = true;
    const snapA2Visible = projectRoomSnapshot(room, 'PLAYER', devA2, IMAGES, 8400);
    expect(snapA2Visible.currentRound?.wordsA.map((w) => w.displayText)).toEqual([
      'abacaxi',
      'anel',
      'aviao',
    ]);
  });

  it('blocks voting for original author AND teammates who submitted exact duplicates or merged SAME_TEAM variants', () => {
    const { room, hostId, deviceIds } = setupVotingRoom();
    const [devA1, devA2, devB1, devB2, devB3] = deviceIds as [
      string,
      string,
      string,
      string,
      string,
    ];
    advanceToPlaying(room, hostId, 'A');

    // A1 submits "abacaxi", A2 tries exact duplicate "abacaxi" -> throws but records A2 as co-author
    submitWord(room, devA1, 'abacaxi', 800, 6000);
    expect(() => submitWord(room, devA2, 'abacaxi', 700, 6500)).toThrow(/já foi enviada/);

    // A1 submits "anel", A2 submits "aneis" -> SAME_TEAM triage merges authors when keeping "anel"
    submitWord(room, devA1, 'anel', 800, 7000);
    submitWord(room, devA2, 'aneis', 800, 7500);

    // Identical word on both teams -> auto-confirmed and skipped from voting queue
    submitWord(room, devA1, 'agua', 800, 8000);
    submitWord(room, devB1, 'água', 800, 8200);

    enterGracePeriod(room, 5000, 10000);
    endGracePeriod(room, 15000);

    expect(room.phase).toBe('TRIAGE');
    // During TRIAGE in voting mode, snapshot hides non-pair words
    const tvTriageSnap = projectRoomSnapshot(room, 'TV', null, IMAGES, 15000);
    expect(tvTriageSnap.currentRound!.wordsA.length + tvTriageSnap.currentRound!.wordsB.length).toBe(2);

    const pairId = room.currentRound!.triagePairs![0]!.id;
    const res = resolveTriagePair(room, hostId, { pairId, action: 'keep_first' }, 16000);
    expect(res.movedToReview).toBe(true);
    expect(room.phase).toBe('REVIEW');
    expect(room.currentRound?.voting).toBeTruthy();

    // Queue has 2 pending words (abacaxi & anel); auto-confirmed "agua" is skipped
    expect(room.currentRound!.voting!.queueWordIds).toHaveLength(2);

    // Project snapshot during voting: wordsA & wordsB MUST be strictly empty for ALL viewers
    const tvVoteSnap = projectRoomSnapshot(room, 'TV', null, IMAGES, 16000);
    const hostVoteSnap = projectRoomSnapshot(room, 'HOST', devA1, IMAGES, 16000);
    expect(tvVoteSnap.currentRound?.wordsA).toEqual([]);
    expect(tvVoteSnap.currentRound?.wordsB).toEqual([]);
    expect(hostVoteSnap.currentRound?.wordsA).toEqual([]);
    expect(hostVoteSnap.currentRound?.wordsB).toEqual([]);

    // Neither A1 nor A2 can vote on either of the 2 team-A words (both are authors!)
    const currentId = room.currentRound!.voting!.queueWordIds[0]!;
    expect(() => castWordVote(room, devA1, { wordId: currentId, choice: 'approve' }, 17000, TIMING)).toThrow(
      /não pode votar/,
    );
    expect(() => castWordVote(room, devA2, { wordId: currentId, choice: 'approve' }, 17000, TIMING)).toThrow(
      /não pode votar/,
    );

    // Only B1, B2, B3 are eligible voters (3 voters)
    expect(room.currentRound!.voting!.eligibleVoterIds.sort()).toEqual([devB1, devB2, devB3].sort());
  });

  it('implements 10s irrefutable majority auto-close, tie=approve, vote-change, and 30s hard timeout', () => {
    const { room, hostId, deviceIds } = setupVotingRoom();
    const [devA1, devA2, devB1, devB2, devB3] = deviceIds as [
      string,
      string,
      string,
      string,
      string,
    ];
    advanceToPlaying(room, hostId, 'A');
    submitWord(room, devA1, 'abacaxi', 800, 6000);
    submitWord(room, devA1, 'aviao', 800, 6500);

    enterGracePeriod(room, 5000, 10000);
    endGracePeriod(room, 15000);

    const voting = room.currentRound!.voting!;
    expect(voting.eligibleVoterIds).toHaveLength(4); // A2, B1, B2, B3

    const w1 = voting.queueWordIds[0]!;

    // 2 approves out of 4 voters: before 10s -> does NOT close yet
    const v1 = castWordVote(room, devA2, { wordId: w1, choice: 'approve' }, 16000, TIMING);
    expect(v1.closedWord).toBe(false);
    const v2 = castWordVote(room, devB1, { wordId: w1, choice: 'approve' }, 17000, TIMING);
    expect(v2.closedWord).toBe(false);
    expect(shouldAutoCloseVoting(room, voting, 20000, TIMING)).toBe(false); // elapsed = 5s < 10s

    // Voter can freely switch vote before close!
    castWordVote(room, devB1, { wordId: w1, choice: 'reject' }, 18000, TIMING);
    castWordVote(room, devB2, { wordId: w1, choice: 'reject' }, 19000, TIMING);
    // Now 1 approve, 2 reject, 1 undecided (total 4).
    // Even after 10s, 2 rejects out of 4 is NOT irrefutable (if last voter approves -> 2x2 tie = APPROVED!)
    expect(shouldAutoCloseVoting(room, voting, 26000, TIMING)).toBe(false);

    // Switch devA2 back to approve -> 2 approve, 2 reject -> ALL 4 voted -> closes immediately as APPROVED (tie = approve)!
    const vTie = castWordVote(room, devB3, { wordId: w1, choice: 'approve' }, 20000, TIMING);
    expect(vTie.closedWord).toBe(true);
    expect(vTie.verdict).toEqual({ status: 'APPROVED', approveCount: 2, rejectCount: 2 });

    // Advance to word 2
    const adv = advanceVotingWord(room, 22000);
    expect(adv.movedToFinalTouches).toBe(false);
    const w2 = voting.queueWordIds[1]!;

    // 2 approves out of 4 -> after 10s (elapsed >= 10s), 2 approves IS irrefutable because worst case is 2x2 tie (approved)!
    castWordVote(room, devA2, { wordId: w2, choice: 'approve' }, 23000, TIMING);
    castWordVote(room, devB1, { wordId: w2, choice: 'approve' }, 24000, TIMING);
    expect(shouldAutoCloseVoting(room, voting, 31999, TIMING)).toBe(false);
    expect(shouldAutoCloseVoting(room, voting, 32000, TIMING)).toBe(true);

    // If instead 3 rejects out of 4 -> irrefutable reject after 10s
    castWordVote(room, devA2, { wordId: w2, choice: 'reject' }, 25000, TIMING);
    castWordVote(room, devB1, { wordId: w2, choice: 'reject' }, 26000, TIMING);
    castWordVote(room, devB2, { wordId: w2, choice: 'reject' }, 27000, TIMING);
    expect(shouldAutoCloseVoting(room, voting, 32000, TIMING)).toBe(true);
    const verdict2 = resolveCurrentVotingWord(room, 32000, TIMING);
    expect(verdict2).toEqual({ status: 'BLOCKED', approveCount: 0, rejectCount: 3 });

    // Advance past last word -> transitions to FINAL_TOUCHES
    const advEnd = advanceVotingWord(room, 34000);
    expect(advEnd.movedToFinalTouches).toBe(true);
    expect(room.phase).toBe('FINAL_TOUCHES');
    expect(room.currentRound?.voting).toBeNull();
  });

  it('triggers "Onde você acha que está?" on threshold votes, separates author vs guess pins, and allows live Host correction preserving votes', () => {
    const { room, hostId, deviceIds } = setupVotingRoom({ whereIsThreshold: 2 });
    const [devA1, devA2, devB1, devB2, devB3] = deviceIds as [
      string,
      string,
      string,
      string,
      string,
    ];
    advanceToPlaying(room, hostId, 'A');
    submitWord(room, devA1, 'abacaxi', 800, 6000);

    enterGracePeriod(room, 5000, 10000);
    endGracePeriod(room, 15000);

    const voting = room.currentRound!.voting!;
    const w1 = voting.queueWordIds[0]!;

    // B3 votes approve; B1 votes where_is (1/2 -> not triggered yet); B2 votes where_is (2/2 -> LOCATING!)
    castWordVote(room, devB3, { wordId: w1, choice: 'approve' }, 16000, TIMING);
    const firstWhere = castWordVote(room, devB1, { wordId: w1, choice: 'where_is' }, 17000, TIMING);
    expect(firstWhere.triggeredLocating).toBe(false);

    const secondWhere = castWordVote(room, devB2, { wordId: w1, choice: 'where_is' }, 18000, TIMING);
    expect(secondWhere.triggeredLocating).toBe(true);
    expect(voting.subPhase).toBe('LOCATING');
    expect(voting.whereIsUsed).toBe(true);
    // B3's approve vote is preserved; B1 & B2's where_is votes are cleared so they can vote approve/reject after
    expect(voting.votes[devB3]).toBe('approve');
    expect(voting.votes[devB1]).toBeUndefined();
    expect(voting.votes[devB2]).toBeUndefined();

    // Non-author places guess pin -> does NOT schedule reveal
    const guessRes = placeVotingPin(room, devB1, { wordId: w1, x: 0.25, y: 0.35 }, 19000);
    expect(guessRes).toEqual({ isAuthor: false, shouldScheduleAntiSyncReveal: false });

    // Author places real pin -> schedules anti-sync reveal
    const authorRes = placeVotingPin(room, devA1, { wordId: w1, x: 0.72, y: 0.64 }, 20000);
    expect(authorRes).toEqual({ isAuthor: true, shouldScheduleAntiSyncReveal: true });

    // Finish LOCATING -> revealedPins anonymized (1 guess + 1 author), returns to VOTING
    const fin = finishVotingLocating(room, 21200, () => 0.5);
    expect(fin.hasAuthorPin).toBe(true);
    expect(voting.subPhase).toBe('VOTING');
    expect(voting.authorTimedOut).toBe(false);
    expect(voting.revealedPins).toEqual([
      { x: 0.72, y: 0.64, kind: 'author' },
      { x: 0.25, y: 0.35, kind: 'guess' },
    ]);

    // Cannot trigger where_is a second time on the same word
    expect(() =>
      castWordVote(room, devA2, { wordId: w1, choice: 'where_is' }, 22000, TIMING),
    ).toThrow(/já foi usado/);

    // Host edits word live -> pauses clock, updates text, PRESERVES B3's vote!
    setVotingHostEditing(room, hostId, true, 23000);
    expect(voting.hostEditing).toBe(true);
    expect(voting.votingResumedAt).toBeNull();

    const corr = correctCurrentVotingWord(
      room,
      hostId,
      { wordId: w1, correctedText: 'abacate' },
      24000,
    );
    expect(corr).toEqual({ removedAsDuplicate: false, movedToFinalTouches: false });
    expect(voting.hostEditing).toBe(false);
    expect(voting.votes[devB3]).toBe('approve'); // Preserved!
    expect(room.currentRound!.wordsA[0]!.displayText).toBe('abacate');

    // Host force-closes -> approves with status CORRECTED because text was corrected!
    const fc = forceCloseCurrentVotingWord(room, hostId, w1, 25000, TIMING);
    expect(fc).toEqual({ status: 'APPROVED', approveCount: 1, rejectCount: 0 });
    expect(room.currentRound!.wordsA[0]!.status).toBe('CORRECTED');
  });

  it('handles LOCATING timeout without author pin (authorTimedOut=true) while still revealing anonymous guess pins', () => {
    const { room, hostId, deviceIds } = setupVotingRoom({ whereIsThreshold: 1 });
    const [devA1, , devB1, devB2] = deviceIds as [string, string, string, string];
    advanceToPlaying(room, hostId, 'A');
    submitWord(room, devA1, 'abacaxi', 800, 6000);
    enterGracePeriod(room, 5000, 10000);
    endGracePeriod(room, 15000);

    const voting = room.currentRound!.voting!;
    const w1 = voting.queueWordIds[0]!;

    // Single where_is vote triggers LOCATING when whereIsThreshold=1
    const trigger = castWordVote(room, devB1, { wordId: w1, choice: 'where_is' }, 16000, TIMING);
    expect(trigger.triggeredLocating).toBe(true);
    expect(voting.subPhase).toBe('LOCATING');

    // Only non-authors place pins (out-of-bounds coordinates get clamped to [0, 1])
    placeVotingPin(room, devB1, { wordId: w1, x: -0.5, y: 1.8 }, 17000);
    placeVotingPin(room, devB2, { wordId: w1, x: 0.4, y: 0.5 }, 17500);

    // Timeout expires with zero author pins
    const fin = finishVotingLocating(room, 31000, () => 0.2);
    expect(fin.hasAuthorPin).toBe(false);
    expect(voting.authorTimedOut).toBe(true);
    expect(voting.subPhase).toBe('VOTING');
    expect(voting.votingResumedAt).toBe(31000);
    expect(voting.revealedPins).toHaveLength(2);
    expect(voting.revealedPins.every((p) => p.kind === 'guess')).toBe(true);
    expect(voting.revealedPins.every((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)).toBe(true);
  });

  it('supports multiple co-authors placing author pins in LOCATING and schedules anti-sync reveal only once', () => {
    const { room, hostId, deviceIds } = setupVotingRoom({ whereIsThreshold: 1 });
    const [devA1, devA2, devB1] = deviceIds as [string, string, string];
    advanceToPlaying(room, hostId, 'A');
    submitWord(room, devA1, 'abacaxi', 800, 6000);
    expect(() => submitWord(room, devA2, 'abacaxi', 700, 6200)).toThrow(/já foi enviada/);

    enterGracePeriod(room, 5000, 10000);
    endGracePeriod(room, 15000);

    const voting = room.currentRound!.voting!;
    const w1 = voting.queueWordIds[0]!;
    castWordVote(room, devB1, { wordId: w1, choice: 'where_is' }, 16000, TIMING);

    // First co-author schedules reveal; second co-author adds second author pin without re-scheduling
    const p1 = placeVotingPin(room, devA2, { wordId: w1, x: 0.3, y: 0.4 }, 17000);
    const p2 = placeVotingPin(room, devA1, { wordId: w1, x: 0.35, y: 0.42 }, 17200);
    expect(p1).toEqual({ isAuthor: true, shouldScheduleAntiSyncReveal: true });
    expect(p2).toEqual({ isAuthor: true, shouldScheduleAntiSyncReveal: false });

    finishVotingLocating(room, 18500);
    expect(voting.revealedPins.filter((p) => p.kind === 'author')).toHaveLength(2);
  });

  it('enforces 30s hard timeout (0x0 approves, 0x1 blocks) and skips voting directly to FINAL_TOUCHES when all words are auto-confirmed', () => {
    // 1. All words auto-confirmed -> jumps straight to FINAL_TOUCHES with voting=null
    const allAuto = setupVotingRoom();
    advanceToPlaying(allAuto.room, allAuto.hostId, 'A');
    submitWord(allAuto.room, allAuto.deviceIds[0]!, 'água', 700, 6000);
    submitWord(allAuto.room, allAuto.deviceIds[2]!, 'agua', 700, 6200);
    enterGracePeriod(allAuto.room, 5000, 10000);
    endGracePeriod(allAuto.room, 15000);
    expect(allAuto.room.phase).toBe('FINAL_TOUCHES');
    expect(allAuto.room.currentRound?.voting).toBeNull();

    // 2. Hard 30s timeout: 0 votes -> tie 0x0 = APPROVED; 1 reject -> BLOCKED
    const { room, hostId, deviceIds } = setupVotingRoom();
    const [devA1, , devB1] = deviceIds as [string, string, string];
    advanceToPlaying(room, hostId, 'A');
    submitWord(room, devA1, 'abacaxi', 700, 6000);
    submitWord(room, devA1, 'aviao', 700, 6500);
    enterGracePeriod(room, 5000, 10000);
    endGracePeriod(room, 15000);

    const voting = room.currentRound!.voting!;
    expect(shouldAutoCloseVoting(room, voting, 44999, TIMING)).toBe(false);
    expect(shouldAutoCloseVoting(room, voting, 45000, TIMING)).toBe(true);
    const vZero = resolveCurrentVotingWord(room, 45000, TIMING);
    expect(vZero).toEqual({ status: 'APPROVED', approveCount: 0, rejectCount: 0 });

    advanceVotingWord(room, 47000);
    const w2 = voting.queueWordIds[1]!;
    castWordVote(room, devB1, { wordId: w2, choice: 'reject' }, 48000, TIMING);
    expect(shouldAutoCloseVoting(room, voting, 77000, TIMING)).toBe(true);
    const vOneReject = resolveCurrentVotingWord(room, 77000, TIMING);
    expect(vOneReject).toEqual({ status: 'BLOCKED', approveCount: 0, rejectCount: 1 });
  });

  it('merges authors and removes duplicate when Host live-correction collides with a teammate word, handles mid-vote player leave, records emotes on active word, and rejects out-of-range whereIsThreshold', () => {
    const { room, hostId, deviceIds } = setupVotingRoom();
    expect(() =>
      updateRoomSettings(room, hostId, { whereIsThreshold: 0 }, VALID_IMG_IDS),
    ).toThrow(/Onde está/);
    expect(() =>
      updateRoomSettings(room, hostId, { whereIsThreshold: 6 }, VALID_IMG_IDS),
    ).toThrow(/Onde está/);

    const [devA1, devA2, devB1, devB2, devB3] = deviceIds as [
      string,
      string,
      string,
      string,
      string,
    ];
    advanceToPlaying(room, hostId, 'A');
    // Two distinct team A words submitted by different teammates (no triage collision: "abacaxi" vs "azul")
    submitWord(room, devA1, 'abacaxi', 700, 6000);
    submitWord(room, devA2, 'azul', 700, 6500);
    enterGracePeriod(room, 5000, 10000);
    endGracePeriod(room, 15000);

    const voting = room.currentRound!.voting!;
    expect(voting.queueWordIds).toHaveLength(2);
    const firstId = voting.queueWordIds[0]!;
    const secondId = voting.queueWordIds[1]!;
    const secondWord = room.currentRound!.wordsA.find((w) => w.id === secondId)!;

    // Emote during voting targets the currently active voting word for award tracking
    recordReviewEmote(room, devB1, 'fire');
    expect(room.currentRound!.emoteLog?.at(-1)?.targetWordId).toBe(firstId);

    // Host corrects first word into the exact text of the second word -> removedAsDuplicate=true & authors merged!
    const corr = correctCurrentVotingWord(
      room,
      hostId,
      { wordId: firstId, correctedText: secondWord.displayText },
      17000,
    );
    expect(corr).toEqual({ removedAsDuplicate: true, movedToFinalTouches: false });
    expect(room.currentRound!.wordsA).toHaveLength(1);
    expect(voting.queueWordIds[voting.currentIndex]).toBe(secondId);

    // Both A1 and A2 are now authors of the remaining word, so NEITHER can vote on it!
    expect(() =>
      castWordVote(room, devA1, { wordId: secondId, choice: 'approve' }, 18000, TIMING),
    ).toThrow(/não pode votar/);
    expect(() =>
      castWordVote(room, devA2, { wordId: secondId, choice: 'approve' }, 18000, TIMING),
    ).toThrow(/não pode votar/);

    // B1 and B2 vote approve (2/3 eligible). Then B3 leaves the room -> now 2/2 active eligible -> auto-closes!
    castWordVote(room, devB1, { wordId: secondId, choice: 'approve' }, 18500, TIMING);
    castWordVote(room, devB2, { wordId: secondId, choice: 'approve' }, 19000, TIMING);
    expect(shouldAutoCloseVoting(room, voting, 19500, TIMING)).toBe(false);

    leaveDevice(room, devB3, 19600);
    expect(shouldAutoCloseVoting(room, voting, 19700, TIMING)).toBe(true);
  });

  it('caps effective whereIsThreshold to eligibleCount so co-authors never make "Onde está?" unreachable', () => {
    const { room, hostId, deviceIds } = setupVotingRoom({
      whereIsThreshold: 2,
      devices: [
        { teamId: 'A', playerNames: ['Alice'], iconId: 'fox' },
        { teamId: 'A', playerNames: ['Bruno'], iconId: 'cat' },
        { teamId: 'B', playerNames: ['Carla'], iconId: 'dog' },
      ],
    });
    const [devA1, devA2, devB1] = deviceIds as [string, string, string];
    advanceToPlaying(room, hostId, 'A');
    submitWord(room, devA1, 'abacaxi', 700, 6000);
    // Bruno tries duplicate "abacaxi" -> becomes co-author -> only Carla (1 voter) is eligible!
    expect(() => submitWord(room, devA2, 'abacaxi', 700, 6200)).toThrow(/já foi enviada/);
    enterGracePeriod(room, 5000, 10000);
    endGracePeriod(room, 15000);

    const voting = room.currentRound!.voting!;
    expect(voting.eligibleVoterIds).toEqual([devB1]);

    // Projected ClientVotingView MUST cap whereIsThreshold from 2 down to 1
    const snap = projectRoomSnapshot(room, 'PLAYER', devB1, IMAGES, 16000, TIMING);
    expect(snap.currentRound?.voting?.eligibleCount).toBe(1);
    expect(snap.currentRound?.voting?.whereIsThreshold).toBe(1);

    // Single where_is vote from Carla immediately triggers LOCATING instead of getting stuck at 1/2!
    const res = castWordVote(room, devB1, { wordId: voting.queueWordIds[0]!, choice: 'where_is' }, 16500, TIMING);
    expect(res.triggeredLocating).toBe(true);
    expect(voting.subPhase).toBe('LOCATING');
  });

  it('rejects live Host editing during LOCATING, clears hostEditing on Host leave/transfer, and ignores BLOCKED words on duplicate check', () => {
    const { room, hostId, deviceIds } = setupVotingRoom({ whereIsThreshold: 1 });
    const [devA1, devA2, devB1] = deviceIds as [string, string, string];
    advanceToPlaying(room, hostId, 'A');
    // Same-team pair "abacaxi" + "abacaxis" -> triage keeps "abacaxis" and marks "abacaxi" BLOCKED
    submitWord(room, devA1, 'abacaxi', 700, 6000);
    submitWord(room, devA2, 'abacaxis', 700, 6200);
    enterGracePeriod(room, 5000, 10000);
    endGracePeriod(room, 15000);

    expect(room.phase).toBe('TRIAGE');
    const pairId = room.currentRound!.triagePairs![0]!.id;
    resolveTriagePair(room, hostId, { pairId, action: 'keep_second' }, 16000);
    expect(room.phase).toBe('REVIEW');

    const voting = room.currentRound!.voting!;
    const liveWordId = voting.queueWordIds[0]!;

    // Host corrects "abacaxis" -> "abacaxi" (which exists in wordsA ONLY as status=BLOCKED):
    // MUST update text in place instead of falsely deleting the live word as a duplicate!
    const corr = correctCurrentVotingWord(
      room,
      hostId,
      { wordId: liveWordId, correctedText: 'abacaxi' },
      16500,
    );
    expect(corr).toEqual({ removedAsDuplicate: false, movedToFinalTouches: false });
    const updatedLive = room.currentRound!.wordsA.find((w) => w.id === liveWordId)!;
    expect(updatedLive.displayText).toBe('abacaxi');
    expect(updatedLive.wasCorrectedText).toBe(true);

    // Trigger LOCATING -> Host live edit MUST be rejected during LOCATING
    castWordVote(room, devB1, { wordId: liveWordId, choice: 'where_is' }, 17000, TIMING);
    expect(voting.subPhase).toBe('LOCATING');
    expect(() => setVotingHostEditing(room, hostId, true, 17500)).toThrow(/localização/);
    expect(() =>
      correctCurrentVotingWord(room, hostId, { wordId: liveWordId, correctedText: 'abacate' }, 17600),
    ).toThrow(/localização/);

    // Return to VOTING, Host starts editing, then transfers Host -> hostEditing clears & clock resumes!
    finishVotingLocating(room, 18000);
    setVotingHostEditing(room, hostId, true, 18500);
    expect(voting.hostEditing).toBe(true);
    expect(voting.votingResumedAt).toBeNull();

    transferHostRole(room, hostId, devA2, 19000);
    expect(voting.hostEditing).toBe(false);
    expect(voting.votingResumedAt).toBe(19000);

    // New Host starts editing, then leaves room -> hostEditing clears & clock resumes!
    setVotingHostEditing(room, devA2, true, 19500);
    expect(voting.hostEditing).toBe(true);
    leaveDevice(room, devA2, 20000);
    expect(voting.hostEditing).toBe(false);
    expect(voting.votingResumedAt).toBe(20000);
  });

  it('excludes authors from ALL submitting teams when a subset of 3-4 teams submits the same word in Voting Mode', () => {
    const room = createInitialRoomState('VOTE3T', IMAGES, 1000);
    const host = joinNewDevice(room, { iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }, 12, 1000).device;
    const pB = joinNewDevice(room, { iconId: 'robot', playerNames: ['Bruno'], teamId: 'B' }, 12, 1001).device;
    addRoomTeam(room, host.id, 1002);
    const pC1 = joinNewDevice(room, { iconId: 'cat', playerNames: ['Carla'], teamId: 'C' }, 12, 1003).device;
    const pC2 = joinNewDevice(room, { iconId: 'dog', playerNames: ['Davi'], teamId: 'C' }, 12, 1004).device;

    room.settings.votingModeEnabled = true;
    room.settings.whereIsThreshold = 1;
    advanceToPlaying(room, host.id, 'E');

    // Teams A & B both submit 'elefante' (subset of 3 teams -> NOT auto-confirmed!)
    // All 3 teams submit 'escada' -> IS auto-confirmed and skipped in voting!
    submitWord(room, host.id, 'elefante', 700, 6000);
    submitWord(room, pB.id, 'elefante', 700, 6100);
    submitWord(room, host.id, 'escada', 700, 6200);
    submitWord(room, pB.id, 'escada', 700, 6300);
    submitWord(room, pC1.id, 'escada', 700, 6400);

    enterGracePeriod(room, 5000, 10_000);
    endGracePeriod(room, 15_000);

    expect(room.phase).toBe('REVIEW');
    const voting = room.currentRound!.voting!;
    // Only 1 item in queue ('elefante' grouped once; 'escada' auto-confirmed across all 3 teams!)
    expect(voting.queueWordIds).toHaveLength(1);
    const slotWordId = voting.queueWordIds[0]!;

    // Neither Alice (Team A) nor Bruno (Team B) can vote; ONLY Carla & Davi (Team C) are eligible!
    expect(voting.eligibleVoterIds.sort()).toEqual([pC1.id, pC2.id].sort());
    expect(() => castWordVote(room, host.id, { wordId: slotWordId, choice: 'approve' }, 16_000, TIMING)).toThrow(
      /não pode votar/,
    );
    expect(() => castWordVote(room, pB.id, { wordId: slotWordId, choice: 'approve' }, 16_100, TIMING)).toThrow(
      /não pode votar/,
    );

    // Both Alice (A) and Bruno (B) are recognized as authors in "Onde está?"
    const viewA = projectRoomSnapshot(room, 'HOST', host.id, IMAGES, 16_200, TIMING).currentRound!.voting!;
    const viewB = projectRoomSnapshot(room, 'PLAYER', pB.id, IMAGES, 16_200, TIMING).currentRound!.voting!;
    expect(viewA.isAuthor).toBe(true);
    expect(viewA.canVote).toBe(false);
    expect(viewB.isAuthor).toBe(true);
    expect(viewB.canVote).toBe(false);

    castWordVote(room, pC1.id, { wordId: slotWordId, choice: 'where_is' }, 16_300, TIMING);
    const pinB = placeVotingPin(room, pB.id, { wordId: slotWordId, x: 0.4, y: 0.5 }, 16_500);
    expect(pinB.isAuthor).toBe(true);
    finishVotingLocating(room, 18_000);

    // Carla & Davi both reject -> BOTH Team A's and Team B's 'elefante' become BLOCKED together!
    castWordVote(room, pC1.id, { wordId: slotWordId, choice: 'reject' }, 19_000, TIMING);
    const closeRes = castWordVote(room, pC2.id, { wordId: slotWordId, choice: 'reject' }, 19_100, TIMING);
    expect(closeRes.closedWord).toBe(true);
    expect(closeRes.verdict?.status).toBe('BLOCKED');

    const wordA = room.currentRound!.wordsByTeam!.A!.find((w) => w.normalizedKey === 'elefante')!;
    const wordB = room.currentRound!.wordsByTeam!.B!.find((w) => w.normalizedKey === 'elefante')!;
    expect(wordA.status).toBe('BLOCKED');
    expect(wordB.status).toBe('BLOCKED');
  });

  it('merges cross-team pending slot & scrubs newly-excluded author vote when Host live-corrects into another team word', () => {
    const room = createInitialRoomState('VOTEMR', IMAGES, 1000);
    const host = joinNewDevice(room, { iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }, 12, 1000).device;
    const pB = joinNewDevice(room, { iconId: 'robot', playerNames: ['Bruno'], teamId: 'B' }, 12, 1001).device;
    addRoomTeam(room, host.id, 1002);
    const pC = joinNewDevice(room, { iconId: 'cat', playerNames: ['Carla'], teamId: 'C' }, 12, 1003).device;

    room.settings.votingModeEnabled = true;
    advanceToPlaying(room, host.id, 'E');

    // Use two non-similar words so Stage 1B doesn't merge them first, then Host live-corrects one into the other
    submitWord(room, host.id, 'esfinge', 700, 6000);
    submitWord(room, pB.id, 'escada', 700, 6100);
    enterGracePeriod(room, 5000, 10_000);
    endGracePeriod(room, 15_000);

    const voting = room.currentRound!.voting!;
    expect(voting.queueWordIds).toHaveLength(2);
    const firstId = voting.queueWordIds[0]!;
    const firstIsA = room.currentRound!.wordsByTeam!.A![0]!.id === firstId;
    const otherVoter = firstIsA ? pB : host;
    const targetText = firstIsA ? 'escada' : 'esfinge';

    // Other team's author initially votes on the first word before correction
    castWordVote(room, otherVoter.id, { wordId: firstId, choice: 'reject' }, 16_000, TIMING);
    expect(voting.votes[otherVoter.id]).toBe('reject');

    // Host live-corrects first word into the other team's pending word -> merges slots & scrubs otherVoter's vote!
    correctCurrentVotingWord(room, host.id, { wordId: firstId, correctedText: targetText }, 16_500);
    expect(voting.queueWordIds).toHaveLength(1);
    expect(voting.eligibleVoterIds).toEqual([pC.id]);
    expect(voting.votes[otherVoter.id]).toBeUndefined();
  });

  it('splices tombstones cleanly when live correction collapses all linked words into same-team duplicates and reconciles already-decided cross-team matches', () => {
    const room = createInitialRoomState('VOTCLN', IMAGES, 1000);
    const host = joinNewDevice(room, { iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }, 12, 1000).device;
    const pA2 = joinNewDevice(room, { iconId: 'dog', playerNames: ['Ana'], teamId: 'A' }, 12, 1001).device;
    const pB = joinNewDevice(room, { iconId: 'robot', playerNames: ['Bruno'], teamId: 'B' }, 12, 1002).device;
    addRoomTeam(room, host.id, 1003);
    const pC = joinNewDevice(room, { iconId: 'cat', playerNames: ['Carla'], teamId: 'C' }, 12, 1004).device;

    room.settings.votingModeEnabled = true;
    advanceToPlaying(room, host.id, 'E');

    submitWord(room, host.id, 'esfinge', 700, 6000);
    submitWord(room, pA2.id, 'escada', 700, 6100);
    submitWord(room, pB.id, 'elefante', 700, 6200);
    enterGracePeriod(room, 5000, 10_000);
    endGracePeriod(room, 15_000);

    const voting = room.currentRound!.voting!;
    expect(voting.queueWordIds).toHaveLength(3);
    const firstId = voting.queueWordIds[0]!;
    const firstWord = [...room.currentRound!.wordsByTeam!.A!, ...room.currentRound!.wordsByTeam!.B!].find(
      (w) => w.id === firstId,
    )!;
    // Mark another team's word as already APPROVED with text 'escada' if first is B, or collide on A
    if (firstWord.teamId === 'A') {
      const targetText = firstWord.normalizedKey === 'esfinge' ? 'escada' : 'esfinge';
      const res = correctCurrentVotingWord(room, host.id, { wordId: firstId, correctedText: targetText }, 16_000);
      expect(res.removedAsDuplicate).toBe(true);
      // Tombstone MUST be spliced out -> queue drops from 3 to 2!
      expect(voting.queueWordIds).toHaveLength(2);
      expect(voting.queueWordIds).not.toContain(firstId);
    } else {
      // Force the 'elefante' slot to collide with an already-approved 'escada' on Team A
      const wEscada = room.currentRound!.wordsByTeam!.A!.find((w) => w.normalizedKey === 'escada')!;
      wEscada.status = 'APPROVED';
      const res = correctCurrentVotingWord(room, host.id, { wordId: firstId, correctedText: 'escada' }, 16_000);
      expect(res.removedAsDuplicate).toBe(false);
      expect(firstWord.status).toBe('CORRECTED');
    }
    void pC;
  });

  it('orders guesses by arrival time (placedAt), keeps authors first, and strips placedAt from revealedPins', () => {
    const { room, hostId, deviceIds } = setupVotingRoom({ whereIsThreshold: 1 });
    const [devA1, , devB1, devB2, devB3] = deviceIds as [string, string, string, string, string];
    advanceToPlaying(room, hostId, 'A');
    submitWord(room, devA1, 'abacaxi', 700, 6000);
    enterGracePeriod(room, 5000, 10_000);
    endGracePeriod(room, 15_000);

    const voting = room.currentRound!.voting!;
    const w1 = voting.queueWordIds[0]!;
    castWordVote(room, devB1, { wordId: w1, choice: 'where_is' }, 16_000, TIMING);

    // B2 taps first (17000), B1 taps second (18000), B3 taps third (19000), author taps last (20000)
    placeVotingPin(room, devB2, { wordId: w1, x: 0.2, y: 0.2 }, 17_000);
    placeVotingPin(room, devB1, { wordId: w1, x: 0.5, y: 0.2 }, 18_000);
    placeVotingPin(room, devB3, { wordId: w1, x: 0.8, y: 0.2 }, 19_000);
    // B2 adjusts position later -> must preserve original arrival timestamp (17000)!
    placeVotingPin(room, devB2, { wordId: w1, x: 0.22, y: 0.22 }, 19_500);
    placeVotingPin(room, devA1, { wordId: w1, x: 0.5, y: 0.7 }, 20_000);

    finishVotingLocating(room, 21_000);
    expect(voting.revealedPins).toEqual([
      { x: 0.5, y: 0.7, kind: 'author' },
      { x: 0.22, y: 0.22, kind: 'guess' },
      { x: 0.5, y: 0.2, kind: 'guess' },
      { x: 0.8, y: 0.2, kind: 'guess' },
    ]);
    expect(voting.revealedPins.every((p) => p.placedAt === undefined)).toBe(true);
  });

  it('supports Host pause and resume across VOTING, LOCATING, and VERDICT subPhases while hiding image and voting state', () => {
    const { room, hostId, deviceIds } = setupVotingRoom({ whereIsThreshold: 1 });
    const [devA1, , devB1] = deviceIds as [string, string, string];
    advanceToPlaying(room, hostId, 'A');
    submitWord(room, devA1, 'abacaxi', 700, 6000);
    submitWord(room, devA1, 'aviao', 700, 6100);
    enterGracePeriod(room, 5000, 10_000);
    endGracePeriod(room, 15_000);

    const voting = room.currentRound!.voting!;
    const w1 = voting.queueWordIds[0]!;

    // Non-host cannot pause
    expect(() => pauseRound(room, devB1, 16_000)).toThrow(/anfitrião/i);

    // 1. Pause during VOTING -> hides image, words & voting view, freezes elapsedVotingMs
    pauseRound(room, hostId, 18_000);
    expect(room.phase).toBe('PAUSED');
    expect(room.currentRound?.pausedFromPhase).toBe('REVIEW');
    expect(voting.elapsedVotingMs).toBe(3_000);
    expect(voting.votingResumedAt).toBeNull();
    const pausedSnap = projectRoomSnapshot(room, 'TV', null, IMAGES, 19_000);
    expect(pausedSnap.currentRound?.imageUrl).toBeNull();
    expect(pausedSnap.currentRound?.voting).toBeNull();
    expect(pausedSnap.currentRound?.pausedFromPhase).toBe('REVIEW');

    resumeRound(room, hostId, 25_000);
    expect(room.phase).toBe('REVIEW');
    expect(voting.votingResumedAt).toBe(25_000);

    // 2. Pause during LOCATING -> freezes remaining subPhaseEndsAt
    castWordVote(room, devB1, { wordId: w1, choice: 'where_is' }, 26_000, TIMING);
    expect(voting.subPhase).toBe('LOCATING');
    expect(voting.subPhaseEndsAt).toBe(41_000);
    pauseRound(room, hostId, 30_000); // 11s left
    expect(room.phase).toBe('PAUSED');
    expect(voting.subPhaseEndsAt).toBeNull();
    resumeRound(room, hostId, 50_000);
    expect(room.phase).toBe('REVIEW');
    expect(voting.subPhase).toBe('LOCATING');
    expect(voting.subPhaseEndsAt).toBe(61_000);

    // Finish locating and trigger VERDICT
    finishVotingLocating(room, 62_000);
    forceCloseCurrentVotingWord(room, hostId, w1, 63_000, TIMING);
    expect(voting.subPhase).toBe('VERDICT');
    expect(voting.subPhaseEndsAt).toBe(64_600);

    // 3. Pause during VERDICT -> freezes remaining verdict hold time
    pauseRound(room, hostId, 63_600); // 1s left
    expect(room.phase).toBe('PAUSED');
    resumeRound(room, hostId, 70_000);
    expect(room.phase).toBe('REVIEW');
    expect(voting.subPhase).toBe('VERDICT');
    expect(voting.subPhaseEndsAt).toBe(71_000);
  });
});
