import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { createApp } from '../server/index.js';

const candidates = process.platform === 'win32' ? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
] : ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];

async function until(check, description, timeout = 10_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const result = await check();
    if (result) return result;
    await delay(70);
  }
  throw new Error(`Délai dépassé : ${description}`);
}

async function browser(t) {
  const executable = process.env.CHROMIUM_PATH || candidates.find(existsSync);
  assert.ok(executable, 'Définissez CHROMIUM_PATH vers un navigateur Chromium.');
  const profile = mkdtempSync(join(tmpdir(), 'confluence-browser-'));
  const args = ['--headless', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--disable-background-networking', '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank'];
  const processHandle = spawn(executable, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let output = '';
  let launchError;
  processHandle.on('error', error => { launchError = error; });
  processHandle.stderr.setEncoding('utf8').on('data', chunk => { output = (output + chunk).slice(-3000); });
  let socket;
  t.after(async () => {
    socket?.close();
    if (processHandle.exitCode === null) {
      processHandle.kill();
      await Promise.race([once(processHandle, 'exit'), delay(1200)]);
    }
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Chrome may still be closing its temporary profile. */ }
  });
  const portFile = join(profile, 'DevToolsActivePort');
  const [port] = await until(() => {
    if (launchError) throw launchError;
    if (processHandle.exitCode !== null) throw new Error(`Chromium s’est arrêté (${processHandle.exitCode}) : ${output}`);
    return existsSync(portFile) && readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
  }, 'mise en route de Chromium');
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  socket = new WebSocket(version.webSocketDebuggerUrl);
  await once(socket, 'open');
  let id = 0;
  const requests = new Map();
  const errors = [];
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id && requests.has(message.id)) {
      const { resolve, reject } = requests.get(message.id);
      requests.delete(message.id);
      if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
  });
  function send(method, params = {}, sessionId) {
    const command = { method, params, id: ++id, sessionId };
    return new Promise((resolve, reject) => {
      requests.set(command.id, { resolve, reject });
      socket.send(JSON.stringify(command));
    });
  }

  async function page({ width = 1440, height = 940, mobile = false } = {}) {
    const { browserContextId } = await send('Target.createBrowserContext');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const command = (method, parameters) => send(method, parameters, sessionId);
    await command('Page.enable');
    await command('Runtime.enable');
    await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    if (mobile) await command('Emulation.setTouchEmulationEnabled', { enabled: true });

    async function evaluate(expression) {
      const value = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (value.exceptionDetails) throw new Error(value.exceptionDetails.exception?.description ?? value.exceptionDetails.text);
      return value.result.value;
    }

    const find = selector => `document.querySelector(${JSON.stringify(selector)})`;
    const wait = selector => until(() => evaluate(`Boolean(${find(selector)})`), selector);
    return {
      evaluate, wait,
      async navigate(url, selector) { await command('Page.navigate', { url }); await wait(selector); },
      async click(selector) { await wait(selector); await evaluate(`${find(selector)}.click()`); },
      async tap(selector) {
        await wait(selector);
        const { x, y } = await evaluate(`(() => { const el = ${find(selector)}; el.scrollIntoView({block:'center'}); const rect = el.getBoundingClientRect(); return {x:rect.x+rect.width/2,y:rect.y+rect.height/2}; })()`);
        await command('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await command('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      },
      text(selector) { return evaluate(`${find(selector)}?.textContent`); },
      input(selector, value) { return evaluate(`${find(selector)}.value = ${JSON.stringify(value)}`); },
      async screenshot(name) {
        if (!process.env.CONFLUENCE_SCREENSHOTS) return;
        const { data } = await command('Page.captureScreenshot', { format: 'png' });
        mkdirSync('test-results', { recursive: true });
        writeFileSync(`test-results/${name}.png`, Buffer.from(data, 'base64'));
      }
    };
  }
  return { page, errors };
}

test('desktop, mobile, AI, room invites, and the event flow work in Chromium', { timeout: 90_000 }, async t => {
  const server = createApp({ database: ':memory:' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.stop());
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = await browser(t);
  const desktop = await client.page();
  await desktop.navigate(base, '.square');
  assert.equal(await desktop.evaluate('document.querySelectorAll(".square").length'), 96);
  await desktop.screenshot('desktop');
  await desktop.click('[data-coordinate="f2"]');
  await desktop.wait('[data-coordinate="f4"].legal');
  await desktop.click('[data-coordinate="f4"]');
  assert.match(await desktop.text('#history'), /f2–f4/);
  await desktop.evaluate(`(() => {
    const data = new DataTransfer();
    document.querySelector('[data-coordinate="f7"]').dispatchEvent(new DragEvent('dragstart', {bubbles:true, dataTransfer:data}));
    document.querySelector('[data-coordinate="f5"]').dispatchEvent(new DragEvent('drop', {bubbles:true, dataTransfer:data}));
  })()`);
  assert.match(await desktop.text('#history'), /f7–f5/);
  await desktop.click('[data-action="tutorial"]');
  for (const [from, to] of [['f2', 'f4'], ['h6', 'g5'], ['a1', 'b1']]) {
    await desktop.click(`[data-coordinate="${from}"]`);
    await desktop.click(`[data-coordinate="${to}"]`);
  }
  assert.match(await desktop.text('#arena-status'), /Victoire des Blancs/);
  await desktop.click('.intro-actions [data-action="ai"]');
  await desktop.input('dialog [name="human"]', 'b');
  await desktop.click('dialog [type="submit"]');
  await until(async () => (await desktop.text('#history-count')) === '1 coup', 'premier coup du MCTS');
  await desktop.click('[data-action="bots"]');
  await desktop.input('dialog [name="black"]', 'random');
  await desktop.input('dialog [name="pace"]', '5000');
  await desktop.click('dialog [type="submit"]');
  await delay(1100);
  assert.equal(await desktop.text('#history-count'), '0 coup');
  await desktop.evaluate(`(() => {const speed = document.querySelector('[name="live-pace"]'); speed.value='750'; speed.dispatchEvent(new Event('change'));})()`);
  await until(async () => Number.parseInt(await desktop.text('#history-count'), 10) >= 2, 'deux coups des agents');
  await desktop.click('[data-action="pause"]');
  const pausedMoves = await desktop.text('#history-count');
  await delay(850);
  assert.equal(await desktop.text('#history-count'), pausedMoves);
  const phone = await client.page({ width: 390, height: 844, mobile: true });
  await phone.navigate(base, '.square');
  assert.ok(await phone.evaluate('document.documentElement.scrollWidth <= innerWidth'));
  await phone.screenshot('mobile');
  await phone.tap('[data-coordinate="e2"]');
  await phone.tap('[data-coordinate="e4"]');
  assert.match(await phone.text('#history'), /e2–e4/);

  await desktop.click('.mode-card[data-action="create"]');
  await desktop.input('dialog [name="name"]', 'Ada');
  await desktop.click('dialog [type="submit"]');
  await desktop.wait('[data-action="share"]');
  const roomUrl = await desktop.evaluate('location.href');
  await desktop.click('[data-action="share"]');
  assert.ok(await desktop.evaluate('document.querySelector("canvas").width > 200'));
  await desktop.click('dialog [aria-label="Fermer"]');
  await phone.click('.mode-card[data-action="join"]');
  await phone.input('dialog [name="code"]', roomUrl);
  await phone.input('dialog [name="name"]', 'Grace');
  await phone.click('dialog [type="submit"]');
  await desktop.wait('[data-clock="w"]');
  await desktop.click('[data-coordinate="g2"]');
  await desktop.click('[data-coordinate="g4"]');
  await until(async () => (await phone.text('#history-count')) === '1 coup', 'synchronisation du coup');
  await phone.navigate(roomUrl, '[data-clock="b"]');
  assert.match(await phone.text('#near-player'), /Grace.*Vous/s);

  await desktop.navigate(`${base}/evenements`, '#create-event');
  await desktop.click('#create-event');
  await desktop.input('dialog [name="name"]', 'Tournoi test');
  await desktop.click('dialog [type="submit"]');
  await desktop.wait('#admin-qr');
  const eventUrl = (await desktop.evaluate('location.href')).replace(/\/admin$/, '');
  const spare = await client.page();
  await Promise.all([phone.navigate(eventUrl, '#register-event'), spare.navigate(eventUrl, '#register-event')]);
  await phone.input('#register-event [name="name"]', 'Ari');
  await spare.input('#register-event [name="name"]', 'Sam');
  await phone.click('#register-event [type="submit"]');
  await spare.click('#register-event [type="submit"]');
  await phone.click('[data-event-action="queue"]');
  await phone.wait('.queue-note');
  await spare.click('[data-event-action="queue"]');
  await phone.wait('[data-clock]');
  await spare.wait('[data-clock]');
  assert.equal(await phone.evaluate('location.pathname'), await spare.evaluate('location.pathname'));
  await spare.click('[data-action="resign"]');
  await spare.click('dialog [data-confirm]');
  await phone.wait('#arena-status.result');
  await phone.wait('#board-outcome:not([hidden])');
  assert.match(await phone.text('#outcome-title'), /^Victoire/);
  await phone.click('[data-action="dismiss-result"]');
  await phone.wait('#board-outcome[hidden]');
  const publicScreen = await client.page();
  await publicScreen.navigate(`${eventUrl}/ecran`, '.spectator canvas');
  assert.match(await publicScreen.text('#event-live'), /Ari.*3/s);
  await publicScreen.screenshot('event');

  await phone.navigate(`${base}/historique`, '.game-archive tbody a');
  assert.match(await phone.text('.game-archive tbody'), /Ari.*Sam|Sam.*Ari/s);
  await phone.click('.game-archive tbody a');
  await phone.wait('#replay-board .square');
  assert.equal(await phone.text('#replay-position'), '0 / 0');

  await desktop.navigate(base, '.square');
  await desktop.evaluate(`(async () => {
    const key = 'confluence-local-v1'; const game = JSON.parse(sessionStorage.getItem(key));
    const {initialPosition} = await import('/game/engine.js');
    game.id = 'draw-check'; game.mode = 'local'; game.position = initialPosition(); game.position.ply = 159;
    game.history = []; sessionStorage.setItem(key, JSON.stringify(game));
  })()`);
  await desktop.navigate(`${base}/?test=draw`, '.square');
  await desktop.click('[data-coordinate="l2"]');
  await desktop.click('[data-coordinate="l3"]');
  await desktop.wait('#board-outcome:not([hidden])');
  assert.equal(await desktop.text('#outcome-title'), 'Partie nulle');
  await desktop.screenshot('draw');

  await desktop.navigate(`${base}/laboratoire`, '#experiment');
  await desktop.input('#experiment [name="black"]', 'random');
  await desktop.input('#experiment [name="games"]', '1');
  await desktop.click('#experiment [name="compareRelays"]');
  await desktop.click('#experiment [type="submit"]');
  await until(async () => (await desktop.text('#experiment-status')).includes('Expérience terminée'), 'résultats du laboratoire');
  assert.equal(await desktop.evaluate('document.querySelectorAll("#experiment-games tbody tr").length'), 2);
  assert.equal(await desktop.evaluate('document.querySelector("#export-csv").disabled'), false);
  assert.deepEqual(client.errors, []);
});
