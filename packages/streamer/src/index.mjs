import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { WebSocket, WebSocketServer } from 'ws';
import { Fmp4StreamParser } from './fmp4Parser.mjs';

const execFileAsync = promisify(execFile);

const PORT = Number.parseInt(process.env.STREAMER_PORT ?? '3001', 10);
const HOST = process.env.STREAMER_HOST ?? '0.0.0.0';
const APP_INTERNAL_URL = (process.env.APP_INTERNAL_URL ?? 'http://vibe-foco:3000').replace(/\/+$/, '');
const STREAMER_SECRET = (process.env.STREAMER_SECRET ?? '').trim();
const IDLE_TIMEOUT_MS = Number.parseInt(process.env.STREAM_IDLE_TIMEOUT_MS ?? '60000', 10);
const HARD_MAX_SESSIONS = Math.max(1, Number.parseInt(process.env.STREAM_MAX_CONCURRENT ?? '2', 10));
const CHROMIUM_BIN = process.env.CHROMIUM_BIN ?? detectChromiumBin();
const PREFER_ENCODER = (process.env.STREAM_ENCODER ?? 'auto').toLowerCase(); // auto | nvenc | libx264

const RESOLUTION_PRESETS = {
  '720p': { width: 1280, height: 720, scale: 1, fps: 30, cq: 21, maxrate: '6M', bufsize: '12M' },
  '1080p': { width: 1920, height: 1080, scale: 1, fps: 30, cq: 20, maxrate: '12M', bufsize: '24M' },
  '4k': { width: 3840, height: 2160, scale: 2, fps: 30, cq: 20, maxrate: '22M', bufsize: '44M' },
};

function detectChromiumBin() {
  for (const bin of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']) {
    if (fs.existsSync(bin)) return bin;
  }
  return 'chromium';
}

async function detectHardwareEncoder() {
  if (PREFER_ENCODER === 'libx264') return 'libx264';
  try {
    // Quick 1-frame real NVENC smoke test to verify NVIDIA runtime + driver actually work
    await execFileAsync(
      'ffmpeg',
      [
        '-hide_banner',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=black:s=256x256:d=0.05:r=30',
        '-c:v',
        'h264_nvenc',
        '-f',
        'null',
        '-',
      ],
      { timeout: 8000 },
    );
    return 'h264_nvenc';
  } catch (err) {
    console.warn('[streamer] h264_nvenc unavailable, falling back to libx264:', err?.stderr || err?.message);
    return 'libx264';
  }
}

async function ensurePulseAudioRunning() {
  try {
    await execFileAsync('pactl', ['info'], { timeout: 3000 });
    return true;
  } catch {
    try {
      await execFileAsync(
        'pulseaudio',
        [
          '--start',
          '--daemonize=yes',
          '--exit-idle-time=-1',
          '--disallow-exit',
          '--log-target=stderr',
        ],
        { timeout: 5000 },
      );
      await new Promise((r) => setTimeout(r, 400));
      return true;
    } catch (err) {
      console.warn('[streamer] PulseAudio unavailable, streaming video-only:', err?.message);
      return false;
    }
  }
}

class StreamSession {
  constructor({ code, resolution, targetUrl, displayNum, encoder, pulseAvailable, onClosed }) {
    this.code = code;
    this.resolution = resolution;
    this.preset = RESOLUTION_PRESETS[resolution] ?? RESOLUTION_PRESETS['1080p'];
    this.targetUrl = targetUrl;
    this.displayNum = displayNum;
    this.encoder = encoder;
    this.pulseAvailable = pulseAvailable;
    this.onClosed = onClosed;

    this.status = 'starting';
    this.stageLabel = 'Inicializando display virtual...';
    this.error = undefined;
    this.startedAt = Date.now();
    this.codec = 'video/mp4; codecs="avc1.640033,mp4a.40.2"';
    this.initSegment = null;
    this.lastFragment = null;

    this.viewers = new Set();
    this.xvfb = null;
    this.chrome = null;
    this.ffmpeg = null;
    this.pulseModuleId = null;
    this.chromeProfileDir = path.join(os.tmpdir(), `vibe-foco-chrome-${code}-${Date.now()}`);
    this.idleTimer = null;
    this.closed = false;

    this.bytesThisWindow = 0;
    this.lastRateAt = Date.now();
    this.kbps = 0;
    this.fps = 0;
  }

  toInfo() {
    return {
      code: this.code,
      resolution: this.resolution,
      status: this.status,
      stageLabel: this.stageLabel,
      encoder: this.encoder,
      codec: this.codec,
      viewers: this.viewers.size,
      startedAt: this.startedAt,
      kbps: this.kbps,
      fps: this.fps,
      error: this.error,
    };
  }

  broadcastStatus() {
    const msg = JSON.stringify({
      type: 'status',
      ...this.toInfo(),
    });
    for (const ws of this.viewers) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(msg);
      }
    }
  }

  addViewer(ws) {
    this.viewers.add(ws);
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }

    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'status', ...this.toInfo() }));
      if (this.initSegment) {
        ws.send(
          JSON.stringify({
            type: 'init',
            codec: this.codec,
            width: this.preset.width,
            height: this.preset.height,
            fps: this.preset.fps,
            encoder: this.encoder,
          }),
        );
        ws.send(this.initSegment, { binary: true });
        if (this.lastFragment) {
          ws.send(this.lastFragment, { binary: true });
        }
      }
    }

    ws.on('close', () => {
      this.viewers.delete(ws);
      this.scheduleIdleCheck();
    });
  }

  scheduleIdleCheck() {
    if (this.closed || this.viewers.size > 0) return;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (!this.closed && this.viewers.size === 0) {
        console.log(`[streamer:${this.code}] No viewers for ${IDLE_TIMEOUT_MS}ms, stopping session.`);
        void this.stop();
      }
    }, IDLE_TIMEOUT_MS);
  }

  async start() {
    const { width, height, scale, fps, cq, maxrate, bufsize } = this.preset;
    const display = `:${this.displayNum}`;

    try {
      // 1. Start Xvfb at exact target resolution
      this.stageLabel = `Subindo tela virtual ${width}×${height}...`;
      this.broadcastStatus();
      this.xvfb = spawn(
        'Xvfb',
        [display, '-screen', '0', `${width}x${height}x24`, '-ac', '+extension', 'GLX', '+render', '-noreset'],
        { stdio: ['ignore', 'ignore', 'pipe'] },
      );
      await new Promise((r) => setTimeout(r, 450));
      if (this.closed) return;

      // 2. Create isolated PulseAudio null-sink for this room's audio
      let sinkName = null;
      if (this.pulseAvailable) {
        try {
          sinkName = `vf_${this.code.toLowerCase()}_${this.displayNum}`;
          const { stdout } = await execFileAsync('pactl', [
            'load-module',
            'module-null-sink',
            `sink_name=${sinkName}`,
            `sink_properties=device.description=VibeFoco_${this.code}`,
          ]);
          this.pulseModuleId = stdout.trim();
        } catch (err) {
          console.warn(`[streamer:${this.code}] Failed to create pulse sink:`, err?.message);
          sinkName = null;
        }
      }
      if (this.closed) return;

      // 3. Launch Chromium in kiosk mode pointed at internal TV renderer URL
      this.stageLabel = `Abrindo sala ${this.code} no Chromium (${this.resolution.toUpperCase()})...`;
      this.broadcastStatus();
      const defaultProfileDir = path.join(this.chromeProfileDir, 'Default');
      fs.mkdirSync(defaultProfileDir, { recursive: true });
      fs.writeFileSync(
        path.join(defaultProfileDir, 'Preferences'),
        JSON.stringify({
          translate: { enabled: false },
          intl: { accept_languages: 'pt-BR,pt' },
          browser: { check_default_browser: false },
        }),
        'utf8',
      );

      // Chromium --window-size is in CSS DIP pixels (physical = windowSize * scale)
      const logicalWidth = Math.round(width / scale);
      const logicalHeight = Math.round(height / scale);

      const chromeArgs = [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-infobars',
        '--no-first-run',
        '--no-default-browser-check',
        '--lang=pt-BR',
        '--disable-translate',
        '--disable-features=Translate,TranslateUI,OptimizationHints,MediaRouter',
        '--disable-notifications',
        '--disable-component-update',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        '--autoplay-policy=no-user-gesture-required',
        '--kiosk',
        '--window-position=0,0',
        `--window-size=${logicalWidth},${logicalHeight}`,
        `--force-device-scale-factor=${scale}`,
        `--user-data-dir=${this.chromeProfileDir}`,
        '--hide-scrollbars',
        this.targetUrl,
      ];

      this.chrome = spawn(CHROMIUM_BIN, chromeArgs, {
        env: {
          ...process.env,
          DISPLAY: display,
          LANG: 'pt_BR.UTF-8',
          LANGUAGE: 'pt_BR:pt',
          ...(sinkName ? { PULSE_SINK: sinkName } : {}),
        },
        stdio: ['ignore', 'ignore', 'pipe'],
      });

      this.chrome.on('exit', (code) => {
        if (!this.closed) {
          this.status = 'error';
          this.error = `Chromium encerrou inesperadamente (código ${code ?? 'desconhecido'}).`;
          this.broadcastStatus();
          void this.stop();
        }
      });

      // Give Chromium a brief head start to paint the room before FFmpeg grabs frames
      await new Promise((r) => setTimeout(r, 1400));
      if (this.closed) return;

      // 4. Start FFmpeg capturing X11 + PulseAudio -> fragmented MP4 (H.264 NVENC VBR + AAC)
      this.stageLabel = `Conectando encoder ${this.encoder === 'h264_nvenc' ? 'NVIDIA NVENC' : 'CPU x264'}...`;
      this.broadcastStatus();

      const ffmpegArgs = [
        '-hide_banner',
        '-loglevel',
        'warning',
        '-stats_period',
        '1',
        '-progress',
        'pipe:2',
        '-thread_queue_size',
        '128',
        '-f',
        'x11grab',
        '-draw_mouse',
        '0',
        '-framerate',
        String(fps),
        '-video_size',
        `${width}x${height}`,
        '-i',
        `${display}.0`,
      ];

      if (sinkName) {
        ffmpegArgs.push(
          '-thread_queue_size',
          '256',
          '-f',
          'pulse',
          '-ac',
          '2',
          '-ar',
          '48000',
          '-i',
          `${sinkName}.monitor`,
        );
      }

      if (this.encoder === 'h264_nvenc') {
        ffmpegArgs.push(
          '-c:v',
          'h264_nvenc',
          '-preset',
          'p4',
          '-tune',
          'ull',
          '-rc',
          'vbr',
          '-cq',
          String(cq),
          '-b:v',
          '0',
          '-maxrate',
          maxrate,
          '-bufsize',
          bufsize,
          '-spatial-aq',
          '1',
          '-pix_fmt',
          'yuv420p',
          '-profile:v',
          'high',
          '-g',
          String(fps * 2),
          '-bf',
          '0',
        );
      } else {
        ffmpegArgs.push(
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-tune',
          'zerolatency',
          '-crf',
          String(cq + 2),
          '-maxrate',
          maxrate,
          '-bufsize',
          bufsize,
          '-pix_fmt',
          'yuv420p',
          '-profile:v',
          'high',
          '-g',
          String(fps * 2),
          '-bf',
          '0',
        );
      }

      if (sinkName) {
        ffmpegArgs.push('-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2');
      } else {
        ffmpegArgs.push('-an');
      }

      ffmpegArgs.push(
        '-movflags',
        'frag_keyframe+empty_moov+default_base_moof+omit_tfhd_offset',
        '-frag_duration',
        '200000',
        '-f',
        'mp4',
        'pipe:1',
      );

      this.ffmpeg = spawn('ffmpeg', ffmpegArgs, {
        env: { ...process.env, DISPLAY: display },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const parser = new Fmp4StreamParser({
        onInit: (initSegment, codec) => {
          this.initSegment = initSegment;
          this.codec = codec;
          this.status = 'live';
          this.stageLabel = `Ao vivo em ${this.resolution.toUpperCase()}30 (${this.encoder})`;
          const initJson = JSON.stringify({
            type: 'init',
            codec: this.codec,
            width,
            height,
            fps,
            encoder: this.encoder,
          });
          const statusJson = JSON.stringify({ type: 'status', ...this.toInfo() });
          for (const ws of this.viewers) {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(statusJson);
              ws.send(initJson);
              ws.send(initSegment, { binary: true });
            }
          }
        },
        onFragment: (fragment) => {
          this.lastFragment = fragment;
          this.bytesThisWindow += fragment.length;
          const now = Date.now();
          if (now - this.lastRateAt >= 1500) {
            const elapsedSec = (now - this.lastRateAt) / 1000;
            this.kbps = Math.round((this.bytesThisWindow * 8) / (elapsedSec * 1000));
            this.bytesThisWindow = 0;
            this.lastRateAt = now;
          }

          for (const ws of this.viewers) {
            if (ws.readyState !== WebSocket.OPEN) continue;
            // Drop frame for severely backpressured client instead of stalling everyone
            if (ws.bufferedAmount > 4 * 1024 * 1024) continue;
            ws.send(fragment, { binary: true });
          }
        },
      });

      this.ffmpeg.stdout.on('data', (chunk) => {
        if (!this.closed) parser.push(chunk);
      });

      let stderrTail = '';
      this.ffmpeg.stderr.on('data', (chunk) => {
        const text = chunk.toString('utf8');
        const fpsMatch = /fps=([\d.]+)/.exec(text);
        if (fpsMatch) {
          this.fps = Math.round(Number.parseFloat(fpsMatch[1]));
        }
        stderrTail = (stderrTail + text).slice(-800);
      });

      this.ffmpeg.on('exit', (code) => {
        if (!this.closed) {
          this.status = 'error';
          this.error = `FFmpeg encerrou (código ${code ?? '?'}): ${stderrTail.trim().slice(-200)}`;
          this.broadcastStatus();
          void this.stop();
        }
      });

      this.scheduleIdleCheck();
    } catch (err) {
      this.status = 'error';
      this.error = err instanceof Error ? err.message : String(err);
      this.broadcastStatus();
      await this.stop();
    }
  }

  async stop() {
    if (this.closed) return;
    this.closed = true;

    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }

    for (const ws of this.viewers) {
      try {
        ws.close(1000, 'Stream encerrado');
      } catch {
        // ignore
      }
    }
    this.viewers.clear();

    const killProc = (proc) => {
      if (!proc || proc.killed) return;
      try {
        proc.kill('SIGTERM');
        setTimeout(() => {
          if (!proc.killed) {
            try {
              proc.kill('SIGKILL');
            } catch {
              // ignore
            }
          }
        }, 1500);
      } catch {
        // ignore
      }
    };

    killProc(this.ffmpeg);
    killProc(this.chrome);
    killProc(this.xvfb);

    if (this.pulseModuleId) {
      try {
        await execFileAsync('pactl', ['unload-module', this.pulseModuleId], { timeout: 2000 });
      } catch {
        // ignore
      }
      this.pulseModuleId = null;
    }

    try {
      fs.rmSync(this.chromeProfileDir, { recursive: true, force: true });
    } catch {
      // ignore
    }

    this.onClosed();
  }
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function isAuthorized(req) {
  if (!STREAMER_SECRET) return true;
  const header = req.headers['x-streamer-secret'];
  return typeof header === 'string' && header === STREAMER_SECRET;
}

async function main() {
  const encoder = await detectHardwareEncoder();
  const pulseAvailable = await ensurePulseAudioRunning();
  console.log(
    `[streamer] Booting on ${HOST}:${PORT} | encoder=${encoder} | pulse=${pulseAvailable} | chrome=${CHROMIUM_BIN} | maxSessions=${HARD_MAX_SESSIONS}`,
  );

  const sessions = new Map();
  let nextDisplayNum = 100;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(res, 200, {
        ok: true,
        encoder,
        pulseAvailable,
        hardMaxSessions: HARD_MAX_SESSIONS,
        activeCount: sessions.size,
        sessions: Array.from(sessions.values()).map((s) => s.toInfo()),
      });
    }

    if (!isAuthorized(req)) {
      return sendJson(res, 401, { error: 'UNAUTHORIZED' });
    }

    const startMatch = /^\/sessions\/([A-Z0-9]{4,16})\/start$/i.exec(url.pathname);
    if (req.method === 'POST' && startMatch) {
      const code = startMatch[1].toUpperCase();
      try {
        const body = await readJsonBody(req);
        const resolution = ['720p', '1080p', '4k'].includes(body.resolution)
          ? body.resolution
          : '1080p';
        const maxConcurrent = Math.min(
          HARD_MAX_SESSIONS,
          Math.max(1, Number(body.maxConcurrent) || HARD_MAX_SESSIONS),
        );
        const targetUrl =
          typeof body.targetUrl === 'string' && body.targetUrl.startsWith('http')
            ? body.targetUrl
            : `${APP_INTERNAL_URL}/tv/${encodeURIComponent(code)}?renderer=1${
                STREAMER_SECRET ? `&secret=${encodeURIComponent(STREAMER_SECRET)}` : ''
              }`;

        const existing = sessions.get(code);
        if (existing) {
          if (existing.resolution === resolution && !existing.closed && existing.status !== 'error') {
            return sendJson(res, 200, { ok: true, session: existing.toInfo() });
          }
          await existing.stop();
          sessions.delete(code);
        }

        if (sessions.size >= maxConcurrent) {
          return sendJson(res, 429, {
            error: 'NO_VACANCY',
            message: 'Todas as vagas de Stream GPU estão ocupadas no momento.',
          });
        }

        nextDisplayNum = nextDisplayNum >= 190 ? 100 : nextDisplayNum + 1;
        const session = new StreamSession({
          code,
          resolution,
          targetUrl,
          displayNum: nextDisplayNum,
          encoder,
          pulseAvailable,
          onClosed: () => {
            if (sessions.get(code) === session) {
              sessions.delete(code);
            }
          },
        });
        sessions.set(code, session);
        void session.start();
        return sendJson(res, 202, { ok: true, session: session.toInfo() });
      } catch (err) {
        return sendJson(res, 400, {
          error: 'START_FAILED',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const sessionMatch = /^\/sessions\/([A-Z0-9]{4,16})$/i.exec(url.pathname);
    if (sessionMatch) {
      const code = sessionMatch[1].toUpperCase();
      const session = sessions.get(code);
      if (req.method === 'GET') {
        if (!session) return sendJson(res, 404, { error: 'NOT_FOUND' });
        return sendJson(res, 200, { ok: true, session: session.toInfo() });
      }
      if (req.method === 'DELETE') {
        if (session) {
          await session.stop();
          sessions.delete(code);
        }
        return sendJson(res, 200, { ok: true });
      }
    }

    return sendJson(res, 404, { error: 'NOT_FOUND' });
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const match = /^\/ws\/([A-Z0-9]{4,16})$/i.exec(url.pathname);
    if (!match || !isAuthorized(req)) {
      socket.destroy();
      return;
    }
    const code = match[1].toUpperCase();
    const session = sessions.get(code);
    if (!session || session.closed) {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      session.addViewer(ws);
    });
  });

  const shutdown = async () => {
    console.log('[streamer] Shutting down all sessions...');
    await Promise.all(Array.from(sessions.values()).map((s) => s.stop()));
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());

  server.listen(PORT, HOST);
}

main().catch((err) => {
  console.error('[streamer] Fatal error:', err);
  process.exit(1);
});
