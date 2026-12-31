import fs from 'node:fs';
import {
  FACTORY_DEFAULT_ROOM_SETTINGS,
  FULL_ALPHABET,
  MAX_HOUSE_RULES_LENGTH,
  MAX_ROUND_SECONDS,
  MAX_WHERE_IS_THRESHOLD,
  MIN_ROUND_SECONDS,
  MIN_WHERE_IS_THRESHOLD,
} from '@vibe-foco/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import sharp from 'sharp';
import { z } from 'zod';
import type { ServerConfig } from '../config.js';
import type { ImageCatalog } from '../services/imageCatalog.js';
import type { CollectionManager } from '../services/imageFactory/collectionManager.js';
import type { ImageFactoryService } from '../services/imageFactory/factoryService.js';
import type { ImageProcessor } from '../services/imageProcessor.js';
import type { RoomManager } from '../services/roomManager.js';
import { generateToken, timingSafeEqualStr } from '../utils/crypto.js';

const ADMIN_COOKIE_NAME = 'vibe_foco_admin_session';

const LoginSchema = z.object({
  password: z.string().min(1).max(256),
});

const CreateCollectionSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

const RenameImageSchema = z.object({
  label: z.string().trim().min(1).max(100),
});

const SuggestSubthemesSchema = z.object({
  theme: z.string().trim().min(1).max(200),
  count: z.coerce.number().int().min(1).max(24).default(6),
});

const GenerateSingleSchema = z.object({
  theme: z.string().trim().min(1).max(300),
  targetCollection: z.string().trim().max(80).optional().nullable(),
});

const ScenePlanPatchSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  archetype: z.enum(['interior', 'cabinet', 'panorama', 'street', 'collage']).optional(),
  settingDescription: z.string().trim().min(1).max(2000).optional(),
  thematicObjects: z.array(z.string().trim().min(1)).max(80).optional(),
  surrealObjects: z.array(z.string().trim().min(1)).max(50).optional(),
  imagePrompt: z.string().trim().min(10).max(8000).optional(),
});

const RegenerateSchema = z.object({
  theme: z.string().trim().min(1).max(300).optional(),
  plan: ScenePlanPatchSchema.optional(),
  regeneratePlan: z.boolean().optional(),
});

const PublishStagingSchema = z.object({
  collectionFolder: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(120).optional(),
});

const StartBatchSchema = z.object({
  name: z.string().trim().min(1).max(80),
  targetCollection: z.string().trim().min(1).max(80),
  themes: z.array(z.string().trim().min(1).max(300)).min(1).max(24),
});

const DefaultRoomSettingsSchema = z.object({
  houseRulesText: z.string().max(MAX_HOUSE_RULES_LENGTH).optional(),
  showRulesReminder: z.boolean().optional(),
  roundDurationSeconds: z.coerce
    .number()
    .int()
    .min(MIN_ROUND_SECONDS)
    .max(MAX_ROUND_SECONDS)
    .optional(),
  scoringMode: z.enum(['total_points', 'round_wins']).optional(),
  wordScoringMode: z.enum(['standard_1_0', 'classic_5_1']).optional(),
  votingModeEnabled: z.boolean().optional(),
  whereIsThreshold: z.coerce
    .number()
    .int()
    .min(MIN_WHERE_IS_THRESHOLD)
    .max(MAX_WHERE_IS_THRESHOLD)
    .optional(),
  showTeamWordsInVotingMode: z.boolean().optional(),
  allowedLetters: z
    .array(z.enum(FULL_ALPHABET as unknown as [string, ...string[]]))
    .min(1)
    .max(FULL_ALPHABET.length)
    .optional(),
});

export function registerAdminRoutes(
  app: FastifyInstance,
  config: ServerConfig,
  roomManager: RoomManager,
  imageCatalog: ImageCatalog,
  imageProcessor: ImageProcessor,
  collectionManager: CollectionManager,
  imageFactory: ImageFactoryService,
): void {
  const validSessions = new Map<string, number>();
  const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

  const sweepExpiredSessions = (now = Date.now()) => {
    for (const [token, expiresAt] of validSessions.entries()) {
      if (expiresAt < now) validSessions.delete(token);
    }
  };

  const isAuthenticated = (req: FastifyRequest): boolean => {
    if (!config.adminPassword) return true;
    const token = req.cookies[ADMIN_COOKIE_NAME];
    if (!token) return false;
    const now = Date.now();
    const expiresAt = validSessions.get(token);
    if (!expiresAt || expiresAt < now) {
      validSessions.delete(token);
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
      sweepExpiredSessions();
      const token = generateToken(32);
      validSessions.set(token, Date.now() + SESSION_TTL_MS);
      reply.setCookie(ADMIN_COOKIE_NAME, token, {
        path: '/admin',
        httpOnly: true,
        sameSite: 'strict',
        secure: req.protocol === 'https',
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
      collectionFolders: collectionManager.listCollectionFolders(),
      imageDetails,
      cache: imageProcessor.getStats(),
      factoryConfigured: imageFactory.isConfigured,
      defaultRoomSettings: roomManager.getDefaultRoomSettings(),
      factoryDefaultRoomSettings: FACTORY_DEFAULT_ROOM_SETTINGS,
    };
  });

  app.get('/admin/api/defaults', { preHandler: requireAdminAuth }, async () => {
    return {
      defaults: roomManager.getDefaultRoomSettings(),
      factoryDefaults: FACTORY_DEFAULT_ROOM_SETTINGS,
    };
  });

  app.put('/admin/api/defaults', { preHandler: requireAdminAuth }, async (req, reply) => {
    const parsed = DefaultRoomSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Configurações padrão inválidas.',
      });
    }
    const defaults = roomManager.updateDefaultRoomSettings(parsed.data);
    return {
      ok: true,
      defaults,
      factoryDefaults: FACTORY_DEFAULT_ROOM_SETTINGS,
    };
  });

  app.post('/admin/api/defaults/reset', { preHandler: requireAdminAuth }, async () => {
    const defaults = roomManager.resetDefaultRoomSettings();
    return {
      ok: true,
      defaults,
      factoryDefaults: FACTORY_DEFAULT_ROOM_SETTINGS,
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
      collectionFolders: collectionManager.listCollectionFolders(),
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

  // =========================================================================
  // Collection & Image Management
  // =========================================================================

  app.post('/admin/api/collections', { preHandler: requireAdminAuth }, async (req, reply) => {
    const parsed = CreateCollectionSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Informe um nome válido para a coleção.',
      });
    }
    const created = collectionManager.createCollection(parsed.data.name);
    return reply.code(201).send({
      ok: true,
      folderName: created.folderName,
      collectionFolders: collectionManager.listCollectionFolders(),
    });
  });

  app.delete<{ Params: { collectionId: string } }>(
    '/admin/api/collections/:collectionId',
    { preHandler: requireAdminAuth },
    async (req, reply) => {
      try {
        const result = collectionManager.deleteCollection(req.params.collectionId);
        if (!result) {
          return reply
            .code(404)
            .send({ error: 'COLLECTION_NOT_FOUND', message: 'Coleção não encontrada.' });
        }
        return {
          ok: true,
          deletedFiles: result.deletedFiles,
          imagesCount: result.mutation.imagesCount,
          collections: imageCatalog.listCollections(),
          collectionFolders: collectionManager.listCollectionFolders(),
        };
      } catch (err) {
        return reply.code(400).send({
          error: 'INVALID_OPERATION',
          message: err instanceof Error ? err.message : 'Erro ao excluir coleção.',
        });
      }
    },
  );

  app.patch<{ Params: { imageId: string } }>(
    '/admin/api/images/:imageId',
    { preHandler: requireAdminAuth },
    async (req, reply) => {
      const parsed = RenameImageSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'INVALID_BODY', message: 'Informe um novo nome válido.' });
      }
      const renamed = collectionManager.renameImage(req.params.imageId, parsed.data.label);
      if (!renamed) {
        return reply
          .code(404)
          .send({ error: 'IMAGE_NOT_FOUND', message: 'Imagem não encontrada.' });
      }
      return {
        ok: true,
        newFilename: renamed.newFilename,
        newId: renamed.newId,
        imagesCount: renamed.mutation.imagesCount,
      };
    },
  );

  app.delete<{ Params: { imageId: string } }>(
    '/admin/api/images/:imageId',
    { preHandler: requireAdminAuth },
    async (req, reply) => {
      const deleted = collectionManager.deleteImage(req.params.imageId);
      if (!deleted) {
        return reply
          .code(404)
          .send({ error: 'IMAGE_NOT_FOUND', message: 'Imagem não encontrada.' });
      }
      return {
        ok: true,
        imagesCount: deleted.imagesCount,
      };
    },
  );

  // =========================================================================
  // AI Image Factory
  // =========================================================================

  app.get('/admin/api/factory/status', { preHandler: requireAdminAuth }, async () => {
    return {
      ...imageFactory.getStatus(),
      collectionFolders: collectionManager.listCollectionFolders(),
    };
  });

  app.post('/admin/api/factory/suggest', { preHandler: requireAdminAuth }, async (req, reply) => {
    if (!imageFactory.isConfigured) {
      return reply.code(503).send({
        error: 'GEMINI_NOT_CONFIGURED',
        message: 'GEMINI_API_KEY não configurada no servidor.',
      });
    }
    const parsed = SuggestSubthemesSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Informe um tema geral e a quantidade de subtemas (1 a 24).',
      });
    }
    try {
      const subthemes = await imageFactory.suggestSubthemes(parsed.data.theme, parsed.data.count);
      return { ok: true, subthemes };
    } catch (err) {
      return reply.code(502).send({
        error: 'GEMINI_ERROR',
        message: err instanceof Error ? err.message : 'Erro ao sugerir subtemas.',
      });
    }
  });

  app.post('/admin/api/factory/generate', { preHandler: requireAdminAuth }, async (req, reply) => {
    if (!imageFactory.isConfigured) {
      return reply.code(503).send({
        error: 'GEMINI_NOT_CONFIGURED',
        message: 'GEMINI_API_KEY não configurada no servidor.',
      });
    }
    const parsed = GenerateSingleSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Informe uma palavra, frase ou tema para gerar a imagem.',
      });
    }
    const item = imageFactory.enqueueSingle({
      theme: parsed.data.theme,
      targetCollection: parsed.data.targetCollection ?? null,
    });
    return reply.code(202).send({ ok: true, item });
  });

  app.post<{ Params: { id: string } }>(
    '/admin/api/factory/staging/:id/regenerate',
    { preHandler: requireAdminAuth },
    async (req, reply) => {
      if (!imageFactory.isConfigured) {
        return reply.code(503).send({
          error: 'GEMINI_NOT_CONFIGURED',
          message: 'GEMINI_API_KEY não configurada no servidor.',
        });
      }
      const parsed = RegenerateSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'INVALID_BODY',
          message: 'Parâmetros de regeneração inválidos.',
        });
      }
      const item = imageFactory.regenerateItem(req.params.id, parsed.data);
      if (!item) {
        return reply
          .code(404)
          .send({ error: 'STAGING_NOT_FOUND', message: 'Item de staging não encontrado.' });
      }
      return reply.code(202).send({ ok: true, item });
    },
  );

  app.get<{ Params: { id: string }; Querystring: { variant?: string } }>(
    '/admin/api/factory/staging/:id/image',
    { preHandler: requireAdminAuth },
    async (req, reply) => {
      const imagePath = imageFactory.getStagingImagePath(req.params.id);
      if (!imagePath) {
        return reply
          .code(404)
          .send({ error: 'IMAGE_NOT_FOUND', message: 'Imagem em staging não encontrada.' });
      }
      reply.header('Cache-Control', 'no-store');
      if (req.query.variant === 'thumb') {
        const thumbBuffer = await sharp(imagePath)
          .resize(480, 480, { fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 82 })
          .toBuffer();
        return reply.type('image/jpeg').send(thumbBuffer);
      }
      return reply.type('image/jpeg').send(fs.createReadStream(imagePath));
    },
  );

  app.post<{ Params: { id: string } }>(
    '/admin/api/factory/staging/:id/publish',
    { preHandler: requireAdminAuth },
    async (req, reply) => {
      const parsed = PublishStagingSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'INVALID_BODY',
          message: 'Informe o nome da coleção de destino.',
        });
      }
      try {
        const result = imageFactory.publishItem(req.params.id, parsed.data);
        return {
          ok: true,
          ...result,
          collections: imageCatalog.listCollections(),
          collectionFolders: collectionManager.listCollectionFolders(),
        };
      } catch (err) {
        return reply.code(400).send({
          error: 'PUBLISH_FAILED',
          message: err instanceof Error ? err.message : 'Erro ao publicar imagem.',
        });
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/admin/api/factory/staging/:id',
    { preHandler: requireAdminAuth },
    async (req, reply) => {
      const removed = imageFactory.discardItem(req.params.id);
      if (!removed) {
        return reply
          .code(404)
          .send({ error: 'STAGING_NOT_FOUND', message: 'Item de staging não encontrado.' });
      }
      return { ok: true };
    },
  );

  app.post('/admin/api/factory/batches', { preHandler: requireAdminAuth }, async (req, reply) => {
    if (!imageFactory.isConfigured) {
      return reply.code(503).send({
        error: 'GEMINI_NOT_CONFIGURED',
        message: 'GEMINI_API_KEY não configurada no servidor.',
      });
    }
    const parsed = StartBatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Informe nome da coleção e pelo menos 1 tema (máx. 24).',
      });
    }
    try {
      const batch = imageFactory.startBatch(parsed.data);
      return reply.code(202).send({ ok: true, batch });
    } catch (err) {
      return reply.code(400).send({
        error: 'BATCH_ERROR',
        message: err instanceof Error ? err.message : 'Erro ao iniciar lote.',
      });
    }
  });

  app.post<{ Params: { id: string } }>(
    '/admin/api/factory/batches/:id/cancel',
    { preHandler: requireAdminAuth },
    async (req, reply) => {
      const cancelled = imageFactory.cancelBatch(req.params.id);
      if (!cancelled) {
        return reply.code(404).send({
          error: 'BATCH_NOT_FOUND',
          message: 'Lote não encontrado ou já finalizado.',
        });
      }
      return { ok: true };
    },
  );

  app.get<{ Params: { imageId: string } }>(
    '/admin/api/factory/metadata/:imageId',
    { preHandler: requireAdminAuth },
    async (req, reply) => {
      const meta = imageFactory.getPublishedMetadata(req.params.imageId);
      if (!meta) {
        return reply.code(404).send({
          error: 'METADATA_NOT_FOUND',
          message: 'Sem metadados de geração para esta imagem.',
        });
      }
      return { ok: true, metadata: meta };
    },
  );
}
