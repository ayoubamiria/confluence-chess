import { BoardView } from './board.js';
import { initialPosition, play } from './game/engine.js';
import { GAME_MODES, RESULT_REASONS, readHistory } from './game-log.js';
import { $, camp, escape, icon, pieceIcon } from './ui.js';

const date = new Intl.DateTimeFormat('fr', { dateStyle: 'short', timeStyle: 'short' });
const resultLabel = match => match.result.winner ? `${match.players[match.result.winner]} gagne` : 'Partie nulle';

function tiles(matches) {
  if (!matches.length) return '<div class="history-zero"><p>Aucune partie terminée pour ce mode.</p><a class="button primary" href="/">Jouer une partie</a></div>';
  return `<div class="table-wrap"><table class="game-archive"><thead><tr><th>Partie</th><th>Mode</th><th>Résultat</th><th>Demi-coups</th><th>Date</th></tr></thead><tbody>${matches.map(match => `<tr>
    <td><a href="/historique?partie=${encodeURIComponent(match.id)}">${escape(match.players.w)} <span>–</span> ${escape(match.players.b)}</a></td>
    <td>${GAME_MODES[match.mode]}</td><td><strong>${escape(resultLabel(match))}</strong><small>${RESULT_REASONS[match.result.reason]}</small></td>
    <td>${match.moves.length}</td><td><time datetime="${new Date(match.endedAt).toISOString()}">${date.format(match.endedAt)}</time></td>
  </tr>`).join('')}</tbody></table></div>`;
}

export function historyPage(root) {
  const matches = readHistory();
  const selected = matches.find(match => match.id === new URLSearchParams(location.search).get('partie'));
  if (selected) return replay(root, selected);
  root.innerHTML = `<div class="wrap page-wrap"><div class="page-intro"><h1>Historique des <em>parties</em></h1><p>Retrouvez les parties que vous avez terminées dans ce navigateur et rejouez leurs coups.</p></div>
    <section class="panel archive-panel"><div class="section-head"><h2>Mes parties</h2><label>Mode<select id="archive-filter"><option value="">Tous les modes</option>${Object.entries(GAME_MODES).filter(([kind]) => kind !== 'tutorial').map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select></label></div><div id="archive-results">${tiles(matches)}</div></section></div>`;
  $('#archive-filter').onchange = event => {
    const mode = event.target.value;
    $('#archive-results').innerHTML = tiles(mode ? matches.filter(match => match.mode === mode) : matches);
  };
}

function replay(root, match) {
  const positions = [initialPosition({ relayWins: match.relayWins })];
  for (const move of match.moves) {
    const position = play(positions.at(-1), move);
    if (!position) break;
    positions.push(position);
  }
  const total = positions.length - 1;
  let current = total;
  let flipped = match.color === 'b';
  root.innerHTML = `<div class="wrap page-wrap game-wrap"><div class="page-intro"><a class="panel-link" href="/historique">Retour à l’historique</a><h1>Rejouer la <em>partie</em></h1><p>${escape(match.players.w)} – ${escape(match.players.b)} · ${GAME_MODES[match.mode]}</p></div>
    <div class="game-layout"><section class="arena"><div class="arena-top"><div class="mode-label">${icon('trophy', 18)} ${escape(resultLabel(match))} · ${RESULT_REASONS[match.result.reason]}</div><button class="icon-button" id="replay-flip" aria-label="Retourner le plateau">${icon('flip', 17)}</button></div><div id="replay-board" class="board-view replay-board"></div>
    <div class="replay-controls"><button class="button secondary" data-replay="0">Début</button><button class="button secondary" data-replay="previous">Précédent</button><output id="replay-position" aria-live="polite"></output><button class="button secondary" data-replay="next">Suivant</button><button class="button secondary" data-replay="${total}">Fin</button></div></section>
    <aside class="panel replay-sidebar"><h2>Coups joués</h2><p class="empty-note">Sélectionnez un coup pour voir la position.</p>
    <ol class="replay-moves">${match.moves.slice(0, total).map((move, index) => `<li><button data-replay="${index + 1}" class="button subtle" aria-label="${camp(move.piece.color)}, ${escape(move.notation)}">${pieceIcon(move.piece)} ${escape(move.notation)}</button></li>`).join('')}</ol></aside></div></div>`;
  const board = new BoardView($('#replay-board'), { select() {}, move() {}, canMove: () => false });

  function render() {
    board.render(positions[current], { flipped, selected: -1, legal: [], last: match.moves[current - 1] });
    $('#replay-position').textContent = `${current} / ${total}`;
    for (const button of root.querySelectorAll('.replay-controls button')) {
      button.disabled = ['0', 'previous'].includes(button.dataset.replay) ? current === 0 : current === total;
    }
    for (const button of root.querySelectorAll('.replay-moves button')) button.setAttribute('aria-current', String(Number(button.dataset.replay) === current));
  }

  root.addEventListener('click', event => {
    const button = event.target.closest('[data-replay]');
    if (!button) return;
    const target = button.dataset.replay;
    current = target === 'previous' ? Math.max(0, current - 1) : target === 'next' ? Math.min(total, current + 1) : Number(target);
    render();
  });
  $('#replay-flip').onclick = () => { flipped = !flipped; render(); };
  render();
}
