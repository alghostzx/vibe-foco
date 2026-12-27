import React, { useEffect, useRef, useState } from 'react';
import { Volume2, Maximize2, Minimize2, AlertTriangle } from 'lucide-react';
import type { RoomStreamState } from '@vibe-foco/shared';

interface TvStreamPlayerProps {
  code: string;
  streamState: RoomStreamState;
}

interface StreamInitMessage {
  type: 'init';
  codec: string;
  width: number;
  height: number;
  fps: number;
  encoder: string;
}

interface StreamStatusMessage {
  type: 'status';
  status: RoomStreamState['status'];
  stageLabel?: string;
  error?: string;
  kbps?: number;
  fps?: number;
}

/**
 * Ultra-lightweight hardware-decoded MSE H.264/AAC video player for weak Smart TVs.
 * Intentionally avoids Framer Motion, CSS backdrop-filter, and heavy DOM layers
 * so the Smart TV CPU stays nearly idle while its hardware VPU decodes 720p/1080p/4K video.
 */
export const TvStreamPlayer: React.FC<TvStreamPlayerProps> = ({ code, streamState }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [stageLabel, setStageLabel] = useState(
    streamState.stageLabel ?? 'Aquecendo render remoto na GPU...',
  );
  const [videoReady, setVideoReady] = useState(false);
  const [mutedPrompt, setMutedPrompt] = useState(false);
  const [unsupportedError, setUnsupportedError] = useState<string | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (streamState.stageLabel) {
      setStageLabel(streamState.stageLabel);
    }
  }, [streamState.stageLabel]);

  useEffect(() => {
    let hideTimer: number | null = null;
    const show = () => {
      setControlsVisible(true);
      if (hideTimer) window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => setControlsVisible(false), 4500);
    };
    show();
    window.addEventListener('pointermove', show);
    window.addEventListener('keydown', show);
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      if (hideTimer) window.clearTimeout(hideTimer);
      window.removeEventListener('pointermove', show);
      window.removeEventListener('keydown', show);
      document.removeEventListener('fullscreenchange', onFs);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof MediaSource === 'undefined') {
      setUnsupportedError(
        'Este navegador não suporta MediaSource Extensions (MSE) para vídeo ao vivo de baixa latência. Peça ao anfitrião para voltar ao modo Nativo.',
      );
      return;
    }

    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let objectUrl: string | null = null;
    let mediaSource: MediaSource | null = null;
    let sourceBuffer: SourceBuffer | null = null;
    let queue: Uint8Array[] = [];
    let isAppending = false;

    const cleanupMedia = () => {
      queue = [];
      isAppending = false;
      sourceBuffer = null;
      if (mediaSource && mediaSource.readyState === 'open') {
        try {
          mediaSource.endOfStream();
        } catch {
          // ignore
        }
      }
      mediaSource = null;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
    };

    const flushQueue = () => {
      if (disposed || !sourceBuffer || isAppending || sourceBuffer.updating) return;
      const video = videoRef.current;

      // Trim old buffer behind playhead so low-RAM Smart TVs never OOM
      if (video && sourceBuffer.buffered.length > 0) {
        const start = sourceBuffer.buffered.start(0);
        const end = sourceBuffer.buffered.end(sourceBuffer.buffered.length - 1);
        if (video.currentTime - start > 6) {
          try {
            isAppending = true;
            sourceBuffer.remove(start, Math.max(start + 0.5, video.currentTime - 2.5));
            return;
          } catch {
            isAppending = false;
          }
        }
        // Keep playback tight near the live edge (<1.4s drift)
        if (end - video.currentTime > 1.4) {
          try {
            video.currentTime = Math.max(0, end - 0.25);
          } catch {
            // ignore
          }
        }
      }

      const next = queue.shift();
      if (!next) return;

      try {
        isAppending = true;
        const copy = new Uint8Array(next.byteLength);
        copy.set(next);
        sourceBuffer.appendBuffer(copy.buffer);
      } catch {
        isAppending = false;
        // QuotaExceeded or transient state -> clear backlog and retry on next keyframe
        queue = [];
      }
    };

    const initPipeline = (codec: string) => {
      if (!MediaSource.isTypeSupported(codec)) {
        setUnsupportedError(
          `Este navegador não suporta decodificação MSE para ${codec}. Peça ao anfitrião para escolher 1080p/720p ou voltar ao modo Nativo.`,
        );
        return;
      }

      cleanupMedia();
      const video = videoRef.current;
      if (!video) return;

      const ms = new MediaSource();
      mediaSource = ms;
      objectUrl = URL.createObjectURL(ms);
      video.src = objectUrl;

      ms.addEventListener('sourceopen', () => {
        if (disposed || mediaSource !== ms) return;
        try {
          const sb = ms.addSourceBuffer(codec);
          sb.mode = 'segments';
          sb.addEventListener('updateend', () => {
            isAppending = false;
            flushQueue();
          });
          sourceBuffer = sb;
          flushQueue();
        } catch {
          setUnsupportedError(
            `Falha ao inicializar decodificador de hardware para ${codec}.`,
          );
        }
      });

      // Attempt unmuted autoplay first (often permitted because user clicked "Modo TV");
      // gracefully fall back to muted + big Unmute button if browser blocks sound.
      video.muted = false;
      void video
        .play()
        .then(() => {
          if (!disposed) setMutedPrompt(false);
        })
        .catch(() => {
          if (disposed) return;
          video.muted = true;
          setMutedPrompt(true);
          void video.play().catch(() => {});
        });
    };

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/api/stream/${encodeURIComponent(code)}/ws`;

      ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';

      ws.onmessage = (ev) => {
        if (disposed) return;
        if (typeof ev.data === 'string') {
          try {
            const msg = JSON.parse(ev.data) as StreamInitMessage | StreamStatusMessage;
            if (msg.type === 'status') {
              if (msg.stageLabel) setStageLabel(msg.stageLabel);
            } else if (msg.type === 'init') {
              initPipeline(msg.codec);
            }
          } catch {
            // ignore malformed JSON
          }
          return;
        }

        if (ev.data instanceof ArrayBuffer) {
          queue.push(new Uint8Array(ev.data));
          // Cap queue defensively if decoder lags
          if (queue.length > 24) {
            queue.splice(0, queue.length - 8);
          }
          flushQueue();
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        reconnectTimer = window.setTimeout(() => {
          if (!disposed) connect();
        }, 1200);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
      cleanupMedia();
    };
  }, [code, streamState.resolution]);

  const handleUnmute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = false;
    setMutedPrompt(false);
    void video.play().catch(() => {});
  };

  const handleToggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
  };

  return (
    <div
      data-testid="tv-stream-player"
      className="fixed inset-0 bg-[#140724] flex items-center justify-center overflow-hidden select-none"
    >
      <video
        ref={videoRef}
        playsInline
        autoPlay
        onPlaying={() => setVideoReady(true)}
        className={`w-full h-full object-contain transition-opacity duration-300 ${
          videoReady ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Lightweight warmup / loading screen (zero blur, pure CSS spin) */}
      {(!videoReady || unsupportedError) && (
        <div
          data-testid="tv-stream-loading"
          className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center gap-5 bg-[#1b0b2e]"
        >
          {unsupportedError ? (
            <>
              <AlertTriangle className="w-14 h-14 text-amber-400" />
              <h1 className="font-display text-3xl font-bold text-cream">
                Navegador incompatível com Stream MSE
              </h1>
              <p className="text-base text-cream/80 max-w-xl font-semibold">{unsupportedError}</p>
            </>
          ) : (
            <>
              <div className="w-16 h-16 rounded-full border-4 border-white/15 border-t-brand-gold animate-spin" />
              <div className="space-y-1.5">
                <div className="inline-block rounded-full bg-brand-gold/20 border border-brand-gold/50 px-4 py-1 font-display text-sm font-bold text-brand-gold">
                  STREAM GPU • {streamState.resolution.toUpperCase()}30 • SALA {code}
                </div>
                <h1 className="font-display text-3xl sm:text-4xl font-bold text-cream">
                  Preparando transmissão de vídeo...
                </h1>
                <p className="text-base text-cream/75 font-semibold">{stageLabel}</p>
              </div>
              <div className="w-72 max-w-full h-2 rounded-full bg-white/10 overflow-hidden">
                <div className="h-full w-2/3 rounded-full bg-brand-gold animate-pulse" />
              </div>
            </>
          )}
        </div>
      )}

      {/* Minimal TV-remote-friendly controls (auto-hide) */}
      {videoReady && (mutedPrompt || controlsVisible) && (
        <div className="fixed bottom-5 right-5 flex items-center gap-3 z-20">
          {mutedPrompt && (
            <button
              type="button"
              data-testid="btn-stream-unmute"
              onClick={handleUnmute}
              className="cursor-pointer rounded-2xl bg-brand-gold hover:bg-yellow-300 text-plum-950 font-display font-bold px-5 py-3 text-base shadow-xl flex items-center gap-2"
            >
              <Volume2 className="w-5 h-5" />
              Ativar Som
            </button>
          )}
          <button
            type="button"
            data-testid="btn-stream-fullscreen"
            onClick={handleToggleFullscreen}
            title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
            className="cursor-pointer rounded-2xl bg-black/70 hover:bg-black/85 border border-white/20 text-cream font-bold px-4 py-3 text-sm flex items-center gap-2"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            {isFullscreen ? 'Sair' : 'Tela Cheia'}
          </button>
        </div>
      )}
    </div>
  );
};
