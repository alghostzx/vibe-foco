import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { AudioCatalog } from './audioCatalog.js';

describe('AudioCatalog & /api/audio routes', () => {
  let tmpDir: string;
  let audioDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-foco-audio-'));
    audioDir = path.join(tmpDir, 'audio');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('auto-creates lobby/round folders, lists valid audio files, and blocks path traversal', () => {
    const catalog = new AudioCatalog(audioDir);
    expect(fs.existsSync(path.join(audioDir, 'lobby'))).toBe(true);
    expect(fs.existsSync(path.join(audioDir, 'round'))).toBe(true);
    expect(catalog.listAll()).toEqual({ lobby: [], round: [] });

    fs.writeFileSync(path.join(audioDir, 'lobby', '01-Lobby-Time.mp3'), Buffer.from('FAKE_MP3_DATA_12345'));
    fs.writeFileSync(path.join(audioDir, 'lobby', '.hidden.mp3'), Buffer.from('HIDDEN'));
    fs.writeFileSync(path.join(audioDir, 'lobby', 'notes.txt'), Buffer.from('NOT_AUDIO'));
    fs.writeFileSync(path.join(audioDir, 'round', '01-Spy-Glass.ogg'), Buffer.from('FAKE_OGG_DATA_98765'));

    const all = catalog.listAll();
    expect(all.lobby).toHaveLength(1);
    expect(all.lobby[0]?.title).toBe('Lobby Time');
    expect(all.lobby[0]?.url).toBe('/api/audio/lobby/01-Lobby-Time.mp3');

    expect(all.round).toHaveLength(1);
    expect(all.round[0]?.title).toBe('Spy Glass');
    expect(all.round[0]?.url).toBe('/api/audio/round/01-Spy-Glass.ogg');

    // Path traversal & invalid extension protection
    expect(catalog.resolveTrack('lobby', '../round/01-Spy-Glass.ogg')).toBeNull();
    expect(catalog.resolveTrack('lobby', 'notes.txt')).toBeNull();
    expect(catalog.resolveTrack('lobby', '01-Lobby-Time.mp3')?.mimeType).toBe('audio/mpeg');
  });

  it('serves /api/audio/tracks and supports full + HTTP Range 206 streaming', async () => {
    const imagesDir = path.join(tmpDir, 'images');
    fs.mkdirSync(imagesDir, { recursive: true });
    fs.mkdirSync(path.join(audioDir, 'lobby'), { recursive: true });
    const payload = Buffer.from('0123456789ABCDEFGHIJ');
    fs.writeFileSync(path.join(audioDir, 'lobby', '01-Airport-Lounge.mp3'), payload);

    const config = loadConfig({
      NODE_ENV: 'test',
      PORT: '0',
      DATA_DIR: tmpDir,
      IMAGES_DIR: imagesDir,
      AUDIO_DIR: audioDir,
      ENABLE_IMAGE_WARMUP: 'false',
    });

    const app = await buildApp(config);
    try {
      const listRes = await app.fastify.inject({ method: 'GET', url: '/api/audio/tracks' });
      expect(listRes.statusCode).toBe(200);
      const body = listRes.json() as { lobby: Array<{ url: string }>; round: unknown[] };
      expect(body.lobby).toHaveLength(1);
      expect(body.round).toHaveLength(0);

      // Full download
      const fullRes = await app.fastify.inject({
        method: 'GET',
        url: body.lobby[0]!.url,
      });
      expect(fullRes.statusCode).toBe(200);
      expect(fullRes.headers['content-type']).toBe('audio/mpeg');
      expect(fullRes.headers['accept-ranges']).toBe('bytes');
      expect(fullRes.rawPayload.equals(payload)).toBe(true);

      // Byte Range request (206 Partial Content)
      const rangeRes = await app.fastify.inject({
        method: 'GET',
        url: body.lobby[0]!.url,
        headers: { range: 'bytes=4-9' },
      });
      expect(rangeRes.statusCode).toBe(206);
      expect(rangeRes.headers['content-range']).toBe('bytes 4-9/20');
      expect(rangeRes.body).toBe('456789');

      // Invalid scene rejected
      const badScene = await app.fastify.inject({
        method: 'GET',
        url: '/api/audio/invalid/01-Airport-Lounge.mp3',
      });
      expect(badScene.statusCode).toBe(404);

      // /api/audio/credits returns null creditsText when absent, and file text when CREDITS.txt exists
      const noCreditsRes = await app.fastify.inject({ method: 'GET', url: '/api/audio/credits' });
      expect(noCreditsRes.statusCode).toBe(200);
      expect((noCreditsRes.json() as { creditsText: string | null }).creditsText).toBeNull();

      fs.writeFileSync(
        path.join(audioDir, 'CREDITS.txt'),
        'Music by Kevin MacLeod (CC BY 4.0) - normalized to -16 LUFS',
      );
      const creditsRes = await app.fastify.inject({ method: 'GET', url: '/api/audio/credits' });
      expect(creditsRes.statusCode).toBe(200);
      const creditsBody = creditsRes.json() as {
        creditsText: string;
        tracks: { lobby: unknown[]; round: unknown[] };
      };
      expect(creditsBody.creditsText).toContain('Kevin MacLeod');
      expect(creditsBody.creditsText).toContain('-16 LUFS');
      expect(creditsBody.tracks.lobby).toHaveLength(1);
    } finally {
      await app.close();
    }
  });
});
