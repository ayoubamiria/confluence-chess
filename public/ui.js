export const $ = (selector, root = document) => root.querySelector(selector);
export const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

const icons = {
  play: '<path d="m9 5 11 7-11 7z"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  book: '<path d="M12 6v15M3 18V4c4-1 7 0 9 2 2-2 5-3 9-2v14c-4-1-7 0-9 3-2-3-5-4-9-3Z"/>',
  trophy: '<path d="M8 21h8m-4-5v5M7 4h10v6a5 5 0 0 1-10 0ZM7 6H3v2c0 3 2 5 5 5m9-7h4v2c0 3-2 5-5 5"/>',
  bot: '<rect x="4" y="7" width="16" height="13" rx="4"/><path d="M12 3v4m-4 6h.01m8 0h.01m-7 4h6M2 12v3m20-3v3"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m2-15a3 3 0 0 1 0 6m4 9v-2a6 6 0 0 0-3-5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18Z"/>',
  relay: '<path d="m12 2 10 10-10 10L2 12z"/><path d="m12 7 5 5-5 5-5-5z"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  history: '<path d="M5 7v5h5M5 12a7 7 0 1 1 2 5m5-8v4l3 1"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4 2c-1 .8-1.5 1-1.5 2.5m0 3.5h.01"/>',
  flip: '<path d="M7 19V5m-4 4 4-4 4 4m6-4v14m-4-4 4 4 4-4"/>',
  flag: '<path d="M5 21V4m0 1c7-5 8 4 14 0v10c-6 4-7-5-14 0"/>',
  refresh: '<path d="M19 11a7 7 0 1 0-2 6M19 5v6h-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  cross: '<path d="m6 6 12 12M18 6 6 18"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  chart: '<path d="M4 4v16h16M9 16v-4m5 4V8m5 8V5"/>',
  screen: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4m-4 0h8"/>',
  link: '<path d="M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  grid: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 4v16M4 12h16"/>'
};

export function icon(name, size = 20) {
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] ?? ''}</svg>`;
}

export const names = { p: 'Pion', r: 'Tour', n: 'Cavalier', b: 'Fou', q: 'Dame', k: 'Roi', f: 'Faucon', a: 'Archer' };
export const camp = color => color === 'w' ? 'Blancs' : 'Noirs';
export function pieceIcon(piece, classes = '') {
  return piece ? `<svg class="piece ${piece.color} ${classes}" aria-hidden="true" viewBox="0 0 48 48"><use href="/assets/pieces.svg#${piece.kind}"/></svg>` : '';
}

let toastTimer;
export function toast(message) {
  const area = $('#toast');
  area.textContent = message;
  area.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { area.hidden = true; }, 3600);
}

export function modal(title, content) {
  const dialog = $('#dialog');
  dialog.innerHTML = `<div class="dialog-heading"><h2 id="dialog-title">${title}</h2><button type="button" class="icon-button" aria-label="Fermer">${icon('cross')}</button></div>${content}`;
  $('.dialog-heading button', dialog).onclick = () => dialog.close();
  if (!dialog.open) dialog.showModal();
  return dialog;
}

export async function api(url, { data, secret } = {}) {
  const headers = {};
  if (secret) headers.Authorization = `Bearer ${secret}`;
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(url, { headers, method: data === undefined ? 'GET' : 'POST', body: data === undefined ? undefined : JSON.stringify(data), signal: AbortSignal.timeout(7000) });
  } catch {
    throw new ApiError(0, 'Le serveur est injoignable. Vérifiez votre connexion puis réessayez.');
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new ApiError(response.status, result?.error || 'Le serveur n’a pas pu répondre. Réessayez dans un instant.');
  return result;
}

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function submit(button, action, errorArea) {
  button.disabled = true;
  if (errorArea) errorArea.textContent = '';
  try { return await action(); }
  catch (error) { if (errorArea) errorArea.textContent = error.message; else toast(error.message); }
  finally { button.disabled = false; }
}

export function download(name, text, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function csv(rows) {
  if (!rows.length) return '';
  const columns = Object.keys(rows[0]);
  const safe = value => {
    let string = String(value ?? '');
    if (typeof value === 'string' && /^\s*[=+\-@]/.test(string)) string = `'${string}`;
    return `"${string.replaceAll('"', '""')}"`;
  };
  return [columns.join(','), ...rows.map(row => columns.map(column => safe(row[column])).join(','))].join('\r\n');
}

export async function copy(url) {
  try {
    await navigator.clipboard.writeText(url);
    toast('Lien copié');
  } catch {
    const current = $('#dialog');
    const input = $('.share-url', current) ?? document.createElement('input');
    input.className = 'share-url';
    input.setAttribute('aria-label', 'Lien de partage');
    input.value = url;
    input.readOnly = true;
    if (!input.isConnected) current.open ? current.append(input) : modal('Lien de partage', '').append(input);
    input.select();
    if (document.execCommand('copy')) toast('Lien copié');
  }
}
