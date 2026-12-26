import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { ServerConfig } from '../config.js';
import type { ImageCatalog } from '../services/imageCatalog.js';
import type { ImageProcessor } from '../services/imageProcessor.js';
import type { RoomManager } from '../services/roomManager.js';
import { generateToken, timingSafeEqualStr } from '../utils/crypto.js';

const ADMIN_COOKIE_NAME = 'vibe_foco_admin_session';

const LoginSchema = z.object({
  password: z.string().min(1).max(256),
});

export function registerAdminRoutes(
  app: FastifyInstance,
  config: ServerConfig,
  roomManager: RoomManager,
  imageCatalog: ImageCatalog,
  imageProcessor: ImageProcessor,
): void {
  const validSessions = new Map<string, number>();
  const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

  const isAuthenticated = (req: FastifyRequest): boolean => {
    if (!config.adminPassword) return true;
    const token = req.cookies[ADMIN_COOKIE_NAME];
    if (!token) return false;
    const expiresAt = validSessions.get(token);
    if (!expiresAt || expiresAt < Date.now()) {
      if (token) validSessions.delete(token);
      return false;
    }
    return true;
  };

  const requireAdminAuth = async (req: FastifyRequest, reply: FastifyReply) => {
    if (!isAuthenticated(req)) {
      return reply.code(401).send({
        error: 'UNAUTHORIZED',
        message: 'Autenticação necessária para o Painel Admin.',
      });
    }
  };

  app.get('/admin/api/auth-status', async (req) => {
    return {
      passwordRequired: Boolean(config.adminPassword),
      authenticated: isAuthenticated(req),
      remoteUser: (req.headers['remote-user'] as string | undefined) ?? null,
    };
  });

  app.post(
    '/admin/api/login',
    {
      config: {
        rateLimit: {
          max: 5,
          timeWindow: '1 minute',
        },
      },
    },
    async (req, reply) => {
      if (!config.adminPassword) {
        return { ok: true };
      }
      const parsed = LoginSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'INVALID_BODY', message: 'Informe a senha.' });
      }
      if (!timingSafeEqualStr(parsed.data.password, config.adminPassword)) {
        return reply.code(401).send({ error: 'INVALID_CREDENTIALS', message: 'Senha inválida.' });
      }
      const token = generateToken(32);
      validSessions.set(token, Date.now() + SESSION_TTL_MS);
      reply.setCookie(ADMIN_COOKIE_NAME, token, {
        path: '/admin',
        httpOnly: true,
        sameSite: 'strict',
        secure: config.nodeEnv === 'production',
        maxAge: Math.floor(SESSION_TTL_MS / 1000),
      });
      return { ok: true };
    },
  );

  app.post('/admin/api/logout', async (req, reply) => {
    const token = req.cookies[ADMIN_COOKIE_NAME];
    if (token) validSessions.delete(token);
    reply.clearCookie(ADMIN_COOKIE_NAME, { path: '/admin' });
    return { ok: true };
  });

  app.get('/admin/api/status', { preHandler: requireAdminAuth }, async () => {
    roomManager.sweepExpiredRooms();
    const rooms = roomManager.listAdminSummaries();
    const entries = imageCatalog.listEntries();
    const imageDetails = await imageProcessor.getAdminImageDetails(entries);
    return {
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      activeRooms: rooms.length,
      maxConcurrentRooms: config.maxConcurrentRooms,
      roomTtlHours: config.roomTtlMs / (60 * 60 * 1000),
      imagesCount: imageCatalog.list().length,
      imagesDir: imageCatalog.directory,
      images: imageCatalog.list(),
      collections: imageCatalog.listCollections(),
      imageDetails,
      cache: imageProcessor.getStats(),
    };
  });

  app.get('/admin/api/rooms', { preHandler: requireAdminAuth }, async () => {
    roomManager.sweepExpiredRooms();
    return {
      rooms: roomManager.listAdminSummaries(),
      serverNow: Date.now(),
    };
  });

  app.delete<{ Params: { code: string } }>(
    '/admin/api/rooms/:code',
    { preHandler: requireAdminAuth },
    async (req, reply) => {
      const closed = roomManager.closeRoom(
        req.params.code,
        'Sala encerrada pelo administrador do servidor.',
      );
      if (!closed) {
        return reply.code(404).send({ error: 'ROOM_NOT_FOUND', message: 'Sala não encontrada.' });
      }
      return { ok: true, code: req.params.code.toUpperCase() };
    },
  );

  app.post('/admin/api/images/reload', { preHandler: requireAdminAuth }, async () => {
    const images = imageCatalog.reload();
    const entries = imageCatalog.listEntries();
    const orphansRemoved = imageProcessor.cleanupOrphans(entries);
    if (config.enableImageWarmup) {
      void imageProcessor.enqueueWarmup(entries);
    }
    return {
      ok: true,
      imagesCount: images.length,
      orphansRemoved,
      images,
      collections: imageCatalog.listCollections(),
      cache: imageProcessor.getStats(),
    };
  });

  app.post('/admin/api/cache/rebuild', { preHandler: requireAdminAuth }, async () => {
    const entries = imageCatalog.listEntries();
    void imageProcessor.rebuildCache(entries);
    return {
      ok: true,
      cache: imageProcessor.getStats(),
    };
  });
}
