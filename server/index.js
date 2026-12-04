import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hash, openStore, RequestError } from './store.js';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const contentTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };

async function body(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) throw new RequestError(415, 'Format JSON requis.');
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 8192) throw new RequestError(413, 'Requête trop volumineuse.');
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* Invalid JSON is handled below. */ }
  throw new RequestError(400, 'Contenu JSON invalide.');
}

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

export function createApp({ database = process.env.DATABASE_PATH ?? 'data/confluence.sqlite', organizerKey = process.env.ORGANIZER_KEY, publicOrigin = process.env.PUBLIC_ORIGIN, trustProxy = process.env.TRUST_PROXY === '1', pollingOnly = process.env.ROOM_SYNC === 'poll' } = {}) {
  const shareOrigin = publicOrigin ? new URL(publicOrigin).origin : null;
  const localHosts = ['localhost', '127.0.0.1', '[::1]'];
  const listeners = new Map();
  const limits = new Map();
  const notify = (room, event) => {
    for (const channel of [room && `room/${room}`, event && `event/${event}`]) {
      for (const response of listeners.get(channel) ?? []) response.write('event: update\ndata: {}\n\n');
    }
  };
  const store = openStore(database, notify);
  const timer = setInterval(() => {
    try { store.tick(); } catch (error) { console.error(error); }
    const now = Date.now();
    for (const [key, rate] of limits) if (rate.until < now) limits.delete(key);
  }, 500);
  timer.unref();

  function limit(request, group, maximum) {
    const forwarded = trustProxy ? request.headers['x-forwarded-for']?.split(',').at(-1)?.trim() : null;
    const key = `${forwarded || request.socket.remoteAddress}/${group}`;
    const now = Date.now();
    const previous = limits.get(key);
    const rate = previous?.until > now ? previous : { until: now + 60_000, count: 0 };
    rate.count++;
    limits.set(key, rate);
    if (rate.count > maximum) throw new RequestError(429, 'Trop de requêtes. Réessayez dans un instant.');
  }

  function stream(request, response, channel) {
    const subscribers = listeners.get(channel) ?? new Set();
    if (subscribers.size >= 60) throw new RequestError(429, 'Trop de connexions sur ce canal.');
    response.writeHead(200, {
      'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive', 'X-Accel-Buffering': 'no'
    });
    response.write('retry: 1500\nevent: update\ndata: {}\n\n');
    listeners.set(channel, subscribers);
    subscribers.add(response);
    const heartbeat = setInterval(() => response.write(': heartbeat\n\n'), 15_000);
    response.once('close', () => {
      clearInterval(heartbeat);
      subscribers.delete(response);
      if (!subscribers.size) listeners.delete(channel);
    });
  }

  async function api(request, response, path) {
    const method = request.method;
    const authorization = request.headers.authorization ?? '';
    const secret = /^Bearer ([\w-]{43})$/.exec(authorization)?.[1];
    if (method === 'POST') {
      const origin = request.headers.origin;
      if (origin && origin !== shareOrigin) {
        const source = new URL(origin);
        const sameHost = source.host === request.headers.host;
        if (!sameHost || (shareOrigin && !localHosts.includes(source.hostname))) throw new RequestError(403, 'Origine non autorisée.');
      }
      limit(request, 'write', 350);
    } else if (method !== 'GET') throw new RequestError(405, 'Méthode indisponible.');
    if (method === 'GET' && path === '/api/health') return json(response, 200, { ok: true });
    if (method === 'GET' && path === '/api/connection') return json(response, 200, { shareOrigin, sync: pollingOnly ? 'poll' : 'stream' });
    if (path === '/api/rooms' && method === 'POST') {
      limit(request, 'new-room', 24);
      return json(response, 201, store.createRoom(await body(request)));
    }
    const room = /^\/api\/rooms\/([2-9A-HJ-NP-Z]{6})(?:\/(watch|join|move|resign|rematch))?$/.exec(path);
    if (room) {
      const [, code, action] = room;
      if (method === 'GET' && action === 'watch') {
        limit(request, 'watch', 100);
        store.room(code);
        return stream(request, response, `room/${code}`);
      }
      if (method === 'GET' && !action) return json(response, 200, store.room(code, secret));
      if (method === 'POST' && action === 'join') {
        limit(request, 'join', 40);
        return json(response, 200, store.joinRoom(code, await body(request), secret));
      }
      if (method === 'POST' && ['move', 'resign', 'rematch'].includes(action)) {
        return json(response, 200, store.roomAction(code, action, await body(request), secret));
      }
    }
    if (path === '/api/events' && method === 'POST') {
      limit(request, 'new-event', 10);
      const input = await body(request);
      if (organizerKey && (typeof input.key !== 'string' || hash(input.key) !== hash(organizerKey))) throw new RequestError(403, 'Clé de création organisateur requise.');
      return json(response, 201, store.createEvent(input));
    }
    const event = /^\/api\/events\/([a-f0-9]{16})(?:\/(watch|register|queue|admin)(?:\/(event|session|remove))?)?$/.exec(path);
    if (event) {
      const [, id, action, adminAction] = event;
      if (method === 'GET' && action === 'watch') {
        limit(request, 'watch', 100);
        store.readEvent(id);
        return stream(request, response, `event/${id}`);
      }
      if (method === 'GET' && !action) return json(response, 200, store.readEvent(id, secret));
      if (method === 'GET' && action === 'admin' && !adminAction) return json(response, 200, store.admin(id, 'read', {}, secret));
      if (method === 'POST' && action === 'admin' && adminAction) return json(response, 200, store.admin(id, adminAction, await body(request), secret));
      if (method === 'POST' && action === 'register') {
        limit(request, 'register', 35);
        const registration = store.register(id, await body(request), secret);
        return json(response, registration.secret ? 201 : 200, registration);
      }
      if (method === 'POST' && action === 'queue') return json(response, 200, store.queue(id, await body(request), secret));
    }
    throw new RequestError(404, 'Adresse introuvable.');
  }

  const server = createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    try {
      const { pathname } = new URL(request.url, 'http://localhost');
      if (pathname.startsWith('/api/')) return await api(request, response, pathname);
      if (!['GET', 'HEAD'].includes(request.method)) throw new RequestError(405, 'Méthode indisponible.');
      const page = /^\/(?:regles|historique|evenements|laboratoire|partie\/[2-9A-HJ-NP-Z]{6}|evenements\/[a-f0-9]{16}(?:\/(?:ecran|admin))?)?\/?$/;
      const filename = resolve(root, page.test(pathname) ? 'index.html' : `.${decodeURIComponent(pathname)}`);
      if (!filename.startsWith(resolve(root) + sep) || !contentTypes[extname(filename)]) throw new RequestError(404, 'Page introuvable.');
      let info;
      try { info = statSync(filename); } catch { throw new RequestError(404, 'Fichier introuvable.'); }
      response.writeHead(200, { 'Content-Type': contentTypes[extname(filename)], 'Content-Length': info.size, 'Cache-Control': 'no-cache' });
      if (request.method === 'HEAD') response.end();
      else createReadStream(filename).pipe(response);
    } catch (error) {
      if (response.headersSent || response.destroyed) return response.end();
      if (error instanceof RequestError) return json(response, error.status, { error: error.message });
      if (error instanceof URIError) return json(response, 400, { error: 'Adresse invalide.' });
      console.error(error);
      return json(response, 500, { error: 'Le serveur n’a pas pu traiter la requête.' });
    }
  });
  server.stop = () => {
    for (const subscribers of listeners.values()) for (const response of subscribers) response.end();
    return new Promise(resolveClose => server.close(() => {
      clearInterval(timer);
      store.close();
      resolveClose();
    }));
  };
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 3000);
  const server = createApp();
  server.listen(port, process.env.HOST ?? '0.0.0.0', () => console.log(`Confluence Chess disponible sur http://localhost:${server.address().port}`));
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.stop());
}
