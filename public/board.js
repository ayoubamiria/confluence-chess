import { FILES, RELAYS, SIZE, WIDTH, inCheck, relayStatus, squareName } from './game/engine.js';
import { camp, icon, names, pieceIcon } from './ui.js';

export class BoardView {
  constructor(root, { select, move, canMove }) {
    this.root = root;
    this.onSelect = select;
    this.onMove = move;
    this.canMove = canMove;
    this.orientation = null;
    this.focusSquare = 12;
    root.addEventListener('click', event => {
      const button = event.target.closest('[data-square]');
      if (button) this.onSelect(Number(button.dataset.square));
    });
    root.addEventListener('dragstart', event => {
      const button = event.target.closest('[data-square]');
      if (!button || !this.canMove(Number(button.dataset.square))) return event.preventDefault();
      this.dragOrigin = Number(button.dataset.square);
      event.dataTransfer.setData('text/plain', String(this.dragOrigin));
      event.dataTransfer.effectAllowed = 'move';
      this.onSelect(this.dragOrigin, true);
    });
    root.addEventListener('dragover', event => {
      if (this.dragOrigin !== undefined && event.target.closest('[data-square]')) event.preventDefault();
    });
    root.addEventListener('drop', event => {
      const button = event.target.closest('[data-square]');
      if (!button || this.dragOrigin === undefined) return;
      event.preventDefault();
      this.onMove(this.dragOrigin, Number(button.dataset.square));
      this.dragOrigin = undefined;
    });
    root.addEventListener('dragend', () => { this.dragOrigin = undefined; });
    root.addEventListener('keydown', event => {
      const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -WIDTH, ArrowDown: WIDTH };
      if (!(event.key in offsets) || !event.target.matches('[data-square]')) return;
      const index = this.order.indexOf(Number(event.target.dataset.square));
      const next = index + offsets[event.key];
      if (next < 0 || next >= SIZE || (Math.abs(offsets[event.key]) === 1 && Math.floor(next / WIDTH) !== Math.floor(index / WIDTH))) return;
      event.preventDefault();
      this.buttons.get(this.order[next]).focus();
    });
    root.addEventListener('focusin', event => {
      if (!event.target.matches('[data-square]')) return;
      this.buttons.get(this.focusSquare)?.setAttribute('tabindex', '-1');
      this.focusSquare = Number(event.target.dataset.square);
      event.target.tabIndex = 0;
    });
  }

  layout(flipped) {
    this.orientation = flipped;
    const files = [...FILES];
    const ranks = [8, 7, 6, 5, 4, 3, 2, 1];
    if (flipped) { files.reverse(); ranks.reverse(); }
    this.order = ranks.flatMap(rank => files.map(file => FILES.indexOf(file) + (rank - 1) * WIDTH));
    this.root.innerHTML = `<div class="rank-labels" aria-hidden="true">${ranks.map(rank => `<span>${rank}</span>`).join('')}</div>
      <div class="board" role="group" aria-label="Échiquier 12 par 8. Utilisez les touches fléchées pour parcourir les cases.">
        ${this.order.map(index => `<button class="square" type="button" data-square="${index}" data-coordinate="${squareName(index)}" tabindex="${index === this.focusSquare ? 0 : -1}"></button>`).join('')}
      </div><div class="file-labels" aria-hidden="true">${files.map(file => `<span>${file}</span>`).join('')}</div>`;
    this.buttons = new Map([...this.root.querySelectorAll('[data-square]')].map(button => [Number(button.dataset.square), button]));
  }

  render(position, { flipped, selected, legal, last, capture }) {
    if (flipped !== this.orientation) this.layout(flipped);
    const checked = inCheck(position);
    const destinations = new Set(legal.filter(move => move.from === selected).map(move => move.to));
    const relays = new Map(relayStatus(position).map(relay => [relay.index, relay]));
    for (const [index, button] of this.buttons) {
      const piece = position.board[index];
      const light = (Math.floor(index / WIDTH) + index % WIDTH) % 2 === 1;
      const relay = relays.get(index);
      const destination = destinations.has(index);
      const check = checked && piece?.kind === 'k' && piece.color === position.turn;
      const classes = ['square', light ? 'light' : 'dark', relay ? 'relay-square' : '', relay?.defended ? `controlled-${relay.color}` : '',
        selected === index ? 'selected' : '', last && (last.from === index || last.to === index) ? 'last-move' : '',
        destination ? (piece ? 'legal capture-target' : 'legal') : '', check ? 'king-check' : ''];
      button.className = classes.join(' ');
      button.draggable = !!piece && this.canMove(index);
      button.setAttribute('aria-label', [squareName(index), piece ? `${names[piece.kind]} ${piece.color === 'w' ? 'blanc' : 'noir'}` : 'vide',
        RELAYS.includes(index) ? 'relais' : '', relay?.defended ? `défendu par les ${camp(relay.color)}` : '', destination ? 'coup légal' : '', check ? 'en échec' : ''].filter(Boolean).join(', '));
      button.setAttribute('aria-pressed', String(selected === index));
      const content = `${pieceIcon(piece)}${relay ? `<span class="relay-mark">${icon('relay', 20)}</span>` : ''}`;
      if (button.dataset.content !== content) {
        button.innerHTML = content;
        button.dataset.content = content;
      }
      if (capture && index === last?.to && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        button.firstElementChild?.animate([{ transform: 'scale(.7)', opacity: '.5' }, { transform: 'scale(1)', opacity: '1' }], { duration: 260, easing: 'ease-out' });
      }
    }
  }
}
