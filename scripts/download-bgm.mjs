#!/usr/bin/env node
/**
 * Downloads and loudness-normalizes 40 curated instrumental BGM tracks from
 * Kevin MacLeod (incompetech.com, Licensed under CC BY 4.0):
 *  - 20 Lobby tracks: Smooth Jazz / Lounge / Bossa Nova / Waiting Room
 *  - 20 Round tracks: Tense / Mystery / Detective / Pulsing Focus
 *
 * Usage:
 *   node scripts/download-bgm.mjs [--out ./data/audio] [--force] [--no-normalize]
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const CATALOG_URL = 'https://incompetech.com/music/royalty-free/pieces.json';

export const LOBBY_TRACKS = [
  'Lobby Time',
  'Airport Lounge',
  'Backbay Lounge',
  'Bossa Antigua',
  'Jazz Brunch',
  'Apero Hour',
  'Leopard Print Elevator',
  'Local Forecast - Elevator',
  'Ultralounge',
  'Pleasant Porridge',
  'Vibing Over Venus',
  'On Hold for You',
  'George Street Shuffle',
  'Night in Venice',
  'Cool Vibes',
  'Hep Cats',
  'Deuces',
  'BossaBossa',
  'Casa Bossa Nova',
  'Sidewalk Shade',
];

export const ROUND_TRACKS = [
  'Morgana Rides',
  'Covert Affair',
  'Spy Glass',
  'Deadly Roulette',
  'Hard Boiled',
  'Half Mystery',
  'Rising Tide (faster)',
  'Stay the Course',
  'Twisting',
  'Ethernight Club',
  'Constance',
  'Machinations',
  'Hidden Agenda',
  'Spy Groove',
  'Kool Kats',
  'Brain Dance',
  'Envision',
  'Investigations',
  'On the Ground',
  'Impending Boom',
];

function parseArgs(argv) {
  let outDir = path.resolve(process.cwd(), 'data/audio');
  let force = false;
  let normalize = true;
  let concurrency = 4;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) {
      outDir = path.resolve(argv[++i]);
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--no-normalize') {
      normalize = false;
    } else if (arg === '--concurrency' && argv[i + 1]) {
      concurrency = Math.max(1, Math.min(8, Number.parseInt(argv[++i], 10) || 4));
    }
  }

  return { outDir, force, normalize, concurrency };
}

function slugifyTitle(title) {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function hasFfmpeg() {
  try {
    await execFileAsync('ffmpeg', ['-version']);
    return true;
  } catch {
    return false;
  }
}

async function downloadAndProcessTrack({ scene, index, piece, outDir, force, useFfmpeg }) {
  const num = String(index + 1).padStart(2, '0');
  const filename = `${num}-${slugifyTitle(piece.title)}.mp3`;
  const destPath = path.join(outDir, scene, filename);

  if (!force && fs.existsSync(destPath) && fs.statSync(destPath).size > 10_000) {
    console.log(`[skip] ${scene}/${filename}`);
    return { scene, filename, title: piece.title, credit: piece.credit };
  }

  const res = await fetch(piece.url, {
    headers: { 'User-Agent': 'Vibe-Foco-BGM-Downloader/1.0' },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ao baixar "${piece.title}" (${piece.url})`);
  }
  const rawBuffer = Buffer.from(await res.arrayBuffer());
  const rawTmp = `${destPath}.raw.tmp-${process.pid}-${Date.now()}.mp3`;
  const normTmp = `${destPath}.norm.tmp-${process.pid}-${Date.now()}.mp3`;

  try {
    fs.writeFileSync(rawTmp, rawBuffer);
    if (useFfmpeg) {
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-v',
          'error',
          '-i',
          rawTmp,
          '-vn',
          '-af',
          'loudnorm=I=-16:TP=-1.5:LRA=11',
          '-c:a',
          'libmp3lame',
          '-b:a',
          '128k',
          '-metadata',
          `title=${piece.title}`,
          '-metadata',
          'artist=Kevin MacLeod (incompetech.com)',
          '-metadata',
          'comment=Licensed under Creative Commons: By Attribution 4.0 License (https://creativecommons.org/licenses/by/4.0/). Modified from original: loudness-normalized to -16 LUFS (EBU R128) and re-encoded to 128 kbps MP3 via FFmpeg.',
          normTmp,
        ],
        { maxBuffer: 4 * 1024 * 1024 },
      );
      fs.renameSync(normTmp, destPath);
      fs.rmSync(rawTmp, { force: true });
    } else {
      fs.renameSync(rawTmp, destPath);
    }
    const sizeKb = Math.round(fs.statSync(destPath).size / 1024);
    console.log(`[ok]   ${scene}/${filename} (${sizeKb} KB)`);
    return { scene, filename, title: piece.title, credit: piece.credit };
  } catch (err) {
    fs.rmSync(rawTmp, { force: true });
    fs.rmSync(normTmp, { force: true });
    throw err;
  }
}

async function main() {
  const { outDir, force, normalize, concurrency } = parseArgs(process.argv.slice(2));
  fs.mkdirSync(path.join(outDir, 'lobby'), { recursive: true });
  fs.mkdirSync(path.join(outDir, 'round'), { recursive: true });

  const ffmpegAvailable = normalize && (await hasFfmpeg());
  if (normalize && !ffmpegAvailable) {
    console.warn('ffmpeg não encontrado — salvando MP3s originais sem normalização de volume.');
  }

  console.log(`Consultando catálogo oficial Incompetech (${CATALOG_URL})...`);
  const catRes = await fetch(CATALOG_URL);
  if (!catRes.ok) {
    throw new Error(`Falha ao consultar catálogo Incompetech: HTTP ${catRes.status}`);
  }
  const catalog = await catRes.json();
  const byTitle = new Map(catalog.map((p) => [p.title, p]));

  const jobs = [];
  for (const [index, title] of LOBBY_TRACKS.entries()) {
    const piece = byTitle.get(title);
    if (!piece?.url) throw new Error(`Faixa de lobby não encontrada no catálogo: ${title}`);
    jobs.push({ scene: 'lobby', index, piece });
  }
  for (const [index, title] of ROUND_TRACKS.entries()) {
    const piece = byTitle.get(title);
    if (!piece?.url) throw new Error(`Faixa de rodada não encontrada no catálogo: ${title}`);
    jobs.push({ scene: 'round', index, piece });
  }

  console.log(
    `Baixando ${jobs.length} faixas para ${outDir} (normalização=${ffmpegAvailable ? 'loudnorm -16 LUFS / 128k' : 'off'}, concorrência=${concurrency})...`,
  );

  const results = [];
  let cursor = 0;
  async function worker() {
    while (cursor < jobs.length) {
      const idx = cursor++;
      const job = jobs[idx];
      const info = await downloadAndProcessTrack({
        ...job,
        outDir,
        force,
        useFfmpeg: ffmpegAvailable,
      });
      results[idx] = info;
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const creditLines = [
    'Vibe-Foco — Créditos das Trilhas Instrumentais (CC BY 4.0)',
    'Todas as faixas abaixo são de Kevin MacLeod (https://incompetech.com)',
    'Catálogo original: https://incompetech.com/music/royalty-free/music.html',
    'Licensed under Creative Commons: By Attribution 4.0 License',
    'https://creativecommons.org/licenses/by/4.0/',
    ffmpegAvailable
      ? 'Modificações (CC BY 4.0 §3(a)(1)(B)): arquivos originais normalizados em loudness EBU R128 (-16 LUFS, TP -1.5 dB, LRA 11) e recodificados para MP3 128 kbps via FFmpeg, sem alterações musicais.'
      : 'Modificações: nenhuma (arquivos originais preservados com --no-normalize / sem FFmpeg).',
    '',
    '=== LOBBY (Jazz / Lounge / Sala de Espera) ===',
    ...results.filter((r) => r.scene === 'lobby').map((r) => `- "${r.title}" (${r.filename})`),
    '',
    '=== RODADA (Tensão / Mistério / Foco) ===',
    ...results.filter((r) => r.scene === 'round').map((r) => `- "${r.title}" (${r.filename})`),
    '',
  ];
  fs.writeFileSync(path.join(outDir, 'CREDITS.txt'), creditLines.join('\n'), 'utf8');

  console.log(`\nConcluído! ${results.length} faixas prontas em ${outDir}`);
}

main().catch((err) => {
  console.error('Erro:', err);
  process.exit(1);
});
