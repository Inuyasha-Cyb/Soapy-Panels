const test = require('node:test');
const assert = require('node:assert/strict');
const { createCache, desiredScale } = require('../../app/renderer/src/images/sticker-preview');
function harness(budget) {
  const canvases = [];
  const cache = createCache({ budget, makeCanvas() {
    const canvas = { width: 0, height: 0, getContext() { return {
      drawImage(source) { assert.ok(source.width > 0, 'never read a disposed intermediate'); },
    }; } };
    canvases.push(canvas);
    return canvas;
  } });
  return { cache, canvases };
}
test('sticker scale follows the destination transform and rotation, not window DPR', () => {
  const source = { width: 1024, height: 512 };
  assert.equal(desiredScale(source, 32, 16, { a: 2, b: 0, c: 0, d: 2 }), 1 / 16);
  assert.equal(desiredScale(source, 32, 16, { a: 0.5, b: 0, c: 0, d: 0.5 }), 1 / 64);
  assert.equal(desiredScale(source, 32, 16, { a: 2, b: 0, c: 0, d: 1 }, 90), 1 / 16);
  assert.equal(desiredScale(source, 0, 0), 1);
});
test('tiny previews are reused; enlargement always recovers the original pixels', () => {
  const { cache } = harness();
  const source = { width: 1024, height: 512 };
  const small = cache.select('a', source, 'original', 1 / 128);
  assert.equal(small.width, 8); assert.equal(small.height, 4);
  assert.equal(cache.select('a', source, 'original', 1 / 128), small);
  assert.equal(cache.select('a', source, 'original', 1), source);
  assert.equal(cache.select('a', source, 'original', 4), source);
  const fractional = cache.select('a', source, 'original', 0.03);
  assert.ok(fractional.width >= 1024 * 0.03);
  assert.deepEqual(source, { width: 1024, height: 512 });
});
test('source identity, URL, dimensions and content revision invalidate cached pixels', () => {
  const { cache } = harness();
  const source = { width: 64, height: 64, src: 'first' };
  let small = cache.select('a', source, 1, 0.125);
  for (const change of [() => { source.src = 'second'; }, () => { source.width = 128; }]) {
    change(); const old = small; small = cache.select('a', source, 1, 0.125);
    assert.equal(old.width, 0); assert.ok(small.width > 0);
  }
  const revised = cache.select('a', source, 2, 0.125);
  assert.equal(small.width, 0);
  cache.select('a', { width: 64, height: 64 }, 2, 0.125);
  assert.equal(revised.width, 0);
});
test('LRU budget, deletion and project replacement dispose all retained pixel buffers', () => {
  const { cache, canvases } = harness(1024);
  const source = { width: 64, height: 64 };
  for (let i = 0; i < 50; i++) {
    cache.select(i, source, 1, 0.125);
    assert.ok(cache.inspect().bytes <= 1024);
  }
  cache.release(49);
  cache.clear();
  assert.deepEqual(cache.inspect(), { bytes: 0, budget: 1024, levels: 0, entries: 0 });
  assert.ok(canvases.every(canvas => canvas.width === 0 && canvas.height === 0));
});
test('generation failure releases partial work and falls back safely; a retry succeeds', () => {
  let fail = true;
  const cache = createCache({ makeCanvas: () => ({ width: 0, height: 0, getContext: () => fail ? null : { drawImage() {} } }) });
  const source = { width: 64, height: 64 };
  assert.equal(cache.select('a', source, 1, 0.125), source);
  assert.equal(cache.inspect().bytes, 0);
  fail = false;
  assert.equal(cache.select('a', source, 1, 0.125).width, 8);
  cache.clear();
});
