import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { ImageCatalog } from './imageCatalog.js';
import { ImageProcessor, negotiateImageFormat, parseImageVariant } from './imageProcessor.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function writeRealPng(filePath: string, width: number, height: number): Promise<void> {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 24, g: 164, b: 158 },
    },
  })
    .png()
    .toFile(filePath);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('ImageProcessor — Thumbnails, Downsample (>4K), Zero-Upscale, Format Negotiation & Cache', () => {
  it('downscales >4K images into thumb/eco/hd/uhd WebP and JPEG fallback without altering originals', async () => {
    const tmp = makeTempDir('vibe-foco-proc-4k-');
    const imgDir = path.join(tmp, 'images');
    const cacheDir = path.join(tmp, 'cache');
    const origPath = path.join(imgDir, 'Coleção-4K', '01-gigante.png');

    await writeRealPng(origPath, 4400, 3300);
    const origStatBefore = fs.statSync(origPath);

    const catalog = new ImageCatalog(imgDir);
    const processor = new ImageProcessor(cacheDir);
    const entry = catalog.listEntries()[0]!;

    try {
      const thumb = await processor.resolveVariant(entry, 'thumb', 'webp');
      const thumbMeta = await sharp(thumb.absolutePath).metadata();
      expect(thumb.mimeType).toBe('image/webp');
      expect(thumbMeta.width).toBe(400);
      expect(thumbMeta.height).toBe(300);

      const eco = await processor.resolveVariant(entry, 'eco', 'webp');
      const ecoMeta = await sharp(eco.absolutePath).metadata();
      expect(ecoMeta.width).toBe(1280);
      expect(ecoMeta.height).toBe(960);

      const hd = await processor.resolveVariant(entry, 'hd', 'webp');
      const hdMeta = await sharp(hd.absolutePath).metadata();
      expect(hdMeta.width).toBe(1920);
      expect(hdMeta.height).toBe(1440);

      const uhd = await processor.resolveVariant(entry, 'uhd', 'webp');
      const uhdMeta = await sharp(uhd.absolutePath).metadata();
      expect(uhdMeta.width).toBe(3840);
      expect(uhdMeta.height).toBe(2880);

      // JPEG fallback for clients without image/webp Accept header
      const jpegThumb = await processor.resolveVariant(entry, 'thumb', 'jpeg');
      expect(jpegThumb.mimeType).toBe('image/jpeg');
      const jpegMeta = await sharp(jpegThumb.absolutePath).metadata();
      expect(jpegMeta.format).toBe('jpeg');
      expect(jpegMeta.width).toBe(400);

      // Original file remains 100% untouched
      const origStatAfter = fs.statSync(origPath);
      expect(origStatAfter.size).toBe(origStatBefore.size);
      expect(origStatAfter.mtimeMs).toBe(origStatBefore.mtimeMs);
    } finally {
      processor.shutdown();
    }
  });

  it('never upscales smaller images and reuses a single native WebP file across higher tiers', async () => {
    const tmp = makeTempDir('vibe-foco-proc-native-');
    const imgDir = path.join(tmp, 'images');
    const cacheDir = path.join(tmp, 'cache');
    await writeRealPng(path.join(imgDir, 'Demo', '01-media.png'), 1400, 1050);

    const catalog = new ImageCatalog(imgDir);
    const processor = new ImageProcessor(cacheDir);
    const entry = catalog.listEntries()[0]!;

    try {
      const [hdA, uhdA, hdConcurrent] = await Promise.all([
        processor.resolveVariant(entry, 'hd', 'webp'),
        processor.resolveVariant(entry, 'uhd', 'webp'),
        processor.resolveVariant(entry, 'hd', 'webp'),
      ]);

      // Both hd (1920) and uhd (3840) share the EXACT same native 1400x1050 WebP file!
      expect(hdA.absolutePath).toBe(uhdA.absolutePath);
      expect(hdA.absolutePath).toBe(hdConcurrent.absolutePath);
      const meta = await sharp(hdA.absolutePath).metadata();
      expect(meta.width).toBe(1400);
      expect(meta.height).toBe(1050);

      // Only 1 file was created on disk for both tiers
      expect(fs.readdirSync(cacheDir)).toHaveLength(1);
    } finally {
      processor.shutdown();
    }
  });

  it('runs background warmup, cleans orphans on deletion/update, and rebuilds cache cleanly', async () => {
    const tmp = makeTempDir('vibe-foco-proc-warm-');
    const imgDir = path.join(tmp, 'images');
    const cacheDir = path.join(tmp, 'cache');
    const f1 = path.join(imgDir, 'Demo', '01-cena.png');
    const f2 = path.join(imgDir, 'Demo', '02-cena.png');
    await writeRealPng(f1, 1600, 1200);
    await writeRealPng(f2, 800, 600);

    const catalog = new ImageCatalog(imgDir);
    const processor = new ImageProcessor(cacheDir);

    try {
      await processor.enqueueWarmup(catalog.listEntries());
      const stats = processor.getStats();
      expect(stats.processing).toBe(false);
      expect(stats.queueProcessed).toBe(8); // 2 images * 4 tiers
      expect(stats.totalFiles).toBeGreaterThanOrEqual(4);
      expect(stats.totalBytes).toBeGreaterThan(0);

      const details = await processor.getAdminImageDetails(catalog.listEntries());
      expect(details).toHaveLength(2);
      expect(details[0]?.width).toBe(1600);
      expect(details[0]?.height).toBe(1200);
      expect(details[0]?.cachedVariants).toEqual(['thumb', 'eco', 'hd', 'uhd']);

      // Delete second image -> reload + cleanupOrphans removes its cached files
      fs.unlinkSync(f2);
      catalog.reload();
      const removed = processor.cleanupOrphans(catalog.listEntries());
      expect(removed).toBeGreaterThan(0);

      // Rebuild wipes and regenerates only for remaining image
      await processor.rebuildCache(catalog.listEntries());
      const rebuiltStats = processor.getStats();
      expect(rebuiltStats.queueTotal).toBe(4);
      expect(rebuiltStats.totalFiles).toBe(3); // thumb (400), eco (1280), native (1600 shared by hd/uhd)
    } finally {
      processor.shutdown();
    }
  });

  it('serves negotiated WebP/JPEG variants with ETag/304/Vary and exposes Admin cache & rebuild endpoints', async () => {
    expect(negotiateImageFormat('image/avif,image/webp,*/*')).toBe('webp');
    expect(negotiateImageFormat('image/jpeg,image/png,*/*')).toBe('jpeg');
    expect(parseImageVariant('thumb')).toBe('thumb');
    expect(parseImageVariant('invalid')).toBe('original');

    const tmp = makeTempDir('vibe-foco-proc-http-');
    const imgDir = path.join(tmp, 'images');
    const cacheDir = path.join(tmp, 'cache');
    await writeRealPng(path.join(imgDir, 'Demo', '01-teste.png'), 1600, 1200);

    const cfg = loadConfig({
      NODE_ENV: 'test',
      PORT: '0',
      DATA_DIR: tmp,
      IMAGES_DIR: imgDir,
      IMAGE_CACHE_DIR: cacheDir,
      ENABLE_IMAGE_WARMUP: 'false',
    });

    const app = await buildApp(cfg);
    try {
      const img = app.imageCatalog.list()[0]!;
      expect(img.thumbUrl).toBe(`${img.url}?variant=thumb`);

      const webpRes = await app.fastify.inject({
        method: 'GET',
        url: `${img.url}?variant=thumb`,
        headers: { accept: 'image/webp,*/*' },
      });
      expect(webpRes.statusCode).toBe(200);
      expect(webpRes.headers['content-type']).toBe('image/webp');
      expect(webpRes.headers['vary']).toContain('Accept');
      expect(Number(webpRes.headers['content-length'])).toBeGreaterThan(0);

      const notMod = await app.fastify.inject({
        method: 'GET',
        url: `${img.url}?variant=thumb`,
        headers: {
          accept: 'image/webp,*/*',
          'if-none-match': String(webpRes.headers['etag']),
        },
      });
      expect(notMod.statusCode).toBe(304);

      const jpegRes = await app.fastify.inject({
        method: 'GET',
        url: `${img.url}?variant=eco`,
        headers: { accept: 'image/jpeg,*/*' },
      });
      expect(jpegRes.statusCode).toBe(200);
      expect(jpegRes.headers['content-type']).toBe('image/jpeg');

      // Admin status returns cache telemetry & imageDetails with dimensions
      const adminStatus = await app.fastify.inject({ method: 'GET', url: '/admin/api/status' });
      expect(adminStatus.statusCode).toBe(200);
      const body = adminStatus.json();
      expect(body.cache.totalFiles).toBe(2);
      expect(body.imageDetails[0].width).toBe(1600);
      expect(body.imageDetails[0].height).toBe(1200);

      const rebuildRes = await app.fastify.inject({
        method: 'POST',
        url: '/admin/api/cache/rebuild',
      });
      expect(rebuildRes.statusCode).toBe(200);
      expect(rebuildRes.json().ok).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('settles cancelled low-priority warmup tasks cleanly without leaking inFlight or deadlocking high-priority requests', async () => {
    const tmp = makeTempDir('vibe-foco-proc-cancel-');
    const imgDir = path.join(tmp, 'images');
    const cacheDir = path.join(tmp, 'cache');
    await writeRealPng(path.join(imgDir, 'Demo', '01-a.png'), 1600, 1200);
    await writeRealPng(path.join(imgDir, 'Demo', '02-b.png'), 1600, 1200);
    await writeRealPng(path.join(imgDir, 'Demo', '03-c.png'), 1600, 1200);

    const catalog = new ImageCatalog(imgDir);
    const processor = new ImageProcessor(cacheDir);
    try {
      const entries = catalog.listEntries();
      const run1 = processor.enqueueWarmup(entries);
      // Immediately supersede run1 while low-priority tasks are queued
      const run2 = processor.enqueueWarmup(entries);
      await Promise.all([run1, run2]);

      const served = await processor.resolveVariant(entries[0]!, 'thumb', 'webp', 'high');
      expect(served.variant).toBe('thumb');
      expect(fs.existsSync(served.absolutePath)).toBe(true);
    } finally {
      processor.shutdown();
    }
  });
});
