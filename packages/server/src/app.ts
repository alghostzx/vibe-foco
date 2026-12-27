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
import { attachStreamWsProxy } from './http/streamWsProxy.js';
import { AudioCatalog } from './services/audioCatalog.js';
import { ImageCatalog } from './services/imageCatalog.js';
import { CollectionManager } from './services/imageFactory/collectionManager.js';
import { ImageFactoryService } from './services/imageFactory/factoryService.js';
import { GeminiClient } from './services/imageFactory/geminiClient.js';
import { ImageProcessor } from './services/imageProcessor.js';
import { RoomManager } from './services/roomManager.js';
import { StreamCoordinator } from './services/streamCoordinator.js';
import { attachSocketGateway } from './socket/gateway.js';
import { SqliteRoomStore } from './storage/sqliteStore.js';

export interface AppInstance {
  fastify: FastifyInstance;
  io: ReturnType<typeof attachSocketGateway>;
  roomManager: RoomManager;
  imageCatalog: ImageCatalog;
  audioCatalog: AudioCatalog;
  imageProcessor: ImageProcessor;
  collectionManager: CollectionManager;
  imageFactory: ImageFactoryService;
  streamCoordinator: StreamCoordinator;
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
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        // Do not force HTTPS on internal Docker HTTP (vibe-foco:3000) used by the GPU streamer;
        // public traffic is already redirected to HTTPS by Nginx.
        upgradeInsecureRequests: null,
      },
    },
    hsts: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
  });

  const allowedOrigins = Array.from(
    new Set([...config.appOrigins, config.appInternalUrl].filter(Boolean)),
  );

  await fastify.register(cors, {
    origin: config.nodeEnv === 'development' || config.nodeEnv === 'test' ? true : allowedOrigins,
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
  const streamCoordinator = new StreamCoordinator(config, store);
  if (config.nodeEnv !== 'test') {
    streamCoordinator.startPolling(3000);
  }

  registerPublicRoutes(fastify, roomManager, imageCatalog, imageProcessor, audioCatalog);
  registerAdminRoutes(
    fastify,
    config,
    roomManager,
    imageCatalog,
    imageProcessor,
    collectionManager,
    imageFactory,
    streamCoordinator,
  );

  // Serve compiled Vite SPA when present
  if (fs.existsSync(config.clientDistDir)) {
    await fastify.register(fastifyStatic, {
      root: config.clientDistDir,
      prefix: '/',
      wildcard: false,
    });

    fastify.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/admin/api/') || req.url.startsWith('/socket.io')) {
        return reply.code(404).send({ error: 'NOT_FOUND', message: 'Endpoint não encontrado.' });
      }
      const indexHtml = path.join(config.clientDistDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        return reply.type('text/html; charset=utf-8').send(fs.createReadStream(indexHtml));
      }
      return reply.code(404).send({ error: 'NOT_FOUND' });
    });
  }

  await fastify.ready();
  const io = attachSocketGateway(
    fastify.server,
    config,
    roomManager,
    imageCatalog,
    streamCoordinator,
  );
  const streamWss = attachStreamWsProxy(fastify.server, roomManager, streamCoordinator);

  const close = async () => {
    streamCoordinator.shutdown();
    streamWss.close();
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
    streamCoordinator,
    store,
    close,
  };
}
