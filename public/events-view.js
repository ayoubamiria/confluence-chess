import { $, api, copy, csv, download, escape, icon, modal, submit, toast } from './ui.js';
import { eventKey } from './game-view.js';
import { drawQr } from './qr.js';
import { shareUrl, watchUpdates } from './connection.js';

const adminKey = id => `confluence-admin-${id}`;
const organizerIndex = 'confluence-organized';
const reasons = { mate: 'mat', relays: 'relais', timeout: 'temps écoulé', resign: 'abandon', stalemate: 'pat', limit: 'limite de coups' };
const numeric = (name, title, value, min, max, required = true) => `<label>${title}<input type="number" name="${name}" min="${min}" max="${max}" value="${value ?? ''}"${required ? ' required' : ''}></label>`;
const checked = value => value ? ' checked' : '';

function eventFields(event = {}) {
  return `<label>Nom de l’événement<input name="name" maxlength="60" value="${escape(event.name)}" required></label>
    <div class="form-row">${numeric('duration', 'Durée en minutes', event.duration ?? 180, 1, 10080)}${numeric('limit', 'Limite de joueurs', event.limit, 2, 2000, false)}</div>`;
}

function sessionFields(session = {}) {
  const scoring = session.scoring ?? { win: 3, draw: 1, loss: 0 };
  return `<div class="form-row"><label>Nom de la session<input name="sessionName" maxlength="60" value="${escape(session.name ?? 'Tournoi rapide')}" required></label>
    ${numeric('minutes', 'Minutes par joueur', session.minutes ?? 5, 1, 60)}</div>
    <label class="checkbox"><input type="checkbox" name="relayWins"${checked(session.relayWins ?? true)}> Victoire par les relais</label>
    <div class="form-row scoring-row">${numeric('win', 'Points par victoire', scoring.win, 0, 100)}${numeric('draw', 'Points par nul', scoring.draw, 0, 100)}${numeric('loss', 'Points par défaite', scoring.loss, 0, 100)}</div>`;
}

function parseEvent(data) {
  return { name: data.get('name'), duration: Number(data.get('duration')), limit: data.get('limit') ? Number(data.get('limit')) : null, closed: data.has('closed') };
}

function parseSession(data) {
  return {
    name: data.get('sessionName'), minutes: Number(data.get('minutes')), relayWins: data.has('relayWins'), closed: data.has('sessionClosed'),
    scoring: { win: Number(data.get('win')), draw: Number(data.get('draw')), loss: Number(data.get('loss')) }
  };
}

function openCreate() {
  const dialog = modal('Créer un événement', `<form>${eventFields()}<details><summary>Paramètres de la première session</summary><div class="detail-fields">${sessionFields()}</div></details>
    <label>Clé organisateur (si configurée)<input type="password" name="key" autocomplete="off"></label><p class="form-error" role="alert"></p><button type="submit" class="button primary">Créer l’événement</button></form>`);
  const form = $('form', dialog);
  form.onsubmit = event => {
    event.preventDefault();
    submit($('[type=submit]', form), async () => {
      const fields = new FormData(form);
      const data = parseEvent(fields);
      const created = await api('/api/events', { data: { ...data, session: parseSession(fields), key: fields.get('key') } });
      localStorage.setItem(adminKey(created.id), created.secret);
      const index = JSON.parse(localStorage.getItem(organizerIndex) ?? '[]');
      index.push({ id: created.id, name: data.name });
      localStorage.setItem(organizerIndex, JSON.stringify(index));
      location.assign(`/evenements/${created.id}/admin`);
    }, $('.form-error', form));
  };
}

export function eventsPage(root, id, view) {
  if (!id) return eventIndex(root);
  if (view === 'admin') return adminPage(root, id);
  return publicEvent(root, id, view === 'ecran');
}

function eventIndex(root) {
  const events = JSON.parse(localStorage.getItem(organizerIndex) ?? '[]');
  root.innerHTML = `<div class="wrap page-wrap"><div class="page-intro"><h1>Événements</h1><p>Lancez des tournois rapides pendant votre hackathon. Les joueurs rejoignent l’événement par lien ou QR code et choisissent un pseudonyme.</p><div class="page-actions"><button class="button primary" id="create-event">${icon('plus', 17)} Créer un événement</button></div></div>
    <div class="content-grid"><section class="panel copy-panel"><h2>Rejoindre un événement</h2><p>Scannez le QR code de l’événement ou collez le lien de votre invitation.</p>
    <form id="join-event"><label>Lien ou identifiant<input name="event" required placeholder="Lien reçu de l’organisateur"></label><p class="form-error" role="alert"></p><button type="submit" class="button secondary">Ouvrir l’événement</button></form></section>
    <section class="panel copy-panel"><h2>Vos événements</h2>${events.length ? `<ul class="match-list">${events.map(event => `<li><a href="/evenements/${event.id}/admin">${escape(event.name)}</a></li>`).join('')}</ul>` : '<p>Les événements créés dans ce navigateur s’afficheront ici.</p>'}</section></div></div>`;
  $('#create-event').onclick = openCreate;
  $('#join-event').onsubmit = event => {
    event.preventDefault();
    const value = new FormData(event.target).get('event').trim();
    const id = /^[a-f0-9]{16}$/.test(value) ? value : /\/evenements\/([a-f0-9]{16})(?:[/?#]|$)/.exec(value)?.[1];
    if (!id) { $('.form-error', event.target).textContent = 'Saisissez un lien ou un identifiant d’événement valide.'; return; }
    location.assign(`/evenements/${id}`);
  };
}

function standings(rows) {
  if (!rows.length) return '<p class="empty-note">Aucun joueur classé pour le moment.</p>';
  return `<div class="table-wrap"><table><thead><tr><th>Rang</th><th>Joueur</th><th>Parties</th><th aria-label="Victoires">V</th><th aria-label="Défaites">D</th><th aria-label="Matchs nuls">N</th><th>Points</th></tr></thead>
    <tbody>${rows.map((row, index) => `<tr><td>${index + 1}</td><td>${escape(row.name)}</td><td>${row.games}</td><td>${row.wins}</td><td>${row.losses}</td><td>${row.draws}</td><td><strong>${row.points}</strong></td></tr>`).join('')}</tbody></table></div>`;
}

function matchList(matches, finished) {
  if (!matches.length) return `<p class="empty-note">${finished ? 'Aucun résultat pour le moment.' : 'Aucune partie en cours.'}</p>`;
  return `<ul class="match-list">${matches.map(match => `<li><a href="/partie/${match.code}">${escape(match.white)} — ${escape(match.black)}</a><small>${finished ? `${match.result.winner ? escape(match.result.winner === 'w' ? match.white : match.black) : 'Nulle'} · ${reasons[match.result.reason]}` : 'En direct'}</small></li>`).join('')}</ul>`;
}

function statusPanels(data, scope = null) {
  const select = scope !== null && data.sessions.length > 1 ? `<label class="ranking-scope">Session<select id="ranking-scope"><option value="">Toutes les sessions</option>${data.sessions.map(session => `<option value="${session.id}"${scope === session.id ? ' selected' : ''}>${escape(session.name)}</option>`).join('')}</select></label>` : '';
  return `<section class="panel wide"><div class="section-head"><h2>${scope ? 'Classement de la session' : 'Classement général'}</h2>${select}</div>${standings(data.sessionStandings[scope] ?? data.standings)}</section>
    <section class="panel"><h2>Parties en cours</h2>${matchList(data.live, false)}</section><section class="panel"><h2>Résultats récents</h2>${matchList(data.recent, true)}</section>`;
}

function showQr(url) {
  const dialog = modal('Inviter à l’événement', `<div class="share"><canvas aria-label="QR code de l’événement"></canvas>
    <input class="share-url" aria-label="Lien d’invitation" value="${escape(url)}" readonly><button class="button secondary">${icon('link', 17)} Copier le lien</button></div>`);
  drawQr($('canvas', dialog), url);
  $('.share button', dialog).onclick = () => copy(url);
}

function publicEvent(root, id, spectator) {
  let credential = spectator ? null : localStorage.getItem(eventKey(id));
  const base = `/evenements/${id}`;
  const endpoint = `/api/events/${id}`;
  let url = `${location.origin}${base}`;
  let requestNumber = 0;
  let latest = null;
  let wasQueued = false;
  let scope = '';
  root.innerHTML = `<div class="wrap page-wrap${spectator ? ' spectator' : ''}"><div class="page-intro" id="event-intro"><h1>Événement</h1><p>Chargement de l’événement…</p></div>
    <div class="stats-row" id="event-stats"></div><div class="content-grid">${spectator ? '' : '<section class="panel wide" id="participation"></section>'}
    <div id="event-live" class="content-grid wide"></div></div></div>`;

  function render(data) {
    const intro = $('#event-intro');
    if (intro.dataset.name !== data.name) {
      intro.dataset.name = data.name;
      intro.innerHTML = `<div><h1>${escape(data.name)}</h1><p>${spectator ? 'Scannez le QR code pour rejoindre l’événement.' : 'Choisissez une session pour jouer ou suivez les parties en cours.'}</p>
        ${spectator ? '' : `<div class="page-actions"><button class="button secondary" data-event-action="qr">${icon('link', 17)} Lien et QR code</button><a class="button secondary" href="${base}/ecran">${icon('screen', 17)} Écran public</a>${localStorage.getItem(adminKey(id)) ? `<a class="button secondary" href="${base}/admin">${icon('lock', 17)} Administration</a>` : ''}</div>`}</div>
        ${spectator ? '<canvas aria-label="QR code pour rejoindre l’événement"></canvas>' : ''}`;
      if (spectator) {
        const canvas = $('canvas', intro);
        shareUrl(base).then(link => { url = link; if (canvas.isConnected) drawQr(canvas, url); });
      }
    }
    $('#event-stats').innerHTML = `<div><strong>${data.active}</strong><small>Joueurs actifs</small></div><div><strong>${data.live.length}</strong><small>Parties en cours</small></div>`;
    $('#event-live').innerHTML = statusPanels(data, spectator ? null : scope);
    if (spectator) return;
    const target = $('#participation');
    const state = JSON.stringify({ me: data.me, open: data.open, sessions: data.sessions });
    if (target.dataset.state === state) return;
    target.dataset.state = state;
    if (!data.me) {
      target.innerHTML = `<h2>Participer</h2>${data.open ? `<form id="register-event"><label>Votre pseudonyme<input name="name" maxlength="24" required></label><p class="form-error" role="alert"></p><button class="button primary" type="submit">M’inscrire</button></form>` : '<p class="empty-note">Les inscriptions sont fermées.</p>'}`;
    } else if (data.me.room) {
      target.innerHTML = `<h2>Votre partie</h2><a class="button primary" href="/partie/${data.me.room}">Reprendre ma partie</a>`;
    } else {
      target.innerHTML = `<h2>Sessions de ${escape(data.me.name)}</h2>${data.open ? `<div class="session-list">${data.sessions.map(session => `<div class="session-card"><div><b>${escape(session.name)}</b><small>${session.minutes} min par joueur · ${session.relayWins ? 'Relais et mat' : 'Mat'}${session.closed ? ' · Terminée' : ''}</small></div>
        ${session.closed ? '' : `<button class="button ${data.me.queued === session.id ? 'secondary' : 'primary'}" data-event-action="${data.me.queued === session.id ? 'leave' : 'queue'}" data-session="${session.id}">${data.me.queued === session.id ? 'Quitter l’attente' : 'Chercher un adversaire'}</button>`}</div>`).join('')}</div>
        ${data.me.queued ? '<p class="empty-note queue-note" role="status">En attente d’un adversaire. Gardez cette page ouverte.</p>' : ''}` : '<p class="empty-note">Cet événement ne lance plus de parties.</p>'}
        ${data.me.lastRoom ? `<a class="panel-link" href="/partie/${data.me.lastRoom}">Voir ma dernière partie</a>` : ''}`;
    }
  }

  async function refresh() {
    const request = ++requestNumber;
    try {
      const data = await api(endpoint, { secret: credential });
      if (request !== requestNumber) return;
      latest = data;
      if (data.me?.room && wasQueued) { location.assign(`/partie/${data.me.room}`); return; }
      wasQueued = !!data.me?.queued;
      render(data);
    } catch (error) {
      if (!latest) $('#event-intro p').textContent = error.message;
    }
  }

  root.addEventListener('submit', event => {
    if (event.target.id !== 'register-event') return;
    event.preventDefault();
    submit($('[type=submit]', event.target), async () => {
      const result = await api(`${endpoint}/register`, { data: { name: new FormData(event.target).get('name') }, secret: credential });
      if (result.secret) {
        credential = result.secret;
        localStorage.setItem(eventKey(id), credential);
      }
      await refresh();
    }, $('.form-error', event.target));
  });

  root.addEventListener('click', event => {
    const button = event.target.closest('[data-event-action]');
    if (!button) return;
    if (button.dataset.eventAction === 'qr') return submit(button, async () => showQr(await shareUrl(base)));
    submit(button, async () => {
      const queue = await api(`${endpoint}/queue`, { data: { sessionId: button.dataset.session, leave: button.dataset.eventAction === 'leave' }, secret: credential });
      if (queue.room) location.assign(`/partie/${queue.room}`);
      else await refresh();
    });
  });
  root.addEventListener('change', event => {
    if (event.target.id !== 'ranking-scope' || !latest) return;
    scope = event.target.value;
    $('#event-live').innerHTML = statusPanels(latest, scope);
    $('#ranking-scope')?.focus();
  });

  watchUpdates(endpoint, refresh, { interval: 2500 });
}

function adminPage(root, id) {
  const base = `/evenements/${id}`;
  const endpoint = `/api/events/${id}/admin`;
  let credential = localStorage.getItem(adminKey(id));
  let current;
  root.innerHTML = `<div class="wrap page-wrap"><div class="page-intro"><h1>Administration</h1><p id="admin-subtitle">Réservé à l’organisateur de l’événement.</p></div><div id="admin-content"></div></div>`;
  const target = $('#admin-content');

  function locked(message = '') {
    target.innerHTML = `<section class="panel"><h2>Clé d’accès à l’événement</h2><form id="admin-login"><label>Clé d’administration<input type="password" name="credential" required autocomplete="off"></label>
      <p class="form-error" role="alert">${escape(message)}</p><button class="button primary" type="submit">${icon('lock', 17)} Accéder à l’administration</button></form></section>`;
  }

  function render(data) {
    $('#admin-subtitle').textContent = data.name;
    target.innerHTML = `<div class="page-actions admin-tools"><a class="button secondary" href="${base}">Page d’inscription</a><a class="button secondary" href="${base}/ecran">${icon('screen', 17)} Écran public</a>
      <button class="button secondary" id="admin-qr">${icon('link', 17)} Lien et QR code</button><button class="button secondary" id="admin-key">${icon('lock', 17)} Clé de sauvegarde</button></div>
    <div class="content-grid"><section class="panel"><h2>Paramètres de l’événement</h2><form data-admin="event">${eventFields(data)}
      <label class="checkbox"><input type="checkbox" name="closed"${checked(data.closed)}> Fermer les inscriptions et le lancement de parties</label><button type="submit" class="button primary">Enregistrer</button></form></section>
      <section class="panel"><h2>Participants (${data.registered})</h2>${data.participants.length ? `<ul class="match-list">${data.participants.map(person => `<li>${escape(person.name)}${person.removed ? '<small>Retiré</small>' : `<button class="text-button" data-remove="${person.id}">Retirer</button>`}</li>`).join('')}</ul>` : '<p class="empty-note">Aucun participant inscrit.</p>'}</section>
      <section class="panel wide"><h2>Tournois et sessions</h2>${[...data.sessions, {}].map(session => `<form class="admin-form" data-admin="session" data-id="${session.id ?? ''}">${sessionFields(session)}
        ${session.id ? `<label class="checkbox"><input type="checkbox" name="sessionClosed"${checked(session.closed)}> Session terminée</label>` : ''}<button class="button ${session.id ? 'secondary' : 'primary'}" type="submit">${session.id ? 'Enregistrer la session' : 'Créer la session'}</button></form>`).join('')}</section>
      <section class="panel wide"><h2>Exporter l’événement</h2><div class="page-actions"><button class="button secondary" id="admin-csv">Classement CSV</button><button class="button secondary" id="admin-matches">Parties CSV</button><button class="button secondary" id="admin-json">Résultats JSON</button></div></section>
      <div id="admin-live" class="content-grid wide">${statusPanels(data)}</div></div>`;
    $('#admin-qr').onclick = async () => showQr(await shareUrl(base));
    $('#admin-key').onclick = () => {
      const dialog = modal('Clé d’administration', `<p>Conservez cette clé pour rouvrir l’administration depuis un autre appareil.</p><div class="share"><input class="share-url" value="${escape(credential)}" aria-label="Clé d’administration" readonly><button class="button secondary">Copier la clé</button></div>`);
      $('.share button', dialog).onclick = () => copy(credential);
    };
    $('#admin-csv').onclick = () => download('classement.csv', csv(current.standings), 'text/csv;charset=utf-8');
    $('#admin-matches').onclick = () => download('parties.csv', csv(current.results), 'text/csv;charset=utf-8');
    $('#admin-json').onclick = () => download('resultats.json', JSON.stringify({ classement: current.standings, sessions: current.sessionStandings, parties: current.results }, null, 2), 'application/json');
  }

  async function load(partial = false) {
    const data = await api(endpoint, { secret: credential });
    const previousParticipants = current?.participants;
    current = data;
    if (partial && $('#admin-live') && JSON.stringify(previousParticipants) === JSON.stringify(data.participants)) $('#admin-live').innerHTML = statusPanels(data);
    else render(data);
  }

  target.addEventListener('submit', event => {
    event.preventDefault();
    const form = event.target;
    const data = new FormData(form);
    if (form.id === 'admin-login') return submit($('[type=submit]', form), async () => {
      credential = data.get('credential').trim();
      await load();
      localStorage.setItem(adminKey(id), credential);
    }, $('.form-error', form));
    const action = form.dataset.admin;
    if (!action) return;
    submit($('[type=submit]', form), async () => {
      const input = action === 'event' ? parseEvent(data) : { ...parseSession(data), id: form.dataset.id || undefined };
      await api(`${endpoint}/${action}`, { data: input, secret: credential });
      await load();
      toast('Paramètres enregistrés');
    });
  });

  target.addEventListener('click', event => {
    const button = event.target.closest('[data-remove]');
    if (!button) return;
    const dialog = modal('Retirer ce participant ?', '<p>Son inscription et sa place éventuelle dans la file seront désactivées.</p><div class="dialog-actions"><button class="button primary">Retirer le participant</button></div>');
    const confirm = $('.dialog-actions button', dialog);
    confirm.onclick = () => submit(confirm, async () => {
      await api(`${endpoint}/remove`, { data: { id: button.dataset.remove }, secret: credential });
      dialog.close();
      await load();
    });
  });

  if (credential) load().catch(error => locked(error.message)); else locked();
  watchUpdates(`/api/events/${id}`, async () => { if (current) await load(true).catch(() => {}); }, { interval: 5000 });
}
