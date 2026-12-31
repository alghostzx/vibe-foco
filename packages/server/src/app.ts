import fs from 'node:fs';
import path from 'node:path';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { ServerConfig } from './config.js';
import { registerAdminRoutes } from './http/adminRoutes.js';
import { registerPublicRoutes } from './http/routes.js';
import { AudioCatalog } from './services/audioCatalog.js';
import { ImageCatalog } from './services/imageCatalog.js';
import { CollectionManager } from './services/imageFactory/collectionManager.js';
import { ImageFactoryService } from './services/imageFactory/factoryService.js';
import { GeminiClient } from './services/imageFactory/geminiClient.js';
import { ImageProcessor } from './services/imageProcessor.js';
import { RoomManager } from './services/roomManager.js';
import { attachSocketGateway } from './socket/gateway.js';
import { SqliteRoomStore } from './storage/sqliteStore.js';
import { resolveAncientTvRedirect } from './utils/ancientBrowser.js';

export interface AppInstance {
  fastify: FastifyInstance;
  io: ReturnType<typeof attachSocketGateway>;
  roomManager: RoomManager;
  imageCatalog: ImageCatalog;
  audioCatalog: AudioCatalog;
  imageProcessor: ImageProcessor;
  collectionManager: CollectionManager;
  imageFactory: ImageFactoryService;
  store: SqliteRoomStore;
  close: () => Promise<void>;
}

export async function buildApp(config: ServerConfig): Promise<AppInstance> {
  const fastify = Fastify({
    logger: config.nodeEnv !== 'test',
    trustProxy:
      config.trustProxy > 0
        ? (_address: string, hop: number) => hop <= config.trustProxy
        : false,
    bodyLimit: 128 * 1024, // 128 KB body limit (supports edited ScenePlan JSON payloads)
  });

  await fastify.register(cookie);

  await fastify.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:', 'data:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-origin' },
  });

  await fastify.register(cors, {
    origin: config.nodeEnv === 'development' || config.nodeEnv === 'test' ? true : config.appOrigins,
    credentials: true,
  });

  await fastify.register(rateLimit, {
    global: false,
  });

  const store = new SqliteRoomStore(config.dbPath);
  const imageCatalog = new ImageCatalog(config.imagesDir, config.defaultImagesDir);
  const audioCatalog = new AudioCatalog(config.audioDir);
  const imageProcessor = new ImageProcessor(config.imageCacheDir);
  const collectionManager = new CollectionManager(
    imageCatalog,
    imageProcessor,
    config.enableImageWarmup,
  );
  const geminiClient = new GeminiClient({ apiKey: config.geminiApiKey });
  const imageFactory = new ImageFactoryService({
    factoryDir: config.factoryDir,
    geminiClient,
    collectionManager,
    textModel: config.geminiTextModel,
    imageModel: config.geminiImageModel,
  });
  if (config.enableImageWarmup) {
    void imageProcessor.enqueueWarmup(imageCatalog.listEntries());
  }
  const roomManager = new RoomManager(config, store, imageCatalog);
  roomManager.startTtlSweep(5 * 60_000);

  registerPublicRoutes(fastify, roomManager, imageCatalog, imageProcessor, audioCatalog);
  registerAdminRoutes(
    fastify,
    config,
    roomManager,
    imageCatalog,
    imageProcessor,
    collectionManager,
    imageFactory,
  );

  // Serve compiled Vite SPA & Chrome-63-compatible /tv-ancient app when present
  if (fs.existsSync(config.clientDistDir)) {
    const indexHtml = path.join(config.clientDistDir, 'index.html');
    const ancientHtml = path.join(config.clientDistDir, 'tv-ancient', 'index.html');

    const serveAncient = (_req: unknown, reply: import('fastify').FastifyReply) => {
      if (fs.existsSync(ancientHtml)) {
        reply.header('Cache-Control', 'no-cache');
        return reply.type('text/html; charset=utf-8').send(fs.createReadStream(ancientHtml));
      }
      return reply.code(404).send({ error: 'NOT_FOUND' });
    };

    const serveModernOrRedirect = (
      req: import('fastify').FastifyRequest,
      reply: import('fastify').FastifyReply,
    ) => {
      const redirectTo = resolveAncientTvRedirect(req.url, req.headers['user-agent']);
      if (redirectTo && fs.existsSync(ancientHtml)) {
        reply.header('Vary', 'User-Agent');
        reply.header('Cache-Control', 'no-store');
        return reply.redirect(redirectTo);
      }
      if (fs.existsSync(indexHtml)) {
        reply.header('Vary', 'User-Agent');
        reply.header('Cache-Control', 'no-cache');
        return reply.type('text/html; charset=utf-8').send(fs.createReadStream(indexHtml));
      }
      return reply.code(404).send({ error: 'NOT_FOUND' });
    };

    fastify.get('/', serveModernOrRedirect);
    fastify.get('/tv', serveModernOrRedirect);
    fastify.get('/tv/:code', serveModernOrRedirect);
    fastify.get('/tv-ancient', serveAncient);
    fastify.get('/tv-ancient/:code', serveAncient);

    await fastify.register(fastifyStatic, {
      root: config.clientDistDir,
      prefix: '/',
      index: false,
      wildcard: false,
    });

    fastify.setNotFoundHandler((req, reply) => {
      const pathname = (req.url.split('?')[0] || '/');
      if (pathname.startsWith('/api/') || pathname.startsWith('/admin/api/') || pathname.startsWith('/socket.io')) {
        return reply.code(404).send({ error: 'NOT_FOUND', message: 'Endpoint não encontrado.' });
      }
      if (/^\/tv-ancient(?:\/|$)/.test(pathname)) {
        return serveAncient(req, reply);
      }
      return serveModernOrRedirect(req, reply);
    });
  }

  await fastify.ready();
  const io = attachSocketGateway(fastify.server, config, roomManager, imageCatalog);

  const close = async () => {
    imageProcessor.shutdown();
    roomManager.shutdown();
    await io.close();
    await fastify.close();
    store.close();
  };

  return {
    fastify,
    io,
    roomManager,
    imageCatalog,
    audioCatalog,
    imageProcessor,
    collectionManager,
    imageFactory,
    store,
    close,
  };
}
