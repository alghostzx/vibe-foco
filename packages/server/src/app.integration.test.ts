import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  ClientRoomSnapshot,
  ClientToServerEvents,
  EmoteBurstEvent,
  ServerToClientEvents,
} from '@vibe-foco/shared';
import { buildApp, type AppInstance } from './app.js';
import { loadConfig } from './config.js';

type ClientSock = Socket<ServerToClientEvents, ClientToServerEvents>;

const cleanups: Array<() => Promise<void>> = [];

async function startTestServer(extraEnv: Record<string, string> = {}): Promise<{
  app: AppInstance;
  url: string;
  dataDir: string;
  imagesDir: string;
}> {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-foco-int-'));
  const imagesDir = path.join(tempRoot, 'images');
  fs.mkdirSync(imagesDir, { recursive: true });
  fs.writeFileSync(path.join(imagesDir, '01-cozinha.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  fs.writeFileSync(path.join(imagesDir, '02-praia.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

  const config = loadConfig({
    NODE_ENV: 'test',
    PORT: '0',
    HOST: '127.0.0.1',
    DATA_DIR: tempRoot,
    IMAGES_DIR: imagesDir,
    COUNTDOWN_MS: '120',
    GRACE_TIME_MS: '250',
    ...extraEnv,
  });

  const app = await buildApp(config);
  const address = await app.fastify.listen({ port: 0, host: '127.0.0.1' });

  cleanups.push(async () => {
    await app.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  return { app, url: address, dataDir: tempRoot, imagesDir };
}

function connectSocket(url: string): Promise<ClientSock> {
  return new Promise((resolve, reject) => {
    const s: ClientSock = ioc(url, {
      transports: ['websocket'],
      forceNew: true,
    });
    cleanups.push(async () => {
      s.disconnect();
    });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
}

function waitForSnapshot(
  socket: ClientSock,
  predicate: (snap: ClientRoomSnapshot) => boolean,
  timeoutMs = 5000,
): Promise<ClientRoomSnapshot> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('room:state', onState);
      reject(new Error('Timed out waiting for room:state snapshot'));
    }, timeoutMs);
    const onState = (snap: ClientRoomSnapshot) => {
      if (predicate(snap)) {
        clearTimeout(timer);
        socket.off('room:state', onState);
        resolve(snap);
      }
    };
    socket.on('room:state', onState);
  });
}

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

describe('Integration: Full Multi-Client Match, Pause Security, Emotes & Adoption', () => {
  it('runs a full match over Socket.IO verifying dedupe, pause hiding, grace period, emotes, scoring, MVPs, and restart', async () => {
    const { app, url } = await startTestServer();

    // 1. TV creates room via HTTP and attaches via Socket.IO
    const createRes = await app.fastify.inject({ method: 'POST', url: '/api/rooms' });
    expect(createRes.statusCode).toBe(201);
    const { code, tvToken } = createRes.json() as { code: string; tvToken: string };

    const tv = await connectSocket(url);
    const tvAttach = await tv.emitWithAck('tv:attach', { code, tvToken });
    expect(tvAttach.ok).toBe(true);

    // 2. Host joins Team A, Player B joins Team B
    const host = await connectSocket(url);
    const hostJoin = await host.emitWithAck('player:join', {
      code,
      iconId: 'fox',
      playerNames: ['Alice'],
      teamId: 'A',
    });
    expect(hostJoin.ok).toBe(true);

    const pB = await connectSocket(url);
    const pBJoin = await pB.emitWithAck('player:join', {
      code,
      iconId: 'robot',
      playerNames: ['Bruno'],
      teamId: 'B',
    });
    expect(pBJoin.ok).toBe(true);

    // 3. Host sets letter A and starts countdown -> PLAYING
    const prepPromise = waitForSnapshot(tv, (s) => s.phase === 'ROUND_PREP');
    expect((await host.emitWithAck('host:startMatch')).ok).toBe(true);
    await prepPromise;

    expect((await host.emitWithAck('host:pickLetter', { mode: 'manual', letter: 'A' })).ok).toBe(
      true,
    );

    const playingPromise = waitForSnapshot(tv, (s) => s.phase === 'PLAYING');
    expect((await host.emitWithAck('host:startCountdown')).ok).toBe(true);
    const tvPlayingSnap = await playingPromise;
    expect(tvPlayingSnap.currentRound?.imageUrl).toContain('/api/images/');

    // 4. Submit words + simultaneous duplicate race test on same team
    const [r1, r2] = await Promise.all([
      host.emitWithAck('word:submit', { text: 'Água', typingDurationMs: 500 }),
      host.emitWithAck('word:submit', { text: 'agua', typingDurationMs: 500 }),
    ]);
    expect([r1.ok, r2.ok].filter(Boolean)).toHaveLength(1);
    const wA2 = await host.emitWithAck('word:submit', { text: 'abacaxi', typingDurationMs: 700 });
    expect(wA2.ok).toBe(true);

    const wB1 = await pB.emitWithAck('word:submit', { text: 'agua', typingDurationMs: 1200 });
    expect(wB1.ok).toBe(true);

    // 5. Pause round -> verify LIVE WS payload hides words even from Host AND hides image from TV!
    const hostPausedPromise = waitForSnapshot(host, (s) => s.phase === 'PAUSED');
    const tvPausedPromise = waitForSnapshot(tv, (s) => s.phase === 'PAUSED');
    expect((await host.emitWithAck('host:pauseRound')).ok).toBe(true);
    const [hostPaused, tvPaused] = await Promise.all([hostPausedPromise, tvPausedPromise]);
    expect(hostPaused.currentRound?.wordsA).toHaveLength(0);
    expect(hostPaused.currentRound?.wordsB).toHaveLength(0);
    expect(tvPaused.currentRound?.imageUrl).toBeNull();

    // Resume round
    const resumedPromise = waitForSnapshot(tv, (s) => s.phase === 'PLAYING');
    expect((await host.emitWithAck('host:resumeRound')).ok).toBe(true);
    await resumedPromise;

    // 6. Trigger grace period directly via room clock manipulation so test stays fast
    const internalRoom = app.roomManager.getRoom(code)!;
    internalRoom.currentRound!.phaseEndsAt = Date.now() + 30;
    app.roomManager.scheduleRoundEnd(internalRoom);

    await waitForSnapshot(host, (s) => s.phase === 'GRACE_PERIOD');
    // Grace period allows 1 word and blocks 2nd
    const g1 = await pB.emitWithAck('word:submit', { text: 'anel', typingDurationMs: 900 });
    expect(g1.ok).toBe(true);
    const g2 = await pB.emitWithAck('word:submit', { text: 'amora', typingDurationMs: 900 });
    expect(g2.ok).toBe(false);

    // 7. Auto-transitions to REVIEW after grace ends; identical 'água'/'agua' are auto-confirmed!
    const reviewSnap = await waitForSnapshot(host, (s) => s.phase === 'REVIEW');
    expect(reviewSnap.currentRound?.wordsA).toHaveLength(2);
    expect(reviewSnap.currentRound?.wordsB).toHaveLength(2);
    const autoA = reviewSnap.currentRound!.wordsA.find((w) => w.normalizedKey === 'agua');
    const autoB = reviewSnap.currentRound!.wordsB.find((w) => w.normalizedKey === 'agua');
    expect(autoA?.status).toBe('APPROVED');
    expect(autoA?.autoConfirmedMatch).toBe(true);
    expect(autoB?.status).toBe('APPROVED');
    expect(autoB?.autoConfirmedMatch).toBe(true);

    // Emotes: non-host succeeds and TV receives emoteBurst; host is rejected
    const emoteReceived = new Promise<EmoteBurstEvent>((resolve) =>
      tv.once('review:emoteBurst', resolve),
    );
    expect((await host.emitWithAck('review:emote', { emoteId: 'laugh' })).ok).toBe(false);
    expect((await pB.emitWithAck('review:emote', { emoteId: 'fire' })).ok).toBe(true);
    const burst = await emoteReceived;
    expect(burst.emoteId).toBe('fire');

    // Only the 2 PENDING words ('abacaxi' and 'anel') need manual approval -> FINAL_TOUCHES
    const pendingWords = [
      ...reviewSnap.currentRound!.wordsA,
      ...reviewSnap.currentRound!.wordsB,
    ].filter((w) => w.status === 'PENDING');
    expect(pendingWords).toHaveLength(2);
    for (const w of pendingWords) {
      expect(
        (await host.emitWithAck('host:reviewWord', { wordId: w.id, action: 'approve' })).ok,
      ).toBe(true);
    }

    // Scoring -> antimatter cancels 'agua', Team A gets +1 (abacaxi), Team B gets +1 (anel)
    const scoringPromise = waitForSnapshot(tv, (s) => s.phase === 'SCORING');
    expect((await host.emitWithAck('host:startScoring')).ok).toBe(true);
    const scoringSnap = await scoringPromise;
    expect(scoringSnap.currentRound?.scoring?.annihilatedPairs).toHaveLength(1);
    expect(scoringSnap.teams.A.score).toBe(1);
    expect(scoringSnap.teams.B.score).toBe(1);

    expect((await host.emitWithAck('host:finishScoring')).ok).toBe(true);
    const gameOverPromise = waitForSnapshot(tv, (s) => s.phase === 'GAME_OVER');
    expect((await host.emitWithAck('host:endMatch')).ok).toBe(true);
    const gameOverSnap = await gameOverPromise;
    expect(gameOverSnap.mvpStats).toBeTruthy();

    // Restart keeps both devices logged in back in LOBBY
    const lobbyAgainPromise = waitForSnapshot(tv, (s) => s.phase === 'LOBBY');
    expect((await host.emitWithAck('host:restartRoom')).ok).toBe(true);
    const lobbyAgain = await lobbyAgainPromise;
    expect(lobbyAgain.devices).toHaveLength(2);
    expect(lobbyAgain.teams.A.score).toBe(0);

    // Non-host cannot disband room; host can disband room cleanly closing TV & players
    expect((await pB.emitWithAck('host:disbandRoom')).ok).toBe(false);
    const closedPromise = new Promise<{ reason: string }>((resolve) =>
      tv.once('room:closed', resolve),
    );
    expect((await host.emitWithAck('host:disbandRoom')).ok).toBe(true);
    const closed = await closedPromise;
    expect(closed.reason).toContain('desmantelada');
    expect(app.roomManager.getRoom(code)).toBeUndefined();
  });

  it('kicks original socket when another phone force-adopts an online device', async () => {
    const { app, url } = await startTestServer();
    const createRes = await app.fastify.inject({ method: 'POST', url: '/api/rooms' });
    const { code } = createRes.json() as { code: string };

    const phone1 = await connectSocket(url);
    const joinRes = await phone1.emitWithAck('player:join', {
      code,
      iconId: 'fox',
      playerNames: ['Alice'],
      teamId: 'A',
    });
    expect(joinRes.ok).toBe(true);
    if (!joinRes.ok) return;

    const replacedPromise = new Promise<{ reason: string }>((resolve) =>
      phone1.once('session:replaced', resolve),
    );

    const phone2 = await connectSocket(url);
    const adoptRes = await phone2.emitWithAck('player:adopt', {
      code,
      deviceId: joinRes.deviceId,
      force: true,
    });
    expect(adoptRes.ok).toBe(true);

    const replaced = await replacedPromise;
    expect(replaced.reason).toContain('assumido');
  });

  it('recovers active rooms and player sessions from SQLite across a full server restart', async () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-foco-restart-'));
    const imagesDir = path.join(tempRoot, 'images');
    fs.mkdirSync(imagesDir, { recursive: true });
    fs.writeFileSync(path.join(imagesDir, '01-cozinha.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const env = {
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      DATA_DIR: tempRoot,
      IMAGES_DIR: imagesDir,
      COUNTDOWN_MS: '100',
      GRACE_TIME_MS: '200',
    };

    const app1 = await buildApp(loadConfig(env));
    const url1 = await app1.fastify.listen({ port: 0, host: '127.0.0.1' });

    const createRes = await app1.fastify.inject({ method: 'POST', url: '/api/rooms' });
    const { code, tvToken } = createRes.json() as { code: string; tvToken: string };

    const host1 = await connectSocket(url1);
    const joinRes = await host1.emitWithAck('player:join', {
      code,
      iconId: 'fox',
      playerNames: ['Alice'],
      teamId: 'A',
    });
    expect(joinRes.ok).toBe(true);
    if (!joinRes.ok) return;
    host1.disconnect();

    // Full server shutdown (simulating Docker container restart)
    await app1.close();

    // Boot fresh server against same SQLite file
    const app2 = await buildApp(loadConfig(env));
    const url2 = await app2.fastify.listen({ port: 0, host: '127.0.0.1' });
    cleanups.push(async () => {
      await app2.close();
      fs.rmSync(tempRoot, { recursive: true, force: true });
    });

    const tv2 = await connectSocket(url2);
    const tvAttach = await tv2.emitWithAck('tv:attach', { code, tvToken });
    expect(tvAttach.ok).toBe(true);

    const host2 = await connectSocket(url2);
    const reconn = await host2.emitWithAck('player:reconnect', {
      code,
      deviceToken: joinRes.deviceToken,
    });
    expect(reconn.ok).toBe(true);
    if (reconn.ok) {
      expect(reconn.deviceId).toBe(joinRes.deviceId);
    }
  });
});

describe('Integration: Admin API & Optional Password Protection', () => {
  it('lists and terminates zombie rooms (notifying sockets) and reloads images live', async () => {
    const { app, url, imagesDir } = await startTestServer();
    const createRes = await app.fastify.inject({ method: 'POST', url: '/api/rooms' });
    const { code, tvToken } = createRes.json() as { code: string; tvToken: string };

    const tv = await connectSocket(url);
    await tv.emitWithAck('tv:attach', { code, tvToken });

    const listRes = await app.fastify.inject({ method: 'GET', url: '/admin/api/rooms' });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().rooms).toHaveLength(1);

    // Add a 3rd image and reload
    fs.writeFileSync(path.join(imagesDir, '03-parque.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const reloadRes = await app.fastify.inject({ method: 'POST', url: '/admin/api/images/reload' });
    expect(reloadRes.statusCode).toBe(200);
    expect(reloadRes.json().imagesCount).toBe(3);

    // Terminate room -> TV receives room:closed
    const closedPromise = new Promise<{ reason: string }>((resolve) =>
      tv.once('room:closed', resolve),
    );
    const delRes = await app.fastify.inject({
      method: 'DELETE',
      url: `/admin/api/rooms/${code}`,
    });
    expect(delRes.statusCode).toBe(200);
    const closed = await closedPromise;
    expect(closed.reason).toContain('administrador');
  });

  it('enforces ADMIN_PASSWORD with HttpOnly session cookie when configured', async () => {
    const { app } = await startTestServer({ ADMIN_PASSWORD: 'my-strong-password-123' });

    const unauth = await app.fastify.inject({ method: 'GET', url: '/admin/api/rooms' });
    expect(unauth.statusCode).toBe(401);

    const badLogin = await app.fastify.inject({
      method: 'POST',
      url: '/admin/api/login',
      payload: { password: 'wrong' },
    });
    expect(badLogin.statusCode).toBe(401);

    const goodLogin = await app.fastify.inject({
      method: 'POST',
      url: '/admin/api/login',
      payload: { password: 'my-strong-password-123' },
    });
    expect(goodLogin.statusCode).toBe(200);
    const cookieHeader = goodLogin.headers['set-cookie'];
    expect(cookieHeader).toBeTruthy();

    const authed = await app.fastify.inject({
      method: 'GET',
      url: '/admin/api/rooms',
      headers: { cookie: Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader },
    });
    expect(authed.statusCode).toBe(200);
  });

  it('serves /health, room previews, catalog images, and sweeps TTL-expired rooms', async () => {
    const { app } = await startTestServer({ ROOM_TTL_HOURS: '0.01' });

    const health = await app.fastify.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json().imagesLoaded).toBe(2);

    const createRes = await app.fastify.inject({ method: 'POST', url: '/api/rooms' });
    const { code } = createRes.json() as { code: string };

    const preview = await app.fastify.inject({ method: 'GET', url: `/api/rooms/${code}/preview` });
    expect(preview.statusCode).toBe(200);
    expect(preview.json()).toMatchObject({ exists: true, code, canJoinNew: true });

    const badCode = await app.fastify.inject({ method: 'GET', url: '/api/rooms/000000/preview' });
    expect(badCode.statusCode).toBe(400);

    const img = app.imageCatalog.list()[0]!;
    const imgRes = await app.fastify.inject({ method: 'GET', url: img.url });
    expect(imgRes.statusCode).toBe(200);
    expect(imgRes.headers['content-type']).toBe('image/png');

    const missingImg = await app.fastify.inject({ method: 'GET', url: '/api/images/nonexistent' });
    expect(missingImg.statusCode).toBe(404);

    // Expire room via TTL sweep
    const internal = app.roomManager.getRoom(code)!;
    internal.updatedAt = Date.now() - 10 * 60 * 1000;
    const expired = app.roomManager.sweepExpiredRooms();
    expect(expired).toContain(code);
    expect(app.roomManager.getRoom(code)).toBeUndefined();
  });

  it('supports GET/PUT/reset on /admin/api/defaults and propagates defaultHouseRulesText to newly created rooms', async () => {
    const { app, url } = await startTestServer();

    const initial = await app.fastify.inject({ method: 'GET', url: '/admin/api/defaults' });
    expect(initial.statusCode).toBe(200);
    expect(initial.json().defaults.roundDurationSeconds).toBe(120);

    // Invalid duration rejected with 400
    const bad = await app.fastify.inject({
      method: 'PUT',
      url: '/admin/api/defaults',
      payload: { roundDurationSeconds: 10 },
    });
    expect(bad.statusCode).toBe(400);

    // Save custom defaults
    const save = await app.fastify.inject({
      method: 'PUT',
      url: '/admin/api/defaults',
      payload: {
        houseRulesText: 'Sem plural\nVale marca famosa',
        showRulesReminder: true,
        roundDurationSeconds: 180,
        scoringMode: 'round_wins',
      },
    });
    expect(save.statusCode).toBe(200);
    expect(save.json().defaults).toMatchObject({
      houseRulesText: 'Sem plural\nVale marca famosa',
      showRulesReminder: true,
      roundDurationSeconds: 180,
      scoringMode: 'round_wins',
    });

    // Status exposes saved defaultRoomSettings
    const status = await app.fastify.inject({ method: 'GET', url: '/admin/api/status' });
    expect(status.statusCode).toBe(200);
    expect(status.json().defaultRoomSettings.roundDurationSeconds).toBe(180);

    // Create a new room -> inherits defaults and exposes defaultHouseRulesText in snapshot
    const createRes = await app.fastify.inject({ method: 'POST', url: '/api/rooms' });
    const { code, tvToken } = createRes.json() as { code: string; tvToken: string };

    const tv = await connectSocket(url);
    const snapPromise = waitForSnapshot(tv, (s) => s.code === code);
    await tv.emitWithAck('tv:attach', { code, tvToken });
    const snap = await snapPromise;
    expect(snap.settings.houseRulesText).toBe('Sem plural\nVale marca famosa');
    expect(snap.defaultHouseRulesText).toBe('Sem plural\nVale marca famosa');
    expect(snap.settings.roundDurationSeconds).toBe(180);
    expect(snap.settings.scoringMode).toBe('round_wins');

    // Reset back to factory defaults
    const reset = await app.fastify.inject({ method: 'POST', url: '/admin/api/defaults/reset' });
    expect(reset.statusCode).toBe(200);
    expect(reset.json().defaults.roundDurationSeconds).toBe(120);
    expect(reset.json().defaults.scoringMode).toBe('total_points');
  });

  it('runs a full Collective Voting Mode round over Socket.IO with Where Is pins, anti-sync reveal, live Host correction, and FINAL_TOUCHES transition', async () => {
    const { app, url } = await startTestServer({
      COUNTDOWN_MS: '80',
      GRACE_TIME_MS: '120',
      VOTING_EARLY_MAJORITY_DELAY_MS: '250',
      VOTING_HARD_TIMEOUT_MS: '5000',
      VOTING_LOCATE_TIMEOUT_MS: '2000',
      VOTING_LOCATE_REVEAL_MIN_MS: '80',
      VOTING_LOCATE_REVEAL_MAX_MS: '100',
      VOTING_VERDICT_HOLD_MS: '120',
    });

    const createRes = await app.fastify.inject({ method: 'POST', url: '/api/rooms' });
    const { code, tvToken } = createRes.json() as { code: string; tvToken: string };

    const tv = await connectSocket(url);
    await tv.emitWithAck('tv:attach', { code, tvToken });

    // Join 3 devices (2 on A, 1 on B)
    const host = await connectSocket(url);
    const pA2 = await connectSocket(url);
    const pB1 = await connectSocket(url);

    await host.emitWithAck('player:join', { code, iconId: 'fox', playerNames: ['Alice'], teamId: 'A' });
    await pA2.emitWithAck('player:join', { code, iconId: 'cat', playerNames: ['Bruno'], teamId: 'A' });
    await pB1.emitWithAck('player:join', { code, iconId: 'dog', playerNames: ['Carla'], teamId: 'B' });

    // Enable Voting Mode with whereIsThreshold = 2
    const cfgRes = await host.emitWithAck('host:updateSettings', {
      votingModeEnabled: true,
      whereIsThreshold: 2,
      showTeamWordsInVotingMode: false,
      roundDurationSeconds: 30,
    });
    expect(cfgRes.ok).toBe(true);

    // Start match -> pick A -> countdown -> PLAYING
    expect((await host.emitWithAck('host:startMatch')).ok).toBe(true);
    expect((await host.emitWithAck('host:pickLetter', { mode: 'manual', letter: 'A' })).ok).toBe(true);

    const playingPromise = waitForSnapshot(pA2, (s) => s.phase === 'PLAYING');
    expect((await host.emitWithAck('host:startCountdown')).ok).toBe(true);
    await playingPromise;

    // Host (A1) submits "abacaxi"; pA2 should NOT see Host's word while PLAYING
    const pA2AfterWord = waitForSnapshot(pA2, (s) => s.currentRound?.wordCountA === 1);
    expect((await host.emitWithAck('word:submit', { text: 'abacaxi', typingDurationMs: 600 })).ok).toBe(true);
    const snapA2 = await pA2AfterWord;
    expect(snapA2.currentRound?.wordsA).toEqual([]);

    // Force round end -> enters REVIEW with voting active
    const reviewTvPromise = waitForSnapshot(
      tv,
      (s) => s.phase === 'REVIEW' && Boolean(s.currentRound?.voting),
    );
    const internalRoom = app.roomManager.getRoom(code)!;
    internalRoom.currentRound!.phaseEndsAt = Date.now() + 20;
    app.roomManager.scheduleRoundEnd(internalRoom);
    const tvReview = await reviewTvPromise;
    const wordId = tvReview.currentRound!.voting!.currentWordId;
    expect(tvReview.currentRound!.wordsA).toEqual([]);
    expect(tvReview.currentRound!.wordsB).toEqual([]);

    // Author (host) cannot vote on own word
    const authorVote = await host.emitWithAck('vote:cast', { wordId, choice: 'approve' });
    expect(authorVote.ok).toBe(false);

    // Both eligible voters (pA2 & pB1) request "where_is" -> triggers LOCATING
    const locatingPromise = waitForSnapshot(
      tv,
      (s) => s.currentRound?.voting?.subPhase === 'LOCATING',
    );
    expect((await pA2.emitWithAck('vote:cast', { wordId, choice: 'where_is' })).ok).toBe(true);
    expect((await pB1.emitWithAck('vote:cast', { wordId, choice: 'where_is' })).ok).toBe(true);
    await locatingPromise;

    // Non-author places guess pin, then author places real pin -> anti-sync reveal returns to VOTING with pins
    const revealedPromise = waitForSnapshot(
      tv,
      (s) =>
        s.currentRound?.voting?.subPhase === 'VOTING' &&
        (s.currentRound?.voting?.revealedPins.length ?? 0) === 2,
    );
    expect((await pB1.emitWithAck('vote:placePin', { wordId, x: 0.2, y: 0.3 })).ok).toBe(true);
    expect((await host.emitWithAck('vote:placePin', { wordId, x: 0.7, y: 0.6 })).ok).toBe(true);
    const tvRevealed = await revealedPromise;
    expect(tvRevealed.currentRound!.voting!.revealedPins.some((p) => p.kind === 'author')).toBe(true);
    expect(tvRevealed.currentRound!.voting!.revealedPins.some((p) => p.kind === 'guess')).toBe(true);

    // Host corrects word text live -> preserves voting & updates word
    expect((await host.emitWithAck('host:votingSetEditing', { editing: true })).ok).toBe(true);
    expect(
      (await host.emitWithAck('host:votingCorrectWord', { wordId, correctedText: 'abacate' })).ok,
    ).toBe(true);

    // Both voters approve -> closes to VERDICT then advances automatically to FINAL_TOUCHES
    const finalTouchesPromise = waitForSnapshot(tv, (s) => s.phase === 'FINAL_TOUCHES');
    expect((await pA2.emitWithAck('vote:cast', { wordId, choice: 'approve' })).ok).toBe(true);
    expect((await pB1.emitWithAck('vote:cast', { wordId, choice: 'approve' })).ok).toBe(true);
    const ftSnap = await finalTouchesPromise;
    expect(ftSnap.currentRound!.wordsA[0]!.displayText).toBe('abacate');
    expect(ftSnap.currentRound!.wordsA[0]!.status).toBe('CORRECTED');
  });
});
