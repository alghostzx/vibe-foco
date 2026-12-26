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
  IMAGE_CACHE_DIR: z.string().optional(),
  DEFAULT_IMAGES_DIR: z.string().optional(),
  ENABLE_IMAGE_WARMUP: z.string().optional(),
  ROOM_TTL_HOURS: z.coerce.number().min(0.01).max(168).default(4),
  MAX_CONCURRENT_ROOMS: z.coerce.number().int().min(1).max(500).default(20),
  MAX_DEVICES_PER_ROOM: z.coerce.number().int().min(2).max(100).default(30),
  ADMIN_PASSWORD: z.string().default(''),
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
  imageCacheDir: string;
  defaultImagesDir?: string;
  enableImageWarmup: boolean;
  dbPath: string;
  roomTtlMs: number;
  maxConcurrentRooms: number;
  maxDevicesPerRoom: number;
  adminPassword: string;
  clientDistDir: string;
  countdownMs: number;
  graceTimeMs: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const parsed = EnvSchema.parse(env);
  const dataDir = path.resolve(parsed.DATA_DIR);
  const imagesDir = parsed.IMAGES_DIR
    ? path.resolve(parsed.IMAGES_DIR)
    : path.join(dataDir, 'images');
  const imageCacheDir = parsed.IMAGE_CACHE_DIR
    ? path.resolve(parsed.IMAGE_CACHE_DIR)
    : path.join(dataDir, 'cache', 'images');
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
    imageCacheDir,
    defaultImagesDir,
    enableImageWarmup,
    dbPath: path.join(dataDir, 'vibe-foco.db'),
    roomTtlMs: Math.round(parsed.ROOM_TTL_HOURS * 60 * 60 * 1000),
    maxConcurrentRooms: parsed.MAX_CONCURRENT_ROOMS,
    maxDevicesPerRoom: parsed.MAX_DEVICES_PER_ROOM,
    adminPassword: parsed.ADMIN_PASSWORD.trim(),
    clientDistDir,
    countdownMs: parsed.COUNTDOWN_MS,
    graceTimeMs: parsed.GRACE_TIME_MS,
  };
}
