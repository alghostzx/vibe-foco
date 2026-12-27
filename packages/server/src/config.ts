import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  HOST: z.string().default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  APP_ORIGIN: z.string().default('http://localhost:5173'),
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(1),
  DATA_DIR: z.string().default(path.resolve(process.cwd(), '../../data')),
  IMAGES_DIR: z.string().optional(),
  AUDIO_DIR: z.string().optional(),
  IMAGE_CACHE_DIR: z.string().optional(),
  FACTORY_DIR: z.string().optional(),
  DEFAULT_IMAGES_DIR: z.string().optional(),
  ENABLE_IMAGE_WARMUP: z.string().optional(),
  ROOM_TTL_HOURS: z.coerce.number().min(0.01).max(168).default(4),
  MAX_CONCURRENT_ROOMS: z.coerce.number().int().min(1).max(500).default(20),
  MAX_DEVICES_PER_ROOM: z.coerce.number().int().min(2).max(100).default(30),
  ADMIN_PASSWORD: z.string().default(''),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_API_KEY_FILE: z.string().optional(),
  GEMINI_TEXT_MODEL: z.string().default('gemini-4-neon'),
  GEMINI_IMAGE_MODEL: z.string().default('gemini-nano-banana-3'),
  /** Optional GPU remote TV streamer sidecar configuration */
  STREAMER_URL: z.string().optional(),
  STREAMER_SECRET: z.string().optional(),
  STREAM_ENABLED: z.string().optional(),
  STREAM_MAX_CONCURRENT: z.coerce.number().int().min(1).max(4).default(2),
  STREAM_DEFAULT_RESOLUTION: z.enum(['720p', '1080p', '4k']).default('4k'),
  APP_INTERNAL_URL: z.string().optional(),
  CLIENT_DIST_DIR: z.string().optional(),
  /** Optional override for automated tests (shorter countdown/grace/scoring timers) */
  COUNTDOWN_MS: z.coerce.number().int().min(50).max(10000).default(3000),
  GRACE_TIME_MS: z.coerce.number().int().min(50).max(30000).default(5000),
});

export interface ServerConfig {
  port: number;
  host: string;
  nodeEnv: 'development' | 'production' | 'test';
  appOrigins: string[];
  trustProxy: number;
  dataDir: string;
  imagesDir: string;
  audioDir: string;
  imageCacheDir: string;
  factoryDir: string;
  defaultImagesDir?: string;
  enableImageWarmup: boolean;
  dbPath: string;
  roomTtlMs: number;
  maxConcurrentRooms: number;
  maxDevicesPerRoom: number;
  adminPassword: string;
  geminiApiKey: string;
  geminiTextModel: string;
  geminiImageModel: string;
  streamerUrl: string;
  streamerSecret: string;
  streamEnabledDefault: boolean;
  streamMaxConcurrent: number;
  streamDefaultResolution: '720p' | '1080p' | '4k';
  appInternalUrl: string;
  clientDistDir: string;
  countdownMs: number;
  graceTimeMs: number;
}

function resolveGeminiApiKey(
  envKey: string | undefined,
  envKeyFile: string | undefined,
  nodeEnv: string,
): string {
  const direct = envKey?.trim();
  if (direct) return direct;

  const candidates: string[] = [];
  if (envKeyFile?.trim()) {
    candidates.push(path.resolve(envKeyFile.trim()));
  } else if (nodeEnv !== 'test') {
    candidates.push(
      path.resolve(process.cwd(), 'GEMINI_API_KEY'),
      path.resolve(process.cwd(), '../../GEMINI_API_KEY'),
    );
  }

  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const content = fs.readFileSync(filePath, 'utf8').trim();
        if (content) return content;
      }
    } catch {
      // ignore unreadable key file candidates
    }
  }

  return '';
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const parsed = EnvSchema.parse(env);
  const dataDir = path.resolve(parsed.DATA_DIR);
  const imagesDir = parsed.IMAGES_DIR
    ? path.resolve(parsed.IMAGES_DIR)
    : path.join(dataDir, 'images');
  const audioDir = parsed.AUDIO_DIR
    ? path.resolve(parsed.AUDIO_DIR)
    : path.join(dataDir, 'audio');
  const imageCacheDir = parsed.IMAGE_CACHE_DIR
    ? path.resolve(parsed.IMAGE_CACHE_DIR)
    : path.join(dataDir, 'cache', 'images');
  const factoryDir = parsed.FACTORY_DIR
    ? path.resolve(parsed.FACTORY_DIR)
    : path.join(dataDir, 'factory');
  const defaultImagesDir = parsed.DEFAULT_IMAGES_DIR
    ? path.resolve(parsed.DEFAULT_IMAGES_DIR)
    : undefined;
  const enableImageWarmup =
    parsed.ENABLE_IMAGE_WARMUP !== undefined
      ? parsed.ENABLE_IMAGE_WARMUP === 'true' || parsed.ENABLE_IMAGE_WARMUP === '1'
      : parsed.NODE_ENV !== 'test';
  const clientDistDir = parsed.CLIENT_DIST_DIR
    ? path.resolve(parsed.CLIENT_DIST_DIR)
    : path.resolve(process.cwd(), '../client/dist');

  const appOrigins = parsed.APP_ORIGIN.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    port: parsed.PORT,
    host: parsed.HOST,
    nodeEnv: parsed.NODE_ENV,
    appOrigins,
    trustProxy: parsed.TRUST_PROXY,
    dataDir,
    imagesDir,
    audioDir,
    imageCacheDir,
    factoryDir,
    defaultImagesDir,
    enableImageWarmup,
    dbPath: path.join(dataDir, 'vibe-foco.db'),
    roomTtlMs: Math.round(parsed.ROOM_TTL_HOURS * 60 * 60 * 1000),
    maxConcurrentRooms: parsed.MAX_CONCURRENT_ROOMS,
    maxDevicesPerRoom: parsed.MAX_DEVICES_PER_ROOM,
    adminPassword: parsed.ADMIN_PASSWORD.trim(),
    geminiApiKey: resolveGeminiApiKey(
      parsed.GEMINI_API_KEY,
      parsed.GEMINI_API_KEY_FILE,
      parsed.NODE_ENV,
    ),
    geminiTextModel: parsed.GEMINI_TEXT_MODEL.trim(),
    geminiImageModel: parsed.GEMINI_IMAGE_MODEL.trim(),
    streamerUrl: (parsed.STREAMER_URL ?? '').trim().replace(/\/+$/, ''),
    streamerSecret: (parsed.STREAMER_SECRET ?? '').trim(),
    streamEnabledDefault:
      parsed.STREAM_ENABLED !== undefined
        ? parsed.STREAM_ENABLED === 'true' || parsed.STREAM_ENABLED === '1'
        : Boolean((parsed.STREAMER_URL ?? '').trim()),
    streamMaxConcurrent: parsed.STREAM_MAX_CONCURRENT,
    streamDefaultResolution: parsed.STREAM_DEFAULT_RESOLUTION,
    appInternalUrl: (parsed.APP_INTERNAL_URL ?? `http://127.0.0.1:${parsed.PORT}`)
      .trim()
      .replace(/\/+$/, ''),
    clientDistDir,
    countdownMs: parsed.COUNTDOWN_MS,
    graceTimeMs: parsed.GRACE_TIME_MS,
  };
}
