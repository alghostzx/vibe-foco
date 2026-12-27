import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { isValidRoomCode, normalizeRoomCode } from '@vibe-foco/shared';
import type { RoomManager } from '../services/roomManager.js';
import type { StreamCoordinator } from '../services/streamCoordinator.js';

/**
 * Proxies binary fMP4 WebSocket streams from `/api/stream/:code/ws` to the internal
 * `vibe-foco-streamer` sidecar so Smart TVs receive hardware-decoded H.264/AAC video
 * 100% over standard HTTPS/WSS (port 443) with zero extra ports or firewall rules.
 */
export function attachStreamWsProxy(
  httpServer: HttpServer,
  roomManager: RoomManager,
  streamCoordinator: StreamCoordinator,
): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    const urlPath = (req.url ?? '').split('?')[0] ?? '';

    // Let Socket.IO handle its own upgrades untouched
    if (urlPath.startsWith('/socket.io')) {
      return;
    }

    const match = /^\/api\/stream\/([A-Za-z0-9-]+)\/ws$/.exec(urlPath);
    if (!match) {
      socket.destroy();
      return;
    }

    const code = normalizeRoomCode(match[1] ?? '');
    if (!isValidRoomCode(code)) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const room = roomManager.getRoom(code);
    const upstream = streamCoordinator.getUpstreamWsTarget(code);
    if (!room || !upstream || room.settings.tvRenderMode !== 'stream') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (clientWs) => {
      const upstreamWs = new WebSocket(upstream.url, {
        headers: upstream.headers,
      });

      upstreamWs.on('message', (data, isBinary) => {
        if (clientWs.readyState !== WebSocket.OPEN) return;
        // Drop binary video chunks if a slow client builds up >4MB queue
        if (isBinary && clientWs.bufferedAmount > 4 * 1024 * 1024) return;
        clientWs.send(data, { binary: isBinary });
      });

      upstreamWs.on('close', (closeCode, reason) => {
        if (clientWs.readyState === WebSocket.OPEN || clientWs.readyState === WebSocket.CONNECTING) {
          clientWs.close(closeCode >= 1000 && closeCode < 5000 ? closeCode : 1000, reason.toString());
        }
      });

      upstreamWs.on('error', () => {
        if (clientWs.readyState === WebSocket.OPEN || clientWs.readyState === WebSocket.CONNECTING) {
          clientWs.close(1011, 'Stream upstream unavailable');
        }
      });

      clientWs.on('close', () => {
        if (upstreamWs.readyState === WebSocket.OPEN || upstreamWs.readyState === WebSocket.CONNECTING) {
          upstreamWs.close(1000);
        }
      });

      clientWs.on('error', () => {
        if (upstreamWs.readyState === WebSocket.OPEN || upstreamWs.readyState === WebSocket.CONNECTING) {
          upstreamWs.terminate();
        }
      });
    });
  });

  return wss;
}
