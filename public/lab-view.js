import { AGENTS } from './game/ai.js';
import { $, csv, download, escape, icon } from './ui.js';

function options(selected) {
  return Object.entries(AGENTS).map(([key, agent]) => `<option value="${key}" ${key === selected ? 'selected' : ''}>${agent.label}</option>`).join('');
}

export function labPage(root) {
  root.innerHTML = `<div class="wrap page-wrap">
    <div class="page-intro"><h1>Laboratoire <em>IA</em></h1><p>Comparez Random et MCTS avec trois budgets de simulations. Les expériences tournent en arrière-plan dans votre navigateur.</p></div>
    <div class="content-grid"><section class="panel"><h2>Paramètres</h2><form id="experiment">
      <div class="form-row"><label>Agent des Blancs<select name="white">${options('random')}</select></label><label>Agent des Noirs<select name="black">${options('mcts100')}</select></label></div>
      <label>Parties par configuration<input name="games" type="number" min="1" max="30" value="2" required></label>
      <label class="checkbox"><input type="checkbox" name="flip" checked> Alterner la couleur des agents</label>
      <label class="checkbox"><input type="checkbox" name="compareRelays"> Comparer avec et sans victoire par relais</label>
      <div class="page-actions"><button class="button primary" type="submit">${icon('play', 17)} Lancer</button><button class="button secondary" type="button" id="stop" disabled>Arrêter</button></div>
      <p id="experiment-status" class="empty-note" role="status">Les agents ont jusqu’à 500 ms par décision expérimentale.</p></form></section>
      <section class="panel"><h2>Résultats</h2><div id="experiment-chart"><p class="empty-note">Lancez une expérience pour comparer les résultats.</p></div>
      <div class="page-actions"><button class="button secondary" id="export-csv" disabled>CSV</button><button class="button secondary" id="export-json" disabled>JSON</button></div></section>
      <section class="panel wide"><h2>Parties simulées</h2><div class="table-wrap" id="experiment-games"><p class="empty-note">En attente d’une simulation.</p></div></section>
    </div></div>`;

  const form = $('#experiment');
  const run = $('[type=submit]', form);
  const stop = $('#stop');
  const status = $('#experiment-status');
  let worker = null;
  let rows = [];
  let total = 0;

  function finish(message) {
    worker?.terminate();
    worker = null;
    run.disabled = false;
    stop.disabled = true;
    status.textContent = message;
  }

  form.onsubmit = event => {
    event.preventDefault();
    const data = new FormData(form);
    const experiment = { white: data.get('white'), black: data.get('black'), games: Number(data.get('games')), flip: data.has('flip'), compareRelays: data.has('compareRelays') };
    total = experiment.games * (experiment.compareRelays ? 2 : 1);
    rows = [];
    results(rows);
    run.disabled = true;
    stop.disabled = false;
    status.textContent = `Simulation de ${total} parties…`;
    worker = new Worker('/game/worker.js', { type: 'module' });
    worker.onmessage = ({ data: message }) => {
      if (message.row) {
        rows.push(message.row);
        results(rows);
        status.textContent = `${rows.length} / ${total} parties terminées`;
      }
      if (message.done || message.error) finish(message.error ?? `Expérience terminée · ${rows.length} parties`);
    };
    worker.onerror = () => finish('Le calcul a échoué.');
    worker.postMessage({ experiment });
  };
  stop.onclick = () => finish(`Expérience arrêtée · ${rows.length} parties terminées`);
  $('#export-csv').onclick = () => download('confluence-experiment.csv', csv(rows), 'text/csv;charset=utf-8');
  $('#export-json').onclick = () => download('confluence-experiment.json', JSON.stringify(rows, null, 2), 'application/json');
  addEventListener('pagehide', () => worker?.terminate(), { once: true });
}

function chart(label, value, count) {
  const percent = Math.round(value / count * 100);
  return `<div class="chart-row"><span>${label}</span><span class="chart-rail" aria-hidden="true"><i style="width:${percent}%"></i></span><span>${percent} %</span></div>`;
}

function results(rows) {
  $('#export-csv').disabled = $('#export-json').disabled = !rows.length;
  $('#experiment-chart').innerHTML = rows.length ? [true, false].map(withRelays => {
    const group = rows.filter(row => row.relayWins === withRelays);
    if (!group.length) return '';
    const count = group.length;
    const agents = [...new Set(group.flatMap(row => [row.white, row.black]))];
    const average = key => group.reduce((sum, row) => sum + row[key], 0) / count;
    return `<h3 class="comparison-heading">${withRelays ? 'Avec victoire par relais' : 'Sans victoire par relais'}</h3>
      ${agents.map(agent => chart(AGENTS[agent].label, group.filter(row => row.winningAgent === agent).length, count)).join('')}
      ${chart('Échec et mat', group.filter(row => row.reason === 'mate').length, count)}
      ${chart('Victoire par relais', group.filter(row => row.reason === 'relays').length, count)}
      ${chart('Partie nulle', group.filter(row => !row.winner).length, count)}
      <p class="empty-note">${average('averageLegal').toFixed(1)} coups légaux en moyenne · ${average('averageDecisionMs').toFixed(1)} ms par décision · ${(average('durationMs') / 1000).toFixed(2)} s par partie</p>`;
  }).join('') : '<p class="empty-note">En attente de la première partie.</p>';
  $('#experiment-games').innerHTML = rows.length ? `<table><thead><tr><th>Partie</th><th>Blancs</th><th>Noirs</th><th>Relais</th><th>Résultat</th><th>Demi-coups</th><th>Simulations</th><th>Durée</th></tr></thead><tbody>${rows.map(row => {
    const reason = { mate: 'mat', relays: 'relais', limit: 'limite de coups', stalemate: 'pat' }[row.reason];
    const winner = row.winner === 'w' ? 'Blancs' : row.winner === 'b' ? 'Noirs' : 'Nulle';
    return `<tr><td>${row.game}</td><td>${AGENTS[row.white].label}</td><td>${AGENTS[row.black].label}</td><td>${row.relayWins ? 'Oui' : 'Non'}</td><td>${winner} (${escape(reason)})</td><td>${row.plies}</td><td>${row.simulations}</td><td>${(row.durationMs / 1000).toFixed(2)} s</td></tr>`;
  }).join('')}</tbody></table>` : '<p class="empty-note">En attente d’une simulation.</p>';
}
