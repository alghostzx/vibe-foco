import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@vibe-foco/shared';

export type TypedClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function createAppSocket(): TypedClientSocket {
  return io({
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 600,
    reconnectionDelayMax: 4000,
    transports: ['websocket', 'polling'],
  });
}

const TV_STORAGE_KEY = 'vibe_foco_tv_session_v1';
const PLAYER_STORAGE_KEY = 'vibe_foco_player_session_v1';

export interface StoredTvSession {
  code: string;
  tvToken: string;
}

export interface StoredPlayerSession {
  code: string;
  deviceId: string;
  deviceToken: string;
}

export function loadTvSession(): StoredTvSession | null {
  try {
    const raw = localStorage.getItem(TV_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredTvSession;
    return parsed?.code && parsed?.tvToken ? parsed : null;
  } catch {
    return null;
  }
}

export function saveTvSession(session: StoredTvSession): void {
  try {
    localStorage.setItem(TV_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearTvSession(): void {
  try {
    localStorage.removeItem(TV_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function loadPlayerSession(): StoredPlayerSession | null {
  try {
    const raw = localStorage.getItem(PLAYER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPlayerSession;
    return parsed?.code && parsed?.deviceToken ? parsed : null;
  } catch {
    return null;
  }
}

export function savePlayerSession(session: StoredPlayerSession): void {
  try {
    localStorage.setItem(PLAYER_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore
  }
}

export function clearPlayerSession(): void {
  try {
    localStorage.removeItem(PLAYER_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
