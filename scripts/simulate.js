import { AGENTS, experiment } from '../public/game/ai.js';

const [white = 'random', black = 'mcts100', count = '2', ...flags] = process.argv.slice(2);
const games = Number(count);
if (!AGENTS[white] || !AGENTS[black] || !Number.isSafeInteger(games) || games < 1 || games > 100) {
  console.error('Usage: npm run simulate -- random mcts100 2 [--compare-relays] [--fixed-colors]');
  process.exit(1);
}
const rows = experiment({ white, black, games, flip: !flags.includes('--fixed-colors'), compareRelays: flags.includes('--compare-relays') });
console.log(JSON.stringify(rows, null, 2));
