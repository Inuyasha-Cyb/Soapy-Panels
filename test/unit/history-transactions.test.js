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

test('style-only transitions retain metadata through undo, redo and branching', () => {
  const h = createHistoryStack();
  const change = { id: 'style', before: null, after: { id: 'style', name: 'Original' }, beforeIndex: null, afterIndex: 0 };
  h.reset('same artwork');
  assert.equal(h.commit('same artwork', { styleChange: change }), true);
  change.after.name = 'caller mutation';
  const undo = h.prepare('undo');
  assert.equal(undo.command, 'undo');
  assert.equal(undo.styleChange.after.name, 'Original');
  undo.styleChange.after.name = 'transaction mutation';
  undo.cancel();
  assert.equal(h.prepare('undo').styleChange.after.name, 'Original');
  assert.equal(h.prepare('undo').commit(), true);
  const redo = h.prepare('redo');
  assert.equal(redo.command, 'redo');
  assert.equal(redo.styleChange.after.name, 'Original');
  assert.equal(redo.commit(), true);
  assert.equal(h.canUndo(), true);
  assert.equal(h.prepare('undo').commit(), true);
  h.commit('new artwork');
  assert.equal(h.canRedo(), false);
  assert.equal(h.prepare('undo').styleChange, null);
  h.reset('replacement project');
  assert.equal(h.canUndo(), false);
  assert.equal(h.canRedo(), false);
});

test('pending artwork remains a separate transition before a saved-style action', () => {
  const h = createHistoryStack();
  h.reset('before typing');
  h.schedule(() => 'after typing', 10000);
  h.flushPending();
  h.commit('after typing', { styleChange: { id: 'a', before: null, after: { id: 'a' }, afterIndex: 0 } });
  const style = h.prepare('undo');
  assert.equal(style.snapshot, 'after typing');
  assert.equal(style.styleChange.id, 'a');
  assert.equal(style.commit(), true);
  const artwork = h.prepare('undo');
  assert.equal(artwork.snapshot, 'before typing');
  assert.equal(artwork.styleChange, null);
  h.dispose();
});

test('history limits and shared-page eviction keep each retained style action attached', () => {
  const budget = { maxEntries: 3, sequence: 0, members: new Set() };
  const a = createHistoryStack({ budget, maxEntries: 3 });
  const b = createHistoryStack({ budget, maxEntries: 3 });
  a.reset('page a'); b.reset('page b');
  const add = id => ({ id, before: null, after: { id }, afterIndex: 0 });
  a.commit('page a', { styleChange: add('a1') });
  a.commit('page a', { styleChange: add('a2') });
  a.commit('page a', { styleChange: add('a3') });
  b.commit('page b', { styleChange: add('b1') });
  const expired = a.prepare('undo');
  b.commit('page b', { styleChange: add('b2') });
  b.commit('page b', { styleChange: add('b3') });
  assert.equal(expired.isCurrent(), false);
  assert.equal(expired.commit(), false);
  assert.equal(a.prepare('undo').styleChange.id, 'a3');
  a.prepare('undo').commit();
  assert.equal(a.canUndo(), false);
  assert.equal(a.prepare('redo').styleChange.id, 'a3');
  a.prepare('redo').commit();
  assert.equal(b.prepare('undo').styleChange.id, 'b3');
  a.dispose(); b.dispose();
});
