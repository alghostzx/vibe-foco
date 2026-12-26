import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { isValidRoomCode, normalizeRoomCode } from '@vibe-foco/shared';
import { buildRoomPreview, EngineError } from '../engine/gameEngine.js';
import type { ImageCatalog } from '../services/imageCatalog.js';
import type { RoomManager } from '../services/roomManager.js';

export function registerPublicRoutes(
  app: FastifyInstance,
  roomManager: RoomManager,
  imageCatalog: ImageCatalog,
): void {
  app.get('/health', async () => {
    return {
      status: 'ok',
      service: 'vibe-foco',
      imagesLoaded: imageCatalog.list().length,
      timestamp: Date.now(),
    };
  });

  app.post(
    '/api/rooms',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (_req, reply) => {
      try {
        const room = roomManager.createRoom();
        return reply.code(201).send({
          code: room.code,
          tvToken: room.tvToken,
        });
      } catch (err) {
        if (err instanceof EngineError) {
          return reply.code(429).send({ error: err.code, message: err.message });
        }
        throw err;
      }
    },
  );

  app.get<{ Params: { code: string } }>(
    '/api/rooms/:code/preview',
    {
      config: {
        rateLimit: {
          max: 15,
          timeWindow: '1 minute',
        },
      },
    },
    async (req, reply) => {
      const normalized = normalizeRoomCode(req.params.code);
      if (!isValidRoomCode(normalized)) {
        return reply.code(400).send({
          exists: false,
          code: normalized,
          error: 'INVALID_CODE',
          message: 'Código de sala inválido. Use os 6 caracteres exibidos na TV.',
        });
      }
      const room = roomManager.getRoom(normalized);
      if (!room) {
        return reply.code(404).send(buildRoomPreview(undefined, normalized));
      }
      return buildRoomPreview(room, normalized);
    },
  );

  app.get<{ Params: { id: string } }>('/api/images/:id', async (req, reply) => {
    const resolved = imageCatalog.getById(req.params.id);
    if (!resolved || !fs.existsSync(resolved.absolutePath)) {
      return reply.code(404).send({ error: 'IMAGE_NOT_FOUND', message: 'Imagem não encontrada.' });
    }
    const stat = fs.statSync(resolved.absolutePath);
    const etag = `"${resolved.asset.id}-${stat.size}-${Math.trunc(stat.mtimeMs)}"`;
    if (req.headers['if-none-match'] === etag) {
      return reply.code(304).send();
    }
    reply.header('Content-Type', resolved.mimeType);
    reply.header('Content-Length', String(stat.size));
    reply.header('ETag', etag);
    reply.header('Cache-Control', 'public, max-age=3600');
    return reply.send(fs.createReadStream(resolved.absolutePath));
  });
}
