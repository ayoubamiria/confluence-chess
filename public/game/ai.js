import { RELAYS, advance, initialPosition, legalMoves, relayStatus } from './engine.js';

export const AGENTS = Object.freeze({
  random: { label: 'Aléatoire', simulations: 0 },
  mcts100: { label: 'MCTS · 100', simulations: 100 },
  mcts500: { label: 'MCTS · 500', simulations: 500 },
  mcts2000: { label: 'MCTS · 2 000', simulations: 2000 }
});

const material = { p: 1, n: 3, b: 3.2, a: 2.7, f: 3.4, r: 5, q: 9, k: 0 };
const sample = (values, rng) => values[Math.floor(rng() * values.length)];

function evaluate(position, color) {
  if (position.result) {
    if (!position.result.winner) return 0.5;
    return position.result.winner === color ? 1 : 0;
  }
  let score = 0;
  for (const piece of position.board) {
    if (piece) score += material[piece.kind] * (piece.color === color ? 1 : -1);
  }
  if (position.relayWins) {
    for (const relay of relayStatus(position)) {
      if (relay.color && !relay.king) score += (relay.defended ? 1.4 : 0.45) * (relay.color === color ? 1 : -1);
    }
    score += 4 * (position.streak[color] - position.streak[color === 'w' ? 'b' : 'w']);
  }
  return 0.5 + 0.4 * Math.tanh(score / 13);
}

function rolloutMove(position, moves, rng) {
  if (rng() < 0.22) return sample(moves, rng);
  let chosen = moves[0];
  let best = -Infinity;
  for (const move of moves) {
    const target = position.board[move.to];
    const relayBonus = position.relayWins && RELAYS.includes(move.to) && position.board[move.from].kind !== 'k' ? 0.9 : 0;
    const value = rng() * 2 + (target ? material[target.kind] : 0) + relayBonus;
    if (value > best) {
      best = value;
      chosen = move;
    }
  }
  return chosen;
}

class Node {
  constructor(position, parent = null, move = null) {
    this.position = position;
    this.parent = parent;
    this.move = move;
    this.children = [];
    this.untried = legalMoves(position).slice();
    this.visits = 0;
    this.value = 0;
  }

  select(rootColor, exploration) {
    let best = null;
    let bestScore = -Infinity;
    for (const child of this.children) {
      const rate = child.value / child.visits;
      const exploitation = this.position.turn === rootColor ? rate : 1 - rate;
      const score = exploitation + exploration * Math.sqrt(Math.log(this.visits) / child.visits);
      if (score > bestScore) {
        bestScore = score;
        best = child;
      }
    }
    return best;
  }

  expand(rng) {
    const index = Math.floor(rng() * this.untried.length);
    const move = this.untried[index];
    this.untried[index] = this.untried.at(-1);
    this.untried.pop();
    const child = new Node(advance(this.position, move), this, move);
    this.children.push(child);
    return child;
  }
}

export function search(position, { simulations = 500, exploration = Math.SQRT2, rolloutDepth = 10, maxMs = 5000, rng = Math.random } = {}) {
  const root = new Node(position);
  if (!root.untried.length) return { move: null, simulations: 0 };
  const deadline = performance.now() + maxMs;
  const color = position.turn;
  for (let count = 0; count < simulations && (count === 0 || performance.now() < deadline); count++) {
    let node = root;
    while (!node.untried.length && node.children.length) node = node.select(color, exploration);
    if (node.untried.length) node = node.expand(rng);
    if (node.parent === root && node.position.result?.winner === color) {
      return { move: node.move, simulations: root.visits + 1 };
    }
    let rollout = node.position;
    for (let step = 0; step < rolloutDepth && !rollout.result && performance.now() < deadline; step++) {
      rollout = advance(rollout, rolloutMove(rollout, legalMoves(rollout), rng));
    }
    const reward = evaluate(rollout, color);
    for (let explored = node; explored; explored = explored.parent) {
      explored.visits++;
      explored.value += reward;
    }
  }
  const ranked = root.children.sort((a, b) => b.visits - a.visits || b.value / b.visits - a.value / a.visits);
  return { move: ranked[0]?.move ?? root.untried[0], simulations: root.visits };
}

export function chooseMove(position, name, options = {}) {
  const agent = AGENTS[name];
  if (!agent) throw new Error('Agent inconnu');
  if (agent.simulations) return search(position, { ...options, simulations: agent.simulations });
  return { move: sample(legalMoves(position), options.rng ?? Math.random) ?? null, simulations: 0 };
}

export function experiment({ games, white, black, flip, compareRelays }, onGame = () => {}) {
  const rows = [];
  for (const relayWins of compareRelays ? [true, false] : [true]) {
    for (let index = 0; index < games; index++) {
      const colorsSwapped = flip && index % 2 === 1;
      const agents = { w: colorsSwapped ? black : white, b: colorsSwapped ? white : black };
      let position = initialPosition({ relayWins });
      const start = performance.now();
      let totalLegal = 0;
      let decision = 0;
      let simulations = 0;
      while (!position.result) {
        totalLegal += legalMoves(position).length;
        const decisionStart = performance.now();
        const choice = chooseMove(position, agents[position.turn], { maxMs: 500 });
        decision += performance.now() - decisionStart;
        simulations += choice.simulations;
        position = advance(position, choice.move);
      }
      const row = {
        game: rows.length + 1, white: agents.w, black: agents.b, relayWins,
        winner: position.result.winner, winningAgent: agents[position.result.winner] ?? '',
        reason: position.result.reason, plies: position.ply, simulations,
        averageLegal: totalLegal / position.ply, averageDecisionMs: decision / position.ply,
        durationMs: performance.now() - start
      };
      rows.push(row);
      onGame(row);
    }
  }
  return rows;
}
