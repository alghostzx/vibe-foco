import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import {
  AdoptDevicePayloadSchema,
  EMOTE_COOLDOWN_MS,
  getReviewEmote,
  isValidRoomCode,
  JoinRoomPayloadSchema,
  MoveDevicePayloadSchema,
  normalizeRoomCode,
  PickImagePayloadSchema,
  PickLetterPayloadSchema,
  ReconnectDevicePayloadSchema,
  ReviewDecisionPayloadSchema,
  SendEmotePayloadSchema,
  SubmitWordPayloadSchema,
  TransferHostPayloadSchema,
  TriageDecisionPayloadSchema,
  TvAttachPayloadSchema,
  TvPreloadStatusPayloadSchema,
  UpdateSettingsPayloadSchema,
  UpdateTeamConfigPayloadSchema,
  type AckResult,
  type ClientToServerEvents,
  type ServerToClientEvents,
  type TvPreloadStatus,
  type ViewerRole,
} from '@vibe-foco/shared';
import type { ServerConfig } from '../config.js';
import {
  adoptExistingDevice,
  endMatch,
  EngineError,
  finalTouchWord,
  finishScoring,
  joinNewDevice,
  leaveDevice,
  moveDeviceTeam,
  pickRoundImage,
  pickRoundLetter,
  prepareNextRound,
  projectRoomSnapshot,
  recordReviewEmote,
  resolveTriagePair,
  restartRoomToLobby,
  reviewCurrentWord,
  startMatch,
  startScoring,
  submitWord,
  transferHostRole,
  updateRoomSettings,
  updateTeamConfig,
} from '../engine/gameEngine.js';
import type { ImageCatalog } from '../services/imageCatalog.js';
import type { RoomManager } from '../services/roomManager.js';
import type { StreamCoordinator } from '../services/streamCoordinator.js';
import { generateId, timingSafeEqualStr } from '../utils/crypto.js';
import { SlidingWindowRateLimiter } from '../utils/rateLimiter.js';

interface SocketSession {
  roomCode: string | null;
  role: ViewerRole | 'STREAM_RENDERER' | null;
  deviceId: string | null;
}

type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketSession>;

function getClientIp(socket: TypedSocket, trustProxy: number): string {
  if (trustProxy > 0) {
    const xff = socket.handshake.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      return xff.split(',')[0]!.trim();
    }
  }
  return socket.handshake.address || 'unknown';
}

function handleError<T>(err: unknown, ack?: (res: AckResult<T>) => void): void {
  if (!ack) return;
  if (err instanceof EngineError) {
    ack({ ok: false, code: err.code, message: err.message });
    return;
  }
  ack({ ok: false, code: 'INTERNAL_ERROR', message: 'Erro inesperado no servidor.' });
}

export function attachSocketGateway(
  httpServer: HttpServer,
  config: ServerConfig,
  roomManager: RoomManager,
  imageCatalog: ImageCatalog,
  streamCoordinator?: StreamCoordinator,
): SocketIOServer<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketSession> {
  const allowedOrigins = Array.from(
    new Set([...config.appOrigins, config.appInternalUrl].filter(Boolean)),
  );

  const io = new SocketIOServer<
    ClientToServerEvents,
    ServerToClientEvents,
    Record<string, never>,
    SocketSession
  >(httpServer, {
    cors: {
      origin: config.nodeEnv === 'development' ? true : allowedOrigins,
      credentials: true,
    },
    maxHttpBufferSize: 16 * 1024, // 16 KB cap per WS message
    pingInterval: 15_000,
    pingTimeout: 15_000,
    destroyUpgrade: false, // Allow /api/stream/:code/ws upgrade handler on the same httpServer
  });

  const joinLimiter = new SlidingWindowRateLimiter(12, 60_000);
  const wordLimiter = new SlidingWindowRateLimiter(6, 1_500);
  const emoteLimiter = new SlidingWindowRateLimiter(1, EMOTE_COOLDOWN_MS);

  // Track active socket per (roomCode:deviceId) to disconnect replaced sessions on force takeover
  const deviceSockets = new Map<string, TypedSocket>();
  const tvSockets = new Map<string, TypedSocket>();
  const rendererSockets = new Map<string, TypedSocket>();
  const tvPreloadStatuses = new Map<string, TvPreloadStatus>();

  const deviceKey = (code: string, deviceId: string) => `${code}:${deviceId}`;

  const pushSnapshotToSocket = (socket: TypedSocket) => {
    const { roomCode, role, deviceId } = socket.data;
    if (!roomCode || !role) return;
    const room = roomManager.getRoom(roomCode);
    if (!room) return;
    const isRenderer = role === 'STREAM_RENDERER';
    const effectiveRole: ViewerRole =
      role === 'TV' || isRenderer ? 'TV' : room.hostDeviceId === deviceId ? 'HOST' : 'PLAYER';
    if (!isRenderer) {
      socket.data.role = effectiveRole;
    }
    const snapshot = projectRoomSnapshot(
      room,
      effectiveRole,
      deviceId,
      imageCatalog.list(),
    );
    if (streamCoordinator) {
      snapshot.streamState = streamCoordinator.getRoomStreamState(room);
      snapshot.streamAvailability = streamCoordinator.getAvailability();
    }
    if (isRenderer && config.appOrigins[0]) {
      snapshot.publicOrigin = config.appOrigins[0].replace(/\/+$/, '');
    }
    socket.emit('room:state', snapshot);
  };

  const broadcastRoomState = (code: string) => {
    const roomSockets = io.sockets.adapter.rooms.get(code);
    if (!roomSockets) return;
    for (const sid of roomSockets) {
      const sock = io.sockets.sockets.get(sid) as TypedSocket | undefined;
      if (sock) pushSnapshotToSocket(sock);
    }
  };

  streamCoordinator?.setListeners({
    onRoomStreamChanged: (code) => {
      broadcastRoomState(code);
    },
    onAvailabilityChanged: () => {
      for (const summary of roomManager.listAdminSummaries()) {
        broadcastRoomState(summary.code);
      }
    },
  });

  roomManager.setHooks({
    onRoomUpdated: (code) => broadcastRoomState(code),
    onRoomClosed: (code, reason) => {
      void streamCoordinator?.stopRoomStream(code);
      io.to(code).emit('room:closed', { reason });
      const roomSockets = io.sockets.adapter.rooms.get(code);
      if (roomSockets) {
        for (const sid of roomSockets) {
          const sock = io.sockets.sockets.get(sid) as TypedSocket | undefined;
          if (sock) {
            if (sock.data.deviceId) {
              deviceSockets.delete(deviceKey(code, sock.data.deviceId));
            }
            sock.leave(code);
            sock.data.roomCode = null;
            sock.data.role = null;
            sock.data.deviceId = null;
          }
        }
      }
      tvSockets.delete(code);
      rendererSockets.delete(code);
      tvPreloadStatuses.delete(code);
    },
    onSfxCue: (code, cue) => {
      const tv = tvSockets.get(code);
      if (tv) tv.emit('sfx:cue', { cue });
      const renderer = rendererSockets.get(code);
      if (renderer) renderer.emit('sfx:cue', { cue });
    },
  });

  io.on('connection', (socket) => {
    socket.data = { roomCode: null, role: null, deviceId: null };
    const clientIp = getClientIp(socket, config.trustProxy);

    const bindDeviceSocket = (code: string, deviceId: string) => {
      const key = deviceKey(code, deviceId);
      const prev = deviceSockets.get(key);
      if (prev && prev.id !== socket.id) {
        prev.emit('session:replaced', {
          reason: 'Este aparelho foi assumido em outra janela ou celular.',
        });
        prev.leave(code);
        prev.data = { roomCode: null, role: null, deviceId: null };
      }
      deviceSockets.set(key, socket);
      socket.join(code);
      socket.data.roomCode = code;
      socket.data.deviceId = deviceId;
      const room = roomManager.getRoom(code);
      socket.data.role = room?.hostDeviceId === deviceId ? 'HOST' : 'PLAYER';
      const lastPreload = tvPreloadStatuses.get(code);
      if (lastPreload) {
        socket.emit('tv:preloadStatus', lastPreload);
      }
    };

    socket.on('tv:attach', (raw, ack) => {
      try {
        const rate = joinLimiter.consume(`tv:${clientIp}`);
        if (!rate.allowed) {
          throw new EngineError('RATE_LIMITED', 'Muitas tentativas. Aguarde um instante.');
        }
        const parsed = TvAttachPayloadSchema.safeParse(raw);
        if (!parsed.success) {
          throw new EngineError('INVALID_PAYLOAD', 'Código de sala inválido.');
        }
        const code = normalizeRoomCode(parsed.data.code);
        if (!isValidRoomCode(code)) {
          throw new EngineError('INVALID_CODE', 'Código de sala inválido.');
        }
        const room = roomManager.getRoom(code);
        if (!room) {
          throw new EngineError('ROOM_NOT_FOUND', 'Sala não encontrada ou já encerrada.');
        }

        // Internal GPU stream renderer attaches alongside physical TV without replacing its session
        if (
          parsed.data.rendererSecret &&
          streamCoordinator?.isValidRendererSecret(parsed.data.rendererSecret)
        ) {
          const prevRenderer = rendererSockets.get(code);
          if (prevRenderer && prevRenderer.id !== socket.id) {
            prevRenderer.leave(code);
            prevRenderer.data = { roomCode: null, role: null, deviceId: null };
          }
          rendererSockets.set(code, socket);
          socket.join(code);
          socket.data = { roomCode: code, role: 'STREAM_RENDERER', deviceId: null };
          pushSnapshotToSocket(socket);
          ack?.({ ok: true, code: room.code, tvToken: room.tvToken });
          return;
        }

        // If tvToken was provided and matches, reconnect smoothly; otherwise allow recovery by 6-char code
        const prevTv = tvSockets.get(code);
        if (prevTv && prevTv.id !== socket.id) {
          prevTv.emit('session:replaced', {
            reason: 'A tela da TV foi recuperada em outra aba ou dispositivo.',
          });
          prevTv.leave(code);
          prevTv.data = { roomCode: null, role: null, deviceId: null };
        }
        tvSockets.set(code, socket);
        room.tvConnected = true;
        room.updatedAt = Date.now();
        socket.join(code);
        socket.data = { roomCode: code, role: 'TV', deviceId: null };
        roomManager.notifyUpdate(code);
        ack?.({ ok: true, code: room.code, tvToken: room.tvToken });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('tv:preloadStatus', (raw) => {
      const { roomCode, role } = socket.data;
      if (!roomCode || (role !== 'TV' && role !== 'STREAM_RENDERER')) return;
      const parsed = TvPreloadStatusPayloadSchema.safeParse(raw);
      if (!parsed.success) return;
      tvPreloadStatuses.set(roomCode, parsed.data);
      io.to(roomCode).emit('tv:preloadStatus', parsed.data);
    });

    socket.on('player:join', (raw, ack) => {
      try {
        const rate = joinLimiter.consume(`join:${clientIp}`);
        if (!rate.allowed) {
          throw new EngineError('RATE_LIMITED', 'Muitas tentativas. Aguarde alguns segundos.');
        }
        const parsed = JoinRoomPayloadSchema.safeParse(raw);
        if (!parsed.success) {
          throw new EngineError('INVALID_PAYLOAD', 'Preencha todos os dados corretamente.');
        }
        const code = normalizeRoomCode(parsed.data.code);
        const room = roomManager.getRoom(code);
        if (!room) {
          throw new EngineError('ROOM_NOT_FOUND', 'Sala não encontrada.');
        }

        const { device, deviceToken } = joinNewDevice(
          room,
          {
            iconId: parsed.data.iconId,
            playerNames: parsed.data.playerNames,
            teamId: parsed.data.teamId,
          },
          config.maxDevicesPerRoom,
        );
        bindDeviceSocket(code, device.id);
        roomManager.notifyUpdate(code);
        ack?.({ ok: true, deviceId: device.id, deviceToken, teamId: device.teamId });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('player:reconnect', (raw, ack) => {
      try {
        const rate = joinLimiter.consume(`reconn:${clientIp}`);
        if (!rate.allowed) {
          throw new EngineError('RATE_LIMITED', 'Muitas tentativas de reconexão.');
        }
        const parsed = ReconnectDevicePayloadSchema.safeParse(raw);
        if (!parsed.success) {
          throw new EngineError('INVALID_PAYLOAD', 'Credenciais de reconexão inválidas.');
        }
        const code = normalizeRoomCode(parsed.data.code);
        const room = roomManager.getRoom(code);
        if (!room) {
          throw new EngineError('ROOM_NOT_FOUND', 'Sala não encontrada ou encerrada.');
        }

        let matchedDeviceId: string | null = null;
        for (const [devId, token] of Object.entries(room.deviceTokens)) {
          if (timingSafeEqualStr(token, parsed.data.deviceToken)) {
            matchedDeviceId = devId;
            break;
          }
        }
        if (!matchedDeviceId || !room.devices[matchedDeviceId]) {
          throw new EngineError('INVALID_SESSION', 'Sessão expirada ou assumida por outro aparelho.');
        }

        const dev = room.devices[matchedDeviceId]!;
        dev.connected = true;
        dev.lastSeenAt = Date.now();
        room.updatedAt = Date.now();
        bindDeviceSocket(code, matchedDeviceId);
        roomManager.notifyUpdate(code);
        ack?.({ ok: true, deviceId: dev.id, teamId: dev.teamId });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('player:adopt', (raw, ack) => {
      try {
        const rate = joinLimiter.consume(`adopt:${clientIp}`);
        if (!rate.allowed) {
          throw new EngineError('RATE_LIMITED', 'Muitas tentativas. Aguarde um instante.');
        }
        const parsed = AdoptDevicePayloadSchema.safeParse(raw);
        if (!parsed.success) {
          throw new EngineError('INVALID_PAYLOAD', 'Dados inválidos para adoção de sessão.');
        }
        const code = normalizeRoomCode(parsed.data.code);
        const room = roomManager.getRoom(code);
        if (!room) {
          throw new EngineError('ROOM_NOT_FOUND', 'Sala não encontrada.');
        }

        const { device, newDeviceToken } = adoptExistingDevice(
          room,
          parsed.data.deviceId,
          parsed.data.force,
        );
        bindDeviceSocket(code, device.id);
        roomManager.notifyUpdate(code);
        ack?.({
          ok: true,
          deviceId: device.id,
          deviceToken: newDeviceToken,
          teamId: device.teamId,
        });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('player:leave', (ack) => {
      try {
        const { roomCode, deviceId } = socket.data;
        if (!roomCode || !deviceId) {
          throw new EngineError('NOT_IN_ROOM', 'Você não está conectado a uma sala.');
        }
        const room = roomManager.getRoom(roomCode);
        if (!room) {
          throw new EngineError('ROOM_NOT_FOUND', 'Sala não encontrada.');
        }
        leaveDevice(room, deviceId);
        deviceSockets.delete(deviceKey(roomCode, deviceId));
        socket.leave(roomCode);
        socket.data = { roomCode: null, role: null, deviceId: null };
        roomManager.notifyUpdate(roomCode);
        ack?.({ ok: true });
      } catch (err) {
        handleError(err, ack);
      }
    });

    const requireBoundRoom = () => {
      const { roomCode, deviceId } = socket.data;
      if (!roomCode || !deviceId) {
        throw new EngineError('NOT_AUTHENTICATED', 'Sessão de jogador não autenticada.');
      }
      const room = roomManager.getRoom(roomCode);
      if (!room) {
        throw new EngineError('ROOM_NOT_FOUND', 'Sala não encontrada.');
      }
      return { room, deviceId };
    };

    socket.on('host:updateTeam', (raw, ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        const parsed = UpdateTeamConfigPayloadSchema.safeParse(raw);
        if (!parsed.success) throw new EngineError('INVALID_PAYLOAD', 'Configuração de equipe inválida.');
        updateTeamConfig(room, deviceId, parsed.data);
        roomManager.notifyUpdate(room.code);
        ack?.({ ok: true });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:updateSettings', (raw, ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        const parsed = UpdateSettingsPayloadSchema.safeParse(raw);
        if (!parsed.success) throw new EngineError('INVALID_PAYLOAD', 'Configuração inválida.');

        const prevMode = room.settings.tvRenderMode ?? 'native';
        const prevRes = room.settings.tvStreamResolution ?? '4k';
        const nextMode = parsed.data.tvRenderMode ?? prevMode;
        const nextRes = parsed.data.tvStreamResolution ?? prevRes;

        if (
          nextMode === 'stream' &&
          (prevMode !== 'stream' || parsed.data.tvStreamResolution !== undefined)
        ) {
          if (!streamCoordinator) {
            throw new EngineError('STREAM_DISABLED', 'O Modo Stream GPU não está configurado neste servidor.');
          }
          const check = streamCoordinator.canStartForRoom(room.code);
          if (!check.ok) {
            throw new EngineError(check.code, check.message);
          }
        }

        updateRoomSettings(room, deviceId, parsed.data, roomManager.getValidImageIdSet());
        roomManager.notifyUpdate(room.code);

        if (streamCoordinator) {
          if (nextMode === 'stream' && (prevMode !== 'stream' || nextRes !== prevRes)) {
            void streamCoordinator.startRoomStream(room.code, nextRes).catch(() => {
              // On startup error, gracefully fall back to native mode so TV never gets stuck
              const current = roomManager.getRoom(room.code);
              if (current && current.settings.tvRenderMode === 'stream') {
                current.settings.tvRenderMode = 'native';
                roomManager.notifyUpdate(room.code);
              }
            });
          } else if (prevMode === 'stream' && nextMode === 'native') {
            void streamCoordinator.stopRoomStream(room.code);
          }
        }

        ack?.({ ok: true });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:moveDevice', (raw, ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        const parsed = MoveDevicePayloadSchema.safeParse(raw);
        if (!parsed.success) throw new EngineError('INVALID_PAYLOAD', 'Dados inválidos.');
        moveDeviceTeam(room, deviceId, parsed.data.deviceId, parsed.data.targetTeamId);
        roomManager.notifyUpdate(room.code);
        ack?.({ ok: true });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:transferHost', (raw, ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        const parsed = TransferHostPayloadSchema.safeParse(raw);
        if (!parsed.success) throw new EngineError('INVALID_PAYLOAD', 'Dados inválidos.');
        transferHostRole(room, deviceId, parsed.data.targetDeviceId);
        roomManager.notifyUpdate(room.code);
        ack?.({ ok: true });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:startMatch', (ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        startMatch(room, deviceId, roomManager.getValidImageIdSet());
        roomManager.notifyUpdate(room.code);
        roomManager.emitSfx(room.code, 'roulette_spin');
        ack?.({ ok: true });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:pickLetter', (raw, ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        const parsed = PickLetterPayloadSchema.safeParse(raw);
        if (!parsed.success) throw new EngineError('INVALID_PAYLOAD', 'Letra inválida.');
        const letter = pickRoundLetter(room, deviceId, parsed.data.mode, parsed.data.letter);
        roomManager.notifyUpdate(room.code);
        roomManager.emitSfx(room.code, 'roulette_spin');
        ack?.({ ok: true, letter });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:pickImage', (raw, ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        const parsed = PickImagePayloadSchema.safeParse(raw);
        if (!parsed.success) throw new EngineError('INVALID_PAYLOAD', 'Imagem inválida.');
        const imageId = pickRoundImage(
          room,
          deviceId,
          parsed.data.mode,
          roomManager.getValidImageIdSet(),
          parsed.data.imageId,
        );
        roomManager.notifyUpdate(room.code);
        roomManager.emitSfx(room.code, 'roulette_spin');
        ack?.({ ok: true, imageId });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:startCountdown', (ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        roomManager.triggerCountdown(room, deviceId);
        ack?.({ ok: true });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:pauseRound', (ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        roomManager.triggerPause(room, deviceId);
        ack?.({ ok: true });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:resumeRound', (ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        roomManager.triggerResume(room, deviceId);
        ack?.({ ok: true });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('word:submit', (raw, ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        const rate = wordLimiter.consume(deviceKey(room.code, deviceId));
        if (!rate.allowed) {
          throw new EngineError('RATE_LIMITED', 'Calma! Aguarde uma fração de segundo.');
        }
        const parsed = SubmitWordPayloadSchema.safeParse(raw);
        if (!parsed.success) {
          throw new EngineError('INVALID_PAYLOAD', 'Palavra inválida.');
        }
        const word = submitWord(room, deviceId, parsed.data.text, parsed.data.typingDurationMs);
        roomManager.notifyUpdate(room.code);
        ack?.({ ok: true, wordId: word.id, displayText: word.displayText });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:resolveTriage', (raw, ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        const parsed = TriageDecisionPayloadSchema.safeParse(raw);
        if (!parsed.success) throw new EngineError('INVALID_PAYLOAD', 'Decisão de triagem inválida.');
        const res = resolveTriagePair(room, deviceId, parsed.data);
        roomManager.notifyUpdate(room.code);
        if (parsed.data.action === 'keep_first' || parsed.data.action === 'keep_second') {
          roomManager.emitSfx(room.code, 'word_blocked');
        } else if (parsed.data.action === 'same') {
          roomManager.emitSfx(room.code, 'word_approved');
        } else {
          roomManager.emitSfx(room.code, 'word_corrected');
        }
        ack?.({
          ok: true,
          movedToReview: res.movedToReview,
          movedToFinalTouches: res.movedToFinalTouches,
        });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:reviewWord', (raw, ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        const parsed = ReviewDecisionPayloadSchema.safeParse(raw);
        if (!parsed.success) throw new EngineError('INVALID_PAYLOAD', 'Ação de apuração inválida.');
        const res = reviewCurrentWord(room, deviceId, parsed.data);
        roomManager.notifyUpdate(room.code);
        if (res.removedAsDuplicate) {
          roomManager.emitSfx(room.code, 'word_duplicate_removed');
        } else if (parsed.data.action === 'approve') {
          roomManager.emitSfx(room.code, 'word_approved');
        } else if (parsed.data.action === 'block') {
          roomManager.emitSfx(room.code, 'word_blocked');
        } else {
          roomManager.emitSfx(room.code, 'word_corrected');
        }
        ack?.({ ok: true, removedAsDuplicate: res.removedAsDuplicate });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:finalTouchWord', (raw, ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        const parsed = ReviewDecisionPayloadSchema.safeParse(raw);
        if (!parsed.success) throw new EngineError('INVALID_PAYLOAD', 'Ajuste inválido.');
        const res = finalTouchWord(room, deviceId, parsed.data);
        roomManager.notifyUpdate(room.code);
        if (res.removedAsDuplicate) {
          roomManager.emitSfx(room.code, 'word_duplicate_removed');
        } else if (parsed.data.action === 'approve') {
          roomManager.emitSfx(room.code, 'word_approved');
        } else if (parsed.data.action === 'block') {
          roomManager.emitSfx(room.code, 'word_blocked');
        } else {
          roomManager.emitSfx(room.code, 'word_corrected');
        }
        ack?.({ ok: true, removedAsDuplicate: res.removedAsDuplicate });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:startScoring', (ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        startScoring(room, deviceId);
        roomManager.notifyUpdate(room.code);
        ack?.({ ok: true });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:finishScoring', (ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        if (room.hostDeviceId !== deviceId) {
          throw new EngineError('NOT_HOST', 'Apenas o anfitrião pode avançar a contagem.');
        }
        finishScoring(room);
        roomManager.notifyUpdate(room.code);
        ack?.({ ok: true });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:nextRound', (ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        prepareNextRound(room, deviceId, roomManager.getValidImageIdSet());
        roomManager.notifyUpdate(room.code);
        roomManager.emitSfx(room.code, 'roulette_spin');
        ack?.({ ok: true });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:endMatch', (ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        endMatch(room, deviceId);
        roomManager.notifyUpdate(room.code);
        ack?.({ ok: true });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:restartRoom', (ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        restartRoomToLobby(room, deviceId);
        roomManager.notifyUpdate(room.code);
        ack?.({ ok: true });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('host:disbandRoom', (ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        if (room.hostDeviceId !== deviceId) {
          throw new EngineError('NOT_HOST', 'Apenas o anfitrião pode desmantelar a sala.');
        }
        if (room.phase !== 'GAME_OVER' && room.phase !== 'INTER_ROUND' && room.phase !== 'LOBBY') {
          throw new EngineError(
            'INVALID_PHASE',
            'Só é possível desmantelar a sala no lobby, entre rodadas ou ao final da partida.',
          );
        }
        roomManager.closeRoom(
          room.code,
          'A sala foi desmantelada pelo anfitrião. Obrigado por jogar!',
        );
        ack?.({ ok: true });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('review:emote', (raw, ack) => {
      try {
        const { room, deviceId } = requireBoundRoom();
        if (
          room.phase !== 'TRIAGE' &&
          room.phase !== 'REVIEW' &&
          room.phase !== 'FINAL_TOUCHES'
        ) {
          throw new EngineError('INVALID_PHASE', 'Emotes só podem ser enviados durante a apuração.');
        }
        if (room.hostDeviceId === deviceId) {
          throw new EngineError(
            'HOST_NO_EMOTE',
            'O anfitrião conduz a apuração enquanto os outros jogadores mandam emotes!',
          );
        }
        const rate = emoteLimiter.consume(deviceKey(room.code, deviceId));
        if (!rate.allowed) {
          throw new EngineError('COOLDOWN', 'Aguarde um instante para mandar outro emote.');
        }
        const parsed = SendEmotePayloadSchema.safeParse(raw);
        if (!parsed.success) throw new EngineError('INVALID_PAYLOAD', 'Emote inválido.');
        const emote = getReviewEmote(parsed.data.emoteId);
        const device = room.devices[deviceId];
        if (!emote || !device) throw new EngineError('INVALID_EMOTE', 'Emote inválido.');

        recordReviewEmote(room, device.id, emote.id);

        io.to(room.code).emit('review:emoteBurst', {
          id: generateId('em'),
          emoteId: emote.id,
          emoji: emote.emoji,
          label: emote.label,
          deviceId: device.id,
          iconId: device.iconId,
          teamId: device.teamId,
          timestamp: Date.now(),
        });
        ack?.({ ok: true });
      } catch (err) {
        handleError(err, ack);
      }
    });

    socket.on('disconnect', () => {
      const { roomCode, role, deviceId } = socket.data;
      if (!roomCode) return;
      const room = roomManager.getRoom(roomCode);
      if (!room) return;

      if (role === 'STREAM_RENDERER') {
        if (rendererSockets.get(roomCode)?.id === socket.id) {
          rendererSockets.delete(roomCode);
        }
      } else if (role === 'TV') {
        if (tvSockets.get(roomCode)?.id === socket.id) {
          tvSockets.delete(roomCode);
          room.tvConnected = false;
          roomManager.notifyUpdate(roomCode);
        }
      } else if (deviceId) {
        const key = deviceKey(roomCode, deviceId);
        if (deviceSockets.get(key)?.id === socket.id) {
          deviceSockets.delete(key);
          const dev = room.devices[deviceId];
          if (dev) {
            dev.connected = false;
            dev.lastSeenAt = Date.now();
            roomManager.notifyUpdate(roomCode);
          }
        }
      }
    });
  });

  return io;
}
