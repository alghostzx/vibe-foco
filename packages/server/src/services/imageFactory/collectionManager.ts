import fs from 'node:fs';
import path from 'node:path';
import { LOOSE_IMAGES_COLLECTION_ID } from '@vibe-foco/shared';
import type { ImageCatalog } from '../imageCatalog.js';
import type { ImageProcessor } from '../imageProcessor.js';

/**
 * Sanitizes a human-readable Portuguese name into a safe filesystem folder or filename stem.
 * Preserves Portuguese accents/letters while blocking path separators and control characters.
 */
export function sanitizeFilesystemName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\p{Cc}/gu, ' ')
    .replace(/[<>:"/\\|?*]/g, ' ')
    .replace(/\.+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);

  return cleaned || 'Sem-Nome';
}

export interface CollectionMutationResult {
  imagesCount: number;
  orphansRemoved: number;
}

export class CollectionManager {
  constructor(
    private readonly imageCatalog: ImageCatalog,
    private readonly imageProcessor: ImageProcessor,
    private readonly enableWarmup: boolean,
  ) {}

  private assertInsideImagesDir(targetPath: string): string {
    const root = path.resolve(this.imageCatalog.directory);
    const resolved = path.resolve(targetPath);
    if (!resolved.startsWith(root + path.sep)) {
      throw new Error('Caminho inválido fora do diretório de imagens.');
    }
    return resolved;
  }

  private reloadAndWarmup(): CollectionMutationResult {
    const images = this.imageCatalog.reload();
    const entries = this.imageCatalog.listEntries();
    const orphansRemoved = this.imageProcessor.cleanupOrphans(entries);
    if (this.enableWarmup) {
      void this.imageProcessor.enqueueWarmup(entries);
    }
    return { imagesCount: images.length, orphansRemoved };
  }

  /**
   * Resolves the filesystem directory for an existing collectionId (if any) or creates a folder name.
   */
  resolveCollectionFolderById(collectionId: string): string | null {
    if (collectionId === LOOSE_IMAGES_COLLECTION_ID) return null;
    const entries = this.imageCatalog.listEntries();
    const match = entries.find((e) => e.asset.collectionId === collectionId);
    if (!match) return null;
    const rel = path.relative(this.imageCatalog.directory, path.dirname(match.absolutePath));
    return rel && !rel.startsWith('..') ? rel : null;
  }

  /**
   * Lists all subdirectory folder names under IMAGES_DIR (including empty collections).
   */
  listCollectionFolders(): Array<{ folderName: string; displayName: string }> {
    const root = this.imageCatalog.directory;
    if (!fs.existsSync(root)) return [];
    return fs
      .readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }))
      .map((d) => ({
        folderName: d.name,
        displayName: d.name.replace(/[-_]+/g, ' ').trim(),
      }));
  }

  createCollection(name: string): { folderName: string; absolutePath: string } {
    const folderName = sanitizeFilesystemName(name);
    const absolutePath = this.assertInsideImagesDir(
      path.join(this.imageCatalog.directory, folderName),
    );
    fs.mkdirSync(absolutePath, { recursive: true });
    return { folderName, absolutePath };
  }

  /**
   * Computes the next numbered filename (e.g. 01-Tema.jpg, 02-Outro.jpg) inside a collection folder.
   */
  computeNextImageFilename(folderName: string, title: string, ext = '.jpg'): string {
    const safeFolder = sanitizeFilesystemName(folderName);
    const dirPath = this.assertInsideImagesDir(
      path.join(this.imageCatalog.directory, safeFolder),
    );
    fs.mkdirSync(dirPath, { recursive: true });

    let maxNum = 0;
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      if (!entry.isFile() || entry.name.startsWith('.')) continue;
      const m = entry.name.match(/^(\d+)[-_.\s]/);
      if (m?.[1]) {
        const n = Number.parseInt(m[1], 10);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    }

    const stem = sanitizeFilesystemName(title);
    let nextNum = maxNum + 1;
    let candidate = `${String(nextNum).padStart(2, '0')}-${stem}${ext}`;
    while (fs.existsSync(path.join(dirPath, candidate))) {
      nextNum += 1;
      candidate = `${String(nextNum).padStart(2, '0')}-${stem}${ext}`;
    }
    return candidate;
  }

  saveImageToCollection(
    folderName: string,
    title: string,
    jpegBuffer: Buffer,
  ): {
    folderName: string;
    filename: string;
    absolutePath: string;
    imageId: string;
    collectionId: string;
    mutation: CollectionMutationResult;
  } {
    const { folderName: safeFolder, absolutePath: dirPath } = this.createCollection(folderName);
    const filename = this.computeNextImageFilename(safeFolder, title, '.jpg');
    const absolutePath = this.assertInsideImagesDir(path.join(dirPath, filename));
    const tmpPath = `${absolutePath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmpPath, jpegBuffer);
    fs.renameSync(tmpPath, absolutePath);

    const mutation = this.reloadAndWarmup();
    const entry = this.imageCatalog
      .listEntries()
      .find((e) => path.resolve(e.absolutePath) === absolutePath);

    if (!entry) {
      throw new Error('Imagem salva mas não localizada no catálogo após recarregar.');
    }

    return {
      folderName: safeFolder,
      filename,
      absolutePath,
      imageId: entry.asset.id,
      collectionId: entry.asset.collectionId,
      mutation,
    };
  }

  renameImage(
    imageId: string,
    newLabel: string,
  ): { newFilename: string; newId: string; mutation: CollectionMutationResult } | null {
    const entry = this.imageCatalog.getById(imageId);
    if (!entry) return null;

    const dir = path.dirname(entry.absolutePath);
    const ext = path.extname(entry.asset.filename);
    const prefixMatch = entry.asset.filename.match(/^(\d+[-_\s]+)/);
    const prefix = prefixMatch?.[1] ?? '';
    const stem = sanitizeFilesystemName(newLabel);
    let targetName = `${prefix}${stem}${ext}`;
    let targetPath = this.assertInsideImagesDir(path.join(dir, targetName));

    if (path.resolve(targetPath) === path.resolve(entry.absolutePath)) {
      return {
        newFilename: entry.asset.filename,
        newId: entry.asset.id,
        mutation: { imagesCount: this.imageCatalog.list().length, orphansRemoved: 0 },
      };
    }

    let suffix = 2;
    while (fs.existsSync(targetPath)) {
      targetName = `${prefix}${stem}-${suffix}${ext}`;
      targetPath = this.assertInsideImagesDir(path.join(dir, targetName));
      suffix += 1;
    }

    fs.renameSync(entry.absolutePath, targetPath);
    const mutation = this.reloadAndWarmup();
    const updated = this.imageCatalog
      .listEntries()
      .find((e) => path.resolve(e.absolutePath) === path.resolve(targetPath));

    return {
      newFilename: targetName,
      newId: updated?.asset.id ?? imageId,
      mutation,
    };
  }

  deleteImage(imageId: string): CollectionMutationResult | null {
    const entry = this.imageCatalog.getById(imageId);
    if (!entry) return null;

    const resolved = this.assertInsideImagesDir(entry.absolutePath);
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
    return this.reloadAndWarmup();
  }

  deleteCollection(collectionId: string): { deletedFiles: number; mutation: CollectionMutationResult } | null {
    if (collectionId === LOOSE_IMAGES_COLLECTION_ID) {
      throw new Error('Não é possível excluir a coleção virtual "Imagens Avulsas".');
    }

    const entries = this.imageCatalog
      .listEntries()
      .filter((e) => e.asset.collectionId === collectionId);

    if (entries.length === 0) {
      // Also check if collectionId matches a raw empty folder name
      const emptyFolder = this.listCollectionFolders().find(
        (f) => f.folderName === collectionId,
      );
      if (!emptyFolder) return null;
      const folderPath = this.assertInsideImagesDir(
        path.join(this.imageCatalog.directory, emptyFolder.folderName),
      );
      if (fs.existsSync(folderPath) && fs.readdirSync(folderPath).length === 0) {
        fs.rmdirSync(folderPath);
      }
      return { deletedFiles: 0, mutation: this.reloadAndWarmup() };
    }

    let deletedFiles = 0;
    const dirsToPrune = new Set<string>();
    for (const entry of entries) {
      const filePath = this.assertInsideImagesDir(entry.absolutePath);
      dirsToPrune.add(path.dirname(filePath));
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        deletedFiles += 1;
      }
    }
    for (const dir of dirsToPrune) {
      try {
        if (
          dir !== path.resolve(this.imageCatalog.directory) &&
          fs.existsSync(dir) &&
          fs.readdirSync(dir).length === 0
        ) {
          fs.rmdirSync(dir);
        }
      } catch {
        // Keep folder if non-empty (e.g. contains nested sub-collections)
      }
    }
    return { deletedFiles, mutation: this.reloadAndWarmup() };
  }
}
