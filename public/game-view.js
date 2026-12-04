import { initialPosition, inCheck, legalMoves, opposite, play, recordMove, relayStatus, square, squareName } from './game/engine.js';
import { AGENTS } from './game/ai.js';
import { BoardView } from './board.js';
import { $, api, camp, copy, escape, icon, modal, names, pieceIcon, submit, toast } from './ui.js';
import { drawQr } from './qr.js';
import { isLoopback, shareUrl, watchUpdates } from './connection.js';
import { GAME_MODES as labels, RESULT_REASONS as endings, gameId, saveResult } from './game-log.js';

const localKey = 'confluence-local-v1';
const paces = [[5000, 'Très lente · 5 s'], [3000, 'Lente · 3 s'], [1500, 'Modérée · 1,5 s'], [750, 'Rapide · 0,75 s']];
const defaultPace = 3000;
const isPace = value => paces.some(([pace]) => pace === value);
const paceOptions = selected => paces.map(([value, label]) => `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`).join('');
export const roomKey = code => `confluence-room-${code}`;
export const eventKey = id => `confluence-event-${id}`;

const button = (label, action, options = {}) => `<button type="button" class="${options.style ?? 'button secondary'}" data-action="${action}">${options.icon ? icon(options.icon, 17) : ''}${label}</button>`;

function modeCards() {
  return `<section class="modes" aria-labelledby="modes-title"><div class="section-head"><h2 id="modes-title">Choisir un mode de jeu</h2></div>
    <div class="mode-grid">
      <button data-action="local" class="mode-card"><span class="mode-icon">${icon('users')}</span><span><b>Deux joueurs</b><small>Sur le même appareil</small></span></button>
      <button data-action="ai" class="mode-card"><span class="mode-icon">${icon('bot')}</span><span><b>Contre l’IA</b><small>Trois niveaux de difficulté</small></span></button>
      <button data-action="create" class="mode-card"><span class="mode-icon">${icon('globe')}</span><span><b>Créer une partie</b><small>Invitez un autre joueur</small></span></button>
      <button data-action="join" class="mode-card"><span class="mode-icon">${icon('link')}</span><span><b>Rejoindre une partie</b><small>Avec un code d’invitation</small></span></button>
    </div>${button('Regarder une IA jouer contre une autre', 'bots', { style: 'text-button mode-more', icon: 'bot' })}</section>`;
}

function localGame(options = {}) {
  const { mode = 'local', human = 'w', white = 'random', black = 'mcts100', minutes = 0, pace = defaultPace } = options;
  const time = minutes ? minutes * 60_000 : null;
  return { id: gameId(), mode, human, white, black, pace, time, position: initialPosition(), history: [], clocks: { w: time, b: time }, since: time ? Date.now() : null, started: true };
}

function tutorialGame() {
  const game = localGame({ mode: 'tutorial' });
  game.position.board.fill(null);
  for (const [name, kind, color] of [['a1', 'k', 'w'], ['l8', 'k', 'b'], ['f2', 'f', 'w'], ['f3', 'p', 'w'], ['h6', 'a', 'w']]) {
    game.position.board[square(name)] = { kind, color };
  }
  return game;
}

const steps = [
  { from: 'f2', to: 'f4', reply: ['l8', 'l7'], text: 'Sélectionnez le Faucon en f2 et sautez par-dessus le pion jusqu’au relais f4.' },
  { from: 'h6', to: 'g5', reply: ['l7', 'l8'], text: 'Déplacez l’Archer de h6 à g5. Le Faucon et l’Archer se défendent maintenant en diagonale.' },
  { from: 'a1', to: 'b1', text: 'Déplacez le Roi de a1 à b1 pour conserver les deux relais un second tour et remporter la partie.' }
];

function remaining(game, color) {
  if (!game.time) return null;
  const now = Date.now() - (game.clockOffset ?? 0);
  const elapsed = game.since && game.position.turn === color && !game.position.result ? now - game.since : 0;
  return Math.max(0, game.clocks[color] - Math.max(0, elapsed));
}

function timeLabel(ms) {
  if (ms === null) return '∞';
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function gamePage(root, roomCode = null) {
  let game = localGame();
  if (!roomCode) {
    try {
      const previous = JSON.parse(sessionStorage.getItem(localKey));
      if (previous?.position?.board.length === 96) game = previous;
    } catch { /* Start a fresh session if the previous one cannot be read. */ }
  }
  game.id ??= gameId();
  if (!isPace(game.pace)) game.pace = defaultPace;
  let secret = roomCode ? localStorage.getItem(roomKey(roomCode)) : null;
  let selection = -1;
  let flipped = game.mode === 'ai' && game.human === 'b';
  let pending = false;
  let worker = null;
  let aiTimer;
  let botReady = null;
  let turnStarted = 0;
  let paused = false;
  let loaded = !roomCode;
  let connectionIssue = '';
  let missingRoom = false;
  let refreshConnection = null;
  let lastResult = null;
  let resultDismissed = false;
  let renderedOutcome;
  let archived = false;

  root.innerHTML = `<div class="wrap game-wrap">
    <section class="game-intro" aria-labelledby="title"><div><div class="edition"><span></span> ÉDITION HACKATHON</div>
      <h1 id="title">Confluence <em>Chess</em></h1><p>Deux relais. Deux façons de gagner.</p></div>
      <div class="intro-actions">${roomCode ? '<a class="button secondary" href="/">Retour au jeu</a>' : button('Jouer maintenant', 'local', { style: 'button primary', icon: 'play' }) + button('Jouer contre l’IA', 'ai', { icon: 'bot' })}
      ${button('Tutoriel', 'tutorial', { style: 'button subtle', icon: 'help' })}</div></section>
    <div class="game-layout"><section class="arena" aria-label="Partie en cours">
      <div class="arena-top"><div class="mode-label"><span class="mode-dot"></span><span id="mode-label"></span></div><div class="board-tools"><label class="live-pace" id="live-pace" hidden><span>Vitesse</span><select name="live-pace" aria-label="Vitesse du duel d’IA">${paceOptions(game.pace)}</select></label><span class="board-size">${icon('grid', 15)} 12 × 8</span><button type="button" class="icon-button" data-action="flip" title="Retourner le plateau" aria-label="Retourner le plateau">${icon('flip', 17)}</button></div></div>
      <div id="lesson" class="lesson" hidden></div>
      <div id="far-player" class="player"></div><div class="board-stage"><div id="board-view" class="board-view"></div><div id="board-outcome" class="board-outcome" hidden></div></div><div id="near-player" class="player"></div>
      <div class="arena-status" id="arena-status" role="status"></div><div id="connection-actions" class="connection-actions" hidden></div>
    </section>
    <aside class="game-side" aria-label="Suivi de la partie">
      <section class="panel relay-panel"><div class="panel-heading"><span class="panel-icon relay-icon">${icon('relay', 19)}</span><div><h2>Relais stratégiques</h2><p>Occupez et défendez les deux relais.</p></div></div><div id="relay-content"></div><a class="panel-link" href="/regles#relais">Comment gagner par les relais ?</a></section>
      <section class="panel history-panel"><div class="panel-heading"><span class="panel-icon">${icon('history', 20)}</span><div><h2>Historique</h2></div><span class="history-count" id="history-count">0 coup</span></div><div id="history" class="history-list"></div></section>
      <section id="online-actions" class="panel online-panel" hidden></section>
      <div class="match-actions" id="match-actions"></div>
    </aside></div>
    ${roomCode ? '' : modeCards()}
  </div>`;

  const board = new BoardView($('#board-view'), { select: clickSquare, move: tryMove, canMove });

  function canMove(index) {
    if (!loaded || pending || !game.started || game.position.result || game.position.board[index]?.color !== game.position.turn) return false;
    if (roomCode && game.color !== game.position.turn) return false;
    if (game.mode === 'ai' && game.human !== game.position.turn) return false;
    if (game.mode === 'tutorial' && index !== square(steps[Math.floor(game.position.ply / 2)]?.from)) return false;
    return game.mode !== 'bots';
  }

  function clickSquare(index, dragged = false) {
    if (canMove(index)) {
      selection = selection === index && !dragged ? -1 : index;
      render();
      return;
    }
    if (selection >= 0) tryMove(selection, index);
    else if (game.mode === 'tutorial' && !game.position.result) toast('Suivez l’étape indiquée au-dessus du plateau.');
    else if (game.position.board[index] && game.started && !game.position.result && !worker) toast('Sélectionnez une pièce du camp au trait.');
  }

  function save() {
    if (!roomCode && game.mode !== 'tutorial') {
      try { sessionStorage.setItem(localKey, JSON.stringify(game)); } catch { /* Keep playing in memory. */ }
    }
  }

  function apply(move, next) {
    if (game.time && remaining(game, game.position.turn) <= 0) return updateClock();
    const current = game.position.turn;
    game.clocks[current] = remaining(game, current);
    game.history.push(recordMove(game.position, move, next));
    game.position = next;
    game.since = game.time && !next.result ? Date.now() : null;
    selection = -1;
    save();
    render({ capture: !!game.history.at(-1).captured });
  }

  async function tryMove(from, to) {
    if (!canMove(from) || from === to) return;
    if (!roomCode && game.time && remaining(game, game.position.turn) <= 0) return updateClock();
    const move = { from, to };
    const step = game.mode === 'tutorial' ? steps[Math.floor(game.position.ply / 2)] : null;
    if (step && to !== square(step.to)) return toast(`Pour cet exercice, jouez en ${step.to}.`);
    const next = play(game.position, move);
    if (!next) {
      toast(inCheck(game.position) ? 'Ce coup doit mettre votre roi hors d’échec.' : `${names[game.position.board[from].kind]} ne peut pas jouer en ${squareName(to)}. Vérifiez le trajet et la sécurité du roi.`);
      return;
    }
    if (roomCode) return sendOnline('move', { ...move, ply: game.position.ply });
    apply(move, next);
    if (step?.reply && !game.position.result) {
      const reply = { from: square(step.reply[0]), to: square(step.reply[1]) };
      apply(reply, play(game.position, reply));
    }
    runAI();
  }

  function stopAI() {
    worker?.terminate();
    worker = null;
    clearTimeout(aiTimer);
    botReady = null;
  }

  function queueBotMove() {
    clearTimeout(aiTimer);
    if (!botReady || paused || game.mode !== 'bots' || game.position.result) return;
    aiTimer = setTimeout(() => {
      const move = botReady;
      botReady = null;
      const next = play(game.position, move);
      if (next) apply(move, next);
      runAI();
    }, Math.max(0, turnStarted + game.pace - performance.now()));
  }

  function runAI() {
    if (roomCode || worker || botReady || paused || game.position.result) return;
    const turn = game.position.turn;
    const agent = game.mode === 'bots' || (game.mode === 'ai' && turn !== game.human) ? game[turn === 'w' ? 'white' : 'black'] : null;
    if (!agent) return;
    turnStarted = performance.now();
    const currentWorker = new Worker('/game/worker.js', { type: 'module' });
    worker = currentWorker;
    currentWorker.onmessage = ({ data }) => {
      if (worker !== currentWorker) return;
      currentWorker.terminate();
      worker = null;
      if (data.error || !data.move) { paused = true; toast(data.error ?? 'Aucun coup disponible.'); return render(); }
      if (game.mode === 'bots') {
        botReady = data.move;
        queueBotMove();
        render();
        return;
      }
      const next = play(game.position, data.move);
      if (next && !game.position.result) apply(data.move, next);
    };
    currentWorker.onerror = () => {
      if (worker !== currentWorker) return;
      stopAI();
      paused = true;
      render();
      toast('Le calcul de l’IA a échoué.');
    };
    currentWorker.postMessage({ position: game.position, agent });
    render();
  }

  function start(next) {
    stopAI();
    game = next;
    paused = false;
    lastResult = null;
    resultDismissed = false;
    archived = false;
    selection = -1;
    flipped = game.mode === 'ai' && game.human === 'b';
    save();
    render();
    runAI();
    $('.arena').scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }

  function agentFor(color) {
    return game.mode === 'bots' || (game.mode === 'ai' && color !== game.human) ? game[color === 'w' ? 'white' : 'black'] : null;
  }

  function playerName(color) {
    const agent = agentFor(color);
    return game.players?.[color] ?? (agent ? `IA · ${AGENTS[agent].label}` : camp(color));
  }

  function player(color, selector) {
    const active = loaded && game.started && !game.position.result && game.position.turn === color;
    const agent = agentFor(color);
    const name = playerName(color);
    const captured = game.history.filter(entry => entry.piece.color === color && entry.captured).map(entry => entry.captured);
    $(selector).innerHTML = `<span class="player-avatar ${color}">${agent ? icon('bot', 20) : pieceIcon({ kind: 'k', color })}</span>
      <div class="player-info"><div class="player-name">${escape(name)}${game.color === color ? ' <span class="you">Vous</span>' : ''}${active ? '<span class="turn-badge"><i></i> Au trait</span>' : ''}</div>
      <div class="player-meta">${captured.length ? `<span class="captured" aria-label="${captured.length} pièces capturées">${captured.map(piece => pieceIcon(piece)).join('')}</span>` : agent ? camp(color) : 'Aucune capture'}</div></div>
      ${game.time && game.started ? `<time class="clock ${active ? 'active' : ''}" data-clock="${color}">${timeLabel(remaining(game, color))}</time>` : ''}`;
  }

  function render({ capture = false } = {}) {
    const mode = roomCode ? 'online' : game.mode;
    $('#mode-label').textContent = labels[mode];
    $('#live-pace').hidden = mode !== 'bots';
    $('#live-pace select').value = String(game.pace ?? defaultPace);
    const lesson = $('#lesson');
    lesson.hidden = mode !== 'tutorial' || !!game.position.result;
    if (!lesson.hidden) lesson.innerHTML = `${icon('help')}<span>${steps[Math.floor(game.position.ply / 2)]?.text ?? ''}</span>`;
    player(flipped ? 'w' : 'b', '#far-player');
    player(flipped ? 'b' : 'w', '#near-player');
    board.render(game.position, { flipped, selected: selection, legal: selection >= 0 ? legalMoves(game.position) : [], last: game.history.at(-1), capture });
    const status = $('#arena-status');
    const result = game.position.result;
    if (result && !archived && mode !== 'tutorial' && (!roomCode || game.color)) {
      const endedAt = game.finishedAt ?? (game.completedAt ??= Date.now());
      saveResult({ id: roomCode ?? game.id, mode, color: game.color ?? game.human, endedAt, relayWins: game.position.relayWins,
        players: { w: playerName('w'), b: playerName('b') }, result, moves: game.history });
      archived = true;
      save();
    }
    renderOutcome(result);
    const isChecked = loaded && inCheck(game.position);
    const nextWin = game.position.streak.w === 1 ? 'w' : game.position.streak.b === 1 ? 'b' : null;
    let message = 'Sélectionnez une pièce pour voir ses coups légaux.';
    if (!loaded) message = connectionIssue || 'Chargement de la partie…';
    else if (connectionIssue) message = connectionIssue;
    else if (result) message = `${result.winner ? `Victoire des ${camp(result.winner)}` : 'Partie nulle'} · ${endings[result.reason]}`;
    else if (!game.started) message = 'En attente d’un deuxième joueur.';
    else if (worker) message = 'L’IA réfléchit…';
    else if (botReady) message = 'Prochain coup automatique…';
    else if (paused && mode === 'bots') message = 'Duel en pause.';
    else if (isChecked) message = `Le roi des ${camp(game.position.turn)} est en échec.`;
    else if (nextWin) message = `Les ${camp(nextWin)} sont à un tour de gagner par les relais.`;
    else if (roomCode && !game.color) message = 'Vous observez cette partie.';
    else if (game.position.board[selection]?.kind === 'f') message = 'Faucon · Une case en diagonale ou un saut de deux cases en ligne droite.';
    else if (game.position.board[selection]?.kind === 'a') message = 'Archer · Une ou deux cases en diagonale, avec le trajet libre.';
    status.className = `arena-status${isChecked && !result ? ' warning' : ''}${result ? ' result' : ''}${worker ? ' thinking' : ''}`;
    status.innerHTML = `${icon(result ? 'trophy' : isChecked ? 'flag' : worker ? 'bot' : 'help', 16)}<span>${escape(message)}</span>`;
    const recovery = $('#connection-actions');
    recovery.hidden = !roomCode || !connectionIssue;
    if (!recovery.hidden) recovery.innerHTML = missingRoom ? `<a class="button secondary" href="/">Revenir à l’accueil</a>` : button('Vérifier la connexion', 'reconnect', { icon: 'refresh' });
    if (result && (!lastResult || result.winner !== lastResult.winner || result.reason !== lastResult.reason) && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      status.animate([{ transform: 'scale(.97)', opacity: '.45' }, { transform: 'scale(1)', opacity: '1' }], { duration: 420 });
    }
    lastResult = result;
    $('#relay-content').innerHTML = game.position.relayWins ? `<div class="relay-grid">${relayStatus(game.position).map(relay => {
      const state = !relay.color ? 'Libre' : relay.defended ? `${camp(relay.color)} · Défendu` : `${camp(relay.color)} · Occupé`;
      return `<div class="relay-card ${relay.defended ? 'defended' : ''}"><span class="relay-card-symbol">${icon('relay', 32)}</span><div><b>${squareName(relay.index)}</b><span>${state}</span></div></div>`;
    }).join('')}</div><div class="progress-title">Tours consécutifs</div><div class="progress">${['w', 'b'].map(color => {
      const count = game.position.streak[color];
      return `<div class="progress-track" aria-label="${camp(color)}, ${count} sur 2"><div><span class="side-dot ${color}"></span>${camp(color)}</div><span class="meter"><i class="${count >= 1 ? 'filled' : ''}"></i><i class="${count >= 2 ? 'filled' : ''}"></i></span><b>${count}/2</b></div>`;
    }).join('')}</div>` : '<p class="empty-note">Victoire par les relais désactivée pour cette partie.</p>';
    const count = game.history.length;
    const history = $('#history');
    const stick = history.scrollHeight - history.clientHeight - history.scrollTop < 30;
    $('#history-count').textContent = `${count} coup${count > 1 ? 's' : ''}`;
    history.innerHTML = count ? `<ol>${Array.from({ length: Math.ceil(count / 2) }, (_, index) => {
      const entries = game.history.slice(index * 2, index * 2 + 2);
      return `<li><span>${index + 1}.</span>${entries.map(entry => `<span>${pieceIcon(entry.piece)}${escape(entry.notation)}</span>`).join('')}</li>`;
    }).join('')}</ol>` : `<div class="history-empty">${icon('history', 25)}<p>Aucun coup joué</p><small>Les coups s’afficheront ici.</small></div>`;
    if (stick) history.scrollTop = history.scrollHeight;
    renderOnline();
    const actions = [];
    if (!roomCode) {
      actions.push(button(result ? 'Revanche' : 'Recommencer', 'restart', { icon: 'refresh' }));
      if (mode === 'bots' && !result) actions.push(button(paused ? 'Reprendre' : 'Pause', 'pause', { icon: 'play' }));
      else if (!result && mode !== 'tutorial') actions.push(button('Abandonner', 'resign', { icon: 'flag', style: 'button subtle' }));
    } else if (game.color && game.started) {
      if (!result) actions.push(button('Abandonner', 'resign', { icon: 'flag', style: 'button subtle' }));
      if (result && game.eventId) actions.push(`<a class="button secondary" href="/evenements/${game.eventId}">Retour au tournoi</a>`);
      if (result && !game.eventId) actions.push(button(game.rematch[game.color] ? 'Revanche demandée' : 'Revanche', 'rematch', { icon: 'refresh' }));
    }
    $('#match-actions').innerHTML = actions.join('');
  }

  function renderOutcome(result) {
    const layer = $('#board-outcome');
    layer.hidden = !result || resultDismissed;
    if (layer.hidden) { renderedOutcome = undefined; return; }
    const signature = `${result.reason}:${result.winner}:${game.color}:${game.rematch?.[game.color]}`;
    if (renderedOutcome === signature) return;
    renderedOutcome = signature;
    const title = result.winner ? `Victoire des ${camp(result.winner)}` : 'Partie nulle';
    const winner = result.winner && playerName(result.winner);
    const next = !roomCode ? button('Revanche', 'restart', { icon: 'refresh', style: 'button primary' })
      : game.color && !game.eventId ? button(game.rematch?.[game.color] ? 'Revanche demandée' : 'Revanche', 'rematch', { icon: 'refresh', style: 'button primary' })
        : game.eventId ? `<a class="button primary" href="/evenements/${game.eventId}">Retour au tournoi</a>` : '';
    layer.innerHTML = `<div class="outcome-card" role="region" aria-labelledby="outcome-title">
      <div class="outcome-symbol">${icon(result.winner ? 'trophy' : 'users', 30)}</div><h2 id="outcome-title">${title}</h2>
      <p>${winner && winner !== camp(result.winner) ? `${escape(winner)} · ` : ''}${endings[result.reason]}</p>
      <div class="outcome-actions">${next}${button('Revoir le plateau', 'dismiss-result', { style: 'button secondary' })}</div></div>`;
  }

  function renderOnline() {
    const target = $('#online-actions');
    target.hidden = !roomCode || !loaded || (game.started && !game.eventId);
    if (target.hidden) return;
    if (game.eventId) {
      target.innerHTML = `<a class="panel-link" href="/evenements/${game.eventId}">Retour à l’événement</a>`;
      return;
    }
    target.innerHTML = `<div class="panel-heading"><span class="panel-icon">${icon('link')}</span><div><h2>Invitation</h2><p>Code <strong class="room-code">${roomCode}</strong></p></div></div>
      ${game.color ? button('Lien et QR code', 'share', { icon: 'link' }) : button('Rejoindre la partie', 'take-seat', { style: 'button primary', icon: 'play' })}`;
  }

  function updateClock() {
    if (!game.time || !game.started || game.position.result) return;
    for (const el of root.querySelectorAll('[data-clock]')) {
      const value = remaining(game, el.dataset.clock);
      el.textContent = timeLabel(value);
      el.classList.toggle('low', value <= 30_000);
    }
    if (!roomCode && remaining(game, game.position.turn) <= 0) {
      game.clocks[game.position.turn] = 0;
      game.position.result = { winner: opposite(game.position.turn), reason: 'timeout' };
      game.since = null;
      stopAI();
      save();
      render();
    }
  }

  function roomSnapshot(snapshot) {
    if (loaded && game.serverNow > snapshot.serverNow) return;
    const wasLoaded = loaded;
    loaded = true;
    if (!wasLoaded && snapshot.color) flipped = snapshot.color === 'b';
    const capture = snapshot.history.length > game.history.length && !!snapshot.history.at(-1)?.captured;
    if (game.position.ply !== snapshot.position.ply || snapshot.position.result) selection = -1;
    game = { ...snapshot, color: 'color' in snapshot ? snapshot.color : game.color, clockOffset: Date.now() - snapshot.serverNow, mode: 'online' };
    if (snapshot.next && game.color && secret) {
      localStorage.setItem(roomKey(snapshot.next), secret);
      location.assign(`/partie/${snapshot.next}`);
      return;
    }
    render({ capture });
  }

  async function refreshRoom() {
    if (missingRoom) return;
    try {
      let snapshot = await api(`/api/rooms/${roomCode}`, { secret });
      if (!secret && snapshot.eventId) {
        secret = localStorage.getItem(eventKey(snapshot.eventId));
        if (secret) snapshot = await api(`/api/rooms/${roomCode}`, { secret });
      }
      connectionIssue = '';
      roomSnapshot(snapshot);
    } catch (error) {
      missingRoom = error.status === 404;
      connectionIssue = error.message;
      render();
    }
  }

  async function sendOnline(action, data = {}) {
    if (pending) return;
    pending = true;
    try {
      const snapshot = await api(`/api/rooms/${roomCode}/${action}`, { data, secret });
      if (snapshot.secret) {
        secret = snapshot.secret;
        localStorage.setItem(roomKey(roomCode), secret);
        flipped = snapshot.color === 'b';
      }
      selection = -1;
      roomSnapshot(snapshot);
      return snapshot;
    } catch (error) {
      toast(error.message);
      refreshConnection?.();
    }
    finally { pending = false; render(); }
  }

  function action(event) {
    const kind = event.target.closest('[data-action]')?.dataset.action;
    if (!kind) return;
    if (kind === 'flip') { flipped = !flipped; render(); }
    if (kind === 'dismiss-result') { resultDismissed = true; render(); $('.board [tabindex="0"]')?.focus(); }
    if (kind === 'reconnect') refreshConnection?.();
    if (kind === 'new') openSetup('menu');
    if (['local', 'ai', 'bots', 'create', 'join'].includes(kind)) openSetup(kind);
    if (kind === 'tutorial') {
      if (roomCode) return location.assign('/?tutoriel=1');
      start(tutorialGame());
    }
    if (kind === 'restart') {
      const restart = () => start(game.mode === 'tutorial' ? tutorialGame() : localGame({ ...game, minutes: game.time / 60_000 }));
      if (game.history.length && !game.position.result && game.mode !== 'tutorial') confirmAction('Recommencer la partie ?', 'La partie en cours sera remplacée.', 'Recommencer', restart);
      else restart();
    }
    if (kind === 'resign') confirmAction('Abandonner la partie ?', 'La victoire reviendra à l’autre camp.', 'Abandonner', () => {
      if (roomCode) return sendOnline('resign');
      stopAI();
      game.position.result = { winner: opposite(game.mode === 'ai' ? game.human : game.position.turn), reason: 'resign' };
      game.since = null;
      save();
      render();
    });
    if (kind === 'pause') {
      paused = !paused;
      if (paused) { stopAI(); render(); }
      else runAI();
    }
    if (kind === 'share') shareRoom(roomCode);
    if (kind === 'take-seat') {
      const dialog = modal('Rejoindre la partie', `<form><label>Pseudonyme<input name="name" maxlength="24" placeholder="Votre pseudonyme" required autofocus></label><p class="form-error" role="alert"></p><button class="button primary" type="submit">Rejoindre les Noirs</button></form>`);
      $('form', dialog).onsubmit = async event => {
        event.preventDefault();
        await submit($('[type=submit]', dialog), async () => {
          if (await sendOnline('join', { name: new FormData(event.target).get('name') })) dialog.close();
        }, $('.form-error', dialog));
      };
    }
    if (kind === 'rematch') sendOnline('rematch');
  }

  function openSetup(mode) {
    if (roomCode && ['local', 'ai', 'bots', 'menu'].includes(mode)) {
      location.assign(`/?mode=${mode}`);
      return;
    }
    showSetup(mode, start);
  }

  render();
  root.addEventListener('click', action);
  $('#live-pace select').onchange = event => {
    const pace = Number(event.target.value);
    if (game.mode !== 'bots' || !isPace(pace)) return;
    game.pace = pace;
    save();
    queueBotMove();
  };
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && selection >= 0) { selection = -1; render(); } });
  const clock = setInterval(updateClock, 190);
  addEventListener('pagehide', () => { clearInterval(clock); stopAI(); }, { once: true });
  if (roomCode) {
    refreshConnection = watchUpdates(`/api/rooms/${roomCode}`, refreshRoom);
  } else {
    const query = new URLSearchParams(location.search);
    if (query.get('tutoriel')) { start(tutorialGame()); history.replaceState(null, '', '/'); }
    else if (['local', 'ai', 'bots', 'menu'].includes(query.get('mode'))) {
      openSetup(query.get('mode'));
      history.replaceState(null, '', '/');
    }
    runAI();
  }
  return openSetup;
}

function confirmAction(title, description, label, action) {
  const dialog = modal(title, `<p>${description}</p><div class="dialog-actions"><button class="button secondary" data-cancel>Annuler</button><button class="button primary" data-confirm>${label}</button></div>`);
  $('[data-cancel]', dialog).onclick = () => dialog.close();
  $('[data-confirm]', dialog).onclick = () => { dialog.close(); action(); };
}

async function shareRoom(code) {
  const url = await shareUrl(`/partie/${code}`);
  const note = isLoopback(url) ? '<p class="empty-note">Cette adresse est locale. Utilisez une adresse réseau ou l’adresse publique du jeu pour inviter un joueur sur un autre appareil.</p>' : '';
  const dialog = modal('Inviter un joueur', `<div class="share"><canvas aria-label="QR code de la partie"></canvas><strong class="room-code">${code}</strong><input class="share-url" aria-label="Lien d’invitation" value="${escape(url)}" readonly><button class="button secondary">${icon('link', 17)} Copier le lien</button>${note}</div>`);
  drawQr($('canvas', dialog), url);
  $('.share button', dialog).onclick = () => copy(url);
}

const agentOptions = selected => Object.entries(AGENTS).map(([value, agent]) => `<option value="${value}"${value === selected ? ' selected' : ''}>${agent.label}</option>`).join('');

export function showSetup(mode, start = null) {
  if (!start && ['local', 'ai', 'bots', 'menu'].includes(mode)) return location.assign(`/?mode=${mode}`);
  if (mode === 'menu') {
    const dialog = modal('Nouvelle partie', `<div class="setup-menu">${[
      ['local', 'users', 'Deux joueurs'], ['ai', 'bot', 'Contre l’IA'], ['create', 'globe', 'Créer une partie en ligne'],
      ['join', 'link', 'Rejoindre une partie'], ['bots', 'play', 'IA contre IA']
    ].map(([action, symbol, text]) => button(text, action, { icon: symbol })).join('')}</div>`);
    for (const control of dialog.querySelectorAll('[data-action]')) control.onclick = () => showSetup(control.dataset.action, start);
    return;
  }
  const title = { local: 'Deux joueurs', ai: 'Jouer contre l’IA', bots: 'IA contre IA', create: 'Créer une partie', join: 'Rejoindre une partie' }[mode];
  const time = (online = false) => `<label>Temps par joueur<select name="minutes"><option value="0" ${online ? '' : 'selected'}>Sans chronomètre</option><option value="3">3 minutes</option><option value="5" ${online ? 'selected' : ''}>5 minutes</option><option value="10">10 minutes</option><option value="15">15 minutes</option><option value="30">30 minutes</option></select></label>`;
  const fields = {
    local: time(),
    ai: `<label>Votre camp<select name="human"><option value="w">Blancs</option><option value="b">Noirs</option></select></label><label>Difficulté<select name="agent"><option value="random">Facile · Aléatoire</option><option value="mcts100" selected>Intermédiaire · MCTS 100</option><option value="mcts2000">Difficile · MCTS 2 000</option></select></label>${time()}`,
    bots: `<label>Agent des Blancs<select name="white">${agentOptions('random')}</select></label><label>Agent des Noirs<select name="black">${agentOptions('mcts100')}</select></label><label>Vitesse de jeu<select name="pace">${paceOptions(defaultPace)}</select></label>`,
    create: `<label>Pseudonyme<input name="name" maxlength="24" placeholder="Votre pseudonyme" required></label>${time(true)}`,
    join: '<label>Code ou lien de la partie<input name="code" maxlength="300" placeholder="ABC234 ou lien d’invitation" autocomplete="off" spellcheck="false" required></label><label>Pseudonyme<input name="name" maxlength="24" placeholder="Votre pseudonyme" required></label>'
  }[mode];
  const dialog = modal(title, `<form>${fields}<p class="form-error" role="alert"></p><button type="submit" class="button primary">${icon('play', 17)} ${mode === 'create' ? 'Créer l’invitation' : mode === 'join' ? 'Rejoindre' : 'Jouer maintenant'}</button></form>`);
  $('form', dialog).onsubmit = event => {
    event.preventDefault();
    submit($('[type=submit]', dialog), async () => {
      const data = Object.fromEntries(new FormData(event.target));
      const minutes = Number(data.minutes ?? 0);
      if (mode === 'create' || mode === 'join') {
        const invite = mode === 'join' ? parseInvitation(data.code) : null;
        if (invite?.url && invite.url.origin !== location.origin) { location.assign(invite.url.href); return; }
        const code = invite?.code;
        const existing = code ? localStorage.getItem(roomKey(code)) : null;
        const result = await api(mode === 'create' ? '/api/rooms' : `/api/rooms/${code}/join`, { data: { name: data.name, minutes }, secret: existing });
        if (result.secret) localStorage.setItem(roomKey(result.code), result.secret);
        location.assign(`/partie/${result.code}`);
        return;
      }
      dialog.close();
      const human = data.human ?? 'w';
      const pace = Number(data.pace);
      start(localGame({ mode, minutes, human, pace: isPace(pace) ? pace : defaultPace, white: data.white ?? (human === 'b' ? data.agent : undefined), black: data.black ?? (human === 'w' ? data.agent : undefined) }));
    }, $('.form-error', dialog));
  };
}

function parseInvitation(value) {
  const entry = value.trim();
  const code = entry.toUpperCase();
  if (/^[2-9A-HJ-NP-Z]{6}$/.test(code)) return { code };
  const url = URL.canParse(entry) ? new URL(entry) : null;
  const match = url && /^\/partie\/([2-9A-HJ-NP-Z]{6})\/?$/i.exec(url.pathname);
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || !match) throw new Error('Saisissez un code ou un lien d’invitation valide.');
  const invitedCode = match[1].toUpperCase();
  return { code: invitedCode, url: new URL(`/partie/${invitedCode}`, url.origin) };
}
