import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../server/index.js';
import { square } from '../public/game/engine.js';

async function app(t, database = ':memory:', organizerKey = 'test-organizer') {
  const server = createApp({ database, organizerKey });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  if (t) t.after(() => server.stop());
  const url = `http://127.0.0.1:${server.address().port}`;

  async function request(path, data, secret, expected = 200) {
    const response = await fetch(`${url}/api${path}`, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { ...(data === undefined ? {} : { 'Content-Type': 'application/json' }), ...(secret ? { Authorization: `Bearer ${secret}` } : {}) },
      body: data === undefined ? undefined : JSON.stringify(data)
    });
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    return result;
  }

  return { request, url, server };
}

test('validates moves on the server and broadcasts a room update to another client', async t => {
  const { request, url } = await app(t);
  const creator = await request('/rooms', { name: 'Ada', minutes: 5 }, null, 201);
  const path = `/rooms/${creator.code}`;
  assert.equal(creator.started, false);
  assert.equal((await request(path)).color, null);
  const controller = new AbortController();
  t.after(() => controller.abort());
  const feed = await fetch(`${url}/api${path}/watch`, { signal: controller.signal });
  const reader = feed.body.getReader();
  const receive = async () => assert.match(Buffer.from((await reader.read()).value).toString(), /event: update/);
  await receive();
  const rival = await request(`${path}/join`, { name: 'Grace' });
  await receive();
  assert.equal(rival.color, 'b');
  assert.equal(rival.started, true);
  assert.equal(rival.clocks.w, 300_000);
  await request(`${path}/join`, { name: 'Other' }, null, 409);
  const move = { from: square('f2'), to: square('f4'), ply: 0, result: { winner: 'b', reason: 'mate' } };
  await request(`${path}/move`, move, null, 403);
  await request(`${path}/move`, move, rival.secret, 409);
  await request(`${path}/move`, { ...move, to: square('f5') }, creator.secret, 422);
  const moved = await request(`${path}/move`, move, creator.secret);
  await receive();
  assert.equal(moved.position.result, null);
  const recovered = await request(path, undefined, rival.secret);
  assert.equal(recovered.color, 'b');
  assert.equal(recovered.position.ply, 1);
  assert.equal(recovered.history[0].notation, 'f2–f4');
  assert.ok(recovered.clocks.w < 300_000);
  await request(`${path}/move`, move, creator.secret, 409);
  const finished = await request(`${path}/resign`, {}, rival.secret);
  assert.deepEqual(finished.position.result, { winner: 'w', reason: 'resign' });
  assert.equal((await request(`${path}/rematch`, {}, creator.secret)).next, null);
  const rematch = await request(`${path}/rematch`, {}, rival.secret);
  assert.equal((await request(`/rooms/${rematch.next}`, undefined, creator.secret)).color, 'b');
  await reader.cancel();
});

test('restores seats, clocks and results from SQLite; offline time counts', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'confluence-test-'));
  const database = join(temp, 'test.sqlite');
  let server;
  const realNow = Date.now;
  try {
    const first = await app(null, database);
    server = first.server;
    const white = await first.request('/rooms', { minutes: 1 }, null, 201);
    const path = `/rooms/${white.code}`;
    const black = await first.request(`${path}/join`, {});
    await server.stop();
    server = null;
    Date.now = () => realNow() + 61_000;
    const second = await app(null, database);
    server = second.server;
    const result = await second.request(`${path}/move`, { from: square('a2'), to: square('a4'), ply: 0 }, white.secret);
    assert.deepEqual(result.position.result, { winner: 'b', reason: 'timeout' });
    const rejoined = await second.request(path, undefined, black.secret);
    assert.equal(rejoined.color, 'b');
    assert.equal(rejoined.clocks.w, 0);
  } finally {
    Date.now = realNow;
    await server?.stop();
    rmSync(temp, { recursive: true, force: true });
  }
});

test('organizer access, registration, matchmaking and leaderboard complete an event', async t => {
  const { request } = await app(t);
  await request('/events', { name: 'Open' }, undefined, 403);
  const created = await request('/events', { name: 'Open', key: 'test-organizer', limit: 2, session: { scoring: { win: 5 } } }, undefined, 201);
  const base = `/events/${created.id}`;
  const admin = `${base}/admin`;
  await request(admin, undefined, undefined, 403);
  const event = await request(base);
  const sessionId = event.sessions[0].id;
  const one = await request(`${base}/register`, { name: 'Alpha' }, undefined, 201);
  await request(`${base}/register`, { name: 'Alpha' }, undefined, 409);
  const two = await request(`${base}/register`, { name: 'Beta' }, undefined, 201);
  await request(`${base}/register`, { name: 'Gamma' }, undefined, 409);
  await request(`${admin}/event`, { closed: true }, one.secret, 403);
  assert.equal((await request(`${base}/queue`, { sessionId }, one.secret)).room, null);
  assert.equal((await request(base, undefined, one.secret)).me.queued, sessionId);
  const paired = await request(`${base}/queue`, { sessionId }, two.secret);
  assert.ok(paired.room);
  const pairedAgain = await request(`${base}/queue`, { sessionId }, one.secret);
  assert.equal(pairedAgain.room, paired.room);
  const roomPath = `/rooms/${paired.room}`;
  const seat = await request(roomPath, undefined, one.secret);
  assert.ok(seat.color);
  assert.equal((await request(base)).live.length, 1);
  await request(`${roomPath}/resign`, {}, one.secret);
  const scored = await request(base, undefined, two.secret);
  assert.equal(scored.live.length, 0);
  assert.equal(scored.recent.length, 1);
  assert.equal(scored.standings[0].name, 'Beta');
  assert.equal(scored.standings[0].points, 5);
  assert.equal(scored.sessionStandings[sessionId][0].name, 'Beta');
  assert.equal(scored.sessionStandings[sessionId][0].points, 5);
  assert.equal(scored.me.room, null);
  assert.equal(scored.me.lastRoom, paired.room);
  const organizer = await request(admin, undefined, created.secret);
  assert.equal(organizer.results[0].reason, 'resign');
  await request(`${admin}/session`, { name: 'Sans relais', relayWins: false }, created.secret);
  assert.equal((await request(base)).sessions.length, 2);
  await request(`${admin}/session`, { id: sessionId, closed: true }, created.secret);
  await request(`${base}/queue`, { sessionId }, one.secret, 409);
  await request(`${admin}/event`, { closed: true }, created.secret);
  assert.equal((await request(base)).open, false);
});

test('serves the actual application routes and JavaScript files', async t => {
  const { url } = await app(t);
  for (const path of ['/', '/regles', '/historique', '/laboratoire', '/evenements', '/partie/AAAAAA']) {
    const response = await fetch(`${url}${path}`);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /Confluence Chess/);
  }
  assert.match((await fetch(`${url}/app.js`)).headers.get('content-type'), /javascript/);
});

test('publishes the invitation origin and validates local and public clients when polling', async t => {
  const publicOrigin = 'https://play.example.test';
  const server = createApp({ database: ':memory:', publicOrigin, pollingOnly: true });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.stop());
  const local = `http://127.0.0.1:${server.address().port}`;
  assert.deepEqual(await (await fetch(`${local}/api/connection`)).json(), { shareOrigin: publicOrigin, sync: 'poll' });
  for (const [origin, expected] of [[local, 201], [publicOrigin, 201], ['https://other.example.test', 403]]) {
    const response = await fetch(`${local}/api/rooms`, { method: 'POST', body: '{}', headers: { Origin: origin, 'Content-Type': 'application/json' } });
    assert.equal(response.status, expected);
    await response.json();
  }
});
