/** @typedef {'w'|'b'} Color */
/** @typedef {'p'|'r'|'n'|'b'|'q'|'k'|'f'|'a'} Kind */
/** @typedef {{color: Color, kind: Kind}} Piece */
/** @typedef {{from: number, to: number}} Move */
/** @typedef {{winner: Color|null, reason: 'mate'|'relays'|'stalemate'|'limit'|'resign'|'timeout'}} Result */
/** @typedef {{board: (Piece|null)[], turn: Color, ply: number, relayWins: boolean, streak: Record<Color, number>, result: Result|null}} Position */

export const FILES = 'abcdefghijkl';
export const WIDTH = FILES.length;
export const SIZE = WIDTH * 8;
export const BACK_RANK = 'rnfbaqkabfnr';
export const RELAYS = [41, 54];
export const opposite = color => color === 'w' ? 'b' : 'w';
export const squareName = index => `${FILES[index % WIDTH]}${Math.floor(index / WIDTH) + 1}`;
export const square = name => typeof name === 'string' && /^[a-l][1-8]$/.test(name)
  ? FILES.indexOf(name[0]) + (Number(name[1]) - 1) * WIDTH : -1;

const diagonal = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const straight = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const allDirections = [...diagonal, ...straight];
const knight = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const hawk = [...diagonal, ...straight.map(([x, y]) => [2 * x, 2 * y])];
const pieces = Object.fromEntries(['w', 'b'].map(color => [color,
  Object.fromEntries('prnbqkfa'.split('').map(kind => [kind, Object.freeze({ color, kind })]))]));

function at(x, y) {
  return x >= 0 && x < WIDTH && y >= 0 && y < 8 ? y * WIDTH + x : -1;
}

const paths = Array.from({ length: SIZE }, (_, index) => {
  const x = index % WIDTH;
  const y = Math.floor(index / WIDTH);
  const offsets = vectors => vectors.map(([dx, dy]) => at(x + dx, y + dy)).filter(i => i >= 0);
  return {
    knight: offsets(knight), hawk: offsets(hawk), king: offsets(allDirections),
    pawn: { w: offsets([[-1, 1], [1, 1]]), b: offsets([[-1, -1], [1, -1]]) },
    rays: allDirections.map(([dx, dy]) => {
      const ray = [];
      for (let distance = 1; ; distance++) {
        const target = at(x + dx * distance, y + dy * distance);
        if (target < 0) return ray;
        ray.push(target);
      }
    })
  };
});

/** @returns {Position} */
export function initialPosition({ relayWins = true } = {}) {
  const board = Array(SIZE).fill(null);
  for (let file = 0; file < WIDTH; file++) {
    board[file] = pieces.w[BACK_RANK[file]];
    board[WIDTH + file] = pieces.w.p;
    board[SIZE - 2 * WIDTH + file] = pieces.b.p;
    board[SIZE - WIDTH + file] = pieces.b[BACK_RANK[file]];
  }
  return { board, turn: 'w', ply: 0, relayWins, streak: { w: 0, b: 0 }, result: null };
}

export function isAttacked(board, index, by) {
  const path = paths[index];
  const matches = (target, kind) => board[target]?.color === by && board[target].kind === kind;
  if (path.knight.some(target => matches(target, 'n')) || path.hawk.some(target => matches(target, 'f')) ||
      path.king.some(target => matches(target, 'k')) || path.pawn[opposite(by)].some(target => matches(target, 'p'))) return true;
  for (let direction = 0; direction < allDirections.length; direction++) {
    const ray = path.rays[direction];
    for (let distance = 0; distance < ray.length; distance++) {
      const piece = board[ray[distance]];
      if (!piece) continue;
      if (piece.color === by && (piece.kind === 'q' || (direction < 4
        ? piece.kind === 'b' || (piece.kind === 'a' && distance < 2)
        : piece.kind === 'r'))) return true;
      break;
    }
  }
  return false;
}

export function inCheck(position, color = position.turn) {
  const king = position.board.findIndex(piece => piece?.color === color && piece.kind === 'k');
  return king >= 0 && isAttacked(position.board, king, opposite(color));
}

function* destinations(board, from, piece) {
  const path = paths[from];
  const { color, kind } = piece;
  if (kind === 'p') {
    const step = color === 'w' ? WIDTH : -WIDTH;
    const next = from + step;
    if (next >= 0 && next < SIZE && !board[next]) {
      yield next;
      if (Math.floor(from / WIDTH) === (color === 'w' ? 1 : 6) && !board[next + step]) yield next + step;
    }
    for (const target of path.pawn[color]) {
      if (board[target]?.color === opposite(color)) yield target;
    }
    return;
  }
  if (kind === 'n' || kind === 'f' || kind === 'k') {
    yield* path[{ n: 'knight', f: 'hawk', k: 'king' }[kind]];
    return;
  }
  const firstRay = kind === 'r' ? 4 : 0;
  const lastRay = kind === 'q' || kind === 'r' ? 8 : 4;
  for (let direction = firstRay; direction < lastRay; direction++) {
    const ray = path.rays[direction];
    const length = kind === 'a' ? Math.min(2, ray.length) : ray.length;
    for (let distance = 0; distance < length; distance++) {
      const target = ray[distance];
      yield target;
      if (board[target]) break;
    }
  }
}

const moveCache = new WeakMap();

/** @param {Position} position @returns {Move[]} */
export function legalMoves(position) {
  if (position.result) return [];
  const cached = moveCache.get(position);
  if (cached) return cached;
  const moves = [];
  const { turn } = position;
  const board = position.board.slice();
  const king = board.findIndex(piece => piece?.color === turn && piece.kind === 'k');
  for (let from = 0; from < SIZE; from++) {
    const piece = board[from];
    if (piece?.color !== turn) continue;
    for (const to of destinations(board, from, piece)) {
      const target = board[to];
      if (target?.color === turn || target?.kind === 'k') continue;
      board[to] = piece;
      board[from] = null;
      const attacked = isAttacked(board, piece.kind === 'k' ? to : king, opposite(turn));
      board[from] = piece;
      board[to] = target;
      if (!attacked) moves.push({ from, to });
    }
  }
  moveCache.set(position, moves);
  return moves;
}

export function relayStatus(position) {
  return RELAYS.map(index => {
    const piece = position.board[index];
    const color = piece?.color ?? null;
    const defended = !!piece && piece.kind !== 'k' && isAttacked(position.board, index, color);
    return { index, color, defended, king: piece?.kind === 'k' };
  });
}

/** Advance a move returned by legalMoves. */
export function advance(position, { from, to }) {
  const board = position.board.slice();
  const piece = board[from];
  const promoted = piece.kind === 'p' && (piece.color === 'w' ? to >= SIZE - WIDTH : to < WIDTH);
  board[to] = promoted ? pieces[piece.color].q : piece;
  board[from] = null;
  const current = position.turn;
  const next = { ...position, board, turn: opposite(current), ply: position.ply + 1, streak: { w: 0, b: 0 } };
  if (next.relayWins) {
    const status = relayStatus(next);
    if (status.every(relay => relay.defended) && status[0].color === status[1].color) {
      const color = status[0].color;
      next.streak[color] = position.streak[color] + Number(color === current);
    }
  }
  const stuck = legalMoves(next).length === 0;
  if (stuck && inCheck(next)) next.result = { winner: current, reason: 'mate' };
  else if (next.streak[current] >= 2) next.result = { winner: current, reason: 'relays' };
  else if (stuck) next.result = { winner: null, reason: 'stalemate' };
  else if (next.ply >= 160) next.result = { winner: null, reason: 'limit' };
  return next;
}

export function play(position, move) {
  const legal = legalMoves(position).find(item => item.from === move?.from && item.to === move?.to);
  return legal ? advance(position, legal) : null;
}

export function recordMove(position, { from, to }, next) {
  const piece = position.board[from];
  const captured = position.board[to];
  const promoted = piece.kind !== next.board[to].kind;
  const check = next.result?.reason === 'mate' ? '#' : inCheck(next) ? '+' : '';
  return { from, to, piece, captured, notation: `${squareName(from)}${captured ? '×' : '–'}${squareName(to)}${promoted ? '=D' : ''}${check}` };
}
