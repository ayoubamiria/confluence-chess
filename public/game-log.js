export const GAME_MODES = { local: 'Deux joueurs', ai: 'Contre l’IA', bots: 'IA contre IA', online: 'Partie en ligne', tutorial: 'Tutoriel' };
export const RESULT_REASONS = { mate: 'Échec et mat', relays: 'Contrôle des deux relais', stalemate: 'Pat', limit: 'Limite de 160 demi-coups', resign: 'Abandon', timeout: 'Temps écoulé' };

const key = 'confluence-history-v1';

export function gameId() {
  return crypto.randomUUID?.() ?? `${Date.now()}-${crypto.getRandomValues(new Uint32Array(1))[0]}`;
}

export function readHistory() {
  try {
    const rows = JSON.parse(localStorage.getItem(key));
    return Array.isArray(rows) ? rows : [];
  } catch { return []; }
}

export function saveResult(entry) {
  try {
    const previous = readHistory();
    if (previous.some(item => item.id === entry.id)) return;
    localStorage.setItem(key, JSON.stringify([entry, ...previous].sort((a, b) => b.endedAt - a.endedAt).slice(0, 100)));
  } catch { /* A browser that disables storage can still play. */ }
}
