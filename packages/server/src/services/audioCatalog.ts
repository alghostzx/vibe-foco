import fs from 'node:fs';
import path from 'node:path';

export type AudioScene = 'lobby' | 'round';

export interface AudioTrackItem {
  id: string;
  scene: AudioScene;
  filename: string;
  title: string;
  url: string;
  sizeBytes: number;
}

export interface InternalAudioTrack extends AudioTrackItem {
  absolutePath: string;
  mimeType: string;
}

const MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.webm': 'audio/webm',
  '.wav': 'audio/wav',
};

const SUPPORTED_EXTS = new Set(Object.keys(MIME_BY_EXT));

function formatTrackTitle(filename: string): string {
  const base = path.basename(filename, path.extname(filename));
  return base
    .replace(/^\d+[-_\s]+/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export class AudioCatalog {
  private readonly audioDir: string;

  constructor(audioDir: string) {
    this.audioDir = path.resolve(audioDir);
    fs.mkdirSync(path.join(this.audioDir, 'lobby'), { recursive: true });
    fs.mkdirSync(path.join(this.audioDir, 'round'), { recursive: true });
  }

  get directory(): string {
    return this.audioDir;
  }

  private scanScene(scene: AudioScene): InternalAudioTrack[] {
    const dir = path.join(this.audioDir, scene);
    if (!fs.existsSync(dir)) return [];

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }

    const tracks: InternalAudioTrack[] = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (entry.name.startsWith('.') || entry.name.includes('.tmp-')) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!SUPPORTED_EXTS.has(ext)) continue;

      const absolutePath = path.join(dir, entry.name);
      let stat: fs.Stats;
      try {
        stat = fs.statSync(absolutePath);
      } catch {
        continue;
      }
      if (stat.size <= 0) continue;

      tracks.push({
        id: `${scene}/${entry.name}`,
        scene,
        filename: entry.name,
        title: formatTrackTitle(entry.name) || entry.name,
        url: `/api/audio/${scene}/${encodeURIComponent(entry.name)}`,
        sizeBytes: stat.size,
        absolutePath,
        mimeType: MIME_BY_EXT[ext] ?? 'audio/mpeg',
      });
    }

    tracks.sort((a, b) => a.filename.localeCompare(b.filename, 'pt-BR', { numeric: true }));
    return tracks;
  }

  listByScene(scene: AudioScene): AudioTrackItem[] {
    return this.scanScene(scene).map(({ absolutePath: _p, mimeType: _m, ...pub }) => pub);
  }

  listAll(): { lobby: AudioTrackItem[]; round: AudioTrackItem[] } {
    return {
      lobby: this.listByScene('lobby'),
      round: this.listByScene('round'),
    };
  }

  readCreditsText(): string | null {
    const creditsPath = path.resolve(this.audioDir, 'CREDITS.txt');
    if (!creditsPath.startsWith(this.audioDir + path.sep)) return null;
    if (!fs.existsSync(creditsPath)) return null;
    try {
      const stat = fs.statSync(creditsPath);
      if (!stat.isFile() || stat.size <= 0 || stat.size > 64 * 1024) return null;
      return fs.readFileSync(creditsPath, 'utf8');
    } catch {
      return null;
    }
  }

  resolveTrack(scene: AudioScene, filename: string): InternalAudioTrack | null {
    const safeName = path.basename(filename);
    if (!safeName || safeName !== filename) return null;
    const ext = path.extname(safeName).toLowerCase();
    if (!SUPPORTED_EXTS.has(ext)) return null;

    const sceneDir = path.resolve(this.audioDir, scene);
    const fullPath = path.resolve(sceneDir, safeName);
    if (!fullPath.startsWith(sceneDir + path.sep)) return null;
    if (!fs.existsSync(fullPath)) return null;

    let stat: fs.Stats;
    try {
      stat = fs.statSync(fullPath);
    } catch {
      return null;
    }
    if (!stat.isFile() || stat.size <= 0) return null;

    return {
      id: `${scene}/${safeName}`,
      scene,
      filename: safeName,
      title: formatTrackTitle(safeName) || safeName,
      url: `/api/audio/${scene}/${encodeURIComponent(safeName)}`,
      sizeBytes: stat.size,
      absolutePath: fullPath,
      mimeType: MIME_BY_EXT[ext] ?? 'audio/mpeg',
    };
  }
}
