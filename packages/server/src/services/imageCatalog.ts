import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ImageAsset } from '@vibe-foco/shared';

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
}

function formatImageLabel(filename: string): string {
  const base = path.parse(filename).name;
  const cleaned = base
    .replace(/^\d+[-_\s]*/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!cleaned) return base;
  return cleaned
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function makeStableImageId(filename: string): string {
  const hash = crypto.createHash('sha1').update(filename).digest('hex').slice(0, 10);
  const slug = path
    .parse(filename)
    .name.toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  return slug ? `${slug}-${hash}` : `img-${hash}`;
}

export class ImageCatalog {
  private readonly dir: string;
  private entries = new Map<string, ResolvedImageFile>();
  private orderedAssets: ImageAsset[] = [];

  constructor(imagesDir: string) {
    this.dir = path.resolve(imagesDir);
    this.reload();
  }

  reload(): ImageAsset[] {
    const nextEntries = new Map<string, ResolvedImageFile>();
    const nextAssets: ImageAsset[] = [];

    if (!fs.existsSync(this.dir)) {
      fs.mkdirSync(this.dir, { recursive: true });
    }

    const files = fs
      .readdirSync(this.dir, { withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => d.name)
      .filter((name) => ALLOWED_EXTENSIONS.has(path.extname(name).toLowerCase()))
      .sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));

    for (const filename of files) {
      const ext = path.extname(filename).toLowerCase();
      const mimeType = MIME_BY_EXT[ext];
      if (!mimeType) continue;

      const absolutePath = path.resolve(this.dir, filename);
      // Defense-in-depth path traversal guard
      if (!absolutePath.startsWith(this.dir + path.sep)) continue;

      const id = makeStableImageId(filename);
      const asset: ImageAsset = {
        id,
        filename,
        label: formatImageLabel(filename),
        url: `/api/images/${encodeURIComponent(id)}`,
      };
      nextEntries.set(id, { asset, absolutePath, mimeType });
      nextAssets.push(asset);
    }

    this.entries = nextEntries;
    this.orderedAssets = nextAssets;
    return this.orderedAssets;
  }

  list(): ImageAsset[] {
    return this.orderedAssets;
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
