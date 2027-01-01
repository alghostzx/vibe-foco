import {
  ALL_TEAM_IDS,
  DEFAULT_WHERE_IS_THRESHOLD,
  getActiveTeamIds,
  VOTING_EARLY_MAJORITY_DELAY_MS,
  VOTING_HARD_TIMEOUT_MS,
  VOTING_LOCATE_TIMEOUT_MS,
  VOTING_VERDICT_HOLD_MS,
  validateWordSubmission,
  type ActiveRoundState,
  type ClientVotingView,
  type ImagePin,
  type ServerRoomState,
  type ServerVotingState,
  type SubmittedWord,
  type TeamId,
  type VoteChoice,
  type VotingVerdictSummary,
} from '@vibe-foco/shared';
import { EngineError } from './gameEngine.js';

export interface VotingTimingConfig {
  earlyMajorityDelayMs: number;
  hardTimeoutMs: number;
  locateTimeoutMs: number;
  verdictHoldMs: number;
}

export const DEFAULT_VOTING_TIMING: VotingTimingConfig = {
  earlyMajorityDelayMs: VOTING_EARLY_MAJORITY_DELAY_MS,
  hardTimeoutMs: VOTING_HARD_TIMEOUT_MS,
  locateTimeoutMs: VOTING_LOCATE_TIMEOUT_MS,
  verdictHoldMs: VOTING_VERDICT_HOLD_MS,
};

export function getWordAuthorDeviceIds(word: SubmittedWord): string[] {
  const set = new Set<string>([word.deviceId]);
  if (word.authorDeviceIds) {
    for (const id of word.authorDeviceIds) {
      if (id) set.add(id);
    }
  }
  return Array.from(set);
}

export function addWordAuthorDeviceId(word: SubmittedWord, deviceId: string): void {
  const authors = getWordAuthorDeviceIds(word);
  if (!authors.includes(deviceId)) {
    authors.push(deviceId);
  }
  word.authorDeviceIds = authors;
}

export function mergeWordAuthors(target: SubmittedWord, source: SubmittedWord): void {
  for (const id of getWordAuthorDeviceIds(source)) {
    addWordAuthorDeviceId(target, id);
  }
}

function getRoundTeamList(round: ActiveRoundState, teamId: TeamId): SubmittedWord[] {
  if (round.wordsByTeam?.[teamId]) return round.wordsByTeam[teamId]!;
  if (teamId === 'A') return round.wordsA;
  if (teamId === 'B') return round.wordsB;
  return [];
}

function findWordInRound(
  round: ActiveRoundState,
  wordId: string,
): { word: SubmittedWord; teamId: TeamId; index: number } | null {
  for (const tid of ALL_TEAM_IDS) {
    const list = getRoundTeamList(round, tid);
    const idx = list.findIndex((w) => w.id === wordId);
    if (idx >= 0) {
      return { word: list[idx]!, teamId: tid, index: idx };
    }
  }
  return null;
}

function getLinkedWordsForSlot(
  round: ActiveRoundState,
  voting: ServerVotingState,
  primaryWordId: string,
): Array<{ word: SubmittedWord; teamId: TeamId; index: number }> {
  const ids = voting.linkedWordIdsByPrimary?.[primaryWordId] ?? [primaryWordId];
  const results: Array<{ word: SubmittedWord; teamId: TeamId; index: number }> = [];
  for (const id of ids) {
    const found = findWordInRound(round, id);
    if (found) results.push(found);
  }
  return results;
}

export function getVotingSlotAuthorDeviceIds(
  round: ActiveRoundState,
  voting: ServerVotingState,
  primaryWordId: string,
): string[] {
  const authors = new Set<string>();
  for (const entry of getLinkedWordsForSlot(round, voting, primaryWordId)) {
    for (const devId of getWordAuthorDeviceIds(entry.word)) {
      authors.add(devId);
    }
  }
  return Array.from(authors);
}

function shuffleArray<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

export function getEffectiveVotingElapsedMs(voting: ServerVotingState, now: number): number {
  if (voting.subPhase === 'VOTING' && !voting.hostEditing && voting.votingResumedAt !== null) {
    return voting.elapsedVotingMs + Math.max(0, now - voting.votingResumedAt);
  }
  return voting.elapsedVotingMs;
}

export function pauseVotingClock(voting: ServerVotingState, now: number): void {
  voting.elapsedVotingMs = getEffectiveVotingElapsedMs(voting, now);
  voting.votingResumedAt = null;
}

export function resumeVotingClock(voting: ServerVotingState, now: number): void {
  if (voting.subPhase === 'VOTING' && !voting.hostEditing && voting.votingResumedAt === null) {
    voting.votingResumedAt = now;
  }
}

function prepareVotingSlot(
  room: ServerRoomState,
  round: ActiveRoundState,
  voting: ServerVotingState,
  index: number,
  now: number,
): boolean {
  let idx = index;
  while (idx < voting.queueWordIds.length) {
    const candidateId = voting.queueWordIds[idx]!;
    const linked = getLinkedWordsForSlot(round, voting, candidateId);
    const pendingLinked = linked.filter((entry) => entry.word.status === 'PENDING');
    if (pendingLinked.length > 0) {
      const authors = new Set(getVotingSlotAuthorDeviceIds(round, voting, candidateId));
      const eligibleVoterIds = Object.keys(room.devices).filter((devId) => !authors.has(devId));

      // Edge case: if literally every device in the room authored/duplicated this word, auto-approve and continue
      if (eligibleVoterIds.length === 0) {
        for (const entry of pendingLinked) {
          entry.word.status = entry.word.wasCorrectedText ? 'CORRECTED' : 'APPROVED';
        }
        idx += 1;
        continue;
      }

      voting.currentIndex = idx;
      voting.subPhase = 'VOTING';
      voting.eligibleVoterIds = eligibleVoterIds;
      voting.votes = {};
      voting.whereIsUsed = false;
      voting.hostEditing = false;
      voting.elapsedVotingMs = 0;
      voting.votingResumedAt = now;
      voting.subPhaseEndsAt = null;
      voting.pinsByDevice = {};
      voting.authorPinScheduled = false;
      voting.revealedPins = [];
      voting.authorTimedOut = false;
      voting.lastVerdict = null;
      voting.extraHardTimeoutMs = 0;
      voting.authorBonusApplied = false;
      voting.authorRevealElapsedMs = null;
      return true;
    }
    idx += 1;
  }
  return false;
}

export function createInitialVotingState(
  room: ServerRoomState,
  round: ActiveRoundState,
  now = Date.now(),
  rng: () => number = Math.random,
): ServerVotingState | null {
  const activeTeamIds = getActiveTeamIds(room);
  const byNormalizedKey = new Map<string, SubmittedWord[]>();

  for (const tid of activeTeamIds) {
    for (const w of getRoundTeamList(round, tid)) {
      if (w.status !== 'PENDING') continue;
      const group = byNormalizedKey.get(w.normalizedKey);
      if (group) group.push(w);
      else byNormalizedKey.set(w.normalizedKey, [w]);
    }
  }

  const pendingPrimaryIds: string[] = [];
  const linkedWordIdsByPrimary: Record<string, string[]> = {};
  for (const group of byNormalizedKey.values()) {
    const primary = group[0]!;
    pendingPrimaryIds.push(primary.id);
    if (group.length > 1) {
      linkedWordIdsByPrimary[primary.id] = group.map((w) => w.id);
    }
  }

  if (pendingPrimaryIds.length === 0) return null;

  const shuffledIds = shuffleArray(pendingPrimaryIds, rng);
  const voting: ServerVotingState = {
    queueWordIds: shuffledIds,
    ...(Object.keys(linkedWordIdsByPrimary).length > 0 ? { linkedWordIdsByPrimary } : {}),
    currentIndex: 0,
    subPhase: 'VOTING',
    eligibleVoterIds: [],
    votes: {},
    whereIsUsed: false,
    hostEditing: false,
    elapsedVotingMs: 0,
    votingResumedAt: now,
    subPhaseEndsAt: null,
    pinsByDevice: {},
    authorPinScheduled: false,
    revealedPins: [],
    authorTimedOut: false,
    lastVerdict: null,
    extraHardTimeoutMs: 0,
    authorBonusApplied: false,
    authorRevealElapsedMs: null,
  };

  if (!prepareVotingSlot(room, round, voting, 0, now)) {
    return null;
  }
  return voting;
}

export interface VotingTally {
  eligibleCount: number;
  approveCount: number;
  rejectCount: number;
  whereIsCount: number;
  decidedCount: number;
  allDecided: boolean;
  hasIrrefutableMajority: boolean;
}

export function tallyVotes(room: ServerRoomState, voting: ServerVotingState): VotingTally {
  // Only count devices still present in room.devices (handles mid-round leave gracefully)
  const activeEligible = voting.eligibleVoterIds.filter((id) => Boolean(room.devices[id]));
  const eligibleCount = activeEligible.length;

  let approveCount = 0;
  let rejectCount = 0;
  let whereIsCount = 0;

  for (const devId of activeEligible) {
    const choice = voting.votes[devId];
    if (choice === 'approve') approveCount += 1;
    else if (choice === 'reject') rejectCount += 1;
    else if (choice === 'where_is') whereIsCount += 1;
  }

  const decidedCount = approveCount + rejectCount;
  const remainingUndecided = Math.max(0, eligibleCount - decidedCount);
  const allDecided = eligibleCount === 0 || decidedCount >= eligibleCount;

  // Tie counts as approval:
  // - Approve is irrefutable when even if ALL remaining vote reject, approve >= reject
  // - Reject is irrefutable when even if ALL remaining vote approve, reject > approve
  const irrefutableApprove = eligibleCount === 0 || approveCount >= rejectCount + remainingUndecided;
  const irrefutableReject = rejectCount > approveCount + remainingUndecided;

  return {
    eligibleCount,
    approveCount,
    rejectCount,
    whereIsCount,
    decidedCount,
    allDecided,
    hasIrrefutableMajority: irrefutableApprove || irrefutableReject,
  };
}

export const AUTHOR_PIN_LAST_SECONDS_THRESHOLD_MS = 5_000;
export const AUTHOR_PIN_EXTENSION_MS = 10_000;
export const DEFAULT_PIN_REVEAL_DELAY_MIN_MS = 1_200;
export const DEFAULT_PIN_REVEAL_DELAY_MAX_MS = 2_500;

export function getEffectiveVotingHardTimeoutMs(
  voting: ServerVotingState,
  timing: VotingTimingConfig = DEFAULT_VOTING_TIMING,
): number {
  return timing.hardTimeoutMs + (voting.extraHardTimeoutMs ?? 0);
}

export function getEffectiveVotingEarlyMajorityDelayMs(
  voting: ServerVotingState,
  timing: VotingTimingConfig = DEFAULT_VOTING_TIMING,
): number {
  const effectiveHard = getEffectiveVotingHardTimeoutMs(voting, timing);
  if (typeof voting.authorRevealElapsedMs === 'number') {
    return Math.min(
      effectiveHard,
      Math.max(timing.earlyMajorityDelayMs, voting.authorRevealElapsedMs + AUTHOR_PIN_EXTENSION_MS),
    );
  }
  return timing.earlyMajorityDelayMs;
}

export function getNextPinRevealDelayMs(
  voting: ServerVotingState,
  now = Date.now(),
): number | null {
  let minDelay: number | null = null;
  for (const pin of Object.values(voting.pinsByDevice)) {
    const revealAt = pin.revealAt ?? 0;
    if (revealAt > now) {
      const delay = revealAt - now;
      if (minDelay === null || delay < minDelay) {
        minDelay = delay;
      }
    }
  }
  return minDelay;
}

/**
 * Reveals any pins whose anti-sync delay has elapsed, ordered with authors first
 * and guesses by arrival time (placedAt). Grants the one-time +10s bonus when
 * the author's pin reveals within the last 5s of voting.
 */
export function syncRevealedVotingPins(
  room: ServerRoomState,
  now = Date.now(),
  timing: VotingTimingConfig = DEFAULT_VOTING_TIMING,
): boolean {
  if (room.phase !== 'REVIEW' || !room.currentRound?.voting) return false;
  const voting = room.currentRound.voting;
  if (voting.subPhase !== 'VOTING') return false;

  const readyAuthors: ImagePin[] = [];
  const readyGuesses: ImagePin[] = [];
  for (const pin of Object.values(voting.pinsByDevice)) {
    if ((pin.revealAt ?? 0) <= now) {
      if (pin.kind === 'author') readyAuthors.push(pin);
      else readyGuesses.push(pin);
    }
  }

  readyAuthors.sort((a, b) => (a.placedAt ?? 0) - (b.placedAt ?? 0));
  readyGuesses.sort((a, b) => (a.placedAt ?? 0) - (b.placedAt ?? 0));
  const nextRevealed: ImagePin[] = [...readyAuthors, ...readyGuesses].map((p) => ({
    x: p.x,
    y: p.y,
    kind: p.kind,
  }));

  let changed =
    nextRevealed.length !== voting.revealedPins.length ||
    nextRevealed.some(
      (p, i) =>
        p.x !== voting.revealedPins[i]?.x ||
        p.y !== voting.revealedPins[i]?.y ||
        p.kind !== voting.revealedPins[i]?.kind,
    );

  if (changed) {
    voting.revealedPins = nextRevealed;
  }

  // One-time +10s timer extension when the author's pin reveals in the last 5s
  if (readyAuthors.length > 0 && !voting.authorBonusApplied) {
    voting.authorBonusApplied = true;
    const elapsed = getEffectiveVotingElapsedMs(voting, now);
    const currentHard = getEffectiveVotingHardTimeoutMs(voting, timing);
    if (currentHard - elapsed <= AUTHOR_PIN_LAST_SECONDS_THRESHOLD_MS) {
      voting.extraHardTimeoutMs = (voting.extraHardTimeoutMs ?? 0) + AUTHOR_PIN_EXTENSION_MS;
    }
    voting.authorRevealElapsedMs = elapsed;
    changed = true;
  }

  if (changed) {
    room.updatedAt = now;
  }
  return changed;
}

export function shouldAutoCloseVoting(
  room: ServerRoomState,
  voting: ServerVotingState,
  now = Date.now(),
  timing: VotingTimingConfig = DEFAULT_VOTING_TIMING,
): boolean {
  if (voting.subPhase !== 'VOTING' || voting.hostEditing) return false;
  const tally = tallyVotes(room, voting);
  if (tally.allDecided) return true;

  const elapsed = getEffectiveVotingElapsedMs(voting, now);
  const effectiveHard = getEffectiveVotingHardTimeoutMs(voting, timing);
  if (elapsed >= effectiveHard) return true;

  // Do not cut off early-majority close while an author pin is mid-anti-sync reveal
  const hasPendingAuthorPin = Object.values(voting.pinsByDevice).some(
    (p) => p.kind === 'author' && (p.revealAt ?? 0) > now,
  );
  if (hasPendingAuthorPin) return false;

  const effectiveEarly = getEffectiveVotingEarlyMajorityDelayMs(voting, timing);
  if (elapsed >= effectiveEarly && tally.hasIrrefutableMajority) return true;
  return false;
}

export function resolveCurrentVotingWord(
  room: ServerRoomState,
  now = Date.now(),
  timing: VotingTimingConfig = DEFAULT_VOTING_TIMING,
): VotingVerdictSummary | null {
  if (room.phase !== 'REVIEW' || !room.currentRound?.voting) return null;
  const round = room.currentRound;
  const voting = round.voting!;
  if (voting.subPhase === 'VERDICT') return voting.lastVerdict;

  const wordId = voting.queueWordIds[voting.currentIndex];
  const linked = wordId ? getLinkedWordsForSlot(round, voting, wordId) : [];
  if (linked.length === 0) {
    round.voting = null;
    room.phase = 'FINAL_TOUCHES';
    room.updatedAt = now;
    return null;
  }

  pauseVotingClock(voting, now);
  const tally = tallyVotes(room, voting);
  const approved = tally.approveCount >= tally.rejectCount;
  for (const entry of linked) {
    entry.word.status = approved
      ? entry.word.wasCorrectedText
        ? 'CORRECTED'
        : 'APPROVED'
      : 'BLOCKED';
  }

  const verdict: VotingVerdictSummary = {
    status: approved ? 'APPROVED' : 'BLOCKED',
    approveCount: tally.approveCount,
    rejectCount: tally.rejectCount,
  };

  voting.subPhase = 'VERDICT';
  voting.hostEditing = false;
  voting.subPhaseEndsAt = now + timing.verdictHoldMs;
  voting.lastVerdict = verdict;
  room.updatedAt = now;
  return verdict;
}

export function advanceVotingWord(
  room: ServerRoomState,
  now = Date.now(),
): { movedToFinalTouches: boolean } {
  if (room.phase !== 'REVIEW' || !room.currentRound?.voting) {
    return { movedToFinalTouches: false };
  }
  const round = room.currentRound;
  const voting = round.voting!;

  const hasNext = prepareVotingSlot(room, round, voting, voting.currentIndex + 1, now);
  if (!hasNext) {
    round.voting = null;
    room.phase = 'FINAL_TOUCHES';
    room.updatedAt = now;
    return { movedToFinalTouches: true };
  }
  room.updatedAt = now;
  return { movedToFinalTouches: false };
}

export function getEffectiveWhereIsThreshold(
  room: ServerRoomState,
  eligibleCount: number,
): number {
  const configured = room.settings.whereIsThreshold ?? DEFAULT_WHERE_IS_THRESHOLD;
  return Math.max(1, Math.min(configured, Math.max(1, eligibleCount)));
}

export function clearVotingHostEditing(room: ServerRoomState, now = Date.now()): boolean {
  if (room.phase !== 'REVIEW' || !room.currentRound?.voting) return false;
  const voting = room.currentRound.voting;
  if (!voting.hostEditing) return false;
  voting.hostEditing = false;
  if (voting.subPhase === 'VOTING') {
    resumeVotingClock(voting, now);
  }
  room.updatedAt = now;
  return true;
}

export function maybeTriggerWhereIsLocating(
  room: ServerRoomState,
  now = Date.now(),
  timing: VotingTimingConfig = DEFAULT_VOTING_TIMING,
): boolean {
  if (room.phase !== 'REVIEW' || !room.currentRound?.voting) return false;
  const voting = room.currentRound.voting;
  if (voting.subPhase !== 'VOTING' || voting.whereIsUsed) return false;

  const tally = tallyVotes(room, voting);
  if (tally.eligibleCount === 0) return false;

  const threshold = getEffectiveWhereIsThreshold(room, tally.eligibleCount);
  if (tally.whereIsCount < threshold) return false;

  pauseVotingClock(voting, now);
  voting.hostEditing = false;
  // Clear where_is votes so those voters can vote approve/reject once pins are revealed
  for (const [voterId, choice] of Object.entries(voting.votes)) {
    if (choice === 'where_is') {
      delete voting.votes[voterId];
    }
  }
  voting.whereIsUsed = true;
  voting.subPhase = 'LOCATING';
  voting.subPhaseEndsAt = now + timing.locateTimeoutMs;
  voting.pinsByDevice = {};
  voting.authorPinScheduled = false;
  voting.revealedPins = [];
  voting.authorTimedOut = false;
  room.updatedAt = now;
  return true;
}

export function castWordVote(
  room: ServerRoomState,
  deviceId: string,
  params: { wordId: string; choice: VoteChoice },
  now = Date.now(),
  timing: VotingTimingConfig = DEFAULT_VOTING_TIMING,
): {
  triggeredLocating: boolean;
  closedWord: boolean;
  verdict?: VotingVerdictSummary;
} {
  if (room.phase !== 'REVIEW' || !room.currentRound?.voting) {
    throw new EngineError('INVALID_PHASE', 'A sala não está em votação coletiva.');
  }
  const round = room.currentRound;
  const voting = round.voting!;
  if (voting.subPhase !== 'VOTING') {
    throw new EngineError('VOTING_PAUSED', 'A votação desta palavra não está aceitando votos agora.');
  }
  const currentWordId = voting.queueWordIds[voting.currentIndex];
  if (!currentWordId || currentWordId !== params.wordId) {
    throw new EngineError('WORD_MISMATCH', 'Esta palavra não é a que está em votação agora.');
  }
  if (!room.devices[deviceId]) {
    throw new EngineError('DEVICE_NOT_FOUND', 'Aparelho não encontrado na sala.');
  }
  if (!voting.eligibleVoterIds.includes(deviceId)) {
    throw new EngineError(
      'AUTHOR_CANNOT_VOTE',
      'Você mandou esta palavra e não pode votar nela!',
    );
  }
  if (params.choice === 'where_is') {
    throw new EngineError(
      'INVALID_CHOICE',
      'O apontamento na imagem agora está liberado direto durante a votação!',
    );
  }

  voting.votes[deviceId] = params.choice;
  room.updatedAt = now;

  if (shouldAutoCloseVoting(room, voting, now, timing)) {
    const verdict = resolveCurrentVotingWord(room, now, timing) ?? undefined;
    return { triggeredLocating: false, closedWord: true, verdict };
  }

  return { triggeredLocating: false, closedWord: false };
}

export function placeVotingPin(
  room: ServerRoomState,
  deviceId: string,
  params: { wordId: string; x: number; y: number },
  now = Date.now(),
  delayRange: { minMs: number; maxMs: number } = {
    minMs: DEFAULT_PIN_REVEAL_DELAY_MIN_MS,
    maxMs: DEFAULT_PIN_REVEAL_DELAY_MAX_MS,
  },
  rng: () => number = Math.random,
): { isAuthor: boolean; shouldScheduleAntiSyncReveal: boolean; revealAt: number } {
  if (room.phase !== 'REVIEW' || !room.currentRound?.voting) {
    throw new EngineError('INVALID_PHASE', 'A sala não está em votação coletiva.');
  }
  const round = room.currentRound;
  const voting = round.voting!;
  if (voting.subPhase !== 'VOTING' && voting.subPhase !== 'LOCATING') {
    throw new EngineError('INVALID_SUBPHASE', 'O tempo de apontar na imagem já encerrou.');
  }
  const currentWordId = voting.queueWordIds[voting.currentIndex];
  if (!currentWordId || currentWordId !== params.wordId) {
    throw new EngineError('WORD_MISMATCH', 'Esta palavra não é a atual.');
  }
  if (!room.devices[deviceId]) {
    throw new EngineError('DEVICE_NOT_FOUND', 'Aparelho não encontrado na sala.');
  }

  const found = findWordInRound(round, currentWordId);
  if (!found) {
    throw new EngineError('WORD_NOT_FOUND', 'Palavra não encontrada.');
  }

  const authors = new Set(getVotingSlotAuthorDeviceIds(round, voting, currentWordId));
  const isAuthor = authors.has(deviceId);
  const clampedX = Math.max(0, Math.min(1, params.x));
  const clampedY = Math.max(0, Math.min(1, params.y));

  const existingPin = voting.pinsByDevice[deviceId];
  const minMs = Math.max(0, delayRange.minMs);
  const maxMs = Math.max(minMs, delayRange.maxMs);
  const jitterMs = maxMs > minMs ? minMs + Math.floor(rng() * (maxMs - minMs + 1)) : minMs;
  const revealAt = existingPin?.revealAt !== undefined ? existingPin.revealAt : now + jitterMs;

  voting.pinsByDevice[deviceId] = {
    x: clampedX,
    y: clampedY,
    kind: isAuthor ? 'author' : 'guess',
    placedAt: existingPin?.placedAt ?? now,
    revealAt,
  };
  room.updatedAt = now;

  // If this device's pin was already revealed on TV, update its coordinates immediately
  if (voting.subPhase === 'VOTING' && revealAt <= now) {
    syncRevealedVotingPins(room, now);
  }

  let shouldScheduleAntiSyncReveal = false;
  if (voting.subPhase === 'LOCATING' && isAuthor && !voting.authorPinScheduled) {
    voting.authorPinScheduled = true;
    shouldScheduleAntiSyncReveal = true;
  }

  return { isAuthor, shouldScheduleAntiSyncReveal, revealAt };
}

export function finishVotingLocating(
  room: ServerRoomState,
  now = Date.now(),
  _rng: () => number = Math.random,
): { hasAuthorPin: boolean } {
  if (room.phase !== 'REVIEW' || !room.currentRound?.voting) {
    return { hasAuthorPin: false };
  }
  const voting = room.currentRound.voting!;
  if (voting.subPhase !== 'LOCATING') {
    return { hasAuthorPin: false };
  }

  const guesses: ImagePin[] = [];
  const authorPins: ImagePin[] = [];
  for (const pin of Object.values(voting.pinsByDevice)) {
    if (pin.kind === 'author') {
      authorPins.push({ x: pin.x, y: pin.y, kind: 'author', placedAt: pin.placedAt ?? 0 });
    } else {
      guesses.push({ x: pin.x, y: pin.y, kind: 'guess', placedAt: pin.placedAt ?? 0 });
    }
  }

  // Sort authors and guesses by arrival order (oldest first), then strip placedAt & deviceId
  authorPins.sort((a, b) => (a.placedAt ?? 0) - (b.placedAt ?? 0));
  guesses.sort((a, b) => (a.placedAt ?? 0) - (b.placedAt ?? 0));
  voting.revealedPins = [...authorPins, ...guesses].map((p) => ({
    x: p.x,
    y: p.y,
    kind: p.kind,
  }));
  voting.authorTimedOut = authorPins.length === 0;
  voting.subPhase = 'VOTING';
  voting.subPhaseEndsAt = null;
  voting.authorPinScheduled = false;
  if (!voting.hostEditing) {
    resumeVotingClock(voting, now);
  }
  room.updatedAt = now;
  return { hasAuthorPin: authorPins.length > 0 };
}

export function setVotingHostEditing(
  room: ServerRoomState,
  actorDeviceId: string,
  editing: boolean,
  now = Date.now(),
): void {
  if (!actorDeviceId || room.hostDeviceId !== actorDeviceId) {
    throw new EngineError('NOT_HOST', 'Apenas o anfitrião pode editar a palavra.');
  }
  if (room.phase !== 'REVIEW' || !room.currentRound?.voting) {
    throw new EngineError('INVALID_PHASE', 'A sala não está em votação coletiva.');
  }
  const voting = room.currentRound.voting!;
  if (voting.subPhase === 'VERDICT') return;

  if (editing) {
    if (voting.subPhase !== 'VOTING') {
      throw new EngineError(
        'INVALID_SUBPHASE',
        'Aguarde o fim da localização na imagem para corrigir o texto.',
      );
    }
    pauseVotingClock(voting, now);
    voting.hostEditing = true;
  } else {
    voting.hostEditing = false;
    if (voting.subPhase === 'VOTING') {
      resumeVotingClock(voting, now);
    }
  }
  room.updatedAt = now;
}

export function correctCurrentVotingWord(
  room: ServerRoomState,
  actorDeviceId: string,
  params: { wordId: string; correctedText: string },
  now = Date.now(),
): { removedAsDuplicate: boolean; movedToFinalTouches: boolean } {
  if (!actorDeviceId || room.hostDeviceId !== actorDeviceId) {
    throw new EngineError('NOT_HOST', 'Apenas o anfitrião pode corrigir a palavra.');
  }
  if (room.phase !== 'REVIEW' || !room.currentRound?.voting) {
    throw new EngineError('INVALID_PHASE', 'A sala não está em votação coletiva.');
  }
  const round = room.currentRound;
  const voting = round.voting!;
  if (voting.subPhase !== 'VOTING') {
    throw new EngineError(
      'INVALID_SUBPHASE',
      voting.subPhase === 'LOCATING'
        ? 'Aguarde o fim da localização na imagem para corrigir o texto.'
        : 'O veredito desta palavra já foi fechado.',
    );
  }
  const currentWordId = voting.queueWordIds[voting.currentIndex];
  if (!currentWordId || currentWordId !== params.wordId) {
    throw new EngineError('WORD_MISMATCH', 'Esta palavra não é a atual em votação.');
  }

  const linked = getLinkedWordsForSlot(round, voting, currentWordId);
  if (linked.length === 0) {
    throw new EngineError('WORD_NOT_FOUND', 'Palavra não encontrada.');
  }

  const validation = validateWordSubmission(params.correctedText, round.letter);
  if (!validation.ok) {
    throw new EngineError(validation.code, validation.message);
  }

  const survivingIds: string[] = [];
  for (const entry of linked) {
    const teamList = getRoundTeamList(round, entry.teamId);
    const duplicateInTeam = teamList.find(
      (other) =>
        other.id !== entry.word.id &&
        other.status !== 'BLOCKED' &&
        other.normalizedKey === validation.normalizedKey,
    );
    if (duplicateInTeam) {
      mergeWordAuthors(duplicateInTeam, entry.word);
      const currentIdx = teamList.findIndex((w) => w.id === entry.word.id);
      if (currentIdx >= 0) teamList.splice(currentIdx, 1);
    } else {
      entry.word.displayText = validation.displayText;
      entry.word.normalizedKey = validation.normalizedKey;
      entry.word.wasCorrectedText = true;
      survivingIds.push(entry.word.id);
    }
  }

  if (survivingIds.length === 0) {
    if (voting.linkedWordIdsByPrimary) {
      delete voting.linkedWordIdsByPrimary[currentWordId];
    }
    voting.queueWordIds.splice(voting.currentIndex, 1);
    const hasNext = prepareVotingSlot(room, round, voting, voting.currentIndex, now);
    if (!hasNext) {
      round.voting = null;
      room.phase = 'FINAL_TOUCHES';
      room.updatedAt = now;
      return { removedAsDuplicate: true, movedToFinalTouches: true };
    }
    voting.hostEditing = false;
    room.updatedAt = now;
    return { removedAsDuplicate: true, movedToFinalTouches: false };
  }

  // Check if any OTHER active team already has a PENDING or already-decided non-blocked word
  // with this newly corrected normalizedKey:
  // - PENDING words are absorbed into this single voting slot, dropping future duplicate entries
  // - Already APPROVED/CORRECTED words keep cross-team verdicts consistent (auto-correct & advance)
  const survivingSet = new Set(survivingIds);
  const absorbedOtherIds = new Set<string>();
  const alreadyDecidedValidMatches: SubmittedWord[] = [];
  for (const tid of getActiveTeamIds(room)) {
    for (const other of getRoundTeamList(round, tid)) {
      if (survivingSet.has(other.id) || other.normalizedKey !== validation.normalizedKey) continue;
      if (other.status === 'PENDING') {
        survivingSet.add(other.id);
        survivingIds.push(other.id);
        absorbedOtherIds.add(other.id);
      } else if (other.status === 'APPROVED' || other.status === 'CORRECTED') {
        alreadyDecidedValidMatches.push(other);
      }
    }
  }

  const prevLinkedIds = voting.linkedWordIdsByPrimary?.[currentWordId] ?? [currentWordId];
  const linkedChanged =
    prevLinkedIds.length !== survivingIds.length ||
    prevLinkedIds.some((id, i) => id !== survivingIds[i]);

  // Keep primary queue slot pointing to a surviving linked word
  const nextPrimaryId = survivingIds[0]!;
  if (nextPrimaryId !== currentWordId) {
    voting.queueWordIds[voting.currentIndex] = nextPrimaryId;
  }

  // Remove any future duplicate queue entries that were absorbed into this slot
  if (absorbedOtherIds.size > 0) {
    voting.queueWordIds = voting.queueWordIds.filter(
      (qid, qIdx) => qIdx <= voting.currentIndex || !absorbedOtherIds.has(qid),
    );
    if (voting.linkedWordIdsByPrimary) {
      for (const absorbedId of absorbedOtherIds) {
        const subLinked = voting.linkedWordIdsByPrimary[absorbedId];
        if (subLinked) {
          for (const subId of subLinked) {
            if (!survivingSet.has(subId)) {
              survivingSet.add(subId);
              survivingIds.push(subId);
            }
          }
          delete voting.linkedWordIdsByPrimary[absorbedId];
        }
      }
    }
  }

  if (voting.linkedWordIdsByPrimary) {
    delete voting.linkedWordIdsByPrimary[currentWordId];
  }
  if (survivingIds.length > 1) {
    if (!voting.linkedWordIdsByPrimary) voting.linkedWordIdsByPrimary = {};
    voting.linkedWordIdsByPrimary[nextPrimaryId] = survivingIds;
  }

  // If another team ALREADY approved/corrected this exact normalizedKey, apply consistent verdict immediately
  if (alreadyDecidedValidMatches.length > 0) {
    for (const entry of getLinkedWordsForSlot(round, voting, nextPrimaryId)) {
      entry.word.status = entry.word.wasCorrectedText ? 'CORRECTED' : 'APPROVED';
    }
    const { movedToFinalTouches } = advanceVotingWord(room, now);
    return { removedAsDuplicate: false, movedToFinalTouches };
  }

  // Always reconcile eligibleVoterIds and scrub prior votes whenever linked words changed
  if (absorbedOtherIds.size > 0 || linkedChanged) {
    const updatedAuthors = new Set(getVotingSlotAuthorDeviceIds(round, voting, nextPrimaryId));
    voting.eligibleVoterIds = Object.keys(room.devices).filter(
      (devId) => !updatedAuthors.has(devId),
    );
    for (const authorId of updatedAuthors) {
      delete voting.votes[authorId];
    }
    if (voting.eligibleVoterIds.length === 0) {
      for (const entry of getLinkedWordsForSlot(round, voting, nextPrimaryId)) {
        entry.word.status = entry.word.wasCorrectedText ? 'CORRECTED' : 'APPROVED';
      }
      const { movedToFinalTouches } = advanceVotingWord(room, now);
      return { removedAsDuplicate: false, movedToFinalTouches };
    }
  }

  voting.hostEditing = false;
  if (voting.subPhase === 'VOTING') {
    resumeVotingClock(voting, now);
  }
  room.updatedAt = now;
  return { removedAsDuplicate: false, movedToFinalTouches: false };
}

export function forceCloseCurrentVotingWord(
  room: ServerRoomState,
  actorDeviceId: string,
  wordId: string,
  now = Date.now(),
  timing: VotingTimingConfig = DEFAULT_VOTING_TIMING,
): VotingVerdictSummary | null {
  if (!actorDeviceId || room.hostDeviceId !== actorDeviceId) {
    throw new EngineError('NOT_HOST', 'Apenas o anfitrião pode encerrar a votação agora.');
  }
  if (room.phase !== 'REVIEW' || !room.currentRound?.voting) {
    throw new EngineError('INVALID_PHASE', 'A sala não está em votação coletiva.');
  }
  const voting = room.currentRound.voting!;
  const currentWordId = voting.queueWordIds[voting.currentIndex];
  if (!currentWordId || currentWordId !== wordId) {
    throw new EngineError('WORD_MISMATCH', 'Esta palavra não é a atual em votação.');
  }
  if (voting.subPhase === 'LOCATING') {
    finishVotingLocating(room, now);
  }
  return resolveCurrentVotingWord(room, now, timing);
}

export function projectClientVotingView(
  room: ServerRoomState,
  round: ActiveRoundState,
  selfDeviceId: string | null,
  timing: VotingTimingConfig = DEFAULT_VOTING_TIMING,
): ClientVotingView | null {
  const voting = round.voting;
  if (!voting || room.phase !== 'REVIEW') return null;

  const currentWordId = voting.queueWordIds[voting.currentIndex];
  if (!currentWordId) return null;
  const found = findWordInRound(round, currentWordId);
  if (!found) return null;

  const authors = new Set(getVotingSlotAuthorDeviceIds(round, voting, currentWordId));
  const isAuthor = selfDeviceId ? authors.has(selfDeviceId) : false;
  const canVote = selfDeviceId
    ? !isAuthor && voting.eligibleVoterIds.includes(selfDeviceId)
    : false;
  const myVote = selfDeviceId ? voting.votes[selfDeviceId] ?? null : null;
  const hasPlacedPin = selfDeviceId ? Boolean(voting.pinsByDevice[selfDeviceId]) : false;

  const tally = tallyVotes(room, voting);

  const decidedWords: ClientVotingView['decidedWords'] = [];
  for (let i = 0; i < voting.currentIndex; i++) {
    const id = voting.queueWordIds[i];
    if (!id) continue;
    const item = findWordInRound(round, id);
    if (!item) continue;
    if (
      item.word.status === 'APPROVED' ||
      item.word.status === 'BLOCKED' ||
      item.word.status === 'CORRECTED'
    ) {
      decidedWords.push({
        id: item.word.id,
        text: item.word.displayText,
        status: item.word.status,
      });
    }
  }

  return {
    currentIndex: voting.currentIndex,
    totalWords: voting.queueWordIds.length,
    currentWordId: found.word.id,
    currentWordText: found.word.displayText,
    wasCorrected: Boolean(found.word.wasCorrectedText),
    subPhase: voting.subPhase,
    isAuthor,
    canVote,
    myVote,
    hasPlacedPin,
    eligibleCount: tally.eligibleCount,
    votedCount: tally.decidedCount,
    approveCount: tally.approveCount,
    rejectCount: tally.rejectCount,
    whereIsCount: tally.whereIsCount,
    whereIsThreshold: getEffectiveWhereIsThreshold(room, tally.eligibleCount),
    whereIsUsed: voting.whereIsUsed,
    hostEditing: voting.hostEditing,
    elapsedVotingMs: voting.elapsedVotingMs,
    votingResumedAt: voting.votingResumedAt,
    earlyMajorityDelayMs: getEffectiveVotingEarlyMajorityDelayMs(voting, timing),
    hardTimeoutMs: getEffectiveVotingHardTimeoutMs(voting, timing),
    subPhaseEndsAt: voting.subPhaseEndsAt,
    revealedPins: voting.revealedPins.map((p) => ({ x: p.x, y: p.y, kind: p.kind })),
    authorTimedOut: voting.authorTimedOut,
    lastVerdict: voting.lastVerdict ? { ...voting.lastVerdict } : null,
    decidedWords,
  };
}
