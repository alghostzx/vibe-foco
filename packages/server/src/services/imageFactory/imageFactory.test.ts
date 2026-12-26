import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOOSE_IMAGES_COLLECTION_ID } from '@vibe-foco/shared';
import { buildApp } from '../../app.js';
import { loadConfig } from '../../config.js';
import { ImageCatalog } from '../imageCatalog.js';
import { ImageProcessor } from '../imageProcessor.js';
import { CollectionManager, sanitizeFilesystemName } from './collectionManager.js';
import { ImageFactoryService } from './factoryService.js';
import {
  buildDiversityGuidance,
  buildMasterImagePrompt,
  computeCoveredLettersPtBr,
} from './focusStyleGuide.js';
import { GeminiClient } from './geminiClient.js';

async function makeTinyPngBuffer(width = 64, height = 48): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 42, g: 120, b: 190 },
    },
  })
    .png()
    .toBuffer();
}

function makeMockPlanResponse() {
  return {
    title: 'Oficina das Nuvens',
    archetype: 'interior',
    settingDescription: 'Uma oficina retrô suspensa entre nuvens cheia de engrenagens e animais.',
    thematicObjects: [
      'Alicate',
      'Bússola',
      'Chave inglesa',
      'Dobradiça',
      'Engrenagem',
      'Ferradura',
      'Gaiola',
      'Hélice',
      'Ímã',
      'Janela',
      'Lanterna',
      'Martelo',
    ],
    surrealObjects: [
      'Narval',
      'Orquídea',
      'Pinguim',
      'Queijo',
      'Rinoceronte',
      'Sino',
      'Tartaruga',
      'Urso',
      'Violino',
      'Xícara',
      'Zebra',
    ],
    imagePrompt:
      'A richly painted 1980s European editorial workshop suspended in the clouds with brass propellers, gears, tools, a penguin, a tortoise, a violin, a teacup, and a zebra figurine.',
  };
}

describe('ImageFactory & CollectionManager', () => {
  let tmpDir: string;
  let imagesDir: string;
  let cacheDir: string;
  let factoryDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-foco-factory-'));
    imagesDir = path.join(tmpDir, 'images');
    cacheDir = path.join(tmpDir, 'cache');
    factoryDir = path.join(tmpDir, 'factory');
    fs.mkdirSync(imagesDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('computes PT-BR covered letters stripping accents and builds Focus master prompt', () => {
    const letters = computeCoveredLettersPtBr(['Árvore', 'Ímã', 'Óculos', 'Xícara', 'Zebra']);
    expect(letters).toEqual(['A', 'I', 'O', 'X', 'Z']);

    const prompt = buildMasterImagePrompt({
      theme: 'Teste',
      title: 'Teste',
      archetype: 'cabinet',
      settingDescription: 'Um armário antigo.',
      thematicObjects: ['Bússola'],
      surrealObjects: ['Zebra'],
      lettersCovered: ['B', 'Z'],
      imagePrompt: 'Detailed wooden cabinet scene with compass and zebra.',
    });
    expect(prompt).toContain('Editrice Giochi');
    expect(prompt).toContain('COMPLETELY LINELESS RENDERING');
    expect(prompt).toContain('STRICTLY NO black ink outlines');
    expect(prompt).toContain('STRICTLY NO readable text');
    expect(prompt).toContain('Detailed wooden cabinet scene');

    const diversity = buildDiversityGuidance(['Abacaxi', 'Acordeão']);
    expect(diversity).toContain('zebra');
    expect(diversity).toContain('xilofone');
    expect(diversity).toContain('Abacaxi');
    expect(diversity).toContain('Acordeão');
  });

  it('sanitizes names and performs safe collection/image CRUD', async () => {
    expect(sanitizeFilesystemName('  ../Coleção: Espaço/2026!  ')).toBe('Coleção-Espaço-2026!');

    const catalog = new ImageCatalog(imagesDir);
    const processor = new ImageProcessor(cacheDir);
    const manager = new CollectionManager(catalog, processor, false);

    const created = manager.createCollection('Viagem no Tempo');
    expect(created.folderName).toBe('Viagem-no-Tempo');
    expect(manager.listCollectionFolders().map((f) => f.folderName)).toContain('Viagem-no-Tempo');

    const imgBuf = await makeTinyPngBuffer();
    const first = manager.saveImageToCollection('Viagem no Tempo', 'Castelo Voador', imgBuf);
    expect(first.filename).toBe('01-Castelo-Voador.jpg');
    expect(catalog.list()).toHaveLength(1);

    const second = manager.saveImageToCollection('Viagem no Tempo', 'Trem Submarino', imgBuf);
    expect(second.filename).toBe('02-Trem-Submarino.jpg');
    expect(catalog.list()).toHaveLength(2);

    const renamed = manager.renameImage(first.imageId, 'Castelo das Nuvens');
    expect(renamed?.newFilename).toBe('01-Castelo-das-Nuvens.jpg');

    const deleted = manager.deleteImage(second.imageId);
    expect(deleted?.imagesCount).toBe(1);

    expect(() => manager.deleteCollection(LOOSE_IMAGES_COLLECTION_ID)).toThrow();

    const colId = catalog.listCollections()[0]?.id;
    expect(colId).toBeTruthy();
    const deletedCol = manager.deleteCollection(colId!);
    expect(deletedCol?.deletedFiles).toBe(1);
    expect(catalog.list()).toHaveLength(0);

    processor.shutdown();
  });

  it('runs 2-stage pipeline, edits/regenerates plan, publishes with metadata, and supports batch', async () => {
    const pngBuf = await makeTinyPngBuffer(120, 90);
    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      const urlStr = String(url);
      if (urlStr.includes('gemini-text')) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify(makeMockPlanResponse()),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    inlineData: {
                      mimeType: 'image/png',
                      data: pngBuf.toString('base64'),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const catalog = new ImageCatalog(imagesDir);
    const processor = new ImageProcessor(cacheDir);
    const manager = new CollectionManager(catalog, processor, false);
    const gemini = new GeminiClient({
      apiKey: 'test-key',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    const factory = new ImageFactoryService({
      factoryDir,
      geminiClient: gemini,
      collectionManager: manager,
      textModel: 'gemini-text',
      imageModel: 'gemini-image-4k',
    });

    // Single 1-click flow
    const queued = factory.enqueueSingle({ theme: 'Oficina das Nuvens' });
    const ready = await factory.waitForItem(queued.id);
    expect(ready.status).toBe('ready');
    expect(ready.width).toBe(120);
    expect(ready.height).toBe(90);
    expect(ready.plan?.lettersCovered.length).toBeGreaterThanOrEqual(20);
    expect(factory.getStagingImagePath(ready.id)).toBeTruthy();

    // Regenerate using edited plan (Stage 2 only -> only 1 extra fetch call)
    const callsBefore = mockFetch.mock.calls.length;
    factory.regenerateItem(ready.id, {
      regeneratePlan: false,
      plan: { title: 'Oficina Celestial Editada' },
    });
    const regenReady = await factory.waitForItem(ready.id);
    expect(regenReady.status).toBe('ready');
    expect(regenReady.title).toBe('Oficina Celestial Editada');
    expect(mockFetch.mock.calls.length).toBe(callsBefore + 1);

    // Publish to collection + verify metadata
    const published = factory.publishItem(ready.id, {
      collectionFolder: 'Coleção-IA-Teste',
    });
    expect(published.item.status).toBe('published');
    expect(catalog.list()).toHaveLength(1);
    const meta = factory.getPublishedMetadata(published.asset.id);
    expect(meta?.theme).toBe('Oficina das Nuvens');
    expect(meta?.imageModel).toBe('gemini-image-4k');

    // Batch generation
    const batch = factory.startBatch({
      name: 'Lote Teste',
      targetCollection: 'Coleção-Lote',
      themes: ['Tema Um', 'Tema Dois'],
    });
    expect(batch.total).toBe(2);
    for (const itemId of batch.itemIds) {
      const done = await factory.waitForItem(itemId);
      expect(done.status).toBe('ready');
    }
    const statusAfter = factory.getStatus();
    expect(statusAfter.batches[0]?.status).toBe('completed');
    expect(statusAfter.batches[0]?.completed).toBe(2);

    // Discard first batch item -> batch shrinks to 1/1
    expect(factory.discardItem(batch.itemIds[0]!)).toBe(true);
    expect(factory.getStagingItem(batch.itemIds[0]!)).toBeUndefined();
    expect(factory.getStatus().batches).toHaveLength(1);
    expect(factory.getStatus().batches[0]?.total).toBe(1);

    // Publish and clear the last batch item -> empty 0/0 batch is automatically removed
    factory.publishItem(batch.itemIds[1]!, { collectionFolder: 'Coleção-Lote' });
    expect(factory.discardItem(batch.itemIds[1]!)).toBe(true);
    expect(factory.getStatus().batches).toHaveLength(0);

    // Legacy persisted state with empty 0/0 batches is pruned on startup
    const stateFile = path.join(factoryDir, 'state.json');
    fs.writeFileSync(
      stateFile,
      JSON.stringify({
        version: 1,
        stagingItems: [],
        batches: [
          {
            id: 'bat_empty',
            name: 'Natal e Ano Novo',
            targetCollection: 'Natal e Ano Novo',
            status: 'completed',
            itemIds: [],
            total: 0,
            completed: 0,
            failed: 0,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
        ],
      }),
      'utf8',
    );
    const reloadedFactory = new ImageFactoryService({
      factoryDir,
      geminiClient: gemini,
      collectionManager: manager,
      textModel: 'gemini-text',
      imageModel: 'gemini-image-4k',
    });
    expect(reloadedFactory.getStatus().batches).toHaveLength(0);
    const persistedAfter = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as {
      batches: unknown[];
    };
    expect(persistedAfter.batches).toHaveLength(0);

    processor.shutdown();
  });

  it('exposes admin collection & factory routes with proper validation', async () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      PORT: '0',
      DATA_DIR: tmpDir,
      IMAGES_DIR: imagesDir,
      IMAGE_CACHE_DIR: cacheDir,
      FACTORY_DIR: factoryDir,
      ENABLE_IMAGE_WARMUP: 'false',
      ADMIN_PASSWORD: '',
      GEMINI_API_KEY: '',
    });

    const app = await buildApp(config);
    try {
      const stRes = await app.fastify.inject({ method: 'GET', url: '/admin/api/factory/status' });
      expect(stRes.statusCode).toBe(200);
      expect(stRes.json().configured).toBe(false);

      const genRes = await app.fastify.inject({
        method: 'POST',
        url: '/admin/api/factory/generate',
        payload: { theme: 'Castelo' },
      });
      expect(genRes.statusCode).toBe(503);

      const colRes = await app.fastify.inject({
        method: 'POST',
        url: '/admin/api/collections',
        payload: { name: 'Coleção Criada via API' },
      });
      expect(colRes.statusCode).toBe(201);
      expect(colRes.json().folderName).toBe('Coleção-Criada-via-API');
    } finally {
      await app.close();
    }
  });
});
