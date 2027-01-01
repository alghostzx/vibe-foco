import type { AdminRoomSummary, DefaultRoomSettings, ServerRoomState } from '@vibe-foco/shared';
import type { ServerConfig } from '../config.js';
import {
  beginPlaying,
  createInitialRoomState,
  endGracePeriod,
  EngineError,
  enterGracePeriod,
  pauseRound,
  resumeRound,
  startCountdown,
} from '../engine/gameEngine.js';
import {
  advanceVotingWord,
  finishVotingLocating,
  getEffectiveVotingEarlyMajorityDelayMs,
  getEffectiveVotingElapsedMs,
  getEffectiveVotingHardTimeoutMs,
  getNextPinRevealDelayMs,
  resolveCurrentVotingWord,
  shouldAutoCloseVoting,
  syncRevealedVotingPins,
  type VotingTimingConfig,
} from '../engine/votingEngine.js';
import type { SqliteRoomStore } from '../storage/sqliteStore.js';
import { generateRoomCode } from '../utils/crypto.js';
import type { ImageCatalog } from './imageCatalog.js';

export interface RoomManagerHooks {
  onRoomUpdated?: (code: string) => void;
  onRoomClosed?: (code: string, reason: string) => void;
  onSfxCue?: (
    code: string,
    cue:
      | 'round_end'
      | 'countdown_tick'
      | 'countdown_go'
      | 'word_approved'
      | 'word_blocked'
      | 'word_corrected'
      | 'word_duplicate_removed'
      | 'roulette_spin',
  ) => void;
}

export class RoomManager {
  private readonly rooms = new Map<string, ServerRoomState>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private ttlSweepInterval: ReturnType<typeof setInterval> | null = null;
  private hooks: RoomManagerHooks = {};
  private defaultRoomSettings: DefaultRoomSettings;

  constructor(
    private readonly config: ServerConfig,
    private readonly store: SqliteRoomStore,
    private readonly imageCatalog: ImageCatalog,
  ) {
    this.defaultRoomSettings = this.store.loadDefaultRoomSettings();
    this.restoreFromStore();
  }

  getDefaultRoomSettings(): DefaultRoomSettings {
    return { ...this.defaultRoomSettings };
  }

  updateDefaultRoomSettings(patch: Partial<DefaultRoomSettings>): DefaultRoomSettings {
    this.defaultRoomSettings = this.store.saveDefaultRoomSettings({
      ...this.defaultRoomSettings,
      ...patch,
    });
    return { ...this.defaultRoomSettings };
  }

  resetDefaultRoomSettings(): DefaultRoomSettings {
    this.defaultRoomSettings = this.store.resetDefaultRoomSettings();
    return { ...this.defaultRoomSettings };
  }

  setHooks(hooks: RoomManagerHooks): void {
    this.hooks = hooks;
  }

  startTtlSweep(intervalMs = 60_000): void {
    this.stopTtlSweep();
    this.ttlSweepInterval = setInterval(() => {
      this.sweepExpiredRooms();
    }, intervalMs);
    this.ttlSweepInterval.unref();
  }

  stopTtlSweep(): void {
    if (this.ttlSweepInterval) {
      clearInterval(this.ttlSweepInterval);
      this.ttlSweepInterval = null;
    }
  }

  private restoreFromStore(): void {
    const now = Date.now();
    const persisted = this.store.loadAllRooms(now);
    for (const room of persisted) {
      if (now - room.updatedAt > this.config.roomTtlMs) {
        this.store.deleteRoom(room.code);
        continue;
      }
      this.rooms.set(room.code, room);
      this.store.saveRoom(room);
      if (room.phase === 'REVIEW' && room.currentRound?.voting) {
        this.scheduleVotingTick(room);
      }
    }
  }

  getVotingTiming(): VotingTimingConfig {
    return {
      earlyMajorityDelayMs: this.config.votingEarlyMajorityDelayMs,
      hardTimeoutMs: this.config.votingHardTimeoutMs,
      locateTimeoutMs: this.config.votingLocateTimeoutMs,
      verdictHoldMs: this.config.votingVerdictHoldMs,
    };
  }

  createRoom(now = Date.now()): ServerRoomState {
    // Opportunistically expire idle rooms before checking global cap
    this.sweepExpiredRooms(now);
    if (this.rooms.size >= this.config.maxConcurrentRooms) {
      throw new EngineError(
        'MAX_ROOMS_REACHED',
        'O servidor atingiu o limite máximo de salas simultâneas. Tente novamente mais tarde.',
      );
    }
    const existing = new Set(this.rooms.keys());
    const code = generateRoomCode(existing);
    const room = createInitialRoomState(
      code,
      this.imageCatalog.list(),
      now,
      Math.random,
      this.defaultRoomSettings,
    );
    this.rooms.set(code, room);
    this.store.saveRoom(room);
    return room;
  }

  getRoom(code: string): ServerRoomState | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  persist(room: ServerRoomState): void {
    this.store.saveRoom(room);
  }

  notifyUpdate(code: string): void {
    const room = this.rooms.get(code);
    if (room) {
      this.store.saveRoom(room);
      this.hooks.onRoomUpdated?.(code);
    }
  }

  emitSfx(
    code: string,
    cue: Parameters<NonNullable<RoomManagerHooks['onSfxCue']>>[1],
  ): void {
    this.hooks.onSfxCue?.(code, cue);
  }

  clearTimer(code: string): void {
    const t = this.timers.get(code);
    if (t) {
      clearTimeout(t);
      this.timers.delete(code);
    }
  }

  triggerCountdown(room: ServerRoomState, actorDeviceId: string): void {
    startCountdown(room, actorDeviceId, this.config.countdownMs);
    this.notifyUpdate(room.code);
    this.emitSfx(room.code, 'countdown_tick');

    this.clearTimer(room.code);
    const timer = setTimeout(() => {
      const current = this.rooms.get(room.code);
      if (!current || current.phase !== 'COUNTDOWN') return;
      beginPlaying(current);
      this.notifyUpdate(current.code);
      this.emitSfx(current.code, 'countdown_go');
      this.scheduleRoundEnd(current);
    }, this.config.countdownMs);
    timer.unref();
    this.timers.set(room.code, timer);
  }

  scheduleRoundEnd(room: ServerRoomState): void {
    this.clearTimer(room.code);
    if (room.phase !== 'PLAYING' || !room.currentRound) return;
    const delay = room.currentRound.phaseEndsAt
      ? Math.max(10, room.currentRound.phaseEndsAt - Date.now())
      : room.currentRound.remainingMs;

    const timer = setTimeout(() => {
      const current = this.rooms.get(room.code);
      if (!current || current.phase !== 'PLAYING') return;
      enterGracePeriod(current, this.config.graceTimeMs);
      this.notifyUpdate(current.code);
      this.emitSfx(current.code, 'round_end');
      this.scheduleGraceEnd(current);
    }, delay);
    timer.unref();
    this.timers.set(room.code, timer);
  }

  private scheduleGraceEnd(room: ServerRoomState): void {
    this.clearTimer(room.code);
    const timer = setTimeout(() => {
      const current = this.rooms.get(room.code);
      if (!current || current.phase !== 'GRACE_PERIOD') return;
      endGracePeriod(current);
      this.notifyUpdate(current.code);
      this.scheduleVotingTick(current);
    }, this.config.graceTimeMs);
    timer.unref();
    this.timers.set(room.code, timer);
  }

  scheduleVotingAntiSyncReveal(room: ServerRoomState): void {
    this.clearTimer(room.code);
    const minMs = this.config.votingLocateRevealMinMs;
    const maxMs = this.config.votingLocateRevealMaxMs;
    const delay =
      maxMs > minMs ? minMs + Math.floor(Math.random() * (maxMs - minMs + 1)) : minMs;
    const timer = setTimeout(() => {
      const current = this.rooms.get(room.code);
      if (!current || current.phase !== 'REVIEW' || !current.currentRound?.voting) return;
      if (current.currentRound.voting.subPhase !== 'LOCATING') return;
      finishVotingLocating(current);
      this.notifyUpdate(current.code);
      this.scheduleVotingTick(current);
    }, delay);
    timer.unref();
    this.timers.set(room.code, timer);
  }

  scheduleVotingTick(room: ServerRoomState): void {
    this.clearTimer(room.code);
    if (room.phase !== 'REVIEW' || !room.currentRound?.voting) return;
    const voting = room.currentRound.voting;
    const timing = this.getVotingTiming();
    const now = Date.now();

    if (voting.subPhase === 'VERDICT') {
      const delay = voting.subPhaseEndsAt
        ? Math.max(20, voting.subPhaseEndsAt - now)
        : timing.verdictHoldMs;
      const timer = setTimeout(() => {
        const current = this.rooms.get(room.code);
        if (!current || current.phase !== 'REVIEW' || !current.currentRound?.voting) return;
        if (current.currentRound.voting.subPhase !== 'VERDICT') return;
        advanceVotingWord(current);
        this.notifyUpdate(current.code);
        this.scheduleVotingTick(current);
      }, delay);
      timer.unref();
      this.timers.set(room.code, timer);
      return;
    }

    if (voting.subPhase === 'LOCATING') {
      if (voting.authorPinScheduled) {
        this.scheduleVotingAntiSyncReveal(room);
        return;
      }
      const delay = voting.subPhaseEndsAt
        ? Math.max(20, voting.subPhaseEndsAt - now)
        : timing.locateTimeoutMs;
      const timer = setTimeout(() => {
        const current = this.rooms.get(room.code);
        if (!current || current.phase !== 'REVIEW' || !current.currentRound?.voting) return;
        if (current.currentRound.voting.subPhase !== 'LOCATING') return;
        finishVotingLocating(current);
        this.notifyUpdate(current.code);
        this.scheduleVotingTick(current);
      }, delay);
      timer.unref();
      this.timers.set(room.code, timer);
      return;
    }

    // subPhase === 'VOTING'
    if (syncRevealedVotingPins(room, now, timing)) {
      this.notifyUpdate(room.code);
    }

    if (voting.hostEditing) {
      return;
    }

    if (shouldAutoCloseVoting(room, voting, now, timing)) {
      const verdict = resolveCurrentVotingWord(room, now, timing);
      this.notifyUpdate(room.code);
      if (verdict) {
        this.emitSfx(room.code, verdict.status === 'APPROVED' ? 'word_approved' : 'word_blocked');
      }
      this.scheduleVotingTick(room);
      return;
    }

    const elapsed = getEffectiveVotingElapsedMs(voting, now);
    const effectiveHard = getEffectiveVotingHardTimeoutMs(voting, timing);
    const effectiveEarly = getEffectiveVotingEarlyMajorityDelayMs(voting, timing);
    const nextTarget =
      elapsed < effectiveEarly
        ? Math.min(effectiveEarly, effectiveHard)
        : effectiveHard;
    let nextDelay = Math.max(20, nextTarget - elapsed);
    const pinRevealDelay = getNextPinRevealDelayMs(voting, now);
    if (pinRevealDelay !== null) {
      nextDelay = Math.min(nextDelay, Math.max(20, pinRevealDelay));
    }

    const timer = setTimeout(() => {
      const current = this.rooms.get(room.code);
      if (!current || current.phase !== 'REVIEW' || !current.currentRound?.voting) return;
      this.scheduleVotingTick(current);
    }, nextDelay);
    timer.unref();
    this.timers.set(room.code, timer);
  }

  triggerPause(room: ServerRoomState, actorDeviceId: string): void {
    pauseRound(room, actorDeviceId);
    this.clearTimer(room.code);
    this.notifyUpdate(room.code);
  }

  triggerResume(room: ServerRoomState, actorDeviceId: string): void {
    resumeRound(room, actorDeviceId);
    this.notifyUpdate(room.code);
    if (room.phase === 'PLAYING') {
      this.scheduleRoundEnd(room);
    } else if (room.phase === 'REVIEW' && room.currentRound?.voting) {
      this.scheduleVotingTick(room);
    }
  }

  closeRoom(code: string, reason = 'Sala encerrada pelo administrador.'): boolean {
    const upper = code.toUpperCase();
    const exists = this.rooms.has(upper);
    if (!exists) return false;
    this.clearTimer(upper);
    this.rooms.delete(upper);
    this.store.deleteRoom(upper);
    this.hooks.onRoomClosed?.(upper, reason);
    return true;
  }

  sweepExpiredRooms(now = Date.now()): string[] {
    const expired: string[] = [];
    for (const [code, room] of this.rooms.entries()) {
      if (now - room.updatedAt > this.config.roomTtlMs) {
        expired.push(code);
      }
    }
    for (const code of expired) {
      this.closeRoom(code, 'Sala encerrada automaticamente por inatividade.');
    }
    return expired;
  }

  listAdminSummaries(): AdminRoomSummary[] {
    return Array.from(this.rooms.values())
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((room) => {
        const devs = Object.values(room.devices);
        return {
          code: room.code,
          phase: room.phase,
          tvConnected: room.tvConnected,
          connectedDevices: devs.filter((d) => d.connected).length,
          totalDevices: devs.length,
          totalPeople: devs.reduce((sum, d) => sum + d.playerNames.length, 0),
          roundNumber: room.currentRound?.roundNumber ?? room.history.length,
          createdAt: room.createdAt,
          updatedAt: room.updatedAt,
          expiresAt: room.updatedAt + this.config.roomTtlMs,
        };
      });
  }

  getValidImageIdSet(): Set<string> {
    return new Set(this.imageCatalog.list().map((img) => img.id));
  }

  shutdown(): void {
    this.stopTtlSweep();
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }
}
