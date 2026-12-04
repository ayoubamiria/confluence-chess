// QR Code Model 2, byte mode, versions 4–6, error correction level L.
// Format placement and Reed–Solomon parameters follow Project Nayuki's reference.
// https://www.nayuki.io/page/qr-code-generator-library
const versions = [
  { size: 33, capacity: 80, blocks: 1, ecc: 20 },
  { size: 37, capacity: 108, blocks: 1, ecc: 26 },
  { size: 41, capacity: 136, blocks: 2, ecc: 18 }
];

function multiply(x, y) {
  let product = 0;
  for (let bit = 7; bit >= 0; bit--) {
    product = (product << 1) ^ ((product >>> 7) * 0x11d);
    if ((y >>> bit) & 1) product ^= x;
  }
  return product;
}

function correction(data, count) {
  const polynomial = new Uint8Array(count);
  polynomial[count - 1] = 1;
  let root = 1;
  for (let degree = 0; degree < count; degree++) {
    for (let i = 0; i < count; i++) polynomial[i] = multiply(polynomial[i], root) ^ (polynomial[i + 1] ?? 0);
    root = multiply(root, 2);
  }
  const remainder = new Uint8Array(count);
  for (const value of data) {
    const factor = remainder[0] ^ value;
    remainder.copyWithin(0, 1);
    remainder[count - 1] = 0;
    for (let i = 0; i < count; i++) remainder[i] ^= multiply(polynomial[i], factor);
  }
  return remainder;
}

export function encodeQr(text) {
  const bytes = new TextEncoder().encode(text);
  const version = versions.find(item => bytes.length + 2 <= item.capacity);
  if (!version) throw new RangeError('Ce lien est trop long pour le QR code.');
  const { size, capacity, blocks, ecc } = version;
  const bits = [];
  const append = (value, width) => {
    for (let i = width - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  append(4, 4);
  append(bytes.length, 8);
  for (const byte of bytes) append(byte, 8);
  append(0, 4);
  for (let pad = 0; bits.length < capacity * 8; pad++) append(pad % 2 ? 17 : 236, 8);
  const data = Array.from({ length: capacity }, (_, index) => bits.slice(index * 8, index * 8 + 8).reduce((value, bit) => value * 2 + bit, 0));
  const blockSize = capacity / blocks;
  const grouped = Array.from({ length: blocks }, (_, block) => data.slice(block * blockSize, (block + 1) * blockSize));
  const error = grouped.map(group => correction(group, ecc));
  bits.length = 0;
  for (const groups of [grouped, error]) {
    for (let i = 0; i < groups[0].length; i++) for (const group of groups) append(group[i], 8);
  }

  const matrix = Array.from({ length: size }, () => Array(size).fill(null));
  const set = (x, y, value) => { if (matrix[y] && x >= 0 && x < size) matrix[y][x] = Number(value); };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const ring = Math.max(Math.abs(dx), Math.abs(dy));
      set(cx + dx, cy + dy, ring !== 2 && ring !== 4);
    }
  }
  for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
    set(size - 7 + x, size - 7 + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  }
  const format = 0x77c4; // Low error correction and mask pattern 0.
  const bit = i => (format >>> i) & 1;
  for (let i = 0; i < 6; i++) set(8, i, bit(i));
  set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
  set(8, size - 8, 1);
  let index = 0;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let i = 0; i < size; i++) {
      const y = ((right + 1) & 2) === 0 ? size - 1 - i : i;
      for (const x of [right, right - 1]) {
        if (matrix[y][x] === null) set(x, y, (bits[index++] ?? 0) ^ Number((x + y) % 2 === 0));
      }
    }
  }
  return matrix;
}

export function drawQr(canvas, url) {
  try {
    const matrix = encodeQr(url);
    const cell = 6;
    canvas.width = canvas.height = (matrix.length + 8) * cell;
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#171e17';
    matrix.forEach((row, y) => row.forEach((dark, x) => {
      if (dark) context.fillRect((x + 4) * cell, (y + 4) * cell, cell, cell);
    }));
  } catch (error) {
    const fallback = document.createElement('p');
    fallback.textContent = error.message;
    canvas.replaceWith(fallback);
  }
}
