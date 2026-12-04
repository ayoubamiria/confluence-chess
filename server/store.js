import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initialPosition, opposite, play, recordMove } from '../public/game/engine.js';

const seconds = 1000;
const minute = 60 * seconds;
const roomAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const id = () => randomBytes(8).toString('hex');
const token = () => randomBytes(32).toString('base64url');
export const hash = value => createHash('sha256').update(value).digest('hex');
const code = () => Array.from(randomBytes(6), byte => roomAlphabet[byte & 31]).join('');
const parse = value => JSON.parse(value);

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const fail = (status, message) => { throw new RequestError(status, message); };

function text(value, limit, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > limit || /[\x00-\x1f\x7f]/.test(value)) {
    fail(400, `${label} doit contenir entre 1 et ${limit} caractères.`);
  }
  return value.trim();
}

function integer(value, min, max, label) {
  if (!Number.isInteger(value) || value < min || value > max) fail(400, `${label} doit être compris entre ${min} et ${max}.`);
  return value;
}

function tournamentConfig(input, defaults = {}) {
  return {
    name: text(input.name ?? defaults.name ?? 'Tournoi rapide', 60, 'Le nom de la session'),
    minutes: integer(input.minutes ?? defaults.minutes ?? 5, 1, 60, 'Le temps par joueur'),
    relayWins: typeof input.relayWins === 'boolean' ? input.relayWins : defaults.relayWins ?? true,
    closed: typeof input.closed === 'boolean' ? input.closed : defaults.closed ?? false,
    scoring: {
      win: integer(input.scoring?.win ?? defaults.scoring?.win ?? 3, 0, 100, 'Les points de victoire'),
      draw: integer(input.scoring?.draw ?? defaults.scoring?.draw ?? 1, 0, 100, 'Les points de match nul'),
      loss: integer(input.scoring?.loss ?? defaults.scoring?.loss ?? 0, 0, 100, 'Les points de défaite')
    }
  };
}

function eventConfig(input, defaults = {}) {
  const limit = input.limit === null ? null : input.limit ?? defaults.limit ?? null;
  return {
    name: text(input.name ?? defaults.name, 60, 'Le nom de l’événement'),
    duration: integer(input.duration ?? defaults.duration ?? 180, 1, 10080, 'La durée en minutes'),
    limit: limit === null ? null : integer(limit, 2, 2000, 'Le nombre de participants'),
    closed: typeof input.closed === 'boolean' ? input.closed : defaults.closed ?? false
  };
}

export function openStore(filename, notify = () => {}) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY)');
  const migrations = new URL('./migrations/', import.meta.url);
  const statement = sql => db.prepare(sql);
  const get = (sql, ...args) => statement(sql).get(...args);
  const all = (sql, ...args) => statement(sql).all(...args);
  const run = (sql, ...args) => statement(sql).run(...args);

  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const value = work();
      db.exec('COMMIT');
      return value;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  for (const file of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
    transaction(() => {
      if (get('SELECT 1 FROM migrations WHERE name = ?', file)) return;
      db.exec(readFileSync(new URL(file, migrations), 'utf8'));
      run('INSERT INTO migrations VALUES (?)', file);
    });
  }

  function getRoom(roomCode) {
    const row = get('SELECT * FROM rooms WHERE code = ?', roomCode);
    if (!row) fail(404, 'Partie introuvable. Vérifiez le code.');
    return { ...row, ...parse(row.payload) };
  }

  function saveRoom(room) {
    const { code: roomCode, event_id, session_id, white_id, black_id, started_at, finished_at, payload, deadline, ...data } = room;
    const nextDeadline = room.since && room.time && !room.position.result ? room.since + room.clocks[room.position.turn] : null;
    run(`INSERT INTO rooms (code, event_id, session_id, white_id, black_id, started_at, finished_at, payload, deadline)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(code) DO UPDATE SET
      white_id=excluded.white_id, black_id=excluded.black_id, started_at=excluded.started_at,
      finished_at=excluded.finished_at, payload=excluded.payload, deadline=excluded.deadline`,
      roomCode, event_id, session_id, white_id, black_id, started_at, finished_at, JSON.stringify(data), nextDeadline);
  }

  function newRoom({ minutes, relayWins = true, white, black = null, eventId = null, sessionId = null, scoring = null }) {
    let roomCode;
    do { roomCode = code(); } while (get('SELECT 1 FROM rooms WHERE code = ?', roomCode));
    const now = Date.now();
    const time = minutes ? minutes * minute : null;
    const room = {
      code: roomCode, event_id: eventId, session_id: sessionId, white_id: white.id ?? null, black_id: black?.id ?? null,
      started_at: black ? now : null, finished_at: null, seats: { w: white, b: black }, history: [],
      position: initialPosition({ relayWins }), time, clocks: { w: time, b: time }, since: black ? now : null,
      scoring, rematch: { w: false, b: false }, next: null
    };
    saveRoom(room);
    return room;
  }

  function settleClock(room, now) {
    if (!room.since || !room.time || room.position.result) return false;
    const current = room.position.turn;
    if (room.clocks[current] > now - room.since) return false;
    room.finished_at = room.since + room.clocks[current];
    room.clocks[current] = 0;
    room.position.result = { winner: opposite(current), reason: 'timeout' };
    room.since = null;
    return true;
  }

  function snapshot(room) {
    return {
      code: room.code, eventId: room.event_id, started: !!room.started_at, finishedAt: room.finished_at, position: room.position,
      players: { w: room.seats.w.name, b: room.seats.b?.name ?? null }, history: room.history,
      time: room.time, clocks: room.clocks, since: room.since, serverNow: Date.now(), rematch: room.rematch, next: room.next
    };
  }

  function seat(room, secret) {
    const hashed = secret ? hash(secret) : null;
    return hashed && ['w', 'b'].find(color => room.seats[color]?.hash === hashed) || null;
  }

  function mutateRoom(roomCode, work) {
    const outcome = transaction(() => {
      const room = getRoom(roomCode);
      const now = Date.now();
      if (settleClock(room, now)) {
        saveRoom(room);
        return { room };
      }
      const extra = work(room, now);
      saveRoom(room);
      return { room, extra };
    });
    notify(roomCode, outcome.room.finished_at && outcome.room.event_id);
    return { ...snapshot(outcome.room), ...outcome.extra };
  }

  function getEvent(eventId, secret, admin = false) {
    const row = get('SELECT * FROM events WHERE id = ?', eventId);
    if (!row) fail(404, 'Événement introuvable.');
    if (admin && (!secret || hash(secret) !== row.admin_hash)) fail(403, 'Accès organisateur requis.');
    return { ...row, ...parse(row.config) };
  }

  function eventOpen(event) {
    return !event.closed && Date.now() < event.created_at + event.duration * minute;
  }

  function getSession(eventId, sessionId) {
    const row = get('SELECT * FROM sessions WHERE event_id = ? AND id = ?', eventId, sessionId);
    if (!row) fail(404, 'Session introuvable.');
    return { id: row.id, ...parse(row.config) };
  }

  function participant(eventId, secret) {
    return secret ? get('SELECT * FROM participants WHERE event_id = ? AND token_hash = ? AND removed = 0', eventId, hash(secret)) : null;
  }

  function activeRoom(participantId) {
    return get(`SELECT code FROM rooms WHERE finished_at IS NULL AND (white_id = ? OR black_id = ?)`, participantId, participantId)?.code ?? null;
  }

  function lastRoom(participantId) {
    return get(`SELECT code FROM rooms WHERE white_id = ? OR black_id = ? ORDER BY started_at DESC, rowid DESC LIMIT 1`, participantId, participantId)?.code ?? null;
  }

  function readEvent(eventId, secret) {
    const event = getEvent(eventId);
    const current = participant(eventId, secret);
    if (current) run('UPDATE participants SET last_seen = ? WHERE id = ?', Date.now(), current.id);
    const people = all('SELECT id, name, last_seen, removed FROM participants WHERE event_id = ?', eventId);
    const sessions = all('SELECT * FROM sessions WHERE event_id = ? ORDER BY rowid', eventId).map(row => ({ id: row.id, ...parse(row.config) }));
    const scorecard = (id, name) => ({ id, name, games: 0, wins: 0, draws: 0, losses: 0, points: 0 });
    const rankings = new Map(people.filter(person => !person.removed).map(person => [person.id, scorecard(person.id, person.name)]));
    const sessionRankings = new Map(sessions.map(session => [session.id, new Map()]));
    const recent = [];
    const live = [];
    const playing = new Set();
    for (const row of all('SELECT * FROM rooms WHERE event_id = ? ORDER BY finished_at DESC, started_at DESC', eventId)) {
      const match = parse(row.payload);
      const card = { code: row.code, sessionId: row.session_id, white: match.seats.w.name, black: match.seats.b.name, result: match.position.result };
      if (!card.result) {
        live.push(card);
        playing.add(row.white_id).add(row.black_id);
        continue;
      }
      if (recent.length < 12) recent.push(card);
      for (const [color, personId] of [['w', row.white_id], ['b', row.black_id]]) {
        const name = match.seats[color].name;
        const winner = card.result.winner;
        for (const ranking of [rankings, sessionRankings.get(row.session_id)]) {
          if (!ranking.has(personId)) ranking.set(personId, scorecard(personId, name));
          const entry = ranking.get(personId);
          entry.games++;
          if (!winner) { entry.draws++; entry.points += match.scoring.draw; }
          else if (winner === color) { entry.wins++; entry.points += match.scoring.win; }
          else { entry.losses++; entry.points += match.scoring.loss; }
        }
      }
    }
    const rank = entries => [...entries.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || a.name.localeCompare(b.name, 'fr'));
    return {
      id: eventId, name: event.name, duration: event.duration, limit: event.limit, closed: event.closed,
      endsAt: event.created_at + event.duration * minute, open: eventOpen(event),
      sessions,
      active: people.filter(person => !person.removed && (playing.has(person.id) || person.last_seen > Date.now() - minute)).length,
      registered: people.filter(person => !person.removed).length, standings: rank(rankings), recent, live,
      sessionStandings: Object.fromEntries(sessions.map(session => [session.id, rank(sessionRankings.get(session.id))])),
      me: current && {
        name: current.name, room: activeRoom(current.id), lastRoom: lastRoom(current.id),
        queued: eventOpen(event) ? get('SELECT session_id FROM queue WHERE participant_id = ?', current.id)?.session_id ?? null : null
      }
    };
  }

  return {
    close: () => db.close(),
    room(roomCode, secret) {
      const room = getRoom(roomCode);
      return { ...snapshot(room), color: seat(room, secret) };
    },
    createRoom(input) {
      const secret = token();
      const white = { name: text(input.name ?? 'Blancs', 24, 'Le pseudonyme'), hash: hash(secret) };
      const minutes = integer(input.minutes ?? 5, 0, 60, 'Le temps par joueur');
      const room = transaction(() => newRoom({ white, minutes, relayWins: input.relayWins !== false }));
      return { ...snapshot(room), secret, color: 'w' };
    },
    joinRoom(roomCode, input, secret) {
      return mutateRoom(roomCode, (room, now) => {
        const existing = seat(room, secret);
        if (existing) return { color: existing };
        if (room.seats.b || room.event_id) fail(409, 'Cette partie est complète.');
        const newSecret = token();
        room.seats.b = { name: text(input.name ?? 'Noirs', 24, 'Le pseudonyme'), hash: hash(newSecret) };
        room.since = room.started_at = now;
        return { color: 'b', secret: newSecret };
      });
    },
    roomAction(roomCode, action, input, secret) {
      return mutateRoom(roomCode, (room, now) => {
        const color = seat(room, secret);
        if (!color) fail(403, 'Cette partie ne vous a pas attribué de camp.');
        if (!room.started_at) fail(409, 'La partie attend un adversaire.');
        if (action === 'rematch') {
          if (!room.position.result || room.event_id) fail(409, 'Revanche indisponible pour cette partie.');
          room.rematch[color] = true;
          if (room.rematch.w && room.rematch.b && !room.next) {
            room.next = newRoom({ white: room.seats.b, black: room.seats.w, minutes: room.time / minute, relayWins: room.position.relayWins }).code;
          }
        } else {
          if (room.position.result) fail(409, 'Cette partie est terminée.');
          if (room.time) room.clocks[room.position.turn] = Math.max(0, room.clocks[room.position.turn] - (now - room.since));
          if (action === 'resign') room.position.result = { winner: opposite(color), reason: 'resign' };
          else {
            if (room.position.turn !== color || room.position.ply !== input.ply) fail(409, 'Le tour a changé.');
            const next = play(room.position, input);
            if (!next) fail(422, 'Ce coup est interdit.');
            room.history.push(recordMove(room.position, input, next));
            room.position = next;
          }
          room.since = room.position.result ? null : now;
          if (room.position.result) room.finished_at = now;
        }
        return { color };
      });
    },
    createEvent(input) {
      const eventId = id();
      const secret = token();
      const config = eventConfig(input);
      const first = tournamentConfig(input.session ?? {});
      transaction(() => {
        run('INSERT INTO events VALUES (?, ?, ?, ?)', eventId, hash(secret), Date.now(), JSON.stringify(config));
        run('INSERT INTO sessions VALUES (?, ?, ?)', id(), eventId, JSON.stringify(first));
      });
      return { id: eventId, secret };
    },
    readEvent,
    admin(eventId, action, input, secret) {
      const event = getEvent(eventId, secret, true);
      if (action === 'read') return {
        ...readEvent(eventId), participants: all('SELECT id, name, removed FROM participants WHERE event_id = ?', eventId),
        results: all('SELECT code, session_id, finished_at, payload FROM rooms WHERE event_id = ? AND finished_at IS NOT NULL ORDER BY finished_at DESC', eventId).map(row => {
          const match = parse(row.payload);
          return { code: row.code, session: row.session_id, white: match.seats.w.name, black: match.seats.b.name, winner: match.position.result.winner, reason: match.position.result.reason, plies: match.position.ply, finishedAt: new Date(row.finished_at).toISOString() };
        })
      };
      transaction(() => {
        if (action === 'event') {
          const config = eventConfig(input, event);
          run('UPDATE events SET config = ? WHERE id = ?', JSON.stringify(config), eventId);
          if (config.closed) run('DELETE FROM queue WHERE session_id IN (SELECT id FROM sessions WHERE event_id = ?)', eventId);
        }
        if (action === 'session') {
          if (input.id) {
            const session = getSession(eventId, input.id);
            const config = tournamentConfig(input, session);
            run('UPDATE sessions SET config = ? WHERE id = ?', JSON.stringify(config), session.id);
            if (config.closed) run('DELETE FROM queue WHERE session_id = ?', session.id);
          } else run('INSERT INTO sessions VALUES (?, ?, ?)', id(), eventId, JSON.stringify(tournamentConfig(input)));
        }
        if (action === 'remove') {
          if (activeRoom(input.id)) fail(409, 'Ce participant est en cours de partie.');
          run('UPDATE participants SET removed = 1 WHERE id = ? AND event_id = ?', input.id, eventId);
          run('DELETE FROM queue WHERE participant_id = ? AND participant_id IN (SELECT id FROM participants WHERE event_id = ?)', input.id, eventId);
        }
      });
      notify(null, eventId);
      return { ok: true };
    },
    register(eventId, input, credential) {
      const existing = participant(eventId, credential);
      if (existing) return { name: existing.name };
      const name = text(input.name, 24, 'Le pseudonyme').normalize('NFC');
      const secret = token();
      transaction(() => {
        const event = getEvent(eventId);
        if (!eventOpen(event)) fail(409, 'Les inscriptions sont fermées.');
        if (event.limit && get('SELECT COUNT(*) AS total FROM participants WHERE event_id = ? AND removed = 0', eventId).total >= event.limit) fail(409, 'L’événement est complet.');
        if (get('SELECT 1 FROM participants WHERE event_id = ? AND name = ?', eventId, name)) fail(409, 'Ce pseudonyme est déjà utilisé.');
        run('INSERT INTO participants VALUES (?, ?, ?, ?, ?, 0)', id(), eventId, name, hash(secret), Date.now());
      });
      notify(null, eventId);
      return { name, secret };
    },
    queue(eventId, input, secret) {
      const event = getEvent(eventId);
      const current = participant(eventId, secret);
      if (!current) fail(403, 'Inscrivez-vous d’abord à cet événement.');
      const roomCode = transaction(() => {
        if (input.leave) {
          run('DELETE FROM queue WHERE participant_id = ?', current.id);
          return null;
        }
        const existing = activeRoom(current.id);
        if (existing) return existing;
        if (!eventOpen(event)) fail(409, 'Cet événement ne lance plus de parties.');
        const session = getSession(eventId, input.sessionId);
        if (session.closed) fail(409, 'Cette session est terminée.');
        const now = Date.now();
        run('UPDATE participants SET last_seen = ? WHERE id = ?', now, current.id);
        const waiting = all(`SELECT p.* FROM queue q JOIN participants p ON p.id = q.participant_id
          WHERE q.session_id = ? AND p.id <> ? AND p.removed = 0 AND p.last_seen > ? ORDER BY q.joined_at`, session.id, current.id, now - minute);
        const rival = waiting.find(player => !activeRoom(player.id));
        if (!rival) {
          run(`INSERT INTO queue VALUES (?, ?, ?) ON CONFLICT(participant_id) DO UPDATE SET
            session_id=excluded.session_id, joined_at=CASE WHEN session_id=excluded.session_id THEN joined_at ELSE excluded.joined_at END`, current.id, session.id, now);
          return null;
        }
        const player = item => ({ id: item.id, name: item.name, hash: item.token_hash });
        const [white, black] = randomBytes(1)[0] % 2 ? [player(rival), player(current)] : [player(current), player(rival)];
        const match = newRoom({ white, black, eventId, sessionId: session.id, ...session });
        run('DELETE FROM queue WHERE participant_id IN (?, ?)', current.id, rival.id);
        return match.code;
      });
      notify(roomCode, eventId);
      return { room: roomCode };
    },
    tick() {
      const now = Date.now();
      for (const row of all('SELECT code FROM rooms WHERE deadline <= ?', now)) {
        const ended = transaction(() => {
          const room = getRoom(row.code);
          if (!settleClock(room, now)) return null;
          saveRoom(room);
          return room;
        });
        if (ended) notify(ended.code, ended.event_id);
      }
      run('DELETE FROM queue WHERE participant_id IN (SELECT id FROM participants WHERE last_seen <= ?)', now - minute);
      run(`DELETE FROM queue WHERE session_id IN (SELECT s.id FROM sessions s JOIN events e ON e.id = s.event_id
        WHERE e.created_at + json_extract(e.config, '$.duration') * 60000 <= ?)`, now);
    }
  };
}
