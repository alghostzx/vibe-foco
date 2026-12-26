import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_DEMO_COLLECTION_FOLDER,
  groupImagesByCollection,
  LOOSE_IMAGES_COLLECTION_ID,
  LOOSE_IMAGES_COLLECTION_NAME,
  type ImageAsset,
  type ImageCollectionGroup,
} from '@vibe-foco/shared';

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export interface ResolvedImageFile {
  asset: ImageAsset;
  absolutePath: string;
  mimeType: string;
  sizeBytes: number;
  mtimeMs: number;
}

export function formatImageLabel(filename: string): string {
  const base = path.parse(filename).name;
  const cleaned = base
    .replace(/^\d+[-_\s]*/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!cleaned) return base;
  return cleaned
    .split(' ')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function formatCollectionName(folderPosix: string): string {
  return folderPosix
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      const cleaned = segment.replace(/[-_]+/g, ' ').trim();
      if (!cleaned) return segment;
      // Preserve intentional mixed casing (e.g. "Coleção de Demonstração", "Coletânia Onde Está Wally")
      const hasUpper = cleaned !== cleaned.toLowerCase();
      if (hasUpper) return cleaned;
      return cleaned
        .split(' ')
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    })
    .join(' / ');
}

function makeStableCollectionId(folderPosix: string): string {
  const hash = crypto.createHash('sha1').update(folderPosix).digest('hex').slice(0, 8);
  const slug = folderPosix
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  return slug ? `${slug}-${hash}` : `col-${hash}`;
}

function makeStableImageId(relativePosixPath: string): string {
  const hash = crypto.createHash('sha1').update(relativePosixPath).digest('hex').slice(0, 10);
  const slug = path.posix
    .parse(relativePosixPath)
    .name.normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  return slug ? `${slug}-${hash}` : `img-${hash}`;
}

function copyDirRecursive(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile() && ALLOWED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      if (!fs.existsSync(destPath)) {
        fs.copyFileSync(srcPath, destPath);
      }
    }
  }
}

export class ImageCatalog {
  private readonly dir: string;
  private readonly defaultSeedDir: string | null;
  private entries = new Map<string, ResolvedImageFile>();
  private orderedAssets: ImageAsset[] = [];

  constructor(imagesDir: string, defaultSeedDir?: string) {
    this.dir = path.resolve(imagesDir);
    this.defaultSeedDir = defaultSeedDir ? path.resolve(defaultSeedDir) : null;
    this.seedIfEmpty();
    this.reload();
  }

  /**
   * When the image library directory is completely empty (e.g. a freshly mounted
   * empty Docker volume), seed the default demo scenes inside Coleção-de-Demonstração.
   */
  private seedIfEmpty(): void {
    if (!fs.existsSync(this.dir)) {
      fs.mkdirSync(this.dir, { recursive: true });
    }
    if (!this.defaultSeedDir || this.defaultSeedDir === this.dir) return;
    if (!fs.existsSync(this.defaultSeedDir)) return;

    const existingEntries = fs
      .readdirSync(this.dir, { withFileTypes: true })
      .filter((d) => !d.name.startsWith('.'));
    if (existingEntries.length > 0) return;

    const demoSubdir = path.join(this.defaultSeedDir, DEFAULT_DEMO_COLLECTION_FOLDER);
    if (fs.existsSync(demoSubdir) && fs.statSync(demoSubdir).isDirectory()) {
      copyDirRecursive(demoSubdir, path.join(this.dir, DEFAULT_DEMO_COLLECTION_FOLDER));
    } else {
      // Fallback: place loose seed images directly into Coleção-de-Demonstração
      copyDirRecursive(this.defaultSeedDir, path.join(this.dir, DEFAULT_DEMO_COLLECTION_FOLDER));
    }
  }

  private collectImageFiles(currentDir: string, relPrefixPosix: string): Array<{
    absolutePath: string;
    filename: string;
    relativePosixPath: string;
    folderPosix: string;
  }> {
    const collected: Array<{
      absolutePath: string;
      filename: string;
      relativePosixPath: string;
      folderPosix: string;
    }> = [];

    const dirEntries = fs
      .readdirSync(currentDir, { withFileTypes: true })
      .filter((d) => !d.name.startsWith('.'))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }));

    for (const entry of dirEntries) {
      const absolutePath = path.resolve(currentDir, entry.name);
      // Defense-in-depth path traversal guard
      if (!absolutePath.startsWith(this.dir + path.sep)) continue;

      const relPosix = relPrefixPosix ? `${relPrefixPosix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        collected.push(...this.collectImageFiles(absolutePath, relPosix));
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!ALLOWED_EXTENSIONS.has(ext)) continue;
        collected.push({
          absolutePath,
          filename: entry.name,
          relativePosixPath: relPosix,
          folderPosix: relPrefixPosix || '.',
        });
      }
    }

    return collected;
  }

  reload(): ImageAsset[] {
    const nextEntries = new Map<string, ResolvedImageFile>();
    const rawAssets: ImageAsset[] = [];

    if (!fs.existsSync(this.dir)) {
      fs.mkdirSync(this.dir, { recursive: true });
    }

    const files = this.collectImageFiles(this.dir, '');

    for (const item of files) {
      const ext = path.extname(item.filename).toLowerCase();
      const mimeType = MIME_BY_EXT[ext];
      if (!mimeType) continue;

      let stat: fs.Stats;
      try {
        stat = fs.statSync(item.absolutePath);
      } catch {
        continue;
      }

      const isLoose = item.folderPosix === '.';
      const collectionId = isLoose
        ? LOOSE_IMAGES_COLLECTION_ID
        : makeStableCollectionId(item.folderPosix);
      const collectionName = isLoose
        ? LOOSE_IMAGES_COLLECTION_NAME
        : formatCollectionName(item.folderPosix);

      const id = makeStableImageId(item.relativePosixPath);
      const baseUrl = `/api/images/${encodeURIComponent(id)}`;
      const asset: ImageAsset = {
        id,
        filename: item.filename,
        label: formatImageLabel(item.filename),
        url: baseUrl,
        thumbUrl: `${baseUrl}?variant=thumb`,
        collectionId,
        collectionName,
        sizeBytes: stat.size,
      };
      nextEntries.set(id, {
        asset,
        absolutePath: item.absolutePath,
        mimeType,
        sizeBytes: stat.size,
        mtimeMs: stat.mtimeMs,
      });
      rawAssets.push(asset);
    }

    // Order consistently by collection (named folders sorted pt-BR, Imagens Avulsas last) then filename
    const grouped = groupImagesByCollection(rawAssets);
    const ordered: ImageAsset[] = [];
    for (const group of grouped) {
      group.images.sort((a, b) => a.filename.localeCompare(b.filename, 'pt-BR', { numeric: true }));
      ordered.push(...group.images);
    }

    this.entries = nextEntries;
    this.orderedAssets = ordered;
    return this.orderedAssets;
  }

  list(): ImageAsset[] {
    return this.orderedAssets;
  }

  listEntries(): ResolvedImageFile[] {
    const ordered: ResolvedImageFile[] = [];
    for (const asset of this.orderedAssets) {
      const entry = this.entries.get(asset.id);
      if (entry) ordered.push(entry);
    }
    return ordered;
  }

  listCollections(): ImageCollectionGroup[] {
    return groupImagesByCollection(this.orderedAssets);
  }

  getById(id: string): ResolvedImageFile | undefined {
    return this.entries.get(id);
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  get directory(): string {
    return this.dir;
  }
}
