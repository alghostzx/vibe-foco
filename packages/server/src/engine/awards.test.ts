import { describe, expect, it } from 'vitest';
import type { ImageAsset } from '@vibe-foco/shared';
import {
  beginPlaying,
  createInitialRoomState,
  endGracePeriod,
  endMatch,
  enterGracePeriod,
  finishScoring,
  joinNewDevice,
  pickRoundLetter,
  projectRoomSnapshot,
  recordReviewEmote,
  resolveTriagePair,
  reviewCurrentWord,
  startCountdown,
  startMatch,
  startScoring,
  submitWord,
} from './gameEngine.js';

const MOCK_IMAGES: ImageAsset[] = [
  {
    id: 'img-1',
    filename: '01.jpg',
    label: 'Cena 1',
    url: '/api/images/img-1',
    collectionId: 'col-1',
    collectionName: 'Demo',
  },
];
const VALID_IMG_IDS = new Set(['img-1']);

describe('Round & Match Awards Engine', () => {
  it('computes emote awards, timing, vocabulary, triage echo, connected minds, and keeps MVPs first', () => {
    const room = createInitialRoomState('AWD123', MOCK_IMAGES, 1000);
    const host = joinNewDevice(room, { iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }, 10, 1000).device;
    const pA2 = joinNewDevice(room, { iconId: 'cat', playerNames: ['Carla'], teamId: 'A' }, 10, 1100).device;
    const pB1 = joinNewDevice(room, { iconId: 'robot', playerNames: ['Bruno'], teamId: 'B' }, 10, 1200).device;

    startMatch(room, host.id, VALID_IMG_IDS, 2000);
    pickRoundLetter(room, host.id, 'manual', 'E', 2000);
    startCountdown(room, host.id, 3000, 2000);
    beginPlaying(room, 5000); // ends at 125_000 (120s default)

    // First word submitted in round (Gatilho Rápido) -> Alice
    const wA1 = submitWord(room, host.id, 'elefante', 800, 7000);
    // Long word (Aurélio) -> Alice
    const wA2 = submitWord(room, host.id, 'estetoscopio', 900, 9000);
    // Near duplicate by teammate Carla -> SAME_TEAM triage -> Eco da Equipe
    submitWord(room, pA2.id, 'elefantes', 1000, 10_000);
    // Typo to be corrected -> Carla (Salvo pelo Corretor)
    const wA4 = submitWord(room, pA2.id, 'espad', 900, 11_000);
    // Word matching rival (Mentes Conectadas / Antimatéria)
    submitWord(room, host.id, 'espelho', 700, 12_000);

    // Team B words
    submitWord(room, pB1.id, 'espelho', 1200, 13_000); // annihilates with Alice
    const wB2 = submitWord(room, pB1.id, 'et', 900, 14_000); // blocked -> Rei do Migué
    submitWord(room, pB1.id, 'eixo', 1000, 122_000); // last 5s -> No Apagar das Luzes!

    enterGracePeriod(room, 5000, 125_000);
    // Grace period word -> Carla also buzzer beater (or Bruno)
    submitWord(room, pA2.id, 'escova', 900, 126_000);

    endGracePeriod(room, 130_000);

    // Stage 1A: SAME_TEAM triage ('elefante' vs 'elefantes') -> keep_first discards Carla's word
    expect(room.phase).toBe('TRIAGE');
    const pair = room.currentRound!.triagePairs![0]!;
    expect(pair.kind).toBe('SAME_TEAM');
    resolveTriagePair(room, host.id, { pairId: pair.id, action: 'keep_first' }, 131_000);
    expect(room.phase).toBe('REVIEW');

    // During REVIEW, fire emotes targeted at whoever is currently under reviewCursor
    while (room.phase === 'REVIEW' && room.currentRound?.reviewCursor) {
      const cur = room.currentRound.reviewCursor;
      const list =
        cur.teamOrder[cur.teamIndex] === 'A'
          ? room.currentRound.wordsA
          : room.currentRound.wordsB;
      const word = list[cur.wordIndex]!;

      if (word.id === wA2.id) {
        // Alice receives BOTH positive (🧠, 👏) and negative (🤡, 🤬) -> Polêmico + Queridinho + Corneta + Visionário!
        recordReviewEmote(room, pB1.id, 'brain');
        recordReviewEmote(room, pB1.id, 'brain');
        recordReviewEmote(room, pB1.id, 'clap');
        recordReviewEmote(room, pB1.id, 'clown');
        recordReviewEmote(room, pB1.id, 'rage');
      }

      if (word.id === wA4.id) {
        reviewCurrentWord(room, host.id, {
          wordId: word.id,
          action: 'correct',
          correctedText: 'espada',
        });
      } else if (word.id === wB2.id) {
        reviewCurrentWord(room, host.id, { wordId: word.id, action: 'block' });
      } else {
        reviewCurrentWord(room, host.id, { wordId: word.id, action: 'approve' });
      }
    }

    expect(wA1.status).toBe('APPROVED');
    startScoring(room, host.id, 140_000);
    finishScoring(room, 145_000);

    const interSnap = projectRoomSnapshot(room, 'TV', null, MOCK_IMAGES, 146_000);
    const roundAwards = interSnap.lastRoundSummary?.awards ?? [];
    const roundAwardIds = roundAwards.map((a) => a.id);

    // Unified Round MVPs card MUST appear first for initial celebration with each active team's MVP!
    expect(roundAwardIds[0]).toBe('round_mvps');
    expect(roundAwards[0]?.winners.map((w) => w.teamId)).toEqual(['A', 'B']);
    expect(roundAwards[0]?.winners.every((w) => Boolean(w.metricLabel))).toBe(true);

    // Verify all earned highlights are present
    expect(roundAwardIds).toContain('round_longest_word');
    expect(roundAwardIds).toContain('round_buzzer_beater');
    expect(roundAwardIds).toContain('round_controversial');
    expect(roundAwardIds).toContain('round_crowd_favorite');
    expect(roundAwardIds).toContain('round_heckled');
    expect(roundAwardIds).toContain('round_visionary');
    expect(roundAwardIds).toContain('round_cheerleader');
    expect(roundAwardIds).toContain('round_first_trigger');
    expect(roundAwardIds).toContain('round_most_blocked');
    expect(roundAwardIds).toContain('round_most_corrected');
    expect(roundAwardIds).toContain('round_connected_minds');
    expect(roundAwardIds).toContain('round_team_echo');

    const longest = roundAwards.find((a) => a.id === 'round_longest_word')!;
    expect(longest.highlightText).toBe('estetoscopio');
    expect(longest.metricLabel).toBe('12 letras');

    const connected = roundAwards.find((a) => a.id === 'round_connected_minds')!;
    expect(connected.winners[0]?.deviceId).toBe(host.id);
    expect(connected.winners[0]?.partner?.deviceId).toBe(pB1.id);

    const echo = roundAwards.find((a) => a.id === 'round_team_echo')!;
    expect(echo.winners[0]?.deviceId).toBe(pA2.id);

    // Rei do Migué should be Bruno (blocked manually), NOT Carla (triage echo)
    const migue = roundAwards.find((a) => a.id === 'round_most_blocked')!;
    expect(migue.winners.map((w) => w.deviceId)).toEqual([pB1.id]);

    // End match & verify GAME_OVER awards start with Classic MVPs followed by special awards
    const matchStats = endMatch(room, host.id, 150_000);
    const matchAwards = matchStats.awards ?? [];
    const matchAwardIds = matchAwards.map((a) => a.id);

    expect(matchAwardIds[0]).toBe('match_most_scored');
    expect(matchAwardIds[1]).toBe('match_most_typed');
    expect(matchAwardIds).toContain('match_controversial');
    expect(matchAwardIds).toContain('match_connected_minds');
    expect(matchAwardIds).toContain('match_longest_word');
    expect(matchAwardIds).toContain('match_sniper');
    expect(matchAwardIds).toContain('match_team_echo');
  });

  it('prevents authors from self-farming received-emote awards when reacting to their own words in Voting Mode', () => {
    const room = createInitialRoomState('AWD999', MOCK_IMAGES, 1000);
    const host = joinNewDevice(room, { iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }, 10, 1000).device;
    const pA2 = joinNewDevice(room, { iconId: 'cat', playerNames: ['Carla'], teamId: 'A' }, 10, 1100).device;
    const pB1 = joinNewDevice(room, { iconId: 'robot', playerNames: ['Bruno'], teamId: 'B' }, 10, 1200).device;
    room.settings.votingModeEnabled = true;

    startMatch(room, host.id, VALID_IMG_IDS, 2000);
    pickRoundLetter(room, host.id, 'manual', 'E', 2000);
    startCountdown(room, host.id, 3000, 2000);
    beginPlaying(room, 5000);

    submitWord(room, host.id, 'elefante', 800, 7000);
    enterGracePeriod(room, 5000, 10_000);
    endGracePeriod(room, 15_000);

    // Alice reacts repeatedly to HER OWN word during Voting Mode (to disguise herself)
    recordReviewEmote(room, host.id, 'clap');
    recordReviewEmote(room, host.id, 'clap');
    recordReviewEmote(room, host.id, 'brain');
    recordReviewEmote(room, host.id, 'brain');
    recordReviewEmote(room, host.id, 'rage');

    // Finish round cleanly
    room.currentRound!.wordsA[0]!.status = 'APPROVED';
    room.currentRound!.voting = null;
    room.phase = 'FINAL_TOUCHES';
    startScoring(room, host.id, 20_000);
    finishScoring(room, 25_000);

    const interSnap = projectRoomSnapshot(room, 'TV', null, MOCK_IMAGES, 26_000);
    const awardIds = (interSnap.lastRoundSummary?.awards ?? []).map((a) => a.id);

    // Alice STILL earns Corneteiro (sent 5 emojis), but MUST NOT self-farm received awards!
    expect(awardIds).toContain('round_cheerleader');
    expect(awardIds).not.toContain('round_crowd_favorite');
    expect(awardIds).not.toContain('round_visionary');
    expect(awardIds).not.toContain('round_controversial');
    expect(awardIds).not.toContain('round_heckled');
    void pA2;
    void pB1;
  });

  it('keeps Sniper Cirúrgico accuracy <= 100% in Focus Classic 5x1 mode and uses Colisões award copy', () => {
    const room = createInitialRoomState('AWD510', MOCK_IMAGES, 1000);
    const host = joinNewDevice(room, { iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }, 10, 1000).device;
    const pB1 = joinNewDevice(room, { iconId: 'robot', playerNames: ['Bruno'], teamId: 'B' }, 10, 1100).device;
    const pB2 = joinNewDevice(room, { iconId: 'cat', playerNames: ['Caio'], teamId: 'B' }, 10, 1200).device;
    room.settings.wordScoringMode = 'classic_5_1';

    startMatch(room, host.id, VALID_IMG_IDS, 2000);
    pickRoundLetter(room, host.id, 'manual', 'E', 2000);
    startCountdown(room, host.id, 3000, 2000);
    beginPlaying(room, 5000);

    // Alice: 3 unique + 2 collided (5 typed) -> 100% valid words, 17 pts in 5x1
    submitWord(room, host.id, 'elefante', 800, 6000);
    submitWord(room, host.id, 'escada', 800, 7000);
    submitWord(room, host.id, 'estrela', 800, 8000);
    submitWord(room, host.id, 'espelho', 800, 9000);
    submitWord(room, host.id, 'espada', 800, 10_000);

    // Two distinct rivals collide with Alice so there's no single partner -> triggers Ímã de Colisões!
    submitWord(room, pB1.id, 'espelho', 800, 11_000);
    submitWord(room, pB2.id, 'espada', 800, 12_000);

    enterGracePeriod(room, 5000, 13_000);
    endGracePeriod(room, 18_000);

    while (room.phase === 'REVIEW' && room.currentRound?.reviewCursor) {
      const cur = room.currentRound.reviewCursor;
      const list = cur.teamOrder[cur.teamIndex] === 'A' ? room.currentRound.wordsA : room.currentRound.wordsB;
      reviewCurrentWord(room, host.id, { wordId: list[cur.wordIndex]!.id, action: 'approve' });
    }

    startScoring(room, host.id, 20_000);
    finishScoring(room, 25_000);

    const matchStats = endMatch(room, host.id, 30_000);
    const magnet = (matchStats.awards ?? []).find((a) => a.id === 'match_antimatter_magnet');
    expect(magnet?.title).toBe('Ímã de Colisões');
    expect(magnet?.metricLabel).toBe('2 colisões');

    const sniper = (matchStats.awards ?? []).find((a) => a.id === 'match_sniper');
    expect(sniper).toBeDefined();
    // 3 unique valid words out of 5 typed => 60% acerto (never inflated by 5x1 points!)
    expect(sniper?.metricLabel).toBe('60% acerto');
  });

  it('emits round_antimatter_magnet independently alongside round_connected_minds and keeps departed player real teamId', () => {
    const room = createInitialRoomState('AWDDEP', MOCK_IMAGES, 1000);
    const host = joinNewDevice(room, { iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }, 10, 1000).device;
    const pB = joinNewDevice(room, { iconId: 'robot', playerNames: ['Bruno'], teamId: 'B' }, 10, 1100).device;
    room.settings.wordScoringMode = 'classic_5_1';

    startMatch(room, host.id, VALID_IMG_IDS, 2000);
    pickRoundLetter(room, host.id, 'manual', 'E', 2000);
    startCountdown(room, host.id, 3000, 2000);
    beginPlaying(room, 5000);

    submitWord(room, host.id, 'espelho', 800, 6000);
    submitWord(room, pB.id, 'espelho', 800, 6100);
    const wLongB = submitWord(room, pB.id, 'estetoscopio', 800, 6200);
    enterGracePeriod(room, 5000, 7000);
    endGracePeriod(room, 12_000);

    while (room.phase === 'REVIEW' && room.currentRound?.reviewCursor) {
      const cur = room.currentRound.reviewCursor;
      const list = cur.teamOrder[cur.teamIndex] === 'A' ? room.currentRound.wordsA : room.currentRound.wordsB;
      reviewCurrentWord(room, host.id, { wordId: list[cur.wordIndex]!.id, action: 'approve' });
    }
    startScoring(room, host.id, 13_000);
    finishScoring(room, 14_000);

    // Simulate Bruno leaving AFTER the round finished
    delete room.devices[pB.id];

    const interSnap = projectRoomSnapshot(room, 'TV', null, MOCK_IMAGES, 15_000);
    const awards = interSnap.lastRoundSummary?.awards ?? [];
    const ids = awards.map((a) => a.id);
    expect(ids).toContain('round_connected_minds');
    expect(ids).toContain('round_antimatter_magnet');

    const longest = awards.find((a) => a.id === 'round_longest_word')!;
    expect(longest.highlightText).toBe(wLongB.displayText);
    expect(longest.winners[0]?.teamId).toBe('B');
  });
});
