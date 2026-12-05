import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { RoomManager } from './RoomManager.js';
import { buildStandaloneHtml } from '../scripts/build-standalone.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const SHARED_DIR = path.join(ROOT_DIR, 'shared');
const OFFLINE_HTML_PATH = path.join(ROOT_DIR, 'downloads', 'fluidfighting-offline.html');

export function createGameServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Allow embedding & cross-origin friendly static usage without breaking Render or live previews
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  const roomManager = new RoomManager();

  app.get('/health', (_req, res) => {
    res.status(200).json(roomManager.getHealthStats());
  });

  app.get('/healthz', (_req, res) => {
    res.status(200).json(roomManager.getHealthStats());
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({
      rooms: roomManager.getPublicRoomsSummary(),
      ...roomManager.getHealthStats()
    });
  });

  app.get('/download/offline', (_req, res) => {
    if (!fs.existsSync(OFFLINE_HTML_PATH)) {
      buildStandaloneHtml();
    }
    res.download(OFFLINE_HTML_PATH, 'fluidfighting-offline.html');
  });

  app.use('/shared', express.static(SHARED_DIR, {
    maxAge: process.env.NODE_ENV === 'production' ? '5m' : 0
  }));

  app.use(express.static(PUBLIC_DIR, {
    maxAge: process.env.NODE_ENV === 'production' ? '5m' : 0
  }));

  // SPA / invite-link fallback
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/shared/')) {
      return next();
    }
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    maxPayload: 64 * 1024
  });

  wss.on('connection', (ws, req) => {
    let initialName = null;
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      initialName = url.searchParams.get('name');
    } catch {
      // ignore malformed URL
    }

    const client = roomManager.registerClient(ws, initialName);

    ws.on('pong', () => {
      client.isAlive = true;
      client.lastSeen = Date.now();
    });

    ws.on('message', (data) => {
      const text = typeof data === 'string' ? data : data.toString('utf8');
      roomManager.handleMessage(client.id, text);
    });

    ws.on('close', () => {
      roomManager.unregisterClient(client.id);
    });

    ws.on('error', () => {
      roomManager.unregisterClient(client.id);
    });
  });

  const heartbeatInterval = setInterval(() => {
    roomManager.pruneStaleClients();
  }, 15000);
  if (heartbeatInterval.unref) heartbeatInterval.unref();

  return {
    app,
    server,
    wss,
    roomManager,
    close: () =>
      new Promise((resolve) => {
        clearInterval(heartbeatInterval);
        for (const room of roomManager.rooms.values()) {
          roomManager._stopRoomLoop(room);
        }
        wss.close(() => {
          server.close(() => resolve());
        });
      })
  };
}

// Start server when run directly
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  const port = Number(process.env.PORT) || 3000;
  const host = '0.0.0.0';
  const instance = createGameServer();

  instance.server.listen(port, host, () => {
    console.log(`[FLUIDFIGHTING] Server listening on http://${host}:${port}`);
  });

  const shutdown = () => {
    console.log('[FLUIDFIGHTING] Shutting down gracefully...');
    instance.close().then(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
