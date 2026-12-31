import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Linter } from 'eslint';
import { buildApp, type AppInstance } from '../app.js';
import { loadConfig } from '../config.js';
import { isAncientBrowserUserAgent, resolveAncientTvRedirect } from './ancientBrowser.js';

const TIZEN_TV_UA =
  'Mozilla/5.0 (SMART-TV; Linux; Tizen 5.0) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/2.2 Chrome/63.0.3239.84 TV Safari/537.36';
const TIZEN_DESKTOP_MODE_UA =
  'Mozilla/5.0 (X11; Linux i686) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/2.2 Chrome/63.0.3239.84 Safari/537.36';
const MODERN_CHROME_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const OLD_IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 15_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1';

describe('ancientBrowser detection, app auto-redirect, QR SVG & Chrome-63 asset hygiene', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('redirects Chrome < 111 / Tizen 5.0 on /, /tv, and /tv/:code to /tv-ancient without touching player/admin routes', () => {
    expect(resolveAncientTvRedirect('/', TIZEN_TV_UA)).toBe('/tv-ancient');
    expect(resolveAncientTvRedirect('/', TIZEN_DESKTOP_MODE_UA)).toBe('/tv-ancient');
    expect(resolveAncientTvRedirect('/tv', TIZEN_TV_UA)).toBe('/tv-ancient');
    expect(resolveAncientTvRedirect('/tv/a7k9m2', TIZEN_TV_UA)).toBe('/tv-ancient/A7K9M2');

    // Never redirect player, admin, API, or already-ancient routes
    expect(resolveAncientTvRedirect('/tv-ancient', TIZEN_TV_UA)).toBeNull();
    expect(resolveAncientTvRedirect('/tv-ancient/A7K9M2', TIZEN_TV_UA)).toBeNull();
    expect(resolveAncientTvRedirect('/join/A7K9M2', TIZEN_TV_UA)).toBeNull();
    expect(resolveAncientTvRedirect('/play/A7K9M2', TIZEN_TV_UA)).toBeNull();
    expect(resolveAncientTvRedirect('/admin', TIZEN_TV_UA)).toBeNull();

    // Modern browsers stay on modern SPA
    expect(resolveAncientTvRedirect('/', MODERN_CHROME_UA)).toBeNull();
    expect(resolveAncientTvRedirect('/tv/A7K9M2', MODERN_CHROME_UA)).toBeNull();

    // Older iPhones & Android Mobile phones visiting `/` can still join as players, but explicit `/tv` redirects
    expect(isAncientBrowserUserAgent(OLD_IPHONE_UA, false)).toBe(false);
    expect(resolveAncientTvRedirect('/', OLD_IPHONE_UA)).toBeNull();
    expect(resolveAncientTvRedirect('/tv', OLD_IPHONE_UA)).toBe('/tv-ancient');
    const OLD_ANDROID_MOBILE_UA =
      'Mozilla/5.0 (Linux; Android 8.0.0; SM-G930F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/70.0.3538.110 Mobile Safari/537.36';
    expect(isAncientBrowserUserAgent(OLD_ANDROID_MOBILE_UA, false)).toBe(false);
    expect(resolveAncientTvRedirect('/', OLD_ANDROID_MOBILE_UA)).toBeNull();
    expect(resolveAncientTvRedirect('/tv', OLD_ANDROID_MOBILE_UA)).toBe('/tv-ancient');
  });

  it('performs app-level 302 redirect for Tizen Chrome 63, serves /tv-ancient HTML, and generates QR SVG', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-foco-ancient-'));
    const clientDistDir = path.join(tmpDir, 'client-dist');
    fs.mkdirSync(path.join(clientDistDir, 'tv-ancient'), { recursive: true });
    fs.writeFileSync(path.join(clientDistDir, 'index.html'), '<html><body>MODERN</body></html>');
    fs.writeFileSync(
      path.join(clientDistDir, 'tv-ancient', 'index.html'),
      '<html><body>ANCIENT_TV</body></html>',
    );
    const imagesDir = path.join(tmpDir, 'images');
    fs.mkdirSync(imagesDir, { recursive: true });

    const config = loadConfig({
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      DATA_DIR: tmpDir,
      IMAGES_DIR: imagesDir,
      DEFAULT_IMAGES_DIR: imagesDir,
      CLIENT_DIST_DIR: clientDistDir,
      ENABLE_IMAGE_WARMUP: 'false',
    });

    const app: AppInstance = await buildApp(config);
    cleanups.push(async () => {
      await app.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    // Tizen 5.0 Chrome 63 on / -> 302 to /tv-ancient
    const resRoot = await app.fastify.inject({
      method: 'GET',
      url: '/',
      headers: { 'user-agent': TIZEN_TV_UA },
    });
    expect(resRoot.statusCode).toBe(302);
    expect(resRoot.headers.location).toBe('/tv-ancient');

    // Tizen 5.0 on /tv/A7K9M2 -> 302 to /tv-ancient/A7K9M2
    const resTvRoom = await app.fastify.inject({
      method: 'GET',
      url: '/tv/A7K9M2',
      headers: { 'user-agent': TIZEN_DESKTOP_MODE_UA },
    });
    expect(resTvRoom.statusCode).toBe(302);
    expect(resTvRoom.headers.location).toBe('/tv-ancient/A7K9M2');

    // Modern Chrome on / -> 200 modern HTML
    const resModern = await app.fastify.inject({
      method: 'GET',
      url: '/',
      headers: { 'user-agent': MODERN_CHROME_UA },
    });
    expect(resModern.statusCode).toBe(200);
    expect(resModern.body).toContain('MODERN');

    // /tv-ancient & /tv-ancient/:code (including trailing slash) serve ancient HTML directly
    const resAncient = await app.fastify.inject({
      method: 'GET',
      url: '/tv-ancient/A7K9M2',
      headers: { 'user-agent': TIZEN_TV_UA },
    });
    expect(resAncient.statusCode).toBe(200);
    expect(resAncient.body).toContain('ANCIENT_TV');

    const resAncientSlash = await app.fastify.inject({
      method: 'GET',
      url: '/tv-ancient/A7K9M2/',
      headers: { 'user-agent': TIZEN_TV_UA },
    });
    expect(resAncientSlash.statusCode).toBe(200);
    expect(resAncientSlash.body).toContain('ANCIENT_TV');

    // QR SVG endpoint returns crisp SVG for valid 6-char code and 400 for invalid code
    const qrRes = await app.fastify.inject({
      method: 'GET',
      url: '/api/rooms/A7K9M2/qr.svg',
      headers: { host: 'foco.zx.zone', 'x-forwarded-proto': 'https' },
    });
    expect(qrRes.statusCode).toBe(200);
    expect(qrRes.headers['content-type']).toContain('image/svg+xml');
    expect(qrRes.body).toContain('<svg');

    const badQrRes = await app.fastify.inject({
      method: 'GET',
      url: '/api/rooms/BAD/qr.svg',
    });
    expect(badQrRes.statusCode).toBe(400);
  });

  it('keeps /tv-ancient assets and legacy-redirect.js 100% free of Chrome-63-breaking JS/CSS syntax', () => {
    const publicDir = path.resolve(import.meta.dirname, '../../../client/public');
    const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '');
    const ancientJs = stripComments(fs.readFileSync(path.join(publicDir, 'tv-ancient/app.js'), 'utf8'));
    const redirectJs = stripComments(fs.readFileSync(path.join(publicDir, 'legacy-redirect.js'), 'utf8'));
    const ancientCss = stripComments(fs.readFileSync(path.join(publicDir, 'tv-ancient/app.css'), 'utf8'));

    for (const src of [ancientJs, redirectJs]) {
      expect(src).not.toMatch(/\?\./);
      expect(src).not.toMatch(/\?\?/);
      expect(src).not.toMatch(/\bcatch\s*\{/);
      expect(src).not.toMatch(/=>/);
      expect(src).not.toMatch(/\b(?:const|let)\s+/);
    }

    expect(ancientCss).not.toMatch(/@layer\b/);
    expect(ancientCss).not.toMatch(/\boklch\(/i);
    expect(ancientCss).not.toMatch(/\bcolor-mix\(/i);
    expect(ancientCss).not.toMatch(/\bbackdrop-filter\b/i);
    expect(ancientCss).not.toMatch(/\baspect-ratio\b/i);
    expect(ancientCss).not.toMatch(/\d+dvh\b/i);

    // Ensure /tv-ancient never leaks voting intervals under the mistyped state.timerHandle name
    expect(ancientJs).not.toMatch(/\bstate\.timerHandle\b/);
    expect(ancientJs).toMatch(/\bstate\.clockOffsetMs\b/);

    // Strict ES5 parse check (catches ES2017 trailing commas in calls, const/let, arrows, etc.)
    const linter = new Linter();
    const rawAncientJs = fs.readFileSync(path.join(publicDir, 'tv-ancient/app.js'), 'utf8');
    const rawRedirectJs = fs.readFileSync(path.join(publicDir, 'legacy-redirect.js'), 'utf8');
    for (const [label, src] of [
      ['tv-ancient/app.js', rawAncientJs],
      ['legacy-redirect.js', rawRedirectJs],
    ] as const) {
      const messages = linter.verify(src, {
        languageOptions: { ecmaVersion: 5, sourceType: 'script' },
      });
      const fatalErrors = messages.filter((m) => m.fatal);
      expect(fatalErrors, `${label} must parse strictly as ES5`).toEqual([]);
    }

    // Ensure /tv-ancient CLIENT_VERSION stays strictly synchronized with root package.json
    const rootPkg = JSON.parse(
      fs.readFileSync(path.resolve(import.meta.dirname, '../../../../package.json'), 'utf8'),
    ) as { version: string };
    expect(ancientJs).toContain(`var CLIENT_VERSION = '${rootPkg.version}';`);
  });
});
