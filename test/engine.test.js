import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BACK_RANK, RELAYS, inCheck, initialPosition, legalMoves, play, relayStatus, square, squareName } from '../public/game/engine.js';
import { chooseMove, experiment, search } from '../public/game/ai.js';

const move = (from, to) => ({ from: square(from), to: square(to) });
const execute = (position, from, to) => {
  const next = play(position, move(from, to));
  assert.ok(next, `Expected legal move ${from}–${to}`);
  return next;
};

function position(pieces = {}, options = {}) {
  const state = initialPosition();
  state.board.fill(null);
  for (const [name, piece] of Object.entries({ a1: 'wk', l8: 'bk', ...pieces })) {
    if (piece) state.board[square(name)] = { color: piece[0], kind: piece[1] };
  }
  return { ...state, ...options };
}

const movesFrom = (state, from) => legalMoves(state).filter(item => item.from === square(from)).map(item => squareName(item.to)).sort();

test('reproduces the official diagram and symmetric ranks', () => {
  const start = initialPosition();
  assert.equal(BACK_RANK, 'rnfbaqkabfnr');
  assert.equal(start.board.length, 96);
  assert.equal(start.board.filter(Boolean).length, 48);
  assert.deepEqual(start.board.slice(0, 12).map(piece => piece.kind), start.board.slice(-12).map(piece => piece.kind));
  assert.deepEqual(RELAYS.map(squareName), ['f4', 'g5']);
  assert.equal(legalMoves(start).length, 30);
});

test('rook, bishop, queen and knight moves respect captures and blockers', () => {
  for (const [kind, legal, illegal] of [
    ['r', ['e4', 'f2', 'h4'], ['d2', 'f1', 'i4']],
    ['b', ['e3', 'g5', 'h6'], ['f5', 'i7', 'd2']],
    ['q', ['e4', 'f2', 'h4', 'e3', 'g5', 'h6'], ['f1', 'i4', 'i7', 'd2']],
    ['n', ['d3', 'd5', 'g2', 'h5'], ['f3', 'f6', 'h4']]
  ]) {
    const state = position({ f4: `w${kind}`, f2: 'bp', h4: 'bp', h6: 'bp', d2: 'wp' });
    const destinations = movesFrom(state, 'f4');
    for (const target of legal) assert.ok(destinations.includes(target), `${kind} should reach ${target}`);
    for (const target of illegal) assert.ok(!destinations.includes(target), `${kind} should not reach ${target}`);
  }
});

test('falcon jumps orthogonally, takes diagonally and cannot land on allies', () => {
  const state = position({ e4: 'wf', e5: 'wp', d5: 'bp', e6: 'bp', c4: 'wp' });
  assert.deepEqual(movesFrom(state, 'e4'), ['d3', 'd5', 'e2', 'e6', 'f3', 'f5', 'g4']);
  const next = execute(state, 'e4', 'e6');
  assert.deepEqual(next.board[square('e6')], { color: 'w', kind: 'f' });
  assert.equal(next.board[square('e5')].kind, 'p');
});

test('archer moves one or two diagonal squares and cannot jump', () => {
  const state = position({ e4: 'wa', d5: 'wp', g6: 'bp', d3: 'bp' });
  assert.deepEqual(movesFrom(state, 'e4'), ['d3', 'f3', 'f5', 'g2', 'g6']);
});

test('pawns advance from their own ranks, capture diagonally and promote for both colors', () => {
  const state = position({ l8: null, l6: 'bk', d2: 'wp', c3: 'bp', f7: 'wp', g8: 'br', k2: 'bp' });
  assert.deepEqual(movesFrom(state, 'd2'), ['c3', 'd3', 'd4']);
  const queen = execute(state, 'f7', 'g8');
  assert.equal(queen.board[square('g8')].kind, 'q');
  const promoted = execute(queen, 'k2', 'k1');
  assert.equal(promoted.board[square('k1')].kind, 'q');
  assert.deepEqual(movesFrom(position({ d2: 'wp', d3: 'bp' }), 'd2'), []);
  assert.deepEqual(movesFrom(position({ d5: 'wp', e5: 'bp' }), 'd5'), ['d6']);
});

test('king cannot castle, move into check or remain in check; pinned moves are excluded', () => {
  let state = position({ a2: 'wr', a8: 'br' });
  assert.ok(!inCheck(state));
  assert.equal(play(state, move('a2', 'b2')), null);
  assert.ok(play(state, move('a2', 'a3')));
  state = position({ a8: 'br', l1: 'wr', c2: 'wf' });
  assert.ok(inCheck(state));
  assert.deepEqual(movesFrom(state, 'a1'), ['b1', 'b2']);
  assert.equal(play(state, move('a1', 'c1')), null);
  assert.ok(execute(state, 'c2', 'a2').board[square('a2')]);
  assert.ok(inCheck(position({ a3: 'bf' })));
  assert.ok(inCheck(position({ c3: 'ba' })));
  assert.ok(!inCheck(position({ c3: 'ba', b2: 'br' })));
});

test('mate, stalemate and move limit end the game with the documented priorities', () => {
  const mate = execute(position({ a1: null, j7: 'wk', k6: 'wq' }, { ply: 159 }), 'k6', 'k7');
  assert.deepEqual(mate.result, { winner: 'w', reason: 'mate' });
  assert.equal(legalMoves(mate).length, 0);
  assert.deepEqual(execute(position({ a1: null, j7: 'wk', j6: 'wq' }), 'j6', 'k6').result, { winner: null, reason: 'stalemate' });
  assert.deepEqual(execute(position({}, { ply: 159 }), 'a1', 'a2').result, { winner: null, reason: 'limit' });
});

test('two end-of-turn validations win, including when both occupants defend each other', () => {
  let state = position({ f4: 'wf', g5: 'wa' });
  assert.ok(relayStatus(state).every(relay => relay.defended));
  state = execute(state, 'a1', 'b1');
  assert.equal(state.streak.w, 1);
  assert.equal(state.result, null);
  state = execute(state, 'l8', 'l7');
  assert.equal(state.streak.w, 1);
  state = execute(state, 'b1', 'a1');
  assert.deepEqual(state.result, { winner: 'w', reason: 'relays' });
});

test('unsupported occupancy and a king on a relay cannot qualify', () => {
  const unsupported = position({ f4: 'wp', g5: 'wp' });
  assert.deepEqual(relayStatus(unsupported).map(relay => relay.defended), [false, true]);
  assert.equal(execute(unsupported, 'a1', 'b1').streak.w, 0);
  assert.equal(relayStatus(position({ a1: null, f4: 'wk', g5: 'wa' }))[0].defended, false);
});

test('a captured defender resets the streak before the next turn; no relay win when disabled', () => {
  let state = position({ f4: 'wp', g5: 'wp', h4: 'wr', i4: 'wr', h8: 'br' });
  state = execute(state, 'a1', 'b1');
  assert.equal(state.streak.w, 1);
  state = execute(state, 'h8', 'h4');
  assert.equal(state.streak.w, 0);
  state = execute(state, 'i4', 'h4');
  assert.equal(state.streak.w, 1);
  assert.equal(state.result, null);
  const disabled = execute(position({ f4: 'wf', g5: 'wa' }, { relayWins: false, streak: { w: 1, b: 0 } }), 'a1', 'b1');
  assert.equal(disabled.streak.w, 0);
  assert.equal(disabled.result, null);
});

test('relay occupancy cannot justify a move that leaves the king in check', () => {
  const state = position({ a8: 'br', f4: 'wf', h6: 'wa' });
  assert.ok(inCheck(state));
  assert.equal(play(state, move('h6', 'g5')), null);
});

test('Random and UCT return legal moves; UCT uses its iteration budget and sees a relay win', () => {
  const state = initialPosition();
  assert.ok(play(state, chooseMove(state, 'random', { rng: () => 0.5 }).move));
  const result = search(state, { simulations: 100, maxMs: Infinity, rng: () => 0.5 });
  assert.equal(result.simulations, 100);
  assert.ok(play(state, result.move));
  const winning = position({ f4: 'wf', g5: 'wa' }, { streak: { w: 1, b: 0 } });
  const chosen = search(winning, { simulations: 100, rng: () => 0.5 });
  assert.equal(play(winning, chosen.move).result?.reason, 'relays');
});

test('experiments compare relay configurations and export decision measurements', () => {
  const rows = experiment({ games: 1, white: 'random', black: 'random', flip: true, compareRelays: true });
  assert.deepEqual(rows.map(row => row.relayWins), [true, false]);
  assert.ok(rows.every(row => row.plies <= 160 && row.averageLegal > 0 && row.durationMs >= row.averageDecisionMs));
});
