#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../config.js';
import { ImageCatalog } from '../services/imageCatalog.js';
import { ImageProcessor } from '../services/imageProcessor.js';
import { CollectionManager, sanitizeFilesystemName } from '../services/imageFactory/collectionManager.js';
import { ImageFactoryService } from '../services/imageFactory/factoryService.js';
import { GeminiClient } from '../services/imageFactory/geminiClient.js';

function printUsage(): void {
  console.log(`
Vibe-Foco — Fábrica de Imagens IA (CLI)

Uso:
  pnpm factory generate "<tema>" [--out <dir>] [--collection <pasta>] [--plan-only] [--image-model <modelo>]
  pnpm factory suggest "<tema-geral>" [--count 12]
  pnpm factory batch --theme "<tema-geral>" --count 6 [--collection <pasta>] [--out <dir>]
  pnpm factory batch --file <arquivo-temas.txt> [--collection <pasta>] [--out <dir>]

Opções:
  --out <dir>            Salva a(s) imagem(ns) e roteiro JSON em uma pasta local (sem publicar no catálogo)
  --collection <pasta>   Publica direto em uma coleção do Vibe-Foco (IMAGES_DIR/<pasta>)
  --plan-only            Executa apenas a Etapa 1 (Roteirista) e imprime o JSON do roteiro
  --count <N>            Quantidade de subtemas (padrão: 6)
  --image-model <modelo> Sobrescreve GEMINI_IMAGE_MODEL (ex: gemini-nano-banana-3 ou gemini-nano-banana-2.1)
  --text-model <modelo>  Sobrescreve GEMINI_TEXT_MODEL (ex: gemini-4-neon ou gemini-4-hydrogen)
`);
}

function parseFlags(args: string[]): { positional: string[]; flags: Record<string, string | boolean> } {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg) continue;
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = args[i + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i += 1;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === '--help' || command === '-h') {
    printUsage();
    process.exit(0);
  }

  const { positional, flags } = parseFlags(rest);
  const config = loadConfig({
    ...process.env,
    ENABLE_IMAGE_WARMUP: 'false',
    ...(typeof flags['text-model'] === 'string' ? { GEMINI_TEXT_MODEL: flags['text-model'] } : {}),
    ...(typeof flags['image-model'] === 'string' ? { GEMINI_IMAGE_MODEL: flags['image-model'] } : {}),
  });

  const geminiClient = new GeminiClient({ apiKey: config.geminiApiKey });
  if (!geminiClient.isConfigured) {
    console.error('Erro: GEMINI_API_KEY não encontrada (nem na variável de ambiente nem no arquivo GEMINI_API_KEY).');
    process.exit(1);
  }

  const imageCatalog = new ImageCatalog(config.imagesDir, config.defaultImagesDir);
  const imageProcessor = new ImageProcessor(config.imageCacheDir);
  const collectionManager = new CollectionManager(imageCatalog, imageProcessor, false);
  const factory = new ImageFactoryService({
    factoryDir: config.factoryDir,
    geminiClient,
    collectionManager,
    textModel: config.geminiTextModel,
    imageModel: config.geminiImageModel,
  });

  if (command === 'suggest') {
    const umbrella = positional.join(' ').trim();
    if (!umbrella) {
      console.error('Erro: informe o tema geral. Ex: pnpm factory suggest "Viagem no Tempo" --count 8');
      process.exit(1);
    }
    const count = typeof flags.count === 'string' ? Number.parseInt(flags.count, 10) || 6 : 6;
    console.log(`[Etapa 1] Sugerindo ${count} subtemas para "${umbrella}" (${factory.textModel})...`);
    const subthemes = await factory.suggestSubthemes(umbrella, count);
    subthemes.forEach((s, idx) => {
      console.log(`  ${String(idx + 1).padStart(2, '0')}. ${s}`);
    });
    return;
  }

  if (command === 'generate') {
    const theme = positional.join(' ').trim();
    if (!theme) {
      console.error('Erro: informe uma palavra, frase ou expressão. Ex: pnpm factory generate "Biblioteca Submarina"');
      process.exit(1);
    }

    console.log(`[Etapa 1] Planejando roteiro denso para "${theme}" (${factory.textModel})...`);
    const t0 = Date.now();
    const plan = await factory.planScene(theme);
    console.log(
      `  -> Título: ${plan.title} | Arquétipo: ${plan.archetype} | Objetos: ${plan.thematicObjects.length} temáticos + ${plan.surrealObjects.length} surreais | Letras PT-BR (${plan.lettersCovered.length}): ${plan.lettersCovered.join(', ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`,
    );

    if (flags['plan-only']) {
      console.log(JSON.stringify(plan, null, 2));
      return;
    }

    console.log(`[Etapa 2] Gerando imagem 4K no estilo Focus (${factory.imageModel})...`);
    const t1 = Date.now();
    const rendered = await factory.renderScene4K(plan);
    console.log(
      `  -> Gerada em ${((Date.now() - t1) / 1000).toFixed(1)}s | ${rendered.width}x${rendered.height} | ${(rendered.sizeBytes / (1024 * 1024)).toFixed(2)} MB`,
    );

    if (typeof flags.collection === 'string') {
      const saved = collectionManager.saveImageToCollection(
        flags.collection,
        plan.title,
        rendered.jpegBuffer,
      );
      console.log(`  -> Publicada na coleção "${saved.folderName}": ${saved.absolutePath}`);
      return;
    }

    const outDir = path.resolve(
      typeof flags.out === 'string' ? flags.out : path.join(config.factoryDir, 'cli-output'),
    );
    fs.mkdirSync(outDir, { recursive: true });
    const stem = sanitizeFilesystemName(plan.title);
    const imgPath = path.join(outDir, `${stem}.jpg`);
    const jsonPath = path.join(outDir, `${stem}.plan.json`);
    fs.writeFileSync(imgPath, rendered.jpegBuffer);
    fs.writeFileSync(
      jsonPath,
      JSON.stringify({ plan, masterPrompt: rendered.masterPrompt, width: rendered.width, height: rendered.height, sizeBytes: rendered.sizeBytes, textModel: factory.textModel, imageModel: factory.imageModel }, null, 2),
      'utf8',
    );
    console.log(`  -> Imagem salva em: ${imgPath}`);
    console.log(`  -> Roteiro salvo em: ${jsonPath}`);
    return;
  }

  if (command === 'batch') {
    let themes: string[] = [];
    if (typeof flags.file === 'string') {
      themes = fs
        .readFileSync(path.resolve(flags.file), 'utf8')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.startsWith('#'));
    } else if (typeof flags.theme === 'string') {
      const count = typeof flags.count === 'string' ? Number.parseInt(flags.count, 10) || 6 : 6;
      console.log(`[Lote] Expandindo "${flags.theme}" em ${count} subtemas...`);
      themes = await factory.suggestSubthemes(flags.theme, count);
    } else {
      console.error('Erro: informe --theme "<tema>" ou --file <arquivo.txt>.');
      process.exit(1);
    }

    const collection = typeof flags.collection === 'string' ? flags.collection : undefined;
    const outDir = path.resolve(
      typeof flags.out === 'string' ? flags.out : path.join(config.factoryDir, 'cli-output'),
    );
    if (!collection) fs.mkdirSync(outDir, { recursive: true });

    console.log(`[Lote] Iniciando geração de ${themes.length} imagens em 4K...`);
    const usedSurreal: string[] = [];
    for (let i = 0; i < themes.length; i++) {
      const theme = themes[i];
      if (!theme) continue;
      console.log(`\n[${i + 1}/${themes.length}] "${theme}"`);
      const plan = await factory.planScene(theme, { avoidObjects: usedSurreal.slice(-80) });
      usedSurreal.push(...plan.surrealObjects);
      console.log(
        `  Roteiro: ${plan.title} (${plan.thematicObjects.length}+${plan.surrealObjects.length} objetos, ${plan.lettersCovered.length} letras)`,
      );
      const rendered = await factory.renderScene4K(plan);
      if (collection) {
        const saved = collectionManager.saveImageToCollection(
          collection,
          plan.title,
          rendered.jpegBuffer,
        );
        console.log(`  Publicada: ${saved.absolutePath} (${rendered.width}x${rendered.height})`);
      } else {
        const stem = `${String(i + 1).padStart(2, '0')}-${sanitizeFilesystemName(plan.title)}`;
        const imgPath = path.join(outDir, `${stem}.jpg`);
        fs.writeFileSync(imgPath, rendered.jpegBuffer);
        fs.writeFileSync(path.join(outDir, `${stem}.plan.json`), JSON.stringify(plan, null, 2), 'utf8');
        console.log(`  Salva: ${imgPath} (${rendered.width}x${rendered.height})`);
      }
    }
    console.log('\n[Lote] Concluído!');
    return;
  }

  console.error(`Comando desconhecido: ${command}`);
  printUsage();
  process.exit(1);
}

main().catch((err) => {
  console.error('Falha na Fábrica CLI:', err instanceof Error ? err.message : err);
  process.exit(1);
});
