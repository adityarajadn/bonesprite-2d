import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';

const DEFAULT_PORT = Number.parseInt(process.env.BONESPRITE_PORT || '8787', 10);
const DEFAULT_HOST = '127.0.0.1';
const RPC_TIMEOUT_MS = 15000;

function isLoopback(addr = '') {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function tokensMatch(expected, actual) {
  if (!expected) return true;
  if (!actual || typeof actual !== 'string') return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function readJsonBody(req, maxBytes = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export function startBridgeServer(options = {}) {
  const port = options.port ?? DEFAULT_PORT;
  const host = options.host ?? DEFAULT_HOST;
  const token = options.token ?? (process.env.BONESPRITE_TOKEN || '');
  const silent = options.silent ?? false;

  const log = (...args) => {
    if (!silent) console.error('[bonesprite-bridge]', ...args);
  };

  /** @type {Set<WebSocket>} */
  const clients = new Set();
  /** @type {WebSocket | null} */
  let activeClient = null;
  let nextReqId = 1;
  /** @type {Map<number, { resolve: Function, reject: Function, timer: NodeJS.Timeout }>} */
  const pending = new Map();

  function pickClient() {
    if (activeClient && activeClient.readyState === WebSocket.OPEN) return activeClient;
    let lastOpen = null;
    for (const ws of clients) {
      if (ws.readyState === WebSocket.OPEN) lastOpen = ws;
    }
    activeClient = lastOpen;
    return lastOpen;
  }

  function callBrowser(method, params = {}) {
    const ws = pickClient();
    if (!ws) {
      return Promise.reject(
        new Error(
          'No BoneSprite 2D browser tab connected. Open BoneSprite 2D in your browser and connect MCP.',
        ),
      );
    }
    const id = nextReqId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timed out waiting for browser response to "${method}".`));
      }, RPC_TIMEOUT_MS);
      pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ type: 'rpc_req', id, method, params }));
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);

    if (url.pathname === '/health' && req.method === 'GET') {
      const connected = !!pickClient();
      sendJson(res, 200, {
        ok: true,
        server: 'bonesprite-mcp-bridge',
        version: '0.1.0',
        connected,
        clients: clients.size,
        tokenRequired: !!token,
      });
      return;
    }

    if (url.pathname === '/rpc' && req.method === 'POST') {
      // Strictly keep /rpc loopback-only and never reachable via Cloudflare Tunnel or web pages.
      const forwarded =
        req.headers['cf-connecting-ip'] ||
        req.headers['cf-ray'] ||
        req.headers['x-forwarded-for'] ||
        req.headers['origin'];
      if (!isLoopback(req.socket.remoteAddress) || forwarded) {
        sendJson(res, 403, { ok: false, error: 'RPC endpoint is strictly local-only.' });
        return;
      }
      try {
        const body = await readJsonBody(req);
        if (!body?.method || typeof body.method !== 'string') {
          sendJson(res, 400, { ok: false, error: 'Missing method.' });
          return;
        }
        const result = await callBrowser(body.method, body.params || {});
        sendJson(res, 200, { ok: true, result });
      } catch (err) {
        sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    sendJson(res, 404, {
      ok: false,
      error: 'Not found. Connect browser WebSocket to /ws.',
    });
  });

  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    if (url.pathname !== '/ws' && url.pathname !== '/') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    const providedToken = url.searchParams.get('token') || '';
    if (!tokensMatch(token, providedToken)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    clients.add(ws);
    activeClient = ws;
    log(`Browser connected (${clients.size} active)`);
    ws.send(
      JSON.stringify({
        type: 'hello',
        server: 'bonesprite-mcp-bridge',
        version: '0.1.0',
      }),
    );

    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString('utf8'));
      } catch {
        return;
      }
      if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong' }));
        return;
      }
      if (msg.type === 'rpc_res' && typeof msg.id === 'number') {
        const entry = pending.get(msg.id);
        if (!entry) return;
        pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.ok) entry.resolve(msg.result);
        else entry.reject(new Error(msg.error || 'Browser command failed'));
        return;
      }
      if (msg.type === 'ready') {
        activeClient = ws;
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
      if (activeClient === ws) activeClient = null;
      log(`Browser disconnected (${clients.size} active)`);
    });

    ws.on('error', () => {
      clients.delete(ws);
      if (activeClient === ws) activeClient = null;
    });
  });

  const keepalive = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        clients.delete(ws);
        continue;
      }
      ws.isAlive = false;
      try {
        ws.ping();
      } catch {
        // Ignore broken sockets cleaned up on next tick.
      }
    }
  }, 25000);
  keepalive.unref();

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      log(`Listening on ws://${host}:${port}/ws (token: ${token ? 'enabled' : 'off'})`);
      resolve({
        port,
        host,
        token,
        callBrowser,
        getStatus: () => ({
          ok: true,
          connected: !!pickClient(),
          clients: clients.size,
          tokenRequired: !!token,
        }),
        close: () =>
          new Promise((done) => {
            clearInterval(keepalive);
            for (const entry of pending.values()) {
              clearTimeout(entry.timer);
              entry.reject(new Error('Bridge shutting down'));
            }
            pending.clear();
            wss.close(() => {
              server.close(() => done());
            });
          }),
      });
    });
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  startBridgeServer({ silent: false }).catch((err) => {
    console.error('[bonesprite-bridge] Failed to start:', err.message);
    process.exit(1);
  });
}
