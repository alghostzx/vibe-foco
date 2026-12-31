import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import QRCode from 'qrcode';
import { isValidRoomCode, normalizeRoomCode } from '@vibe-foco/shared';
import { buildRoomPreview, EngineError } from '../engine/gameEngine.js';
import type { AudioCatalog, AudioScene } from '../services/audioCatalog.js';
import type { ImageCatalog } from '../services/imageCatalog.js';
import {
  negotiateImageFormat,
  parseImageVariant,
  type ImageProcessor,
} from '../services/imageProcessor.js';
import type { RoomManager } from '../services/roomManager.js';
import { getServerVersion } from '../utils/version.js';

export function registerPublicRoutes(
  app: FastifyInstance,
  roomManager: RoomManager,
  imageCatalog: ImageCatalog,
  imageProcessor: ImageProcessor,
  audioCatalog?: AudioCatalog,
): void {
  app.get('/health', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    return {
      status: 'ok',
      service: 'vibe-foco',
      version: getServerVersion(),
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

  app.get<{ Params: { code: string } }>(
    '/api/rooms/:code/qr.svg',
    async (req, reply) => {
      const normalized = normalizeRoomCode(req.params.code);
      if (!isValidRoomCode(normalized)) {
        return reply.code(400).send({ error: 'INVALID_CODE', message: 'Código de sala inválido.' });
      }
      const rawProto = String(req.headers['x-forwarded-proto'] ?? req.protocol ?? 'http')
        .split(',')[0]!
        .trim();
      const proto = rawProto === 'https' ? 'https' : 'http';
      const rawHost = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost:3000')
        .split(',')[0]!
        .trim();
      const safeHost = /^[a-zA-Z0-9.:-]+$/.test(rawHost) ? rawHost : 'localhost:3000';
      const joinUrl = `${proto}://${safeHost}/join/${normalized}`;
      const svg = await QRCode.toString(joinUrl, {
        type: 'svg',
        margin: 1,
        width: 280,
        errorCorrectionLevel: 'M',
        color: { dark: '#140724', light: '#FFFFFF' },
      });
      reply.header('Content-Type', 'image/svg+xml; charset=utf-8');
      reply.header('Cache-Control', 'public, max-age=3600');
      return reply.send(svg);
    },
  );

  app.get<{ Params: { id: string }; Querystring: { variant?: string } }>(
    '/api/images/:id',
    async (req, reply) => {
      const resolved = imageCatalog.getById(req.params.id);
      if (!resolved || !fs.existsSync(resolved.absolutePath)) {
        return reply.code(404).send({ error: 'IMAGE_NOT_FOUND', message: 'Imagem não encontrada.' });
      }

      const variant = parseImageVariant(req.query.variant);
      const format = negotiateImageFormat(req.headers.accept);
      const served = await imageProcessor.resolveVariant(resolved, variant, format, 'high');

      reply.header('Vary', 'Accept');
      if (req.headers['if-none-match'] === served.etag) {
        return reply.code(304).send();
      }

      reply.header('Content-Type', served.mimeType);
      reply.header('Content-Length', String(served.sizeBytes));
      reply.header('ETag', served.etag);
      reply.header('Cache-Control', 'public, max-age=3600');
      return reply.send(fs.createReadStream(served.absolutePath));
    },
  );

  app.get('/api/audio/tracks', async () => {
    if (!audioCatalog) {
      return { lobby: [], round: [] };
    }
    return audioCatalog.listAll();
  });

  app.get('/api/audio/credits', async () => {
    if (!audioCatalog) {
      return { creditsText: null, tracks: { lobby: [], round: [] } };
    }
    return {
      creditsText: audioCatalog.readCreditsText(),
      tracks: audioCatalog.listAll(),
    };
  });

  app.get<{ Params: { scene: string; filename: string } }>(
    '/api/audio/:scene/:filename',
    async (req, reply) => {
      if (!audioCatalog) {
        return reply.code(404).send({ error: 'AUDIO_NOT_FOUND', message: 'Áudio não encontrado.' });
      }
      const scene = req.params.scene;
      if (scene !== 'lobby' && scene !== 'round') {
        return reply.code(404).send({ error: 'INVALID_SCENE', message: 'Cena de áudio inválida.' });
      }

      const track = audioCatalog.resolveTrack(scene as AudioScene, req.params.filename);
      if (!track) {
        return reply.code(404).send({ error: 'AUDIO_NOT_FOUND', message: 'Faixa de áudio não encontrada.' });
      }

      const total = track.sizeBytes;
      reply.header('Content-Type', track.mimeType);
      reply.header('Accept-Ranges', 'bytes');
      reply.header('Cache-Control', 'public, max-age=86400');

      const rangeHeader = req.headers.range;
      if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
        if (match) {
          const start = match[1] ? Number.parseInt(match[1], 10) : 0;
          const end = match[2] ? Math.min(total - 1, Number.parseInt(match[2], 10)) : total - 1;
          if (!Number.isNaN(start) && !Number.isNaN(end) && start >= 0 && start <= end && start < total) {
            const chunkSize = end - start + 1;
            reply.code(206);
            reply.header('Content-Range', `bytes ${start}-${end}/${total}`);
            reply.header('Content-Length', String(chunkSize));
            return reply.send(fs.createReadStream(track.absolutePath, { start, end }));
          }
          reply.code(416);
          reply.header('Content-Range', `bytes */${total}`);
          return reply.send();
        }
      }

      reply.header('Content-Length', String(total));
      return reply.send(fs.createReadStream(track.absolutePath));
    },
  );
}
