import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { ServerRoomState } from '@vibe-foco/shared';

interface RoomRow {
  code: string;
  state_json: string;
  created_at: number;
  updated_at: number;
}

export class SqliteRoomStore {
  private readonly db: Database.Database;
  private readonly upsertStmt: Database.Statement;
  private readonly deleteStmt: Database.Statement;
  private readonly selectAllStmt: Database.Statement;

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
          if (room.phase === 'PLAYING') {
            const remaining = room.currentRound.phaseEndsAt
              ? Math.max(1000, room.currentRound.phaseEndsAt - now)
              : room.currentRound.remainingMs;
            room.currentRound.remainingMs = remaining;
            room.currentRound.phaseEndsAt = null;
            room.phase = 'PAUSED';
          } else if (room.phase === 'COUNTDOWN') {
            room.currentRound.phaseEndsAt = null;
            room.phase = 'ROUND_PREP';
          } else if (room.phase === 'GRACE_PERIOD') {
            room.currentRound.phaseEndsAt = null;
            room.phase =
              room.currentRound.wordsA.length + room.currentRound.wordsB.length > 0
                ? 'REVIEW'
                : 'INTER_ROUND';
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

  close(): void {
    this.db.close();
  }
}
