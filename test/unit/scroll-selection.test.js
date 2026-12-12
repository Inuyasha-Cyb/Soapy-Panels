const test = require('node:test');
const assert = require('node:assert/strict');
const {
  geometry,
  pageAtCenter,
  createScrollSelection,
} = require('../../app/renderer/src/project/continuous-pages');

for (const mode of ['continuous', 'horizontal']) {
  for (const direction of ['ltr', 'rtl']) {
    test(`center selection handles mixed sizes, boundaries and ends: ${mode} ${direction}`, () => {
      const model = geometry(
        [
          { id: 'a', w: 100, h: 200 },
          { id: 'b', w: 200, h: 300 },
          { id: 'c', w: 50, h: 100 },
        ],
        mode,
        direction,
      );
      const { index, axis, size } = model;
      for (const row of index)
        assert.equal(
          pageAtCenter(model, row[axis] + row[size] / 2, 'missing', 1),
          row.id,
        );
      const seam = index[1][axis];
      assert.equal(pageAtCenter(model, seam, index[0].id, 1), index[0].id);
      assert.equal(pageAtCenter(model, seam, index[1].id, -1), index[1].id);
      assert.equal(pageAtCenter(model, seam, 'missing', 1), index[1].id);
      assert.equal(pageAtCenter(model, seam, 'missing', -1), index[0].id);
      assert.equal(pageAtCenter(model, -100, 'missing', -1), index[0].id);
      assert.equal(pageAtCenter(model, 1e9, 'missing', 1), index.at(-1).id);
    });
  }
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
function harness(t) {
  let active = 'a',
    target = 'b',
    allowed = true,
    finish,
    wakeCount = 0;
  const calls = [];
  const selection = createScrollSelection({
    activeId: () => active,
    target: () => target,
    canSwitch: () => allowed,
    activate: (id) => {
      calls.push(id);
      return new Promise((resolve) => {
        finish = (result) => {
          if (result) active = id;
          resolve(result);
        };
      });
    },
    wake: () => {
      wakeCount++;
      void selection.flush();
    },
  });
  t.after(() => selection.cancel());
  return {
    selection,
    calls,
    target: (id) => {
      target = id;
      selection.request();
    },
    allow: (value) => {
      allowed = value;
    },
    finish: (result) => finish(result),
    active: () => active,
    wakes: () => wakeCount,
  };
}
test('rapid scrolling and reversal coalesce to the latest page with one load at a time', async (t) => {
  const h = harness(t);
  h.target('b');
  const first = h.selection.flush();
  h.target('c');
  h.target('d');
  await h.selection.flush();
  assert.deepEqual(h.calls, ['b']);
  h.finish(true);
  await first;
  await tick();
  assert.deepEqual(h.calls, ['b', 'd']);
  h.target('a');
  h.finish(true);
  await tick();
  assert.deepEqual(h.calls, ['b', 'd', 'a']);
  h.finish(true);
  await tick();
  assert.equal(h.active(), 'a');
  assert.equal(h.selection.pending(), false);
});
test('a blocked switch resumes without another wheel event', async (t) => {
  const h = harness(t);
  h.allow(false);
  h.target('b');
  await h.selection.flush();
  assert.deepEqual(h.calls, []);
  h.allow(true);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.deepEqual(h.calls, ['b']);
  h.finish(true);
  await tick();
  assert.equal(h.selection.pending(), false);
});
test('cancellation drops queued navigation and delayed callbacks', async (t) => {
  const h = harness(t);
  h.target('b');
  const first = h.selection.flush();
  h.target('c');
  h.selection.cancel();
  h.finish(true);
  await first;
  await tick();
  assert.deepEqual(h.calls, ['b']);
  assert.equal(h.wakes(), 0);
  h.allow(false);
  h.target('d');
  await h.selection.flush();
  h.selection.cancel();
  h.allow(true);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.deepEqual(h.calls, ['b']);
});
test('a failed restore is not retried until new navigation, and later input survives cancellation', async (t) => {
  const h = harness(t);
  h.target('b');
  const first = h.selection.flush();
  h.target('b');
  h.finish(false);
  await first;
  await tick();
  assert.equal(h.selection.pending(), false);
  assert.equal(h.active(), 'a');
  assert.deepEqual(h.calls, ['b']);
  h.target('b');
  const retry = h.selection.flush();
  h.selection.cancel();
  h.target('c');
  h.finish(true);
  await retry;
  await tick();
  assert.deepEqual(h.calls, ['b', 'b', 'c']);
  h.finish(true);
  await tick();
  assert.equal(h.active(), 'c');
});
