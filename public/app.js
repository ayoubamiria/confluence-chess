import { gamePage, showSetup } from './game-view.js';
import { eventsPage } from './events-view.js';
import { labPage } from './lab-view.js';
import { historyPage } from './history-view.js';
import { $, icon, pieceIcon } from './ui.js';

const root = $('#main');
const path = location.pathname.replace(/\/+$/, '') || '/';
const room = /^\/partie\/([2-9A-HJ-NP-Z]{6})$/.exec(path);
const event = /^\/evenements\/([a-f0-9]{16})(?:\/(ecran|admin))?$/.exec(path);

function nav(href, label, symbol, current) {
  return `<a href="${href}"${current ? ' aria-current="page"' : ''}>${icon(symbol, 16)}${label}</a>`;
}

$('#header').innerHTML = `<div class="wrap nav-shell"><a class="brand" href="/"><img src="/assets/mark.svg" alt="" width="37" height="37"><span>Confluence <span>Chess</span></span></a>
<nav class="nav-links" aria-label="Navigation principale">${nav('/', 'Jouer', 'play', path === '/' || !!room)}${nav('/historique', 'Historique', 'history', path === '/historique')}${nav('/regles', 'Règles', 'book', path === '/regles')}${nav('/evenements', 'Événements', 'trophy', path.startsWith('/evenements'))}</nav>
<div class="nav-new"><button id="new-game" class="button secondary">${icon('plus', 17)} Nouvelle partie</button></div></div>`;
$('#footer').innerHTML = `<div class="wrap footer-wrap"><span>Confluence Chess · Édition Hackathon</span><a href="/laboratoire">${icon('chart', 16)} Laboratoire IA</a></div>`;

function rules() {
  root.innerHTML = `<div class="wrap page-wrap"><div class="page-intro"><h1>Règles du <em>jeu</em></h1><p>Sur un échiquier de 12 × 8, vous pouvez gagner par échec et mat ou par le contrôle des deux relais.</p><div class="page-actions"><a class="button primary" href="/?tutoriel=1">${icon('play', 18)} Essayer le tutoriel</a><a class="button secondary" href="/">Revenir à l’échiquier</a></div></div>
  <div class="content-grid">
    <section class="panel copy-panel wide" id="relais"><h2>Gagner par les relais</h2><p>Placez une pièce autre que le Roi sur <strong>f4</strong> et une autre sur <strong>g5</strong>. Chacune doit être défendue par une pièce alliée. Les deux pièces peuvent se défendre mutuellement.</p><p>Conservez cette position jusqu’à la fin de deux de vos tours consécutifs. Votre adversaire peut casser la progression en capturant un occupant ou en supprimant sa défense.</p></section>
    <section class="panel copy-panel"><div class="rule-piece">${pieceIcon({ kind: 'f', color: 'w' })}</div><h2>Faucon</h2><p>Avance d’une case en diagonale ou saute exactement deux cases horizontalement ou verticalement. Le saut permet de passer par-dessus une pièce. Une capture se fait sur la case d’arrivée.</p></section>
    <section class="panel copy-panel"><div class="rule-piece">${pieceIcon({ kind: 'a', color: 'w' })}</div><h2>Archer</h2><p>Avance ou capture à une ou deux cases en diagonale. Pour parcourir deux cases, la première doit être libre.</p></section>
    <section class="panel copy-panel wide"><h2>Pièces classiques et fin de partie</h2><ul><li>Les Blancs jouent en premier. Les déplacements classiques s’appliquent et chaque coup doit protéger son Roi.</li><li>Les pions deviennent automatiquement des Dames sur la dernière rangée. Le roque et la prise en passant sont désactivés.</li><li>Le pat et la limite de 160 demi-coups donnent une partie nulle. Si le temps d’un camp est écoulé, l’autre camp gagne.</li><li>Le mat est prioritaire sur la victoire par relais. La victoire par relais précède le pat et la limite de coups.</li></ul></section>
  </div></div>`;
  if (location.hash === '#relais') $('#relais').scrollIntoView();
}

let setup = showSetup;
if (path === '/' || room) setup = gamePage(root, room?.[1]);
else if (path === '/regles') rules();
else if (path === '/evenements' || event) eventsPage(root, event?.[1], event?.[2]);
else if (path === '/laboratoire') labPage(root);
else if (path === '/historique') historyPage(root);
$('#new-game').onclick = () => setup('menu');
addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
