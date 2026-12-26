import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isValidRoomCode } from '@vibe-foco/shared';
import { createInitialRoomState, joinNewDevice, startCountdown, startMatch, beginPlaying } from '../engine/gameEngine.js';
import { ImageCatalog } from '../services/imageCatalog.js';
import { SqliteRoomStore } from '../storage/sqliteStore.js';
import { generateRoomCode, timingSafeEqualStr } from './crypto.js';
import { SlidingWindowRateLimiter } from './rateLimiter.js';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-foco-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('crypto & rate limiter utilities', () => {
  it('generates valid unique 6-char room codes without ambiguous characters', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const code = generateRoomCode(seen);
      expect(isValidRoomCode(code)).toBe(true);
      expect(seen.has(code)).toBe(false);
      seen.add(code);
    }
  });

  it('compares secrets in timing-safe manner', () => {
    expect(timingSafeEqualStr('super-secret', 'super-secret')).toBe(true);
    expect(timingSafeEqualStr('super-secret', 'super-secreT')).toBe(false);
    expect(timingSafeEqualStr('short', 'much-longer-string')).toBe(false);
  });

  it('enforces sliding window rate limits and resets after window passes', () => {
    const limiter = new SlidingWindowRateLimiter(3, 1000);
    expect(limiter.consume('ip1', 100).allowed).toBe(true);
    expect(limiter.consume('ip1', 200).allowed).toBe(true);
    expect(limiter.consume('ip1', 300).allowed).toBe(true);

    const blocked = limiter.consume('ip1', 400);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);

    // Different key unaffected
    expect(limiter.consume('ip2', 400).allowed).toBe(true);

    // Window slides past first hit
    expect(limiter.consume('ip1', 1101).allowed).toBe(true);
    limiter.prune(5000);
    expect(limiter.consume('ip1', 5000).allowed).toBe(true);
  });
});

describe('ImageCatalog', () => {
  it('loads only allowed image extensions, ignores others, blocks traversal, and reloads live', () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, '01-cozinha.jpg'), Buffer.from([0xff, 0xd8, 0xff]));
    fs.writeFileSync(path.join(dir, '02-praia.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'not an image');

    const catalog = new ImageCatalog(dir);
    expect(catalog.list()).toHaveLength(2);
    expect(catalog.list()[0]!.label).toBe('Cozinha');
    expect(catalog.getById('../etc/passwd')).toBeUndefined();

    // Add a new webp image and reload without restart
    fs.writeFileSync(path.join(dir, '03-parque.webp'), Buffer.from('RIFF'));
    catalog.reload();
    expect(catalog.list()).toHaveLength(3);
  });
});

describe('SqliteRoomStore persistence & crash recovery', () => {
  it('persists rooms and safely pauses active PLAYING rooms upon reload', () => {
    const dir = makeTempDir();
    const dbPath = path.join(dir, 'rooms.db');

    const imgs = [
      {
        id: 'i1',
        filename: '01.png',
        label: 'Um',
        url: '/api/images/i1',
        collectionId: 'colecao-demo',
        collectionName: 'Coleção de Demonstração',
      },
    ];
    const store1 = new SqliteRoomStore(dbPath);
    const room = createInitialRoomState('Z9K4P2', imgs, 1000);
    const h = joinNewDevice(room, { iconId: 'fox', playerNames: ['Ana'], teamId: 'A' }, 30, 1000);
    joinNewDevice(room, { iconId: 'cat', playerNames: ['Bia'], teamId: 'B' }, 30, 1000);
    startMatch(room, h.device.id, new Set(['i1']), 1000);
    startCountdown(room, h.device.id, 3000, 1000);
    beginPlaying(room, 4000);
    room.tvConnected = true;

    store1.saveRoom(room);
    store1.close();

    // Boot fresh store simulating Docker container restart
    const store2 = new SqliteRoomStore(dbPath);
    const loaded = store2.loadAllRooms(10_000);
    expect(loaded).toHaveLength(1);
    const recovered = loaded[0]!;
    expect(recovered.code).toBe('Z9K4P2');
    expect(recovered.phase).toBe('PAUSED');
    expect(recovered.tvConnected).toBe(false);
    expect(Object.values(recovered.devices).every((d) => !d.connected)).toBe(true);
    expect(recovered.currentRound?.remainingMs).toBeGreaterThan(0);

    store2.deleteRoom('Z9K4P2');
    expect(store2.loadAllRooms()).toHaveLength(0);
    store2.close();
  });
});
