const test = require('node:test');
const assert = require('node:assert/strict');
const { applyChange } = require('../../app/renderer/src/history/style-changes');
const { createHistoryStack } = require('../../app/renderer/src/history/stack');
const style = (id, color = '#123456') => ({ id, name: `Café ${id}`, bubble: { fill: color, tails: [{ curve: { points: [{ t: 0.4 }] } }] } });
const deletion = (entry, index) => ({ id: entry.id, before: entry, after: null, beforeIndex: index, afterIndex: null });

test('style deletion restores exact identity, nested appearance and ordering without mutation', () => {
  const original = [style('a'), style('b'), style('c')];
  const before = structuredClone(original), change = deletion(original[1], 1);
  const deleted = applyChange(original, change, 'redo');
  assert.deepEqual(deleted, [original[0], original[2]]);
  const restored = applyChange(deleted, change, 'undo');
  assert.deepEqual(restored, before);
  restored[1].bubble.fill = '#ffffff';
  assert.deepEqual(original, before);
  assert.equal(change.before.bubble.fill, '#123456');
  assert.deepEqual(applyChange([], deletion(original[0], 0), 'undo'), [original[0]]);
});

test('page-local style undo preserves other-page additions and conflicting newer entries', () => {
  const a = style('a'), b = style('b');
  const change = deletion(a, 0);
  assert.deepEqual(applyChange([b], change, 'undo'), [a, b]);
  assert.deepEqual(applyChange([a, b], change, 'undo'), [a, b]);
  const newer = style('a', '#ff0000');
  assert.deepEqual(applyChange([newer, b], change, 'redo'), [newer, b]);
  assert.deepEqual(applyChange([newer, b], change, 'undo'), [newer, b]);
  assert.deepEqual(applyChange([a, b], change, 'redo'), [b]);
});

test('style history compares values independently of object property order', () => {
  const original = style('a');
  const reordered = { bubble: structuredClone(original.bubble), name: original.name, id: original.id };
  assert.deepEqual(applyChange([reordered], deletion(original, 0), 'redo'), []);
});

test('two page histories apply only their own style actions through interleaved artwork', () => {
  const a = createHistoryStack(), b = createHistoryStack();
  a.reset('a0'); b.reset('b0');
  const first = style('first'), second = style('second');
  let library = [first];
  const remove = deletion(first, 0);
  a.commit('a0', { styleChange: remove }); library = applyChange(library, remove, 'redo');
  const add = { id: second.id, before: null, after: second, beforeIndex: null, afterIndex: 0 };
  b.commit('b0', { styleChange: add }); library = applyChange(library, add, 'redo');
  b.commit('b1');
  for (const [stack, command, expected] of [[a, 'undo', [first, second]], [b, 'undo', [first, second]],
    [a, 'redo', [second]], [b, 'undo', []], [a, 'undo', [first]]]) {
    const transaction = stack.prepare(command);
    if (transaction.styleChange) library = applyChange(library, transaction.styleChange, command);
    assert.equal(transaction.commit(), true);
    assert.deepEqual(library, expected);
  }
  a.dispose(); b.dispose();
});
