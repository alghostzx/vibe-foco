import fs from 'node:fs';
import path from 'node:path';

let cachedVersion: string | null = null;

/**
 * Reads the running server package version once from `packages/server/package.json`
 * (or `/app/package.json` in the deployed Docker container).
 */
export function getServerVersion(): string {
  if (cachedVersion !== null) return cachedVersion;
  const candidates = [
    path.resolve(import.meta.dirname, '../../package.json'),
    path.resolve(import.meta.dirname, '../package.json'),
    path.resolve(process.cwd(), 'package.json'),
  ];
  for (const pkgPath of candidates) {
    try {
      if (!fs.existsSync(pkgPath)) continue;
      const raw = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
        name?: string;
        version?: string;
      };
      if (typeof raw.version === 'string' && raw.version.trim()) {
        cachedVersion = raw.version.trim();
        return cachedVersion;
      }
    } catch {
      // Try next candidate
    }
  }
  cachedVersion = '0.0.0';
  return cachedVersion;
}
