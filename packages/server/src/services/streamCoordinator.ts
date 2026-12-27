import type {
  AdminStreamSessionInfo,
  AdminStreamStatus,
  RoomStreamState,
  ServerRoomState,
  StreamAvailabilityInfo,
  TvStreamResolution,
} from '@vibe-foco/shared';
import type { ServerConfig } from '../config.js';
import type { SqliteRoomStore } from '../storage/sqliteStore.js';
import { generateToken, timingSafeEqualStr } from '../utils/crypto.js';

interface PersistedStreamConfig {
  enabled: boolean;
  maxConcurrent: number;
  defaultResolution: TvStreamResolution;
}

interface SidecarHealthResponse {
  ok: boolean;
  encoder: string;
  pulseAvailable?: boolean;
  hardMaxSessions?: number;
  activeCount: number;
  sessions: AdminStreamSessionInfo[];
}

const SETTING_KEY = 'stream_config_v1';

export class StreamCoordinator {
  private readonly streamerUrl: string;
  private readonly secret: string;
  private readonly appInternalUrl: string;
  private readonly store: SqliteRoomStore;
  private readonly fetchImpl: typeof fetch;

  private enabled: boolean;
  private maxConcurrent: number;
  private defaultResolution: TvStreamResolution;

  private online = false;
  private encoder = 'unknown';
  private hardMaxSessions = 2;
  private sessions = new Map<string, AdminStreamSessionInfo>();
  private lastHealthCheckAt = 0;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private onRoomStreamChanged?: (code: string) => void;
  private onAvailabilityChanged?: () => void;

  constructor(
    config: ServerConfig,
    store: SqliteRoomStore,
    fetchImpl: typeof fetch = fetch,
  ) {
    this.streamerUrl = config.streamerUrl;
    this.secret = config.streamerSecret || generateToken(24);
    this.appInternalUrl = config.appInternalUrl;
    this.store = store;
    this.fetchImpl = fetchImpl;

    const saved = this.store.getAppSetting<PersistedStreamConfig>(SETTING_KEY);
    this.enabled = saved?.enabled ?? config.streamEnabledDefault;
    this.maxConcurrent = saved?.maxConcurrent ?? config.streamMaxConcurrent;
    this.defaultResolution = saved?.defaultResolution ?? config.streamDefaultResolution;
  }

  get isConfigured(): boolean {
    return Boolean(this.streamerUrl);
  }

  get internalSecret(): string {
    return this.secret;
  }

  setListeners(listeners: {
    onRoomStreamChanged?: (code: string) => void;
    onAvailabilityChanged?: () => void;
  }): void {
    this.onRoomStreamChanged = listeners.onRoomStreamChanged;
    this.onAvailabilityChanged = listeners.onAvailabilityChanged;
  }

  startPolling(intervalMs = 3000): void {
    if (!this.isConfigured || this.pollTimer) return;
    void this.refreshHealth(true);
    this.pollTimer = setInterval(() => {
      void this.refreshHealth(false);
    }, intervalMs);
    this.pollTimer.unref?.();
  }

  shutdown(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  isValidRendererSecret(candidate: string | undefined): boolean {
    if (!candidate) return false;
    return timingSafeEqualStr(candidate, this.secret);
  }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'x-streamer-secret': this.secret,
    };
  }

  async refreshHealth(force = false): Promise<boolean> {
    if (!this.isConfigured) {
      this.online = false;
      this.sessions.clear();
      return false;
    }
    const now = Date.now();
    if (!force && now - this.lastHealthCheckAt < 1500) {
      return this.online;
    }
    this.lastHealthCheckAt = now;

    const prevOnline = this.online;
    const prevSnapshot = new Map(this.sessions);

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);
      const res = await this.fetchImpl(`${this.streamerUrl}/health`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as SidecarHealthResponse;
      this.online = Boolean(data.ok);
      this.encoder = data.encoder ?? 'unknown';
      if (data.hardMaxSessions && data.hardMaxSessions >= 1) {
        this.hardMaxSessions = data.hardMaxSessions;
      }

      const nextMap = new Map<string, AdminStreamSessionInfo>();
      for (const s of data.sessions ?? []) {
        nextMap.set(s.code.toUpperCase(), s);
      }
      this.sessions = nextMap;

      // Notify rooms whose stream state changed (e.g. starting -> live, or error)
      const affectedCodes = new Set([...prevSnapshot.keys(), ...nextMap.keys()]);
      for (const code of affectedCodes) {
        const before = prevSnapshot.get(code);
        const after = nextMap.get(code);
        if (
          before?.status !== after?.status ||
          before?.stageLabel !== after?.stageLabel ||
          before?.resolution !== after?.resolution ||
          before?.error !== after?.error
        ) {
          this.onRoomStreamChanged?.(code);
        }
      }
    } catch {
      this.online = false;
      if (prevSnapshot.size > 0) {
        this.sessions.clear();
        for (const code of prevSnapshot.keys()) {
          this.onRoomStreamChanged?.(code);
        }
      }
    }

    if (prevOnline !== this.online) {
      this.onAvailabilityChanged?.();
    }
    return this.online;
  }

  getEffectiveMaxConcurrent(): number {
    return Math.max(1, Math.min(this.maxConcurrent, this.hardMaxSessions));
  }

  getAvailability(): StreamAvailabilityInfo {
    const maxConcurrent = this.getEffectiveMaxConcurrent();
    const activeCount = this.sessions.size;
    return {
      configured: this.isConfigured,
      enabled: this.isConfigured && this.enabled,
      online: this.isConfigured && this.online,
      maxConcurrent,
      activeCount,
      availableSeats: Math.max(0, maxConcurrent - activeCount),
      encoder: this.online ? this.encoder : undefined,
    };
  }

  getAdminStatus(): AdminStreamStatus {
    const maxConcurrent = this.getEffectiveMaxConcurrent();
    return {
      configured: this.isConfigured,
      enabled: this.enabled,
      online: this.online,
      streamerUrl: this.isConfigured ? this.streamerUrl : null,
      maxConcurrent,
      defaultResolution: this.defaultResolution,
      activeCount: this.sessions.size,
      encoder: this.encoder,
      sessions: Array.from(this.sessions.values()).sort((a, b) => b.startedAt - a.startedAt),
    };
  }

  updateAdminConfig(patch: {
    enabled?: boolean;
    maxConcurrent?: number;
    defaultResolution?: TvStreamResolution;
  }): AdminStreamStatus {
    if (patch.enabled !== undefined) {
      this.enabled = patch.enabled;
    }
    if (patch.maxConcurrent !== undefined) {
      this.maxConcurrent = Math.max(1, Math.min(4, Math.round(patch.maxConcurrent)));
    }
    if (patch.defaultResolution !== undefined) {
      this.defaultResolution = patch.defaultResolution;
    }
    this.store.setAppSetting(SETTING_KEY, {
      enabled: this.enabled,
      maxConcurrent: this.maxConcurrent,
      defaultResolution: this.defaultResolution,
    } satisfies PersistedStreamConfig);
    this.onAvailabilityChanged?.();
    return this.getAdminStatus();
  }

  getRoomStreamState(room: ServerRoomState): RoomStreamState {
    const mode = room.settings.tvRenderMode ?? 'native';
    const resolution = room.settings.tvStreamResolution ?? this.defaultResolution;
    if (mode !== 'stream') {
      return {
        mode: 'native',
        resolution,
        status: 'idle',
      };
    }

    const active = this.sessions.get(room.code.toUpperCase());
    if (!active) {
      return {
        mode: 'stream',
        resolution,
        status: this.online ? 'starting' : 'error',
        stageLabel: this.online
          ? 'Preparando sessão de vídeo GPU...'
          : 'Servidor de Stream GPU offline',
        error: this.online ? undefined : 'O serviço de stream GPU está indisponível.',
      };
    }

    return {
      mode: 'stream',
      resolution: active.resolution,
      status: active.status,
      stageLabel: active.stageLabel,
      error: active.error,
      viewers: active.viewers,
    };
  }

  canStartForRoom(code: string): { ok: true } | { ok: false; code: string; message: string } {
    if (!this.isConfigured || !this.enabled) {
      return {
        ok: false,
        code: 'STREAM_DISABLED',
        message: 'O Modo Stream GPU não está habilitado no Painel Admin.',
      };
    }
    if (!this.online) {
      return {
        ok: false,
        code: 'STREAMER_OFFLINE',
        message: 'O servidor de Stream GPU está offline no momento.',
      };
    }
    const upper = code.toUpperCase();
    if (!this.sessions.has(upper) && this.sessions.size >= this.getEffectiveMaxConcurrent()) {
      return {
        ok: false,
        code: 'NO_VACANCY',
        message: `Todas as vagas de Stream GPU (${this.getEffectiveMaxConcurrent()}) estão ocupadas no momento.`,
      };
    }
    return { ok: true };
  }

  async startRoomStream(
    code: string,
    resolution: TvStreamResolution,
  ): Promise<AdminStreamSessionInfo> {
    const upper = code.toUpperCase();
    const targetUrl = `${this.appInternalUrl}/tv/${encodeURIComponent(upper)}?renderer=1&secret=${encodeURIComponent(this.secret)}`;

    const res = await this.fetchImpl(
      `${this.streamerUrl}/sessions/${encodeURIComponent(upper)}/start`,
      {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({
          resolution,
          maxConcurrent: this.getEffectiveMaxConcurrent(),
          targetUrl,
        }),
      },
    );

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      session?: AdminStreamSessionInfo;
      message?: string;
    };
    if (!res.ok || !data.session) {
      throw new Error(data.message ?? `Falha ao iniciar stream (HTTP ${res.status})`);
    }

    this.sessions.set(upper, data.session);
    this.onRoomStreamChanged?.(upper);
    this.onAvailabilityChanged?.();
    return data.session;
  }

  async stopRoomStream(code: string): Promise<void> {
    const upper = code.toUpperCase();
    const hadSession = this.sessions.delete(upper);
    if (this.isConfigured) {
      try {
        await this.fetchImpl(`${this.streamerUrl}/sessions/${encodeURIComponent(upper)}`, {
          method: 'DELETE',
          headers: this.headers(),
        });
      } catch {
        // Ignore network errors while stopping
      }
    }
    if (hadSession) {
      this.onRoomStreamChanged?.(upper);
      this.onAvailabilityChanged?.();
    }
  }

  getUpstreamWsTarget(code: string): { url: string; headers: Record<string, string> } | null {
    if (!this.isConfigured) return null;
    const wsBase = this.streamerUrl.replace(/^http:\/\//i, 'ws://').replace(/^https:\/\//i, 'wss://');
    return {
      url: `${wsBase}/ws/${encodeURIComponent(code.toUpperCase())}`,
      headers: { 'x-streamer-secret': this.secret },
    };
  }
}
