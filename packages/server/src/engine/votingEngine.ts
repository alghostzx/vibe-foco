import {
  DEFAULT_WHERE_IS_THRESHOLD,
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

function findWordInRound(
  round: ActiveRoundState,
  wordId: string,
): { word: SubmittedWord; teamId: TeamId; index: number } | null {
  const idxA = round.wordsA.findIndex((w) => w.id === wordId);
  if (idxA >= 0) {
    return { word: round.wordsA[idxA]!, teamId: 'A', index: idxA };
  }
  const idxB = round.wordsB.findIndex((w) => w.id === wordId);
  if (idxB >= 0) {
    return { word: round.wordsB[idxB]!, teamId: 'B', index: idxB };
  }
  return null;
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
    const found = findWordInRound(round, candidateId);
    if (found && found.word.status === 'PENDING') {
      const authors = new Set(getWordAuthorDeviceIds(found.word));
      const eligibleVoterIds = Object.keys(room.devices).filter((devId) => !authors.has(devId));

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
  const pendingIds: string[] = [];
  for (const w of round.wordsA) {
    if (w.status === 'PENDING') pendingIds.push(w.id);
  }
  for (const w of round.wordsB) {
    if (w.status === 'PENDING') pendingIds.push(w.id);
  }
  if (pendingIds.length === 0) return null;

  const shuffledIds = shuffleArray(pendingIds, rng);
  const voting: ServerVotingState = {
    queueWordIds: shuffledIds,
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
  if (elapsed >= timing.hardTimeoutMs) return true;
  if (elapsed >= timing.earlyMajorityDelayMs && tally.hasIrrefutableMajority) return true;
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
  const found = wordId ? findWordInRound(round, wordId) : null;
  if (!found) {
    round.voting = null;
    room.phase = 'FINAL_TOUCHES';
    room.updatedAt = now;
    return null;
  }

  pauseVotingClock(voting, now);
  const tally = tallyVotes(room, voting);
  const approved = tally.approveCount >= tally.rejectCount;
  found.word.status = approved
    ? found.word.wasCorrectedText
      ? 'CORRECTED'
      : 'APPROVED'
    : 'BLOCKED';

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
  if (params.choice === 'where_is' && voting.whereIsUsed) {
    throw new EngineError(
      'WHERE_IS_ALREADY_USED',
      'O pedido de "Onde está?" já foi usado nesta palavra.',
    );
  }

  voting.votes[deviceId] = params.choice;
  room.updatedAt = now;

  // Check "Onde está?" threshold (capped to active eligible voters)
  if (maybeTriggerWhereIsLocating(room, now, timing)) {
    return { triggeredLocating: true, closedWord: false };
  }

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
): { isAuthor: boolean; shouldScheduleAntiSyncReveal: boolean } {
  if (room.phase !== 'REVIEW' || !room.currentRound?.voting) {
    throw new EngineError('INVALID_PHASE', 'A sala não está em modo de localização.');
  }
  const round = room.currentRound;
  const voting = round.voting!;
  if (voting.subPhase !== 'LOCATING') {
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

  const authors = new Set(getWordAuthorDeviceIds(found.word));
  const isAuthor = authors.has(deviceId);
  const clampedX = Math.max(0, Math.min(1, params.x));
  const clampedY = Math.max(0, Math.min(1, params.y));

  voting.pinsByDevice[deviceId] = {
    x: clampedX,
    y: clampedY,
    kind: isAuthor ? 'author' : 'guess',
  };
  room.updatedAt = now;

  let shouldScheduleAntiSyncReveal = false;
  if (isAuthor && !voting.authorPinScheduled) {
    voting.authorPinScheduled = true;
    shouldScheduleAntiSyncReveal = true;
  }

  return { isAuthor, shouldScheduleAntiSyncReveal };
}

export function finishVotingLocating(
  room: ServerRoomState,
  now = Date.now(),
  rng: () => number = Math.random,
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
      authorPins.push({ x: pin.x, y: pin.y, kind: 'author' });
    } else {
      guesses.push({ x: pin.x, y: pin.y, kind: 'guess' });
    }
  }

  // Strip deviceId mapping and shuffle guesses so order leaks nothing
  voting.revealedPins = [...shuffleArray(guesses, rng), ...authorPins];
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

  const found = findWordInRound(round, currentWordId);
  if (!found) {
    throw new EngineError('WORD_NOT_FOUND', 'Palavra não encontrada.');
  }

  const validation = validateWordSubmission(params.correctedText, round.letter);
  if (!validation.ok) {
    throw new EngineError(validation.code, validation.message);
  }

  const teamList = found.teamId === 'A' ? round.wordsA : round.wordsB;
  const duplicateInTeam = teamList.find(
    (other) =>
      other.id !== found.word.id &&
      other.status !== 'BLOCKED' &&
      other.normalizedKey === validation.normalizedKey,
  );

  if (duplicateInTeam) {
    // Merge authors into the existing team word so none of them can vote on it
    mergeWordAuthors(duplicateInTeam, found.word);
    teamList.splice(found.index, 1);
    const { movedToFinalTouches } = advanceVotingWord(room, now);
    return { removedAsDuplicate: true, movedToFinalTouches };
  }

  // Update text in place while KEEPING existing votes (voters can change their vote until close)
  found.word.displayText = validation.displayText;
  found.word.normalizedKey = validation.normalizedKey;
  found.word.wasCorrectedText = true;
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

  const authors = new Set(getWordAuthorDeviceIds(found.word));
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
    earlyMajorityDelayMs: timing.earlyMajorityDelayMs,
    hardTimeoutMs: timing.hardTimeoutMs,
    subPhaseEndsAt: voting.subPhaseEndsAt,
    revealedPins: voting.revealedPins.map((p) => ({ x: p.x, y: p.y, kind: p.kind })),
    authorTimedOut: voting.authorTimedOut,
    lastVerdict: voting.lastVerdict ? { ...voting.lastVerdict } : null,
    decidedWords,
  };
}
