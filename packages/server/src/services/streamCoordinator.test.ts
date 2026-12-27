import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { createInitialRoomState, joinNewDevice, updateRoomSettings } from '../engine/gameEngine.js';
import { StreamCoordinator } from './streamCoordinator.js';
import { SqliteRoomStore } from '../storage/sqliteStore.js';

describe('StreamCoordinator & GPU Stream Settings', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-foco-stream-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('locks tvImageQuality 1-to-1 with tvStreamResolution in gameEngine', () => {
    const room = createInitialRoomState('STR123', [
      {
        id: 'img-1',
        filename: '01.jpg',
        label: 'Cena',
        url: '/api/images/img-1',
        collectionId: 'c1',
        collectionName: 'Demo',
      },
    ]);
    const host = joinNewDevice(room, { iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }, 10).device;

    updateRoomSettings(
      room,
      host.id,
      { tvRenderMode: 'stream', tvStreamResolution: '720p' },
      new Set(['img-1']),
    );
    expect(room.settings.tvRenderMode).toBe('stream');
    expect(room.settings.tvStreamResolution).toBe('720p');
    expect(room.settings.tvImageQuality).toBe('eco');

    updateRoomSettings(
      room,
      host.id,
      { tvStreamResolution: '1080p' },
      new Set(['img-1']),
    );
    expect(room.settings.tvImageQuality).toBe('hd');

    updateRoomSettings(
      room,
      host.id,
      { tvStreamResolution: '4k' },
      new Set(['img-1']),
    );
    expect(room.settings.tvImageQuality).toBe('uhd');
  });

  it('enforces vacancy, persists Admin config in SQLite, and proxies lifecycle to sidecar', async () => {
    const dbPath = path.join(tmpDir, 'test.db');
    const store = new SqliteRoomStore(dbPath);
    const activeSessions = new Map<string, Record<string, unknown>>();

    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/health')) {
        return new Response(
          JSON.stringify({
            ok: true,
            encoder: 'h264_nvenc',
            hardMaxSessions: 2,
            activeCount: activeSessions.size,
            sessions: Array.from(activeSessions.values()),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/start') && init?.method === 'POST') {
        const code = /\/sessions\/([A-Z0-9]+)\/start/.exec(url)![1]!;
        const body = JSON.parse(String(init.body ?? '{}')) as { resolution: string };
        const session = {
          code,
          resolution: body.resolution,
          status: 'starting',
          stageLabel: 'Aquecendo GPU...',
          encoder: 'h264_nvenc',
          viewers: 0,
          startedAt: Date.now(),
          kbps: 0,
          fps: 0,
        };
        activeSessions.set(code, session);
        return new Response(JSON.stringify({ ok: true, session }), {
          status: 202,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (init?.method === 'DELETE') {
        const code = /\/sessions\/([A-Z0-9]+)$/.exec(url)![1]!;
        activeSessions.delete(code);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    const config = loadConfig({
      NODE_ENV: 'test',
      PORT: '0',
      DATA_DIR: tmpDir,
      STREAMER_URL: 'http://streamer.local:3001',
      STREAMER_SECRET: 'super-secret-token-1234',
      STREAM_MAX_CONCURRENT: '1',
    });

    const coord = new StreamCoordinator(config, store, mockFetch as unknown as typeof fetch);
    await coord.refreshHealth(true);

    expect(coord.getAvailability()).toMatchObject({
      configured: true,
      enabled: true,
      online: true,
      maxConcurrent: 1,
      activeCount: 0,
      availableSeats: 1,
      encoder: 'h264_nvenc',
    });

    // Seat 1 taken by ROOM01
    expect(coord.canStartForRoom('ROOM01')).toEqual({ ok: true });
    await coord.startRoomStream('ROOM01', '4k');
    expect(coord.getAvailability().availableSeats).toBe(0);

    // ROOM02 blocked by NO_VACANCY while ROOM01 can still change resolution
    expect(coord.canStartForRoom('ROOM01')).toEqual({ ok: true });
    expect(coord.canStartForRoom('ROOM02')).toMatchObject({ ok: false, code: 'NO_VACANCY' });

    // Admin expands to 2 seats and persists across reload
    coord.updateAdminConfig({ maxConcurrent: 2, enabled: false });
    const coord2 = new StreamCoordinator(config, store, mockFetch as unknown as typeof fetch);
    expect(coord2.getAdminStatus().enabled).toBe(false);
    expect(coord2.getAdminStatus().maxConcurrent).toBe(2);

    // Stop frees seat
    await coord.stopRoomStream('ROOM01');
    expect(coord.getAvailability().activeCount).toBe(0);

    store.close();
  });

  it('exposes /admin/api/stream/status and /admin/api/stream/config', async () => {
    const imagesDir = path.join(tmpDir, 'images');
    fs.mkdirSync(imagesDir, { recursive: true });
    const config = loadConfig({
      NODE_ENV: 'test',
      PORT: '0',
      DATA_DIR: tmpDir,
      IMAGES_DIR: imagesDir,
      ENABLE_IMAGE_WARMUP: 'false',
      ADMIN_PASSWORD: '',
      STREAMER_URL: '',
    });

    const app = await buildApp(config);
    try {
      const st = await app.fastify.inject({ method: 'GET', url: '/admin/api/stream/status' });
      expect(st.statusCode).toBe(200);
      expect(st.json().configured).toBe(false);

      const patch = await app.fastify.inject({
        method: 'PATCH',
        url: '/admin/api/stream/config',
        payload: { enabled: true, maxConcurrent: 2 },
      });
      expect(patch.statusCode).toBe(200);
      expect(patch.json().stream.maxConcurrent).toBe(2);
    } finally {
      await app.close();
    }
  });
});
