import { api } from './ui.js';

let configuration;

function serverConfig() {
  configuration ??= api('/api/connection').catch(error => {
    configuration = undefined;
    throw error;
  });
  return configuration;
}

export async function shareUrl(path) {
  const settings = await serverConfig().catch(() => ({}));
  return new URL(path, settings.shareOrigin || location.origin).href;
}

export function isLoopback(url) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
}

export function watchUpdates(endpoint, refresh, { interval = 1800, heartbeat = 12_000 } = {}) {
  let stopped = false;
  let active = false;
  let repeat = false;
  let connected = false;
  let stream;
  let timer;

  async function update() {
    if (stopped) return;
    clearTimeout(timer);
    if (active) { repeat = true; return; }
    active = true;
    try { await refresh(); }
    finally {
      active = false;
      if (!stopped) timer = setTimeout(update, repeat ? 0 : connected ? heartbeat : interval);
      repeat = false;
    }
  }

  serverConfig().then(config => {
    if (stopped || config.sync === 'poll' || !('EventSource' in window)) return;
    stream = new EventSource(`${endpoint}/watch`);
    stream.addEventListener('update', () => { connected = true; update(); });
    stream.addEventListener('error', () => {
      connected = false;
      if (stream.readyState === EventSource.CLOSED) stream.close();
      update();
    });
  }).catch(() => {});

  const visibility = () => { if (document.visibilityState === 'visible') update(); };
  addEventListener('online', update);
  document.addEventListener('visibilitychange', visibility);
  addEventListener('pagehide', () => {
    stopped = true;
    clearTimeout(timer);
    stream?.close();
    removeEventListener('online', update);
    document.removeEventListener('visibilitychange', visibility);
  }, { once: true });
  update();
  return update;
}
