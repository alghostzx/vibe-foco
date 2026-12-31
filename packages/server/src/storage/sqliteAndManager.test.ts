import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import {
  beginPlaying,
  createInitialRoomState,
  enterGracePeriod,
  joinNewDevice,
  pickRoundLetter,
  startCountdown,
  startMatch,
  submitWord,
} from '../engine/gameEngine.js';
import { ImageCatalog } from '../services/imageCatalog.js';
import { RoomManager } from '../services/roomManager.js';
import { SqliteRoomStore } from './sqliteStore.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.useRealTimers();
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('SqliteRoomStore, RoomManager, Config & HTTP/Admin Routes', () => {
  it('persists rooms and safely recovers PLAYING, COUNTDOWN, and GRACE_PERIOD after crash', () => {
    const tmp = makeTempDir('vibe-foco-sqlite-');
    const dbPath = path.join(tmp, 'test.db');
    const store = new SqliteRoomStore(dbPath);
    const images = [
      {
        id: 'i1',
        filename: '01.jpg',
        label: 'Cena 1',
        url: '/api/images/i1',
        collectionId: 'demo',
        collectionName: 'Demo',
      },
    ];
    const validIds = new Set(['i1']);

    // Room 1: PLAYING -> should recover as PAUSED with preserved remaining time
    const rPlay = createInitialRoomState('P1A2B3', images, 1000);
    const h1 = joinNewDevice(rPlay, { iconId: 'fox', playerNames: ['A'], teamId: 'A' }, 10, 1001);
    joinNewDevice(rPlay, { iconId: 'cat', playerNames: ['B'], teamId: 'B' }, 10, 1002);
    startMatch(rPlay, h1.device.id, validIds, 1010);
    startCountdown(rPlay, h1.device.id, 1000, 1020);
    beginPlaying(rPlay, 2020);
    rPlay.currentRound!.phaseEndsAt = 50_000;
    store.saveRoom(rPlay);

    // Room 2: COUNTDOWN -> should recover as ROUND_PREP
    const rCd = createInitialRoomState('C1D2E3', images, 1000);
    const h2 = joinNewDevice(rCd, { iconId: 'fox', playerNames: ['A'], teamId: 'A' }, 10, 1001);
    joinNewDevice(rCd, { iconId: 'cat', playerNames: ['B'], teamId: 'B' }, 10, 1002);
    startMatch(rCd, h2.device.id, validIds, 1010);
    startCountdown(rCd, h2.device.id, 1000, 1020);
    store.saveRoom(rCd);

    // Room 3: GRACE_PERIOD with word -> should recover as REVIEW
    const rGr = createInitialRoomState('G1R2A3', images, 1000);
    const h3 = joinNewDevice(rGr, { iconId: 'fox', playerNames: ['A'], teamId: 'A' }, 10, 1001);
    joinNewDevice(rGr, { iconId: 'cat', playerNames: ['B'], teamId: 'B' }, 10, 1002);
    startMatch(rGr, h3.device.id, validIds, 1010);
    pickRoundLetter(rGr, h3.device.id, 'manual', 'A', 1015);
    startCountdown(rGr, h3.device.id, 1000, 1020);
    beginPlaying(rGr, 2020);
    submitWord(rGr, h3.device.id, 'abacaxi', 400, 2100);
    enterGracePeriod(rGr, 1000, 3000);
    store.saveRoom(rGr);

    store.close();

    // Reopen fresh instance simulating container restart at t = 20_000
    const reopened = new SqliteRoomStore(dbPath);
    const loaded = reopened.loadAllRooms(20_000);
    expect(loaded).toHaveLength(3);

    const p = loaded.find((r) => r.code === 'P1A2B3')!;
    expect(p.phase).toBe('PAUSED');
    expect(p.tvConnected).toBe(false);
    expect(Object.values(p.devices).every((d) => !d.connected)).toBe(true);
    expect(p.currentRound?.remainingMs).toBe(30_000);

    const c = loaded.find((r) => r.code === 'C1D2E3')!;
    expect(c.phase).toBe('ROUND_PREP');

    const g = loaded.find((r) => r.code === 'G1R2A3')!;
    expect(g.phase).toBe('REVIEW');
    // Must properly initialize reviewCursor via endGracePeriod instead of leaving it null/soft-locked
    expect(g.currentRound?.reviewCursor).not.toBeNull();

    reopened.deleteRoom('C1D2E3');
    expect(reopened.loadAllRooms(20_000)).toHaveLength(2);
    reopened.close();
  });

  it('enforces RoomManager max room cap, TTL sweep eviction, and timer lifecycle', () => {
    vi.useFakeTimers();
    const tmp = makeTempDir('vibe-foco-rm-');
    const imgDir = path.join(tmp, 'images');
    fs.mkdirSync(path.join(imgDir, 'Demo'), { recursive: true });
    fs.writeFileSync(path.join(imgDir, 'Demo', '01-cena.png'), Buffer.from([1, 2, 3]));

    const cfg = loadConfig({
      NODE_ENV: 'test',
      DATA_DIR: tmp,
      IMAGES_DIR: imgDir,
      MAX_CONCURRENT_ROOMS: '2',
      ROOM_TTL_HOURS: '1',
      COUNTDOWN_MS: '100',
      GRACE_TIME_MS: '100',
    });

    const store = new SqliteRoomStore(':memory:');
    const catalog = new ImageCatalog(imgDir);
    const mgr = new RoomManager(cfg, store, catalog);

    const closedReasons: string[] = [];
    mgr.setHooks({ onRoomClosed: (_c, reason) => closedReasons.push(reason) });

    const r1 = mgr.createRoom(1000);
    const r2 = mgr.createRoom(2000);
    expect(() => mgr.createRoom(3000)).toThrow(/limite máximo/i);

    // TTL sweep evicts r1 after >1h idle while keeping r2
    r2.updatedAt = 3_602_000;
    const evicted = mgr.sweepExpiredRooms(3_602_500);
    expect(evicted).toEqual([r1.code]);
    expect(closedReasons).toHaveLength(1);
    expect(mgr.getRoom(r1.code)).toBeUndefined();
    expect(mgr.getRoom(r2.code)).toBeDefined();

    // Trigger countdown -> PLAYING -> pause -> resume
    const h = joinNewDevice(r2, { iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }, 10);
    joinNewDevice(r2, { iconId: 'cat', playerNames: ['Bruno'], teamId: 'B' }, 10);
    startMatch(r2, h.device.id, mgr.getValidImageIdSet());
    mgr.triggerCountdown(r2, h.device.id);
    expect(r2.phase).toBe('COUNTDOWN');

    vi.advanceTimersByTime(120);
    expect(r2.phase).toBe('PLAYING');

    mgr.triggerPause(r2, h.device.id);
    expect(r2.phase).toBe('PAUSED');

    mgr.triggerResume(r2, h.device.id);
    expect(r2.phase).toBe('PLAYING');

    mgr.shutdown();
    store.close();
  });

  it('parses loadConfig CSV origins and serves ETag/Content-Length images and password-protected Admin API', async () => {
    const tmp = makeTempDir('vibe-foco-http-');
    const imgDir = path.join(tmp, 'images');
    fs.mkdirSync(path.join(imgDir, 'Coleção-Teste'), { recursive: true });
    const imgBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    fs.writeFileSync(path.join(imgDir, 'Coleção-Teste', '01-bola.png'), imgBytes);

    const cfg = loadConfig({
      NODE_ENV: 'test',
      PORT: '0',
      DATA_DIR: tmp,
      IMAGES_DIR: imgDir,
      APP_ORIGIN: 'https://foco.zx.zone, http://localhost:5173',
      ADMIN_PASSWORD: 'super-secret-password',
    });
    expect(cfg.appOrigins).toEqual(['https://foco.zx.zone', 'http://localhost:5173']);

    const app = await buildApp(cfg);
    try {
      // Image endpoint sends Content-Length + ETag and honors 304 Not Modified
      const firstImg = app.imageCatalog.list()[0]!;
      const imgRes = await app.fastify.inject({ method: 'GET', url: firstImg.url });
      expect(imgRes.statusCode).toBe(200);
      expect(imgRes.headers['content-length']).toBe(String(imgBytes.length));
      expect(imgRes.headers['etag']).toBeTruthy();

      const notMod = await app.fastify.inject({
        method: 'GET',
        url: firstImg.url,
        headers: { 'if-none-match': String(imgRes.headers['etag']) },
      });
      expect(notMod.statusCode).toBe(304);

      // Room preview validation
      const badPreview = await app.fastify.inject({ method: 'GET', url: '/api/rooms/BAD/preview' });
      expect(badPreview.statusCode).toBe(400);

      const missingPreview = await app.fastify.inject({
        method: 'GET',
        url: '/api/rooms/A7K9M2/preview',
      });
      expect(missingPreview.statusCode).toBe(404);

      // Admin password protection: 401 before login
      const unauth = await app.fastify.inject({ method: 'GET', url: '/admin/api/status' });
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
        payload: { password: 'super-secret-password' },
      });
      expect(goodLogin.statusCode).toBe(200);
      const setCookie = goodLogin.headers['set-cookie'];
      const cookieHeader = Array.isArray(setCookie) ? setCookie[0]!.split(';')[0]! : String(setCookie).split(';')[0]!;

      const authStatus = await app.fastify.inject({
        method: 'GET',
        url: '/admin/api/status',
        headers: { cookie: cookieHeader },
      });
      expect(authStatus.statusCode).toBe(200);
      const statusBody = authStatus.json();
      expect(statusBody.collections).toHaveLength(1);
      expect(statusBody.collections[0].name).toBe('Coleção Teste');

      const reloadRes = await app.fastify.inject({
        method: 'POST',
        url: '/admin/api/images/reload',
        headers: { cookie: cookieHeader },
      });
      expect(reloadRes.statusCode).toBe(200);
      expect(reloadRes.json().collections).toHaveLength(1);

      await app.fastify.inject({
        method: 'POST',
        url: '/admin/api/logout',
        headers: { cookie: cookieHeader },
      });
      const afterLogout = await app.fastify.inject({
        method: 'GET',
        url: '/admin/api/status',
        headers: { cookie: cookieHeader },
      });
      expect(afterLogout.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('persists server-wide default room settings in SQLite and applies them only to newly created rooms', () => {
    const tmp = makeTempDir('vibe-foco-defaults-');
    const imgDir = path.join(tmp, 'images');
    fs.mkdirSync(imgDir, { recursive: true });
    fs.writeFileSync(path.join(imgDir, '01-mesa.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const cfg = loadConfig({
      NODE_ENV: 'test',
      PORT: '0',
      DATA_DIR: tmp,
      IMAGES_DIR: imgDir,
    });
    const dbPath = path.join(tmp, 'vibe-foco.db');
    const store1 = new SqliteRoomStore(dbPath);
    const catalog1 = new ImageCatalog(cfg.imagesDir);
    const mgr1 = new RoomManager(cfg, store1, catalog1);

    // Room created before changing defaults keeps factory defaults
    const existingRoom = mgr1.createRoom();
    expect(existingRoom.settings.roundDurationSeconds).toBe(120);
    expect(existingRoom.settings.scoringMode).toBe('total_points');
    expect(existingRoom.settings.wordScoringMode).toBe('standard_1_0');
    expect(existingRoom.settings.showRulesReminder).toBe(true);

    // Update global defaults (including Focus Classic 5x1 and Collective Voting Mode defaults)
    const updated = mgr1.updateDefaultRoomSettings({
      houseRulesText: 'Regra da casa 1\nRegra da casa 2',
      showRulesReminder: false,
      roundDurationSeconds: 90,
      scoringMode: 'round_wins',
      wordScoringMode: 'classic_5_1',
      votingModeEnabled: true,
      whereIsThreshold: 3,
      showTeamWordsInVotingMode: true,
      allowedLetters: ['A', 'B', 'C', 'M', 'P'],
    });
    expect(updated.roundDurationSeconds).toBe(90);
    expect(updated.scoringMode).toBe('round_wins');
    expect(updated.wordScoringMode).toBe('classic_5_1');
    expect(updated.showRulesReminder).toBe(false);
    expect(updated.votingModeEnabled).toBe(true);
    expect(updated.whereIsThreshold).toBe(3);
    expect(updated.showTeamWordsInVotingMode).toBe(true);
    expect(updated.allowedLetters).toEqual(['A', 'B', 'C', 'M', 'P']);

    // Existing room is NOT modified
    expect(existingRoom.settings.roundDurationSeconds).toBe(120);
    expect(existingRoom.settings.scoringMode).toBe('total_points');
    expect(existingRoom.settings.wordScoringMode).toBe('standard_1_0');
    expect(existingRoom.settings.showRulesReminder).toBe(true);
    expect(existingRoom.settings.votingModeEnabled).toBe(false);
    expect(existingRoom.settings.allowedLetters).toHaveLength(23);

    // New room inherits updated defaults
    const newRoom = mgr1.createRoom();
    expect(newRoom.settings.houseRulesText).toBe('Regra da casa 1\nRegra da casa 2');
    expect(newRoom.defaultHouseRulesText).toBe('Regra da casa 1\nRegra da casa 2');
    expect(newRoom.settings.showRulesReminder).toBe(false);
    expect(newRoom.settings.roundDurationSeconds).toBe(90);
    expect(newRoom.settings.scoringMode).toBe('round_wins');
    expect(newRoom.settings.wordScoringMode).toBe('classic_5_1');
    expect(newRoom.settings.votingModeEnabled).toBe(true);
    expect(newRoom.settings.whereIsThreshold).toBe(3);
    expect(newRoom.settings.showTeamWordsInVotingMode).toBe(true);
    expect(newRoom.settings.allowedLetters).toEqual(['A', 'B', 'C', 'M', 'P']);

    mgr1.shutdown();
    store1.close();

    // Reopen SQLite after simulated restart -> defaults survive
    const store2 = new SqliteRoomStore(dbPath);
    const catalog2 = new ImageCatalog(cfg.imagesDir);
    const mgr2 = new RoomManager(cfg, store2, catalog2);
    expect(mgr2.getDefaultRoomSettings()).toEqual(updated);

    const postRestartRoom = mgr2.createRoom();
    expect(postRestartRoom.settings.houseRulesText).toBe('Regra da casa 1\nRegra da casa 2');
    expect(postRestartRoom.settings.roundDurationSeconds).toBe(90);
    expect(postRestartRoom.settings.scoringMode).toBe('round_wins');
    expect(postRestartRoom.settings.wordScoringMode).toBe('classic_5_1');
    expect(postRestartRoom.settings.votingModeEnabled).toBe(true);
    expect(postRestartRoom.settings.whereIsThreshold).toBe(3);
    expect(postRestartRoom.settings.showTeamWordsInVotingMode).toBe(true);
    expect(postRestartRoom.settings.allowedLetters).toEqual(['A', 'B', 'C', 'M', 'P']);

    // Reset back to factory defaults
    const reset = mgr2.resetDefaultRoomSettings();
    expect(reset.roundDurationSeconds).toBe(120);
    expect(reset.scoringMode).toBe('total_points');
    expect(reset.wordScoringMode).toBe('standard_1_0');
    expect(reset.showRulesReminder).toBe(true);
    expect(reset.votingModeEnabled).toBe(false);
    expect(reset.whereIsThreshold).toBe(2);
    expect(reset.showTeamWordsInVotingMode).toBe(false);
    expect(reset.allowedLetters).toHaveLength(23);

    mgr2.shutdown();
    store2.close();
  });

  it('recovers in-progress Voting Mode rooms (VOTING, LOCATING, VERDICT) safely on SQLite reboot without instant expiry', () => {
    const tmp = makeTempDir('vibe-foco-voting-reboot-');
    const dbPath = path.join(tmp, 'vibe-foco.db');
    const store1 = new SqliteRoomStore(dbPath);

    const makeRoom = (code: string, subPhase: 'VOTING' | 'LOCATING' | 'VERDICT') => {
      const r = createInitialRoomState(code, [
        {
          id: 'img-1',
          filename: '01.png',
          label: 'Cena',
          url: '/api/images/img-1',
          collectionId: 'col',
          collectionName: 'Col',
        },
      ], 1000);
      r.phase = 'REVIEW';
      r.currentRound = {
        roundNumber: 1,
        letter: 'A',
        imageId: 'img-1',
        durationMs: 60000,
        remainingMs: 0,
        phaseEndsAt: null,
        wordsA: [],
        wordsB: [],
        graceSubmittedDeviceIds: [],
        reviewCursor: null,
        scoring: null,
        letterRollNonce: 1,
        imageRollNonce: 1,
        voting: {
          queueWordIds: ['w1'],
          currentIndex: 0,
          subPhase,
          eligibleVoterIds: ['d2', 'd3'],
          votes: {},
          whereIsUsed: subPhase === 'LOCATING',
          hostEditing: false,
          elapsedVotingMs: 2000,
          votingResumedAt: 1000,
          subPhaseEndsAt: 2000,
          pinsByDevice: {},
          authorPinScheduled: subPhase === 'LOCATING',
          revealedPins: [],
          authorTimedOut: false,
          lastVerdict: subPhase === 'VERDICT' ? { status: 'APPROVED', approveCount: 2, rejectCount: 0 } : null,
        },
      };
      return r;
    };

    store1.saveRoom(makeRoom('VOT001', 'VOTING'));
    store1.saveRoom(makeRoom('VOT002', 'LOCATING'));
    store1.saveRoom(makeRoom('VOT003', 'VERDICT'));

    // Room 4: VOTING with hostEditing=true -> reboot must clear hostEditing so room never stays frozen
    const editingRoom = makeRoom('VOT004', 'VOTING');
    editingRoom.currentRound!.voting!.hostEditing = true;
    editingRoom.currentRound!.voting!.votingResumedAt = null;
    store1.saveRoom(editingRoom);

    // Room 5: Voting Mode crashing during GRACE_PERIOD -> reboot must invoke endGracePeriod & create voting state!
    const graceVoting = createInitialRoomState(
      'VOT005',
      [
        {
          id: 'img-1',
          filename: '01.png',
          label: 'Cena',
          url: '/api/images/img-1',
          collectionId: 'col',
          collectionName: 'Col',
        },
      ],
      1000,
    );
    const gvH = joinNewDevice(graceVoting, { iconId: 'fox', playerNames: ['A'], teamId: 'A' }, 10, 1001);
    joinNewDevice(graceVoting, { iconId: 'cat', playerNames: ['B'], teamId: 'A' }, 10, 1002);
    joinNewDevice(graceVoting, { iconId: 'dog', playerNames: ['C'], teamId: 'B' }, 10, 1003);
    graceVoting.settings.votingModeEnabled = true;
    startMatch(graceVoting, gvH.device.id, new Set(['img-1']), 1010);
    pickRoundLetter(graceVoting, gvH.device.id, 'manual', 'A', 1015);
    startCountdown(graceVoting, gvH.device.id, 1000, 1020);
    beginPlaying(graceVoting, 2020);
    submitWord(graceVoting, gvH.device.id, 'abacaxi', 400, 2100);
    enterGracePeriod(graceVoting, 1000, 3000);
    store1.saveRoom(graceVoting);
    store1.close();

    const rebootNow = 500_000;
    const store2 = new SqliteRoomStore(dbPath);
    const loaded = store2.loadAllRooms(rebootNow);
    const byCode = new Map(loaded.map((r) => [r.code, r]));

    expect(byCode.get('VOT001')!.currentRound!.voting!.votingResumedAt).toBe(rebootNow);
    expect(byCode.get('VOT002')!.currentRound!.voting!.subPhaseEndsAt).toBe(rebootNow + 15_000);
    expect(byCode.get('VOT002')!.currentRound!.voting!.authorPinScheduled).toBe(false);
    expect(byCode.get('VOT003')!.currentRound!.voting!.subPhaseEndsAt).toBe(rebootNow + 1_600);
    expect(byCode.get('VOT004')!.currentRound!.voting!.hostEditing).toBe(false);
    expect(byCode.get('VOT004')!.currentRound!.voting!.votingResumedAt).toBe(rebootNow);
    expect(byCode.get('VOT005')!.phase).toBe('REVIEW');
    expect(byCode.get('VOT005')!.currentRound!.voting).not.toBeNull();
    expect(byCode.get('VOT005')!.currentRound!.voting!.queueWordIds).toHaveLength(1);
    store2.close();
  });
});
