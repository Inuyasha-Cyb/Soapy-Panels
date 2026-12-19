const test = require('node:test');
const assert = require('node:assert/strict');
const { pairwise, pairDimensions, pairs, extendedCases, rotations, appearances } = require('../support/shape-matrix');

test('extended matrix deterministically covers every dimension pair and every current connector angle-appearance combination', () => {
  const rows = pairwise(), keys = Object.keys(pairDimensions);
  assert.deepEqual(rows, pairwise());
  const covered = new Set(rows.flatMap(row => pairs(row, keys)));
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    for (const a of pairDimensions[keys[i]]) for (const b of pairDimensions[keys[j]]) {
      assert.ok(covered.has(JSON.stringify([keys[i], a, keys[j], b])), `missing ${keys[i]}=${a}, ${keys[j]}=${b}`);
    }
  }
  const all = extendedCases();
  assert.ok(all.every(row => row.variant === 'current'));
  for (const rotation of rotations) for (const appearance of appearances) {
    assert.ok(all.some(row => row.rotation === rotation && row.appearance === appearance));
  }
});
