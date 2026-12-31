import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type {
  AdminImageDetail,
  ImageCacheStats,
  ImageVariant,
} from '@vibe-foco/shared';
import type { ResolvedImageFile } from './imageCatalog.js';

export type DerivedVariant = Exclude<ImageVariant, 'original'>;
export type OutputFormat = 'webp' | 'jpeg';

export interface VariantSpec {
  maxEdge: number;
  webpQuality: number;
  jpegQuality: number;
}

export const VARIANT_SPECS: Record<DerivedVariant, VariantSpec> = {
  thumb: { maxEdge: 400, webpQuality: 78, jpegQuality: 80 },
  eco: { maxEdge: 1280, webpQuality: 76, jpegQuality: 80 },
  hd: { maxEdge: 1920, webpQuality: 82, jpegQuality: 84 },
  uhd: { maxEdge: 3840, webpQuality: 85, jpegQuality: 87 },
};

export const ALL_DERIVED_VARIANTS: readonly DerivedVariant[] = ['thumb', 'eco', 'hd', 'uhd'];

/** Supports giant scans up to ~500 megapixels (e.g. 25000x20000) safely via sequentialRead */
export const MAX_INPUT_PIXELS = 500_000_000;

export interface ResolvedVariantFile {
  absolutePath: string;
  mimeType: string;
  sizeBytes: number;
  etag: string;
  variant: ImageVariant;
  format: OutputFormat | 'original';
  fromCache: boolean;
}

interface ImageDimensions {
  width: number;
  height: number;
}

type StorageTierKey = DerivedVariant | 'native';

interface SerialTask {
  key?: string;
  priority: 'high' | 'low';
  run: () => Promise<void>;
  cancel: () => void;
}

function makeSourceSignature(entry: ResolvedImageFile): string {
  return crypto
    .createHash('sha1')
    .update(`${entry.sizeBytes}:${Math.trunc(entry.mtimeMs)}`)
    .digest('hex')
    .slice(0, 10);
}

function makeCacheFilename(id: string, sig: string, tierKey: StorageTierKey, format: OutputFormat): string {
  const ext = format === 'webp' ? 'webp' : 'jpg';
  return `${id}--${sig}--${tierKey}.${ext}`;
}

export function negotiateImageFormat(acceptHeader: string | undefined): OutputFormat {
  if (!acceptHeader) return 'webp';
  return acceptHeader.toLowerCase().includes('image/webp') ? 'webp' : 'jpeg';
}

export function parseImageVariant(raw: string | undefined): ImageVariant {
  if (
    raw === 'thumb' ||
    raw === 'eco' ||
    raw === 'hd' ||
    raw === 'uhd' ||
    raw === 'original'
  ) {
    return raw;
  }
  return 'original';
}

/**
 * High-resolution image derivative processor & persistent disk cache:
 * - Preserves originals untouched in IMAGES_DIR
 * - Stores WebP (and on-demand JPEG fallback) derivatives in IMAGE_CACHE_DIR
 * - Serializes sharp work (concurrency = 1) with sequentialRead + 500MP limit
 * - Deduplicates concurrent on-demand requests (in-flight map)
 * - Never upscales: images smaller than a tier share one "native" WebP derivative
 * - Cleans orphaned cache files on catalog reload and supports background warm-up
 */
export class ImageProcessor {
  private readonly cacheDir: string;
  private readonly metadataCache = new Map<string, ImageDimensions>();
  private readonly inFlight = new Map<string, Promise<ResolvedVariantFile>>();
  private readonly activeTmpFiles = new Set<string>();

  // Serialized priority queue (concurrency = 1 so small containers never OOM)
  private readonly pendingTasks: SerialTask[] = [];
  private workerRunning = false;
  private disposed = false;

  // Warmup progress telemetry
  private warmupRunId = 0;
  private queueTotal = 0;
  private queueProcessed = 0;
  private queuePending = 0;
  private warmupActive = false;
  private lastCompletedAt: number | null = null;

  constructor(cacheDir: string) {
    this.cacheDir = path.resolve(cacheDir);
    fs.mkdirSync(this.cacheDir, { recursive: true });
    // Keep libvips internal memory cache tight for container stability
    sharp.cache({ memory: 48, files: 16, items: 64 });
    sharp.concurrency(1);
  }

  get directory(): string {
    return this.cacheDir;
  }

  private promotePendingTask(key: string): void {
    const idx = this.pendingTasks.findIndex((t) => t.key === key && t.priority === 'low');
    if (idx === -1) return;
    const [task] = this.pendingTasks.splice(idx, 1);
    if (!task) return;
    task.priority = 'high';
    const firstLowIdx = this.pendingTasks.findIndex((t) => t.priority === 'low');
    if (firstLowIdx === -1) this.pendingTasks.push(task);
    else this.pendingTasks.splice(firstLowIdx, 0, task);
  }

  private scheduleSerialized<T>(
    priority: 'high' | 'low',
    work: () => Promise<T>,
    onCancel: () => T,
    key?: string,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const task: SerialTask = {
        key,
        priority,
        run: async () => {
          if (settled) return;
          try {
            const result = await work();
            settled = true;
            resolve(result);
          } catch (err) {
            settled = true;
            reject(err);
          }
        },
        cancel: () => {
          if (settled) return;
          settled = true;
          resolve(onCancel());
        },
      };

      if (priority === 'high') {
        // Insert high-priority HTTP requests ahead of background low-priority tasks
        const firstLowIdx = this.pendingTasks.findIndex((t) => t.priority === 'low');
        if (firstLowIdx === -1) this.pendingTasks.push(task);
        else this.pendingTasks.splice(firstLowIdx, 0, task);
      } else {
        this.pendingTasks.push(task);
      }

      void this.drainQueue();
    });
  }

  private async drainQueue(): Promise<void> {
    if (this.workerRunning) return;
    this.workerRunning = true;
    try {
      while (this.pendingTasks.length > 0 && !this.disposed) {
        const next = this.pendingTasks.shift();
        if (!next) break;
        await next.run();
      }
    } finally {
      this.workerRunning = false;
    }
  }

  async getDimensions(entry: ResolvedImageFile): Promise<ImageDimensions | null> {
    const sig = makeSourceSignature(entry);
    const key = `${entry.asset.id}:${sig}`;
    const cached = this.metadataCache.get(key);
    if (cached) return cached;

    try {
      const meta = await sharp(entry.absolutePath, {
        limitInputPixels: MAX_INPUT_PIXELS,
      }).metadata();
      if (meta.width && meta.height) {
        // Respect EXIF orientation 5..8 swapping width & height
        const swapped = meta.orientation !== undefined && meta.orientation >= 5 && meta.orientation <= 8;
        const dims: ImageDimensions = {
          width: swapped ? meta.height : meta.width,
          height: swapped ? meta.width : meta.height,
        };
        this.metadataCache.set(key, dims);
        entry.asset.width = dims.width;
        entry.asset.height = dims.height;
        return dims;
      }
    } catch {
      // Non-image or tiny dummy test fixture
    }
    return null;
  }

  private resolveStorageTierKey(
    variant: DerivedVariant,
    dims: ImageDimensions | null,
  ): StorageTierKey {
    if (!dims) return variant;
    const maxDim = Math.max(dims.width, dims.height);
    const targetEdge = VARIANT_SPECS[variant].maxEdge;
    // Never upscale: reuse a single "native" derivative for any tier >= original size
    if (maxDim <= targetEdge) {
      return 'native';
    }
    return variant;
  }

  private makeOriginalResult(entry: ResolvedImageFile): ResolvedVariantFile {
    const sig = makeSourceSignature(entry);
    return {
      absolutePath: entry.absolutePath,
      mimeType: entry.mimeType,
      sizeBytes: entry.sizeBytes,
      etag: `"${entry.asset.id}-${sig}-original"`,
      variant: 'original',
      format: 'original',
      fromCache: true,
    };
  }

  async resolveVariant(
    entry: ResolvedImageFile,
    variant: ImageVariant,
    format: OutputFormat,
    priority: 'high' | 'low' = 'high',
  ): Promise<ResolvedVariantFile> {
    if (variant === 'original') {
      return this.makeOriginalResult(entry);
    }

    const sig = makeSourceSignature(entry);
    const dims = await this.getDimensions(entry);
    const storageKey = this.resolveStorageTierKey(variant, dims);
    const cacheName = makeCacheFilename(entry.asset.id, sig, storageKey, format);
    const cachePath = path.join(this.cacheDir, cacheName);
    const mimeType = format === 'webp' ? 'image/webp' : 'image/jpeg';
    const etag = `"${entry.asset.id}-${sig}-${storageKey}-${format}"`;

    // Fast path: already cached on disk
    if (fs.existsSync(cachePath)) {
      try {
        const stat = fs.statSync(cachePath);
        if (stat.size > 0) {
          return {
            absolutePath: cachePath,
            mimeType,
            sizeBytes: stat.size,
            etag,
            variant,
            format,
            fromCache: true,
          };
        }
      } catch {
        // Fall through to regenerate
      }
    }

    // Deduplicate concurrent requests for the exact same derivative
    const inflightKey = `${cacheName}`;
    const existingPromise = this.inFlight.get(inflightKey);
    if (existingPromise) {
      if (priority === 'high') {
        this.promotePendingTask(inflightKey);
      }
      return existingPromise;
    }

    const promise = this.scheduleSerialized(
      priority,
      async (): Promise<ResolvedVariantFile> => {
        // Double-check cache after waiting in queue
        if (fs.existsSync(cachePath)) {
          const stat = fs.statSync(cachePath);
          if (stat.size > 0) {
            return {
              absolutePath: cachePath,
              mimeType,
              sizeBytes: stat.size,
              etag,
              variant,
              format,
              fromCache: true,
            };
          }
        }

        fs.mkdirSync(this.cacheDir, { recursive: true });
        const tmpPath = `${cachePath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
        this.activeTmpFiles.add(tmpPath);

        try {
          let pipeline = sharp(entry.absolutePath, {
            sequentialRead: true,
            limitInputPixels: MAX_INPUT_PIXELS,
          }).rotate();

          if (storageKey !== 'native') {
            const maxEdge = VARIANT_SPECS[storageKey].maxEdge;
            pipeline = pipeline.resize({
              width: maxEdge,
              height: maxEdge,
              fit: 'inside',
              withoutEnlargement: true,
            });
          }

          const spec = storageKey === 'native' ? VARIANT_SPECS.hd : VARIANT_SPECS[storageKey];
          if (format === 'webp') {
            pipeline = pipeline.webp({ quality: spec.webpQuality, effort: 4 });
          } else {
            pipeline = pipeline.jpeg({ quality: spec.jpegQuality, progressive: true, mozjpeg: true });
          }

          await pipeline.toFile(tmpPath);
          fs.renameSync(tmpPath, cachePath);

          const stat = fs.statSync(cachePath);
          return {
            absolutePath: cachePath,
            mimeType,
            sizeBytes: stat.size,
            etag,
            variant,
            format,
            fromCache: false,
          };
        } catch {
          // Clean up temp file if failed and fall back safely to original file
          try {
            if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
          } catch {
            // Ignore cleanup error
          }
          return this.makeOriginalResult(entry);
        } finally {
          this.activeTmpFiles.delete(tmpPath);
        }
      },
      () => this.makeOriginalResult(entry),
      inflightKey,
    ).finally(() => {
      this.inFlight.delete(inflightKey);
    });

    this.inFlight.set(inflightKey, promise);
    return promise;
  }

  /**
   * Removes orphaned or outdated derivative files whose source image ID or
   * size/mtime signature no longer exists in the catalog.
   */
  cleanupOrphans(entries: ResolvedImageFile[]): number {
    if (!fs.existsSync(this.cacheDir)) return 0;

    const validPrefixes = new Set<string>();
    for (const entry of entries) {
      const sig = makeSourceSignature(entry);
      validPrefixes.add(`${entry.asset.id}--${sig}--`);
    }

    let removed = 0;
    for (const name of fs.readdirSync(this.cacheDir)) {
      const fullPath = path.join(this.cacheDir, name);
      if (this.activeTmpFiles.has(fullPath)) continue;
      // Clean stray temp files or files whose prefix is not in validPrefixes
      const isTmp = name.includes('.tmp-');
      let keep = false;
      if (!isTmp) {
        for (const prefix of validPrefixes) {
          if (name.startsWith(prefix)) {
            keep = true;
            break;
          }
        }
      }
      if (!keep) {
        try {
          fs.unlinkSync(fullPath);
          removed += 1;
        } catch {
          // Ignore unlink errors
        }
      }
    }
    return removed;
  }

  /**
   * Starts a non-blocking low-priority background queue generating WebP
   * derivatives across all 4 tiers (thumb, eco, hd, uhd) for every image,
   * skipping already-cached files and deduplicating native-size tiers.
   */
  enqueueWarmup(entries: ResolvedImageFile[]): Promise<void> {
    if (this.disposed) return Promise.resolve();

    this.cleanupOrphans(entries);
    const runId = ++this.warmupRunId;

    // Remove & cleanly settle previously queued low-priority tasks from superseded warmup runs
    for (let i = this.pendingTasks.length - 1; i >= 0; i--) {
      const task = this.pendingTasks[i];
      if (task?.priority === 'low') {
        this.pendingTasks.splice(i, 1);
        task.cancel();
      }
    }

    const totalJobs = entries.length * ALL_DERIVED_VARIANTS.length;
    this.queueTotal = totalJobs;
    this.queueProcessed = 0;
    this.queuePending = totalJobs;
    this.warmupActive = totalJobs > 0;

    if (totalJobs === 0) {
      this.lastCompletedAt = Date.now();
      return Promise.resolve();
    }

    return (async () => {
      // Process thumb for all images first (so mobile pickers & admin browser are instant),
      // then eco, hd, and uhd across the catalog.
      for (const variant of ALL_DERIVED_VARIANTS) {
        for (const entry of entries) {
          if (this.disposed || runId !== this.warmupRunId) return;
          try {
            await this.resolveVariant(entry, variant, 'webp', 'low');
          } catch {
            // Never abort background warmup on a single problematic file
          }
          if (runId !== this.warmupRunId) return;
          this.queueProcessed += 1;
          this.queuePending = Math.max(0, this.queueTotal - this.queueProcessed);
        }
      }

      if (runId === this.warmupRunId) {
        this.warmupActive = false;
        this.queuePending = 0;
        this.lastCompletedAt = Date.now();
      }
    })();
  }

  /**
   * Wipes all cached derivatives and launches a fresh full background rebuild.
   */
  rebuildCache(entries: ResolvedImageFile[]): Promise<void> {
    this.warmupRunId += 1;
    this.metadataCache.clear();

    if (fs.existsSync(this.cacheDir)) {
      for (const name of fs.readdirSync(this.cacheDir)) {
        const fullPath = path.join(this.cacheDir, name);
        if (this.activeTmpFiles.has(fullPath)) continue;
        try {
          fs.unlinkSync(fullPath);
        } catch {
          // Ignore
        }
      }
    }

    return this.enqueueWarmup(entries);
  }

  getStats(): ImageCacheStats {
    let totalFiles = 0;
    let totalBytes = 0;

    if (fs.existsSync(this.cacheDir)) {
      for (const name of fs.readdirSync(this.cacheDir)) {
        if (name.includes('.tmp-')) continue;
        try {
          const stat = fs.statSync(path.join(this.cacheDir, name));
          if (stat.isFile()) {
            totalFiles += 1;
            totalBytes += stat.size;
          }
        } catch {
          // Ignore races during cleanup
        }
      }
    }

    return {
      cacheDir: this.cacheDir,
      totalFiles,
      totalBytes,
      queuePending: this.queuePending,
      queueProcessed: this.queueProcessed,
      queueTotal: this.queueTotal,
      processing: this.warmupActive,
      lastCompletedAt: this.lastCompletedAt,
    };
  }

  /**
   * Returns enriched metadata for Admin Collection Browser: original dimensions,
   * total cached derivative bytes per image, and which tiers are cached.
   */
  async getAdminImageDetails(entries: ResolvedImageFile[]): Promise<AdminImageDetail[]> {
    const cacheFiles = new Map<string, number>();
    if (fs.existsSync(this.cacheDir)) {
      for (const name of fs.readdirSync(this.cacheDir)) {
        if (name.includes('.tmp-')) continue;
        try {
          const stat = fs.statSync(path.join(this.cacheDir, name));
          if (stat.isFile()) cacheFiles.set(name, stat.size);
        } catch {
          // Ignore
        }
      }
    }

    const details: AdminImageDetail[] = [];
    for (const entry of entries) {
      const dims = await this.getDimensions(entry);
      const sig = makeSourceSignature(entry);
      const prefix = `${entry.asset.id}--${sig}--`;

      let cachedBytes = 0;
      const presentStorageKeys = new Set<StorageTierKey>();
      for (const [fname, fsize] of cacheFiles.entries()) {
        if (!fname.startsWith(prefix)) continue;
        cachedBytes += fsize;
        const rest = fname.slice(prefix.length);
        const dotIdx = rest.lastIndexOf('.');
        const tierKey = (dotIdx >= 0 ? rest.slice(0, dotIdx) : rest) as StorageTierKey;
        presentStorageKeys.add(tierKey);
      }

      const cachedVariants: DerivedVariant[] = [];
      for (const variant of ALL_DERIVED_VARIANTS) {
        const storageKey = this.resolveStorageTierKey(variant, dims);
        if (presentStorageKeys.has(storageKey)) {
          cachedVariants.push(variant);
        }
      }

      details.push({
        ...entry.asset,
        width: dims?.width ?? entry.asset.width,
        height: dims?.height ?? entry.asset.height,
        cachedBytes,
        cachedVariants,
      });
    }

    return details;
  }

  shutdown(): void {
    this.disposed = true;
    this.warmupRunId += 1;
    const cancelled = this.pendingTasks.splice(0, this.pendingTasks.length);
    for (const task of cancelled) {
      task.cancel();
    }
    this.warmupActive = false;
    this.queuePending = 0;
  }
}
