import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { z } from 'zod';
import type {
  FactoryBatchJob,
  FactoryImageMetadata,
  FactoryStagingItem,
  FactoryStatusResponse,
  ImageAsset,
  ScenePlan,
} from '@vibe-foco/shared';
import type { CollectionManager } from './collectionManager.js';
import {
  buildDiversityGuidance,
  buildMasterImagePrompt,
  computeCoveredLettersPtBr,
  STAGE1_PLANNER_SYSTEM_PROMPT,
  SUBTHEME_EXPANDER_SYSTEM_PROMPT,
} from './focusStyleGuide.js';
import type { GeminiClient } from './geminiClient.js';

const ScenePlanResponseSchema = z.object({
  title: z.string().min(1).max(120),
  archetype: z
    .enum(['interior', 'cabinet', 'panorama', 'street', 'collage'])
    .default('interior'),
  settingDescription: z.string().min(10).max(2000),
  thematicObjects: z.array(z.string().min(1)).min(10).max(80),
  surrealObjects: z.array(z.string().min(1)).min(5).max(50),
  lettersCovered: z.array(z.string().min(1)).optional(),
  imagePrompt: z.string().min(40).max(8000),
});

const SubthemeResponseSchema = z.object({
  subthemes: z.array(z.string().min(1).max(120)).min(1).max(30),
});

interface PersistedFactoryState {
  version: 1;
  stagingItems: FactoryStagingItem[];
  batches: FactoryBatchJob[];
}

export interface ImageFactoryOptions {
  factoryDir: string;
  geminiClient: GeminiClient;
  collectionManager: CollectionManager;
  textModel: string;
  imageModel: string;
  concurrency?: number;
}

interface QueueTask {
  itemId: string;
  skipPlanning: boolean;
}

export class ImageFactoryService {
  private readonly factoryDir: string;
  private readonly stagingDir: string;
  private readonly metadataDir: string;
  private readonly statePath: string;
  private readonly geminiClient: GeminiClient;
  private readonly collectionManager: CollectionManager;
  readonly textModel: string;
  readonly imageModel: string;
  private readonly concurrency: number;

  private items = new Map<string, FactoryStagingItem>();
  private batches = new Map<string, FactoryBatchJob>();
  private queue: QueueTask[] = [];
  private activeCount = 0;
  private cancelledBatches = new Set<string>();
  private itemCompletionWaiters = new Map<string, Array<(item: FactoryStagingItem) => void>>();

  constructor(options: ImageFactoryOptions) {
    this.factoryDir = path.resolve(options.factoryDir);
    this.stagingDir = path.join(this.factoryDir, 'staging');
    this.metadataDir = path.join(this.factoryDir, 'metadata');
    this.statePath = path.join(this.factoryDir, 'state.json');
    this.geminiClient = options.geminiClient;
    this.collectionManager = options.collectionManager;
    this.textModel = options.textModel;
    this.imageModel = options.imageModel;
    this.concurrency = Math.max(1, Math.min(2, options.concurrency ?? 1));

    fs.mkdirSync(this.stagingDir, { recursive: true });
    fs.mkdirSync(this.metadataDir, { recursive: true });
    this.loadState();
  }

  get isConfigured(): boolean {
    return this.geminiClient.isConfigured;
  }

  private loadState(): void {
    if (!fs.existsSync(this.statePath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.statePath, 'utf8')) as PersistedFactoryState;
      let stateChanged = false;
      for (const item of raw.stagingItems ?? []) {
        // Recover items interrupted mid-generation before restart
        if (item.status === 'queued' || item.status === 'planning' || item.status === 'generating') {
          item.status = 'error';
          item.error = 'Geração interrompida pelo reinício do servidor. Clique em Regerar.';
          item.updatedAt = Date.now();
          stateChanged = true;
        }
        this.items.set(item.id, item);
      }
      for (const batch of raw.batches ?? []) {
        const remainingIds = (batch.itemIds ?? []).filter((id) => this.items.has(id));
        if (remainingIds.length === 0) {
          stateChanged = true;
          continue;
        }
        if (remainingIds.length !== (batch.itemIds?.length ?? 0) || batch.total !== remainingIds.length) {
          batch.itemIds = remainingIds;
          batch.total = remainingIds.length;
          stateChanged = true;
        }
        if (batch.status === 'running') {
          batch.status = 'failed';
          batch.updatedAt = Date.now();
          stateChanged = true;
        }
        this.batches.set(batch.id, batch);
        this.recomputeBatchCounters(batch.id);
      }
      if (stateChanged) {
        this.persistState();
      }
    } catch {
      // Ignore corrupt state file and start clean
    }
  }

  private persistState(): void {
    const payload: PersistedFactoryState = {
      version: 1,
      stagingItems: Array.from(this.items.values()).sort((a, b) => b.createdAt - a.createdAt),
      batches: Array.from(this.batches.values()).sort((a, b) => b.createdAt - a.createdAt),
    };
    const tmpPath = `${this.statePath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.statePath);
  }

  private withUrls(item: FactoryStagingItem): FactoryStagingItem {
    if (!item.imageFile) return { ...item };
    const v = item.updatedAt;
    return {
      ...item,
      previewUrl: `/admin/api/factory/staging/${encodeURIComponent(item.id)}/image?v=${v}`,
      thumbUrl: `/admin/api/factory/staging/${encodeURIComponent(item.id)}/image?variant=thumb&v=${v}`,
    };
  }

  getStatus(): FactoryStatusResponse {
    return {
      configured: this.isConfigured,
      textModel: this.textModel,
      imageModel: this.imageModel,
      stagingItems: Array.from(this.items.values())
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((i) => this.withUrls(i)),
      batches: Array.from(this.batches.values()).sort((a, b) => b.createdAt - a.createdAt),
    };
  }

  getStagingItem(id: string): FactoryStagingItem | undefined {
    const item = this.items.get(id);
    return item ? this.withUrls(item) : undefined;
  }

  getStagingImagePath(id: string): string | null {
    const item = this.items.get(id);
    if (!item?.imageFile) return null;
    const fullPath = path.resolve(this.stagingDir, item.imageFile);
    if (!fullPath.startsWith(this.stagingDir + path.sep)) return null;
    return fs.existsSync(fullPath) ? fullPath : null;
  }

  /**
   * Stage 1: Expands a word, phrase, or expression into a dense Focus-style ScenePlan.
   */
  async planScene(theme: string, options: { avoidObjects?: string[] } = {}): Promise<ScenePlan> {
    const diversityHint = buildDiversityGuidance(options.avoidObjects);
    const userPrompt = [
      `Tema / palavra / expressão do usuário: "${theme.trim()}"`,
      '',
      'Crie o roteiro completo da pintura Focus em JSON seguindo todas as regras:',
      '- 32 a 40 objetos temáticos concretos em Português;',
      '- 16 a 22 objetos/animais surreais/inusitados ORIGINAIS em Português;',
      '- Cobertura orgânica de 18 a 22 letras distintas em Português (sem forçar objetos clichês);',
      '- Prompt em inglês ("imagePrompt") descrevendo uma pintura realista a óleo e airbrush SEM CONTORNOS, detalhando Primeiro Plano, Plano Médio e Fundo/Parte Superior com iluminação, materiais reais e todos os objetos bem separados.',
      '',
      diversityHint,
    ].join('\n');

    const raw = await this.geminiClient.generateJson<unknown>(
      this.textModel,
      STAGE1_PLANNER_SYSTEM_PROMPT,
      userPrompt,
      0.9,
    );

    const parsed = ScenePlanResponseSchema.parse(raw);
    const thematicObjects = parsed.thematicObjects.map((s) => s.trim()).filter(Boolean);
    const surrealObjects = parsed.surrealObjects.map((s) => s.trim()).filter(Boolean);
    const lettersCovered = computeCoveredLettersPtBr([...thematicObjects, ...surrealObjects]);

    return {
      theme: theme.trim(),
      title: parsed.title.trim(),
      archetype: parsed.archetype,
      settingDescription: parsed.settingDescription.trim(),
      thematicObjects,
      surrealObjects,
      lettersCovered,
      imagePrompt: parsed.imagePrompt.trim(),
    };
  }

  /**
   * Expands an umbrella theme into N diverse Portuguese subthemes for batch collection creation.
   */
  async suggestSubthemes(umbrellaTheme: string, count: number): Promise<string[]> {
    const safeCount = Math.max(1, Math.min(24, Math.round(count)));
    const userPrompt = `Tema geral da coleção: "${umbrellaTheme.trim()}"\nQuantidade exata de subtemas: ${safeCount}`;
    const raw = await this.geminiClient.generateJson<unknown>(
      this.textModel,
      SUBTHEME_EXPANDER_SYSTEM_PROMPT,
      userPrompt,
      0.95,
    );
    const parsed = SubthemeResponseSchema.parse(raw);
    return parsed.subthemes.map((s) => s.trim()).filter(Boolean).slice(0, safeCount);
  }

  /**
   * Stage 2: Generates a 4K 4:3 Focus-style JPEG buffer from a ScenePlan.
   */
  async renderScene4K(plan: ScenePlan): Promise<{
    jpegBuffer: Buffer;
    width: number;
    height: number;
    sizeBytes: number;
    masterPrompt: string;
  }> {
    const masterPrompt = buildMasterImagePrompt(plan);
    const generated = await this.geminiClient.generateImage(this.imageModel, masterPrompt, {
      aspectRatio: '4:3',
      imageSize: '4K',
    });

    const pipeline = sharp(generated.buffer).jpeg({
      quality: 93,
      mozjpeg: true,
      progressive: true,
    });
    const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });

    return {
      jpegBuffer: data,
      width: info.width,
      height: info.height,
      sizeBytes: data.length,
      masterPrompt,
    };
  }

  /**
   * Enqueues a single-image generation job (1-click: Stage 1 -> Stage 2 -> staging).
   */
  enqueueSingle(params: { theme: string; targetCollection?: string | null }): FactoryStagingItem {
    const now = Date.now();
    const id = `stg_${crypto.randomBytes(6).toString('hex')}`;
    const theme = params.theme.trim();

    const item: FactoryStagingItem = {
      id,
      batchId: null,
      theme,
      title: theme,
      targetCollection: params.targetCollection?.trim() || null,
      status: 'queued',
      textModel: this.textModel,
      imageModel: this.imageModel,
      createdAt: now,
      updatedAt: now,
    };

    this.items.set(id, item);
    this.persistState();
    this.queue.push({ itemId: id, skipPlanning: false });
    this.pumpQueue();
    return this.withUrls(item);
  }

  /**
   * Regenerates an existing staging item, either keeping/applying user edits to the ScenePlan
   * (Stage 2 only) or re-running Stage 1 + Stage 2 from scratch.
   */
  regenerateItem(
    id: string,
    overrides?: {
      theme?: string;
      plan?: Partial<ScenePlan>;
      regeneratePlan?: boolean;
    },
  ): FactoryStagingItem | null {
    const item = this.items.get(id);
    if (!item) return null;
    if (item.status === 'queued' || item.status === 'planning' || item.status === 'generating') {
      throw new Error('Aguarde a geração atual terminar antes de regenerar.');
    }
    if (item.status === 'published') {
      throw new Error('Esta imagem já foi publicada e não pode ser regenerada.');
    }
    if (item.batchId && this.cancelledBatches.has(item.batchId)) {
      item.batchId = null;
    }

    if (overrides?.theme?.trim()) {
      item.theme = overrides.theme.trim();
    }

    const shouldReplan = Boolean(overrides?.regeneratePlan) || !item.plan;
    if (!shouldReplan && item.plan && overrides?.plan) {
      const merged: ScenePlan = {
        ...item.plan,
        ...overrides.plan,
        theme: item.theme,
      };
      merged.lettersCovered = computeCoveredLettersPtBr([
        ...merged.thematicObjects,
        ...merged.surrealObjects,
      ]);
      item.plan = merged;
      item.title = merged.title || item.title;
    }

    item.status = 'queued';
    item.error = undefined;
    item.updatedAt = Date.now();
    this.persistState();

    this.queue.push({ itemId: id, skipPlanning: !shouldReplan });
    this.pumpQueue();
    return this.withUrls(item);
  }

  /**
   * Enqueues a batch collection job for N themes.
   */
  startBatch(params: {
    name: string;
    targetCollection: string;
    themes: string[];
  }): FactoryBatchJob {
    const cleanThemes = params.themes.map((t) => t.trim()).filter(Boolean).slice(0, 24);
    if (cleanThemes.length === 0) {
      throw new Error('Informe pelo menos 1 tema para iniciar o lote.');
    }

    const now = Date.now();
    const batchId = `bat_${crypto.randomBytes(5).toString('hex')}`;
    const targetCollection = params.targetCollection.trim() || params.name.trim();

    const itemIds: string[] = [];
    for (const theme of cleanThemes) {
      const id = `stg_${crypto.randomBytes(6).toString('hex')}`;
      const item: FactoryStagingItem = {
        id,
        batchId,
        theme,
        title: theme,
        targetCollection,
        status: 'queued',
        textModel: this.textModel,
        imageModel: this.imageModel,
        createdAt: now,
        updatedAt: now,
      };
      this.items.set(id, item);
      itemIds.push(id);
      this.queue.push({ itemId: id, skipPlanning: false });
    }

    const batch: FactoryBatchJob = {
      id: batchId,
      name: params.name.trim() || targetCollection,
      targetCollection,
      status: 'running',
      itemIds,
      total: itemIds.length,
      completed: 0,
      failed: 0,
      createdAt: now,
      updatedAt: now,
    };

    this.batches.set(batchId, batch);
    this.persistState();
    this.pumpQueue();
    return { ...batch };
  }

  cancelBatch(batchId: string): boolean {
    const batch = this.batches.get(batchId);
    if (!batch || batch.status !== 'running') return false;

    this.cancelledBatches.add(batchId);
    // Remove queued items belonging to this batch
    const cancelledItems: FactoryStagingItem[] = [];
    this.queue = this.queue.filter((task) => {
      const item = this.items.get(task.itemId);
      if (item && item.batchId === batchId && item.status === 'queued') {
        item.status = 'error';
        item.error = 'Lote cancelado pelo administrador.';
        item.updatedAt = Date.now();
        cancelledItems.push(item);
        return false;
      }
      return true;
    });

    batch.status = 'cancelled';
    batch.updatedAt = Date.now();
    this.recomputeBatchCounters(batchId);
    this.persistState();
    for (const item of cancelledItems) {
      this.notifyItemComplete(item);
    }
    return true;
  }

  waitForItem(itemId: string): Promise<FactoryStagingItem> {
    const existing = this.items.get(itemId);
    if (
      existing &&
      (existing.status === 'ready' || existing.status === 'error' || existing.status === 'published')
    ) {
      return Promise.resolve(this.withUrls(existing));
    }
    return new Promise((resolve) => {
      const list = this.itemCompletionWaiters.get(itemId) ?? [];
      list.push(resolve);
      this.itemCompletionWaiters.set(itemId, list);
    });
  }

  private notifyItemComplete(item: FactoryStagingItem): void {
    const waiters = this.itemCompletionWaiters.get(item.id);
    if (!waiters) return;
    this.itemCompletionWaiters.delete(item.id);
    const snapshot = this.withUrls(item);
    for (const resolve of waiters) {
      resolve(snapshot);
    }
  }

  private recomputeBatchCounters(batchId: string | null): void {
    if (!batchId) return;
    const batch = this.batches.get(batchId);
    if (!batch) return;

    batch.itemIds = batch.itemIds.filter((id) => this.items.has(id));
    batch.total = batch.itemIds.length;

    if (batch.itemIds.length === 0) {
      this.batches.delete(batchId);
      this.cancelledBatches.delete(batchId);
      return;
    }

    let completed = 0;
    let failed = 0;
    let pending = 0;

    for (const id of batch.itemIds) {
      const item = this.items.get(id);
      if (!item) continue;
      if (item.status === 'ready' || item.status === 'published') completed += 1;
      else if (item.status === 'error') failed += 1;
      else pending += 1;
    }

    batch.completed = completed;
    batch.failed = failed;
    batch.updatedAt = Date.now();

    if (pending === 0 && batch.status === 'running') {
      batch.status = completed === 0 && failed > 0 ? 'failed' : 'completed';
    }
  }

  private pumpQueue(): void {
    while (this.activeCount < this.concurrency && this.queue.length > 0) {
      const task = this.queue.shift()!;
      const item = this.items.get(task.itemId);
      if (!item) continue;

      if (item.batchId && this.cancelledBatches.has(item.batchId)) {
        item.status = 'error';
        item.error = 'Lote cancelado pelo administrador.';
        item.updatedAt = Date.now();
        this.recomputeBatchCounters(item.batchId);
        this.persistState();
        this.notifyItemComplete(item);
        continue;
      }

      this.activeCount += 1;
      void this.runTask(item, task.skipPlanning).finally(() => {
        this.activeCount -= 1;
        this.pumpQueue();
      });
    }
  }

  private collectRecentAvoidObjects(currentItem: FactoryStagingItem): string[] {
    const siblings = Array.from(this.items.values())
      .filter((other) => other.id !== currentItem.id && other.plan)
      .sort((a, b) => {
        const sameBatchA = a.batchId && a.batchId === currentItem.batchId ? 1 : 0;
        const sameBatchB = b.batchId && b.batchId === currentItem.batchId ? 1 : 0;
        if (sameBatchA !== sameBatchB) return sameBatchB - sameBatchA;
        return b.createdAt - a.createdAt;
      })
      .slice(0, 6);

    const seen = new Set<string>();
    for (const s of siblings) {
      for (const obj of s.plan?.surrealObjects ?? []) {
        seen.add(obj.trim());
      }
    }
    return Array.from(seen).slice(0, 80);
  }

  private async runTask(item: FactoryStagingItem, skipPlanning: boolean): Promise<void> {
    try {
      let plan = item.plan;
      if (!skipPlanning || !plan) {
        item.status = 'planning';
        item.updatedAt = Date.now();
        this.persistState();

        const avoidObjects = this.collectRecentAvoidObjects(item);
        plan = await this.planScene(item.theme, { avoidObjects });
        if (!this.items.has(item.id)) return;
        item.plan = plan;
        item.title = plan.title || item.theme;
        item.updatedAt = Date.now();
        this.persistState();
      }

      if (!this.items.has(item.id)) return;
      if (item.batchId && this.cancelledBatches.has(item.batchId)) {
        throw new Error('Lote cancelado pelo administrador.');
      }

      item.status = 'generating';
      item.updatedAt = Date.now();
      this.persistState();

      const rendered = await this.renderScene4K(plan);
      if (!this.items.has(item.id)) return;
      const imageFile = `${item.id}.jpg`;
      const destPath = path.join(this.stagingDir, imageFile);
      const tmpPath = `${destPath}.tmp-${process.pid}-${Date.now()}`;
      fs.writeFileSync(tmpPath, rendered.jpegBuffer);
      fs.renameSync(tmpPath, destPath);

      item.imageFile = imageFile;
      item.width = rendered.width;
      item.height = rendered.height;
      item.sizeBytes = rendered.sizeBytes;
      item.status = 'ready';
      item.error = undefined;
      item.updatedAt = Date.now();
    } catch (err) {
      item.status = 'error';
      item.error = err instanceof Error ? err.message : String(err);
      item.updatedAt = Date.now();
    }

    this.recomputeBatchCounters(item.batchId);
    this.persistState();
    this.notifyItemComplete(item);
  }

  /**
   * Approves and publishes a ready staging item into a collection in IMAGES_DIR,
   * saves provenance metadata in data/factory/metadata/, and triggers catalog reload + warmup.
   */
  publishItem(
    id: string,
    params: { collectionFolder: string; title?: string },
  ): { item: FactoryStagingItem; asset: ImageAsset; metadata: FactoryImageMetadata } {
    const item = this.items.get(id);
    if (!item) {
      throw new Error('Item de staging não encontrado.');
    }
    if (item.status !== 'ready' || !item.imageFile) {
      throw new Error('A imagem ainda não está pronta para publicação.');
    }

    const stagingPath = this.getStagingImagePath(id);
    if (!stagingPath) {
      throw new Error('Arquivo da imagem em staging não encontrado em disco.');
    }

    const jpegBuffer = fs.readFileSync(stagingPath);
    const title = params.title?.trim() || item.title || item.theme;
    const saved = this.collectionManager.saveImageToCollection(
      params.collectionFolder,
      title,
      jpegBuffer,
    );

    const metadata: FactoryImageMetadata = {
      imageId: saved.imageId,
      filename: saved.filename,
      collectionFolder: saved.folderName,
      theme: item.theme,
      title,
      plan: item.plan ?? {
        theme: item.theme,
        title,
        archetype: 'interior',
        settingDescription: '',
        thematicObjects: [],
        surrealObjects: [],
        lettersCovered: [],
        imagePrompt: '',
      },
      textModel: item.textModel,
      imageModel: item.imageModel,
      width: item.width,
      height: item.height,
      sizeBytes: item.sizeBytes,
      createdAt: item.createdAt,
      publishedAt: Date.now(),
    };

    const metaPath = path.join(this.metadataDir, `${saved.imageId}.json`);
    fs.writeFileSync(metaPath, JSON.stringify(metadata, null, 2), 'utf8');

    item.status = 'published';
    item.publishedCollection = saved.folderName;
    item.publishedFilename = saved.filename;
    item.publishedImageId = saved.imageId;
    item.updatedAt = Date.now();
    this.recomputeBatchCounters(item.batchId);
    this.persistState();

    const asset: ImageAsset = {
      id: saved.imageId,
      filename: saved.filename,
      label: title,
      url: `/api/images/${encodeURIComponent(saved.imageId)}`,
      thumbUrl: `/api/images/${encodeURIComponent(saved.imageId)}?variant=thumb`,
      collectionId: saved.collectionId,
      collectionName: saved.folderName,
      sizeBytes: item.sizeBytes,
      width: item.width,
      height: item.height,
    };

    return { item: this.withUrls(item), asset, metadata };
  }

  discardItem(id: string): boolean {
    const item = this.items.get(id);
    if (!item) return false;

    const imgPath = this.getStagingImagePath(id);
    if (imgPath && fs.existsSync(imgPath)) {
      try {
        fs.unlinkSync(imgPath);
      } catch {
        // ignore unlink errors
      }
    }

    const batchId = item.batchId;
    this.items.delete(id);
    this.queue = this.queue.filter((t) => t.itemId !== id);
    if (batchId) {
      this.recomputeBatchCounters(batchId);
    }
    this.persistState();
    this.notifyItemComplete(item);
    return true;
  }

  getPublishedMetadata(imageId: string): FactoryImageMetadata | null {
    const safeId = path.basename(imageId);
    const metaPath = path.resolve(this.metadataDir, `${safeId}.json`);
    if (!metaPath.startsWith(this.metadataDir + path.sep)) return null;
    if (!fs.existsSync(metaPath)) return null;
    try {
      return JSON.parse(fs.readFileSync(metaPath, 'utf8')) as FactoryImageMetadata;
    } catch {
      return null;
    }
  }
}
