import {
  getActiveTeamIds,
  NEGATIVE_EMOTE_IDS,
  POSITIVE_EMOTE_IDS,
  VISIONARY_EMOTE_IDS,
  type AwardItem,
  type AwardWinnerEntry,
  type DeviceStatSummary,
  type RoundEmoteRecord,
  type RoundHistoryEntry,
  type ServerRoomState,
  type SubmittedWord,
  type TeamId,
} from '@vibe-foco/shared';

function isValidWord(w: SubmittedWord): boolean {
  return w.status === 'APPROVED' || w.status === 'CORRECTED';
}

function isScoredWord(w: SubmittedWord): boolean {
  return isValidWord(w) && !w.annihilated;
}

function isAwardScoredWord(w: SubmittedWord, collisionPoints: number): boolean {
  return isValidWord(w) && (collisionPoints > 0 || !w.annihilated);
}

function wordLetterCount(text: string): number {
  return text.replace(/[\s\-–—]+/g, '').length;
}

function buildDeviceTeamMap(
  words: readonly SubmittedWord[],
  extraDevices?: readonly DeviceStatSummary[],
): Map<string, TeamId> {
  const map = new Map<string, TeamId>();
  if (extraDevices) {
    for (const d of extraDevices) {
      map.set(d.deviceId, d.teamId);
    }
  }
  for (const w of words) {
    if (!map.has(w.deviceId)) {
      map.set(w.deviceId, w.teamId);
    }
  }
  return map;
}

function resolveWinner(
  room: ServerRoomState,
  deviceId: string,
  fallbackTeamId: TeamId = 'A',
): AwardWinnerEntry {
  const dev = room.devices[deviceId];
  if (dev) {
    return {
      deviceId: dev.id,
      iconId: dev.iconId,
      playerNames: [...dev.playerNames],
      teamId: dev.teamId,
    };
  }
  return {
    deviceId,
    iconId: 'ghost',
    playerNames: ['Jogador (saiu)'],
    teamId: fallbackTeamId,
  };
}

function pickTopMapKeys(
  counts: Map<string, number>,
  minValue: number,
): { keys: string[]; value: number } | null {
  let maxVal = -Infinity;
  for (const val of counts.values()) {
    if (val >= minValue && val > maxVal) {
      maxVal = val;
    }
  }
  if (maxVal === -Infinity) return null;
  const keys: string[] = [];
  for (const [k, v] of counts.entries()) {
    if (v === maxVal) keys.push(k);
  }
  return { keys, value: maxVal };
}

interface EmoteStats {
  sentByDevice: Map<string, number>;
  posReceived: Map<string, number>;
  negReceived: Map<string, number>;
  visionaryReceived: Map<string, number>;
}

function aggregateEmotes(
  emoteLogs: RoundEmoteRecord[],
  validWordIds: ReadonlySet<string>,
): EmoteStats {
  const sentByDevice = new Map<string, number>();
  const posReceived = new Map<string, number>();
  const negReceived = new Map<string, number>();
  const visionaryReceived = new Map<string, number>();

  for (const rec of emoteLogs) {
    sentByDevice.set(rec.senderDeviceId, (sentByDevice.get(rec.senderDeviceId) ?? 0) + 1);
    // Never let authors farm received-emote awards by reacting to their own words (e.g. disguising in Voting Mode)
    if (!rec.targetDeviceId || rec.senderDeviceId === rec.targetDeviceId) continue;
    if (POSITIVE_EMOTE_IDS.has(rec.emoteId)) {
      posReceived.set(rec.targetDeviceId, (posReceived.get(rec.targetDeviceId) ?? 0) + 1);
    }
    if (NEGATIVE_EMOTE_IDS.has(rec.emoteId)) {
      negReceived.set(rec.targetDeviceId, (negReceived.get(rec.targetDeviceId) ?? 0) + 1);
    }
    if (
      VISIONARY_EMOTE_IDS.has(rec.emoteId) &&
      (!rec.targetWordId || validWordIds.has(rec.targetWordId))
    ) {
      visionaryReceived.set(
        rec.targetDeviceId,
        (visionaryReceived.get(rec.targetDeviceId) ?? 0) + 1,
      );
    }
  }

  return { sentByDevice, posReceived, negReceived, visionaryReceived };
}

function buildEmoteAwards(
  room: ServerRoomState,
  stats: EmoteStats,
  scope: 'round' | 'match',
  fallbackTeams?: ReadonlyMap<string, TeamId>,
): AwardItem[] {
  const awards: AwardItem[] = [];
  const win = (id: string) => resolveWinner(room, id, fallbackTeams?.get(id) ?? 'A');

  // 1. Mais Polêmico (received BOTH positive and negative emotes)
  const allTargets = new Set([...stats.posReceived.keys(), ...stats.negReceived.keys()]);
  let bestMinCount = -1;
  let bestTotalCount = -1;
  let controversialIds: string[] = [];
  let bestPos = 0;
  let bestNeg = 0;

  for (const devId of allTargets) {
    const pos = stats.posReceived.get(devId) ?? 0;
    const neg = stats.negReceived.get(devId) ?? 0;
    if (pos >= 1 && neg >= 1) {
      const minCount = Math.min(pos, neg);
      const totalCount = pos + neg;
      if (
        minCount > bestMinCount ||
        (minCount === bestMinCount && totalCount > bestTotalCount)
      ) {
        bestMinCount = minCount;
        bestTotalCount = totalCount;
        controversialIds = [devId];
        bestPos = pos;
        bestNeg = neg;
      } else if (minCount === bestMinCount && totalCount === bestTotalCount) {
        controversialIds.push(devId);
      }
    }
  }

  if (controversialIds.length > 0) {
    awards.push({
      id: `${scope}_controversial`,
      emoji: '🔥',
      title: 'Mais Polêmico',
      subtitle: 'Dividiu opiniões na sala',
      tone: 'tangerine',
      metricLabel: `${bestPos}👍 • ${bestNeg}👎`,
      winners: controversialIds.map(win),
    });
  }

  // 2. Queridinho da Galera (positive emotes received)
  const fav = pickTopMapKeys(stats.posReceived, 2);
  if (fav) {
    awards.push({
      id: `${scope}_crowd_favorite`,
      emoji: '👏',
      title: 'Queridinho da Galera',
      subtitle: 'Mais reações positivas recebidas',
      tone: 'emerald',
      metricLabel: `${fav.value} reações`,
      winners: fav.keys.map(win),
    });
  }

  // 3. Alvo da Corneta (negative emotes received)
  const heckled = pickTopMapKeys(stats.negReceived, 2);
  if (heckled) {
    awards.push({
      id: `${scope}_heckled`,
      emoji: '🤡',
      title: 'Alvo da Corneta',
      subtitle: 'Mais 🤬 🤡 💩 recebidos na revisão',
      tone: 'red',
      metricLabel: `${heckled.value} cornetas`,
      winners: heckled.keys.map(win),
    });
  }

  // 4. Gênio Visionário (🧠 / 😱 on valid words)
  const visionary = pickTopMapKeys(stats.visionaryReceived, 2);
  if (visionary) {
    awards.push({
      id: `${scope}_visionary`,
      emoji: '🧠',
      title: 'Gênio Visionário',
      subtitle: 'Mais 🧠 e 😱 em palavras válidas',
      tone: 'violet',
      metricLabel: `${visionary.value} reações`,
      winners: visionary.keys.map(win),
    });
  }

  // 5. Torcida Organizada / Corneteiro-Mor (most emotes sent)
  const cheer = pickTopMapKeys(stats.sentByDevice, 3);
  if (cheer) {
    awards.push({
      id: `${scope}_cheerleader`,
      emoji: '📣',
      title: scope === 'round' ? 'Corneteiro da Rodada' : 'Torcida Organizada',
      subtitle: 'Quem mais mandou emojis na conferência',
      tone: 'magenta',
      metricLabel: `${cheer.value} emojis`,
      winners: cheer.keys.map(win),
    });
  }

  return awards;
}

function buildConnectedMindsAward(
  room: ServerRoomState,
  entries: RoundHistoryEntry[],
  scope: 'round' | 'match',
): AwardItem | null {
  const pairCounts = new Map<
    string,
    { devA: string; teamA: TeamId; devB: string; teamB: TeamId; count: number }
  >();
  for (const round of entries) {
    const groups =
      round.scoring.collisionGroups && round.scoring.collisionGroups.length > 0
        ? round.scoring.collisionGroups.map((g) => g.words)
        : round.scoring.annihilatedPairs.map((p) => [p.wordA, p.wordB]);
    for (const words of groups) {
      for (let i = 0; i < words.length; i++) {
        const w1 = words[i]!;
        for (let j = i + 1; j < words.length; j++) {
          const w2 = words[j]!;
          if (w1.deviceId === w2.deviceId) continue;
          const [first, second] =
            w1.teamId < w2.teamId || (w1.teamId === w2.teamId && w1.deviceId < w2.deviceId)
              ? [w1, w2]
              : [w2, w1];
          const key = `${first.deviceId}::${second.deviceId}`;
          const existing = pairCounts.get(key);
          if (existing) {
            existing.count += 1;
          } else {
            pairCounts.set(key, {
              devA: first.deviceId,
              teamA: first.teamId,
              devB: second.deviceId,
              teamB: second.teamId,
              count: 1,
            });
          }
        }
      }
    }
  }

  let maxCount = 0;
  for (const entry of pairCounts.values()) {
    if (entry.count > maxCount) maxCount = entry.count;
  }
  if (maxCount < 1) return null;

  const winners: AwardWinnerEntry[] = [];
  for (const entry of pairCounts.values()) {
    if (entry.count === maxCount) {
      const winA = resolveWinner(room, entry.devA, entry.teamA);
      const winB = resolveWinner(room, entry.devB, entry.teamB);
      winners.push({
        ...winA,
        partner: winB,
      });
    }
  }

  return {
    id: `${scope}_connected_minds`,
    emoji: '👯',
    title: 'Mentes Conectadas',
    subtitle: 'Dupla rival que mais pensou igual',
    tone: 'magenta',
    metricLabel: `${maxCount} ${maxCount === 1 ? 'palavra igual' : 'palavras iguais'}`,
    winners,
  };
}

/**
 * Computes the ordered award list for INTER_ROUND.
 * Always starts with a single unified Round MVPs card showing each active team's MVP in its team color!
 */
export function computeRoundAwards(
  room: ServerRoomState,
  round: RoundHistoryEntry,
): AwardItem[] {
  const awards: AwardItem[] = [];

  // 1. Unified Round MVPs card (one entry per active team that scored)
  const activeTeamIds = getActiveTeamIds(room);
  const mvpWinners: AwardWinnerEntry[] = [];
  for (const tid of activeTeamIds) {
    const mvp =
      round.scoring.roundMvpByTeam?.[tid] ??
      (tid === 'A' ? round.scoring.roundMvpA : tid === 'B' ? round.scoring.roundMvpB : null);
    if (mvp) {
      mvpWinners.push({
        ...resolveWinner(room, mvp.deviceId, tid),
        metricLabel: `${mvp.scoredCount} ${mvp.scoredCount === 1 ? 'pt' : 'pts'}`,
      });
    }
  }
  if (mvpWinners.length > 0) {
    awards.push({
      id: 'round_mvps',
      emoji: '🏆',
      title: 'MVPs da Rodada',
      subtitle: 'Maior pontuador de cada equipe',
      tone: 'gold',
      metricLabel: `${mvpWinners.length} ${mvpWinners.length === 1 ? 'equipe' : 'equipes'}`,
      winners: mvpWinners,
    });
  }

  const deviceTeamMap = buildDeviceTeamMap(round.words);
  const resolveRoundWinner = (id: string) => resolveWinner(room, id, deviceTeamMap.get(id) ?? 'A');
  const collisionPoints = round.scoring.collisionWordPoints ?? 0;

  const validWordIds = new Set(round.words.filter(isValidWord).map((w) => w.id));
  const scoredWords = round.words.filter((w) => isAwardScoredWord(w, collisionPoints));
  const validWords = round.words.filter(isValidWord);

  // 2. Aurélio da Rodada (longest valid scored word, >= 6 letters)
  let longestLen = 5;
  let longestWords: SubmittedWord[] = [];
  for (const w of scoredWords) {
    const len = wordLetterCount(w.displayText);
    if (len > longestLen) {
      longestLen = len;
      longestWords = [w];
    } else if (len === longestLen && longestLen >= 6) {
      longestWords.push(w);
    }
  }
  if (longestWords.length > 0) {
    const uniqueDevIds = Array.from(new Set(longestWords.map((w) => w.deviceId)));
    awards.push({
      id: 'round_longest_word',
      emoji: '📚',
      title: 'Aurélio da Rodada',
      subtitle: 'Maior palavra válida pontuada',
      tone: 'teal',
      metricLabel: `${longestLen} letras`,
      highlightText: longestWords[0]!.displayText,
      winners: uniqueDevIds.map(resolveRoundWinner),
    });
  }

  // 3. No Apagar das Luzes (scored word in last 5s or grace period)
  const buzzerWords = scoredWords.filter((w) => w.submittedInLastSeconds);
  if (buzzerWords.length > 0) {
    const buzzerCounts = new Map<string, number>();
    for (const w of buzzerWords) {
      buzzerCounts.set(w.deviceId, (buzzerCounts.get(w.deviceId) ?? 0) + 1);
    }
    const topBuzzer = pickTopMapKeys(buzzerCounts, 1);
    if (topBuzzer) {
      const sampleWord = buzzerWords.find((w) => topBuzzer.keys.includes(w.deviceId));
      awards.push({
        id: 'round_buzzer_beater',
        emoji: '🚨',
        title: 'No Apagar das Luzes',
        subtitle: 'Pontuou nos últimos 5s ou Tempo Extra',
        tone: 'tangerine',
        metricLabel: topBuzzer.value === 1 ? 'no limite!' : `${topBuzzer.value} no limite`,
        highlightText: sampleWord?.displayText,
        winners: topBuzzer.keys.map(resolveRoundWinner),
      });
    }
  }

  // 4. Emote awards (Polêmico, Queridinho, Corneta, Gênio, Corneteiro)
  const emoteStats = aggregateEmotes(round.emoteLog ?? [], validWordIds);
  awards.push(...buildEmoteAwards(room, emoteStats, 'round', deviceTeamMap));

  // 5. Gatilho Rápido (first valid word submitted in the round, if >= 2 valid words; ties kept)
  if (validWords.length >= 2) {
    const minSubmittedAt = Math.min(...validWords.map((w) => w.submittedAt));
    const earliestWords = validWords.filter((w) => w.submittedAt === minSubmittedAt);
    const earliestDevIds = Array.from(new Set(earliestWords.map((w) => w.deviceId)));
    awards.push({
      id: 'round_first_trigger',
      emoji: '🔫',
      title: 'Gatilho Rápido',
      subtitle: 'Primeira palavra válida da rodada',
      tone: 'emerald',
      metricLabel: '1ª enviada',
      highlightText: earliestWords[0]!.displayText,
      winners: earliestDevIds.map(resolveRoundWinner),
    });
  }

  // 6. Rei do Migué (most blocked, excluding same-team triage duplicates)
  const blockedCounts = new Map<string, number>();
  const correctedCounts = new Map<string, number>();
  const annihilatedCounts = new Map<string, number>();
  const echoCounts = new Map<string, number>();

  for (const w of round.words) {
    if (w.removedInSameTeamTriage) {
      echoCounts.set(w.deviceId, (echoCounts.get(w.deviceId) ?? 0) + 1);
    } else if (w.status === 'BLOCKED') {
      blockedCounts.set(w.deviceId, (blockedCounts.get(w.deviceId) ?? 0) + 1);
    }
    if (w.status === 'CORRECTED') {
      correctedCounts.set(w.deviceId, (correctedCounts.get(w.deviceId) ?? 0) + 1);
    }
    if (w.annihilated) {
      annihilatedCounts.set(w.deviceId, (annihilatedCounts.get(w.deviceId) ?? 0) + 1);
    }
  }

  const topBlocked = pickTopMapKeys(blockedCounts, 1);
  if (topBlocked) {
    awards.push({
      id: 'round_most_blocked',
      emoji: '🚫',
      title: 'Rei do Migué',
      subtitle: 'Tentou emplacar e foi bloqueado',
      tone: 'red',
      metricLabel: `${topBlocked.value} ${topBlocked.value === 1 ? 'bloqueada' : 'bloqueadas'}`,
      winners: topBlocked.keys.map(resolveRoundWinner),
    });
  }

  const topCorrected = pickTopMapKeys(correctedCounts, 1);
  if (topCorrected) {
    awards.push({
      id: 'round_most_corrected',
      emoji: '✨',
      title: 'Salvo pelo Corretor',
      subtitle: 'Mais palavras corrigidas na revisão',
      tone: 'teal',
      metricLabel: `${topCorrected.value} ${topCorrected.value === 1 ? 'corrigida' : 'corrigidas'}`,
      winners: topCorrected.keys.map(resolveRoundWinner),
    });
  }

  // 7. Mentes Conectadas (pair) and Ímã de Colisões (independent)
  const connected = buildConnectedMindsAward(room, [round], 'round');
  if (connected) {
    awards.push(connected);
  }
  const topAnnihilated = pickTopMapKeys(annihilatedCounts, 1);
  if (topAnnihilated) {
    awards.push({
      id: 'round_antimatter_magnet',
      emoji: '💥',
      title: 'Ímã de Colisões',
      subtitle: 'Mais palavras em colisão com outras equipes',
      tone: 'magenta',
      metricLabel: `${topAnnihilated.value} ${topAnnihilated.value === 1 ? 'colisão' : 'colisões'}`,
      winners: topAnnihilated.keys.map(resolveRoundWinner),
    });
  }

  const topEcho = pickTopMapKeys(echoCounts, 1);
  if (topEcho) {
    awards.push({
      id: 'round_team_echo',
      emoji: '🔄',
      title: 'Eco da Equipe',
      subtitle: 'Mandou variação quase igual ao colega',
      tone: 'violet',
      metricLabel: `${topEcho.value} ${topEcho.value === 1 ? 'repetida' : 'repetidas'}`,
      winners: topEcho.keys.map(resolveRoundWinner),
    });
  }

  return awards;
}

function statSummariesToWinners(items: DeviceStatSummary[]): AwardWinnerEntry[] {
  return items.map((d) => ({
    deviceId: d.deviceId,
    iconId: d.iconId,
    playerNames: [...d.playerNames],
    teamId: d.teamId,
  }));
}

/**
 * Computes the complete ordered award list for GAME_OVER.
 * Starts with the classic MVPs (so they shine first during the initial pause)
 * followed by every special award earned across the entire match!
 */
export function computeMatchAwards(
  room: ServerRoomState,
  classic: {
    mostTyped: DeviceStatSummary[];
    mostScored: DeviceStatSummary[];
    fastestTypist: DeviceStatSummary[];
    slowestTypist: DeviceStatSummary[];
    allDevices: DeviceStatSummary[];
  },
): AwardItem[] {
  const awards: AwardItem[] = [];

  // --- 4 Classic MVPs first (MVP Geral #1!) ---
  if (classic.mostScored.length > 0) {
    const pts = classic.mostScored[0]!.totalScored;
    awards.push({
      id: 'match_most_scored',
      emoji: '⭐',
      title: 'MVP • Maior Pontuador',
      subtitle: 'Pontos válidos somados na partida',
      tone: 'gold',
      metricLabel: `${pts} ${pts === 1 ? 'pt' : 'pts'}`,
      winners: statSummariesToWinners(classic.mostScored),
    });
  }

  if (classic.mostTyped.length > 0) {
    const total = classic.mostTyped[0]!.totalTyped;
    awards.push({
      id: 'match_most_typed',
      emoji: '⌨️',
      title: 'Mais Palavras Digitadas',
      subtitle: 'Volume total enviado na partida',
      tone: 'teal',
      metricLabel: `${total} ${total === 1 ? 'palavra' : 'palavras'}`,
      winners: statSummariesToWinners(classic.mostTyped),
    });
  }

  if (classic.fastestTypist.length > 0) {
    const cps = classic.fastestTypist[0]!.avgCps ?? 0;
    awards.push({
      id: 'match_fastest_typist',
      emoji: '⚡',
      title: 'Digitador Mais Rápido',
      subtitle: 'Velocidade média (mín. 3 palavras)',
      tone: 'tangerine',
      metricLabel: `${cps.toFixed(1)} c/s`,
      winners: statSummariesToWinners(classic.fastestTypist),
    });
  }

  if (classic.slowestTypist.length > 0) {
    const cps = classic.slowestTypist[0]!.avgCps ?? 0;
    awards.push({
      id: 'match_slowest_typist',
      emoji: '🐢',
      title: 'Digitador Mais Lento',
      subtitle: 'Calma e precisão (mín. 3 palavras)',
      tone: 'magenta',
      metricLabel: `${cps.toFixed(1)} c/s`,
      winners: statSummariesToWinners(classic.slowestTypist),
    });
  }

  // --- Aggregate special awards across all rounds ---
  const allWords: SubmittedWord[] = [];
  const allWordsWithCollisionPts: Array<{ word: SubmittedWord; collisionPoints: number }> = [];
  const allEmotes: RoundEmoteRecord[] = [];
  const validWordIds = new Set<string>();
  const firstTriggerCounts = new Map<string, number>();

  for (const round of room.history) {
    const collisionPoints = round.scoring.collisionWordPoints ?? 0;
    allWords.push(...round.words);
    for (const w of round.words) {
      allWordsWithCollisionPts.push({ word: w, collisionPoints });
    }
    if (round.emoteLog) allEmotes.push(...round.emoteLog);

    const roundValid = round.words.filter(isValidWord);
    for (const w of roundValid) validWordIds.add(w.id);

    if (roundValid.length >= 2) {
      const minSubmittedAt = Math.min(...roundValid.map((w) => w.submittedAt));
      const earliestDevIds = Array.from(
        new Set(roundValid.filter((w) => w.submittedAt === minSubmittedAt).map((w) => w.deviceId)),
      );
      for (const devId of earliestDevIds) {
        firstTriggerCounts.set(devId, (firstTriggerCounts.get(devId) ?? 0) + 1);
      }
    }
  }

  const deviceTeamMap = buildDeviceTeamMap(allWords, classic.allDevices);
  const resolveMatchWinner = (id: string) => resolveWinner(room, id, deviceTeamMap.get(id) ?? 'A');

  // Emote awards across the whole match
  const emoteStats = aggregateEmotes(allEmotes, validWordIds);
  awards.push(...buildEmoteAwards(room, emoteStats, 'match', deviceTeamMap));

  // Judgment, timing & vocabulary accumulators
  const blockedCounts = new Map<string, number>();
  const correctedCounts = new Map<string, number>();
  const annihilatedCounts = new Map<string, number>();
  const buzzerCounts = new Map<string, number>();
  const echoCounts = new Map<string, number>();
  const validLenSum = new Map<string, { sum: number; count: number }>();

  let longestLen = 5;
  let longestWords: SubmittedWord[] = [];

  for (const { word: w, collisionPoints } of allWordsWithCollisionPts) {
    if (w.removedInSameTeamTriage) {
      echoCounts.set(w.deviceId, (echoCounts.get(w.deviceId) ?? 0) + 1);
    } else if (w.status === 'BLOCKED') {
      blockedCounts.set(w.deviceId, (blockedCounts.get(w.deviceId) ?? 0) + 1);
    }
    if (w.status === 'CORRECTED') {
      correctedCounts.set(w.deviceId, (correctedCounts.get(w.deviceId) ?? 0) + 1);
    }
    if (w.annihilated) {
      annihilatedCounts.set(w.deviceId, (annihilatedCounts.get(w.deviceId) ?? 0) + 1);
    }
    if (isAwardScoredWord(w, collisionPoints)) {
      if (w.submittedInLastSeconds) {
        buzzerCounts.set(w.deviceId, (buzzerCounts.get(w.deviceId) ?? 0) + 1);
      }
      const len = wordLetterCount(w.displayText);
      if (len > longestLen) {
        longestLen = len;
        longestWords = [w];
      } else if (len === longestLen && longestLen >= 6) {
        longestWords.push(w);
      }
    }
    if (isValidWord(w)) {
      const entry = validLenSum.get(w.deviceId) ?? { sum: 0, count: 0 };
      entry.sum += wordLetterCount(w.displayText);
      entry.count += 1;
      validLenSum.set(w.deviceId, entry);
    }
  }

  // Sniper Cirúrgico (highest unique-scored-words/typed %, min 3 typed, >= 60%)
  const uniqueScoredWordCounts = new Map<string, number>();
  for (const w of allWords) {
    if (isScoredWord(w)) {
      uniqueScoredWordCounts.set(w.deviceId, (uniqueScoredWordCounts.get(w.deviceId) ?? 0) + 1);
    }
  }
  let bestAccuracy = 59;
  let sniperDevices: DeviceStatSummary[] = [];
  for (const dev of classic.allDevices) {
    if (dev.totalTyped < 3) continue;
    const uniqueCount = uniqueScoredWordCounts.get(dev.deviceId) ?? 0;
    const pct = Math.min(100, Math.round((uniqueCount / dev.totalTyped) * 100));
    if (pct > bestAccuracy) {
      bestAccuracy = pct;
      sniperDevices = [dev];
    } else if (pct === bestAccuracy && bestAccuracy >= 60) {
      sniperDevices.push(dev);
    }
  }
  if (sniperDevices.length > 0) {
    awards.push({
      id: 'match_sniper',
      emoji: '🎯',
      title: 'Sniper Cirúrgico',
      subtitle: 'Maior aproveitamento líquido (mín. 3 pal.)',
      tone: 'emerald',
      metricLabel: `${bestAccuracy}% acerto`,
      winners: statSummariesToWinners(sniperDevices),
    });
  }

  // Rei do Migué
  const topBlocked = pickTopMapKeys(blockedCounts, 1);
  if (topBlocked) {
    awards.push({
      id: 'match_most_blocked',
      emoji: '🚫',
      title: 'Rei do Migué',
      subtitle: 'Mais palavras bloqueadas na partida',
      tone: 'red',
      metricLabel: `${topBlocked.value} ${topBlocked.value === 1 ? 'bloqueada' : 'bloqueadas'}`,
      winners: topBlocked.keys.map(resolveMatchWinner),
    });
  }

  // Dedo Gordo / Salvo pelo Corretor
  const topCorrected = pickTopMapKeys(correctedCounts, 1);
  if (topCorrected) {
    awards.push({
      id: 'match_most_corrected',
      emoji: '✨',
      title: 'Salvo pelo Corretor',
      subtitle: 'Mais palavras corrigidas pelo anfitrião',
      tone: 'teal',
      metricLabel: `${topCorrected.value} ${topCorrected.value === 1 ? 'corrigida' : 'corrigidas'}`,
      winners: topCorrected.keys.map(resolveMatchWinner),
    });
  }

  // Ímã de Colisões
  const topAnnihilated = pickTopMapKeys(annihilatedCounts, 1);
  if (topAnnihilated) {
    awards.push({
      id: 'match_antimatter_magnet',
      emoji: '💥',
      title: 'Ímã de Colisões',
      subtitle: 'Mais palavras em colisão com outras equipes',
      tone: 'magenta',
      metricLabel: `${topAnnihilated.value} ${topAnnihilated.value === 1 ? 'colisão' : 'colisões'}`,
      winners: topAnnihilated.keys.map(resolveMatchWinner),
    });
  }

  // Mentes Conectadas (pair across rival teams)
  const connected = buildConnectedMindsAward(room, room.history, 'match');
  if (connected) {
    awards.push(connected);
  }

  // No Apagar das Luzes
  const topBuzzer = pickTopMapKeys(buzzerCounts, 1);
  if (topBuzzer) {
    awards.push({
      id: 'match_buzzer_beater',
      emoji: '🚨',
      title: 'No Apagar das Luzes',
      subtitle: 'Mais pontos nos últimos 5s ou Tempo Extra',
      tone: 'tangerine',
      metricLabel: `${topBuzzer.value} no limite`,
      winners: topBuzzer.keys.map(resolveMatchWinner),
    });
  }

  // Gatilho Mais Rápido
  const topFirst = pickTopMapKeys(firstTriggerCounts, 1);
  if (topFirst) {
    awards.push({
      id: 'match_first_trigger',
      emoji: '🔫',
      title: 'Gatilho Mais Rápido',
      subtitle: 'Mais vezes mandou a 1ª palavra da rodada',
      tone: 'emerald',
      metricLabel: `${topFirst.value}x primeiro`,
      winners: topFirst.keys.map(resolveMatchWinner),
    });
  }

  // Aurélio da Partida (longest valid scored word)
  if (longestWords.length > 0) {
    const uniqueDevIds = Array.from(new Set(longestWords.map((w) => w.deviceId)));
    awards.push({
      id: 'match_longest_word',
      emoji: '📚',
      title: 'Aurélio da Partida',
      subtitle: 'Maior palavra válida pontuada',
      tone: 'gold',
      metricLabel: `${longestLen} letras`,
      highlightText: longestWords[0]!.displayText,
      winners: uniqueDevIds.map(resolveMatchWinner),
    });
  }

  // Minimalista (shortest avg valid word length, min 3 valid words, avg <= 6.5)
  let bestAvg = Infinity;
  let minimalistIds: string[] = [];
  for (const [devId, info] of validLenSum.entries()) {
    if (info.count < 3) continue;
    const avg = info.sum / info.count;
    if (avg > 6.5 + 1e-9) continue;
    if (avg < bestAvg - 0.001) {
      bestAvg = avg;
      minimalistIds = [devId];
    } else if (Math.abs(avg - bestAvg) <= 0.001) {
      minimalistIds.push(devId);
    }
  }
  if (minimalistIds.length > 0) {
    awards.push({
      id: 'match_minimalist',
      emoji: '🤏',
      title: 'Minimalista',
      subtitle: 'Menor média de letras por palavra válida',
      tone: 'violet',
      metricLabel: `${bestAvg.toFixed(1)} letras`,
      winners: minimalistIds.map(resolveMatchWinner),
    });
  }

  // Eco da Equipe
  const topEcho = pickTopMapKeys(echoCounts, 1);
  if (topEcho) {
    awards.push({
      id: 'match_team_echo',
      emoji: '🔄',
      title: 'Eco da Equipe',
      subtitle: 'Mais palavras repetidas com o próprio time',
      tone: 'violet',
      metricLabel: `${topEcho.value} ${topEcho.value === 1 ? 'repetida' : 'repetidas'}`,
      winners: topEcho.keys.map(resolveMatchWinner),
    });
  }

  return awards;
}
