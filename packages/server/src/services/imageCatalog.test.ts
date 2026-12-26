import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_DEMO_COLLECTION_FOLDER,
  LOOSE_IMAGES_COLLECTION_ID,
  LOOSE_IMAGES_COLLECTION_NAME,
} from '@vibe-foco/shared';
import { ImageCatalog } from './imageCatalog.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('ImageCatalog Folder Collections & Empty Seeding', () => {
  it('scans nested folders as collections and places root loose images into Imagens Avulsas', () => {
    const root = makeTempDir('vibe-foco-catalog-');
    fs.mkdirSync(path.join(root, 'Coleção-Autoral-01'), { recursive: true });
    fs.mkdirSync(path.join(root, 'Coletânia-Onde-Está-Wally'), { recursive: true });

    fs.writeFileSync(path.join(root, '01-avulsa-solta.jpg'), Buffer.from([0xff, 0xd8, 0xff]));
    fs.writeFileSync(
      path.join(root, 'Coleção-Autoral-01', '01-mesa-colorida.png'),
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    );
    fs.writeFileSync(
      path.join(root, 'Coletânia-Onde-Está-Wally', '01-mesa-colorida.png'),
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    );

    const catalog = new ImageCatalog(root);
    const collections = catalog.listCollections();

    expect(collections.map((c) => c.name)).toEqual([
      'Coleção Autoral 01',
      'Coletânia Onde Está Wally',
      LOOSE_IMAGES_COLLECTION_NAME,
    ]);

    const loose = collections.find((c) => c.id === LOOSE_IMAGES_COLLECTION_ID);
    expect(loose?.isLoose).toBe(true);
    expect(loose?.images).toHaveLength(1);
    expect(loose?.images[0]?.label).toBe('Avulsa Solta');

    // Same filename in two different folders must produce distinct stable IDs
    const idA = collections[0]!.images[0]!.id;
    const idB = collections[1]!.images[0]!.id;
    expect(idA).not.toBe(idB);
  });

  it('seeds an empty library into Coleção-de-Demonstração without overwriting non-empty libraries', () => {
    const seedDir = makeTempDir('vibe-foco-seed-');
    const seedDemo = path.join(seedDir, DEFAULT_DEMO_COLLECTION_FOLDER);
    fs.mkdirSync(seedDemo, { recursive: true });
    fs.writeFileSync(path.join(seedDemo, '01-cozinha-baguncada.jpg'), Buffer.from([1, 2, 3, 4]));

    const emptyTarget = makeTempDir('vibe-foco-empty-');
    const seededCatalog = new ImageCatalog(emptyTarget, seedDir);
    const cols = seededCatalog.listCollections();

    expect(cols).toHaveLength(1);
    expect(cols[0]?.name).toBe('Coleção de Demonstração');
    expect(cols[0]?.images).toHaveLength(1);
    expect(
      fs.existsSync(
        path.join(emptyTarget, DEFAULT_DEMO_COLLECTION_FOLDER, '01-cozinha-baguncada.jpg'),
      ),
    ).toBe(true);

    // Non-empty target with custom user collection must NOT be seeded with demo images
    const customTarget = makeTempDir('vibe-foco-custom-');
    fs.mkdirSync(path.join(customTarget, 'Coleção-Autoral-02'), { recursive: true });
    fs.writeFileSync(
      path.join(customTarget, 'Coleção-Autoral-02', '01-minha-cena.jpg'),
      Buffer.from([9, 8, 7]),
    );
    const customCatalog = new ImageCatalog(customTarget, seedDir);
    expect(customCatalog.listCollections().map((c) => c.name)).toEqual(['Coleção Autoral 02']);
  });
});
