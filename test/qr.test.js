import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { encodeQr } from '../public/qr.js';

test('QR matrices match independent ReportLab matrices for versions 4, 5 and 6', () => {
  const origin = 'https://chess.example/';
  for (const [value, expected] of [
    [`${origin}partie/ABC234`, '73da057051ff7b4d0beabef061c7f4bc73b728482441e24a89520d482ce18870'],
    [origin + 'a'.repeat(60), '1580231029ab1cf4397015eaf2ee246c1834edb9e8cea5ee2db825545e3064ac'],
    [origin + 'a'.repeat(95), 'c2f4256a9c5dec8673708ae96d82450c65589c2940ee378c2b9db6aa8e891bd6']
  ]) {
    const matrix = encodeQr(value).flat().join('');
    assert.equal(createHash('sha256').update(matrix).digest('hex'), expected);
  }
  assert.throws(() => encodeQr(origin + 'a'.repeat(120)), RangeError);
});
