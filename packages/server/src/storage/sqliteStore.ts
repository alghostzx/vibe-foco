import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  FACTORY_DEFAULT_ROOM_SETTINGS,
  sanitizeDefaultRoomSettings,
  type DefaultRoomSettings,
  type ServerRoomState,
} from '@vibe-foco/shared';
import { endGracePeriod } from '../engine/gameEngine.js';

const DEFAULT_ROOM_SETTINGS_KEY = 'default_room_settings';

interface RoomRow {
  code: string;
  state_json: string;
  created_at: number;
  updated_at: number;
}

interface SettingRow {
  value_json: string;
}

export class SqliteRoomStore {
  private readonly db: Database.Database;
  private readonly upsertStmt: Database.Statement;
  private readonly deleteStmt: Database.Statement;
  private readonly selectAllStmt: Database.Statement;
  private readonly upsertSettingStmt: Database.Statement;
  private readonly selectSettingStmt: Database.Statement;
  private readonly deleteSettingStmt: Database.Statement;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS rooms (
        code TEXT PRIMARY KEY,
        state_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_rooms_updated_at ON rooms(updated_at);
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);

    this.upsertStmt = this.db.prepare(`
      INSERT INTO rooms (code, state_json, created_at, updated_at)
      VALUES (@code, @state_json, @created_at, @updated_at)
      ON CONFLICT(code) DO UPDATE SET
        state_json = excluded.state_json,
        updated_at = excluded.updated_at
    `);
    this.deleteStmt = this.db.prepare('DELETE FROM rooms WHERE code = ?');
    this.selectAllStmt = this.db.prepare(
      'SELECT code, state_json, created_at, updated_at FROM rooms ORDER BY created_at ASC',
    );
    this.upsertSettingStmt = this.db.prepare(`
      INSERT INTO app_settings (key, value_json, updated_at)
      VALUES (@key, @value_json, @updated_at)
      ON CONFLICT(key) DO UPDATE SET
        value_json = excluded.value_json,
        updated_at = excluded.updated_at
    `);
    this.selectSettingStmt = this.db.prepare(
      'SELECT value_json FROM app_settings WHERE key = ?',
    );
    this.deleteSettingStmt = this.db.prepare('DELETE FROM app_settings WHERE key = ?');
  }

  saveRoom(room: ServerRoomState): void {
    this.upsertStmt.run({
      code: room.code,
      state_json: JSON.stringify(room),
      created_at: room.createdAt,
      updated_at: room.updatedAt,
    });
  }

  deleteRoom(code: string): void {
    this.deleteStmt.run(code);
  }

  /**
   * Loads all persisted active rooms on server boot.
   * Marks all live sockets disconnected and safely pauses in-progress timers
   * so players never lose time across a Docker container restart.
   */
  loadAllRooms(now = Date.now()): ServerRoomState[] {
    const rows = this.selectAllStmt.all() as RoomRow[];
    const rooms: ServerRoomState[] = [];

    for (const row of rows) {
      try {
        const room = JSON.parse(row.state_json) as ServerRoomState;
        room.tvConnected = false;
        for (const dev of Object.values(room.devices)) {
          dev.connected = false;
        }
        if (room.currentRound) {
          // Re-alias wordsA/wordsB to wordsByTeam.A/B after JSON deserialization so mutations stay in sync
          if (room.currentRound.wordsByTeam) {
            if (room.currentRound.wordsByTeam.A) {
              room.currentRound.wordsA = room.currentRound.wordsByTeam.A;
            }
            if (room.currentRound.wordsByTeam.B) {
              room.currentRound.wordsB = room.currentRound.wordsByTeam.B;
            }
          }
          if (room.phase === 'PLAYING') {
            const remaining = room.currentRound.phaseEndsAt
              ? Math.max(1000, room.currentRound.phaseEndsAt - now)
              : room.currentRound.remainingMs;
            room.currentRound.remainingMs = remaining;
            room.currentRound.phaseEndsAt = null;
            room.phase = 'PAUSED';
          } else if (room.phase === 'COUNTDOWN') {
            const playedLetters = new Set(room.history.map((h) => h.letter));
            const playedImageIds = new Set(room.history.map((h) => h.imageId));
            if (!playedLetters.has(room.currentRound.letter)) {
              room.usedLetters = room.usedLetters.filter((l) => l !== room.currentRound!.letter);
            }
            if (!playedImageIds.has(room.currentRound.imageId)) {
              room.usedImageIds = room.usedImageIds.filter((id) => id !== room.currentRound!.imageId);
            }
            room.currentRound.phaseEndsAt = null;
            room.phase = 'ROUND_PREP';
          } else if (room.phase === 'GRACE_PERIOD') {
            endGracePeriod(room, now);
          } else if (room.phase === 'REVIEW' && room.currentRound.voting) {
            const v = room.currentRound.voting;
            if (v.subPhase === 'VOTING') {
              // All sockets are disconnected on server boot, so clear hostEditing to avoid freezing the room
              v.hostEditing = false;
              v.votingResumedAt = now;
            } else if (v.subPhase === 'LOCATING') {
              v.hostEditing = false;
              v.subPhaseEndsAt = now + 15_000;
              v.authorPinScheduled = false;
            } else if (v.subPhase === 'VERDICT') {
              v.subPhaseEndsAt = now + 1_600;
            }
          }
        }
        rooms.push(room);
      } catch {
        // Corrupt row: remove cleanly so boot never crashes
        this.deleteRoom(row.code);
      }
    }

    return rooms;
  }

  loadDefaultRoomSettings(): DefaultRoomSettings {
    const row = this.selectSettingStmt.get(DEFAULT_ROOM_SETTINGS_KEY) as SettingRow | undefined;
    if (!row) {
      return { ...FACTORY_DEFAULT_ROOM_SETTINGS };
    }
    try {
      return sanitizeDefaultRoomSettings(JSON.parse(row.value_json));
    } catch {
      return { ...FACTORY_DEFAULT_ROOM_SETTINGS };
    }
  }

  saveDefaultRoomSettings(
    settings: Partial<DefaultRoomSettings>,
    now = Date.now(),
  ): DefaultRoomSettings {
    const sanitized = sanitizeDefaultRoomSettings(settings);
    this.upsertSettingStmt.run({
      key: DEFAULT_ROOM_SETTINGS_KEY,
      value_json: JSON.stringify(sanitized),
      updated_at: now,
    });
    return sanitized;
  }

  resetDefaultRoomSettings(): DefaultRoomSettings {
    this.deleteSettingStmt.run(DEFAULT_ROOM_SETTINGS_KEY);
    return { ...FACTORY_DEFAULT_ROOM_SETTINGS };
  }

  close(): void {
    this.db.close();
  }
}
