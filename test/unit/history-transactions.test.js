const test = require('node:test');
const assert = require('node:assert/strict');
const { createHistoryStack } = require('../../app/renderer/src/history/stack');

test('history moves only after a prepared restore commits', () => {
  const h = createHistoryStack();
  h.reset('a'); h.commit('b');
  const before = h.getState();
  const failed = h.prepare('undo');
  assert.equal(failed.snapshot, 'a');
  assert.deepEqual(h.getState(), before);
  failed.cancel();
  assert.equal(failed.commit(), false);
  assert.deepEqual(h.getState(), before);
  const success = h.prepare('undo');
  assert.equal(success.commit(), true);
  assert.equal(success.commit(), false);
  assert.equal(h.prepare('redo').commit(), true);
  assert.deepEqual(h.getState(), before);
});

test('pending edits are captured, and stale transactions cannot change history', () => {
  const h = createHistoryStack();
  h.reset('a');
  h.schedule(() => 'b', 10000);
  const restore = h.prepare('undo');
  assert.equal(restore.snapshot, 'a');
  assert.deepEqual(h.getState().past, ['a', 'b']);
  h.commit('c');
  assert.equal(restore.isCurrent(), false);
  assert.equal(restore.commit(), false);
  assert.deepEqual(h.getState().past, ['a', 'b', 'c']);
  h.dispose();
});

test('shared page eviction invalidates prepared transactions', () => {
  const budget = { maxEntries: 2, sequence: 0, members: new Set() };
  const a = createHistoryStack({ budget });
  const b = createHistoryStack({ budget });
  a.reset('a'); a.commit('b');
  const restore = a.prepare('undo');
  b.reset('x'); b.commit('y'); b.commit('z');
  assert.equal(restore.isCurrent(), false);
  assert.equal(restore.commit(), false);
  a.dispose(); b.dispose();
});
