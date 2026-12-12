const test = require('node:test');
const assert = require('node:assert/strict');
const {
  geometry,
  visibleRows,
} = require('../../app/renderer/src/project/continuous-pages');
const {
  resolution,
  MAX_PIXELS,
} = require('../../app/renderer/src/project/page-previews');

test('continuous layout centers mixed widths and keeps seams exact', () => {
  const layout = geometry([
    { id: 'a', w: 100, h: 200 },
    { id: 'b', w: 200, h: 300 },
    { id: 'c', w: 50, h: 100 },
  ]);
  assert.equal(layout.height, 600);
  assert.deepEqual(
    layout.rows.map((p) => [p.x, p.y]),
    [
      [50, 0],
      [0, 200],
      [75, 500],
    ],
  );
  assert.deepEqual(
    visibleRows(layout.rows, 200, 500).map((p) => p.id),
    ['b'],
  );
  assert.deepEqual(
    visibleRows(layout.rows, -100, 1).map((p) => p.id),
    ['a'],
  );
  assert.deepEqual(visibleRows(layout.rows, 600, 700), []);
});
test('1000 maximum-size pages retain logical bounds beyond browser layout limits', () => {
  const layout = geometry(
    Array.from({ length: 1000 }, (_, i) => ({
      id: String(i),
      w: 16384,
      h: 16384,
    })),
  );
  assert.equal(layout.height, 16384000);
  assert.deepEqual(
    visibleRows(layout.rows, 16384000 - 100, 16384000).map((p) => p.id),
    ['999'],
  );
});
test('preview resolution is bucketed and bounded for large pages and high DPI', () => {
  for (const [w, h] of [
    [16384, 16384],
    [1, 16384],
    [16384, 1],
    [1920, 1080],
  ]) {
    for (const zoom of [0.1, 0.5, 1, 3]) {
      const r = resolution(w, h, zoom, 3);
      assert.ok(r.width * r.height <= MAX_PIXELS);
      assert.ok(Math.max(r.width, r.height) <= 4096);
    }
  }
  assert.deepEqual(resolution(1000, 1000, 0.51), resolution(1000, 1000, 0.9));
});

test('preview cache stays within its byte budget, closes evictions and clears on exit', () => {
  const {
    create,
    MAX_BYTES,
  } = require('../../app/renderer/src/project/page-previews');
  const canvases = [];
  const cache = create({
    dpr: () => 1,
    repaint() {},
    dispose() {},
    idle: () => false,
  });
  cache.enable();
  for (let i = 0; i < 40; i++) {
    const canvas = {
      width: 1024,
      height: 1024,
      remove() {},
      setAttribute() {},
    };
    canvases.push(canvas);
    cache.capture({ id: String(i), revision: 0, w: 1024, h: 1024 }, 1, canvas);
    assert.ok(cache.inspect().previewBytes <= MAX_BYTES);
  }
  assert.equal(cache.inspect().previewCount, 16);
  assert.ok(
    canvases.slice(0, 24).every((c) => c.width === 0 && c.height === 0),
  );
  cache.disable();
  assert.equal(cache.inspect().previewBytes, 0);
  assert.ok(canvases.every((c) => c.width === 0 && c.height === 0));
});

test('canceled cold jobs cannot repopulate a disabled preview cache', async () => {
  const { create } = require('../../app/renderer/src/project/page-previews');
  let finish, started;
  const running = new Promise((resolve) => {
    started = resolve;
  });
  const canvas = { width: 64, height: 64, remove() {}, setAttribute() {} };
  const cache = create({
    dpr: () => 1,
    repaint() {},
    dispose() {},
    idle: () => true,
    data: () => ({}),
    render: () => {
      started();
      return new Promise((resolve) => {
        finish = () => resolve(canvas);
      });
    },
  });
  cache.enable();
  cache.request([{ id: 'a', revision: 0, w: 64, h: 64 }], 1);
  await running;
  cache.disable();
  finish();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(cache.inspect().previewBytes, 0);
  assert.equal(canvas.width, 0);
  assert.equal(cache.inspect().previewJobs, 0);
});

for (const direction of ['ltr', 'rtl']) {
  test(`horizontal ${direction} geometry keeps document order and indexes physical seams`, () => {
    const layout = geometry(
      [
        { id: 'a', w: 100, h: 200 },
        { id: 'b', w: 200, h: 100 },
        { id: 'c', w: 50, h: 300 },
      ],
      'horizontal',
      direction,
    );
    assert.equal(layout.width, 350);
    assert.equal(layout.height, 300);
    assert.deepEqual(
      layout.rows.map((r) => r.id),
      ['a', 'b', 'c'],
    );
    assert.deepEqual(
      layout.rows.map((r) => r.y),
      [50, 100, 0],
    );
    assert.deepEqual(
      layout.rows.map((r) => r.x),
      direction === 'rtl' ? [250, 50, 0] : [0, 100, 300],
    );
    const index = layout.index;
    for (let i = 1; i < index.length; i++)
      assert.equal(index[i - 1].x + index[i - 1].w, index[i].x);
    for (const row of index)
      assert.deepEqual(
        visibleRows(index, row.x, row.x + row.w, 'x').map((r) => r.id),
        [row.id],
      );
    assert.deepEqual(visibleRows(index, 350, 400, 'x'), []);
    const large = geometry(
      Array.from({ length: 1000 }, (_, i) => ({
        id: String(i),
        w: 16384,
        h: 16384,
      })),
      'horizontal',
      direction,
    );
    assert.equal(large.width, 16384000);
    assert.equal(
      visibleRows(large.index, 16383900, 16384000, 'x')[0].id,
      direction === 'rtl' ? '0' : '999',
    );
  });
}

test('navigator surfaces share the cache budget without reparenting previews or stopping another consumer', () => {
  const {
    create,
    MAX_BYTES,
  } = require('../../app/renderer/src/project/page-previews');
  let disposed = 0;
  const canvas = (width, height) => ({
    width,
    height,
    removed: false,
    remove() {
      this.removed = true;
    },
    setAttribute() {},
    getContext() {
      return { drawImage() {} };
    },
  });
  const cache = create({
    dpr: () => 3,
    repaint() {},
    dispose() {
      disposed++;
    },
    idle: () => false,
  });
  cache.enable();
  cache.enable('navigator');
  const surfaces = [];
  for (let i = 0; i < 50; i++) {
    const row = { id: String(i), revision: 0, w: 1024, h: 1024 };
    const source = canvas(1024, 1024),
      target = canvas(0, 0);
    surfaces.push(target);
    cache.capture(row, 1, source);
    assert.equal(cache.paintThumbnail(row, target, 260), true);
    assert.ok(target.width <= 384);
    assert.notEqual(source, target);
    assert.ok(cache.inspect().previewBytes <= MAX_BYTES);
    assert.equal(
      cache.inspect().previewBytes,
      cache.inspect().previewCacheBytes + cache.inspect().thumbnailBytes,
    );
  }
  cache.disable();
  assert.equal(disposed, 0);
  assert.ok(cache.inspect().thumbnailBytes > 0);
  cache.disable('navigator');
  assert.equal(disposed, 1);
  assert.equal(cache.inspect().previewBytes, 0);
  assert.ok(surfaces.every((c) => c.width === 0));
});
test('shared requests prioritize visible canvas pages and never create concurrent decoders', async () => {
  const { create } = require('../../app/renderer/src/project/page-previews');
  const calls = [];
  let inFlight = 0,
    peak = 0;
  const cache = create({
    dpr: () => 1,
    repaint() {},
    dispose() {},
    idle: () => true,
    data: (id) => ({ id }),
    render: async (data, task) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      calls.push(data.id);
      await new Promise((r) => setTimeout(r, 10));
      inFlight--;
      return {
        width: task.width,
        height: task.height,
        remove() {},
        setAttribute() {},
      };
    },
  });
  cache.enable('navigator');
  cache.enable();
  cache.request([{ id: 'nav', revision: 0, w: 100, h: 100 }], 1, 'navigator');
  cache.request([{ id: 'canvas', revision: 0, w: 100, h: 100 }], 1);
  const deadline = Date.now() + 2000;
  while (calls.length < 2 && Date.now() < deadline)
    await new Promise((r) => setTimeout(r, 30));
  cache.disableAll();
  assert.deepEqual(calls, ['canvas', 'nav']);
  assert.equal(peak, 1);
});

test('visible preview upgrades replace the canvas before release and reject older revisions', () => {
  const { create } = require('../../app/renderer/src/project/page-previews');
  const events = [];
  const cache = create({
    dpr: () => 1,
    idle: () => false,
    repaint() {},
    dispose() {},
  });
  cache.enable();
  const row = { id: 'shared', revision: 1, w: 512, h: 512 };
  const small = {
    width: 128,
    height: 128,
    isConnected: true,
    setAttribute() {},
    replaceWith(canvas) {
      events.push(['replace', this.width, canvas.width]);
    },
    remove() {
      events.push(['remove']);
    },
  };
  const large = { width: 512, height: 512, setAttribute() {}, remove() {} };
  cache.capture(row, 0.25, small);
  cache.request([row], 1);
  assert.equal(cache.get({ ...row, revision: 2 }, 1), null);
  assert.equal(cache.get(row, 1), small);
  cache.capture(row, 1, large);
  assert.deepEqual(events, [['replace', 128, 512], ['remove']]);
  assert.equal(small.width, 0);
  assert.equal(cache.get(row, 1), large);
  cache.refreshFonts();
  assert.equal(cache.has(row, 1), false);
  assert.equal(cache.get(row, 1), large);
  cache.disableAll();
});

test('reusable layers consume the shared budget and release on eviction or invalidation', () => {
  const {
    create,
    MAX_BYTES,
  } = require('../../app/renderer/src/project/page-previews');
  const cache = create({
    dpr: () => 1,
    idle: () => false,
    repaint() {},
    dispose() {},
  });
  cache.enable();
  let disposed = 0;
  const layers = () => ({
    id: 'a',
    revision: 1,
    bytes: MAX_BYTES,
    dispose() {
      disposed++;
    },
  });
  cache.retainLayers(layers());
  assert.equal(cache.inspect().previewBytes, MAX_BYTES);
  assert.equal(cache.takeLayers({ id: 'a', revision: 2 }), null);
  cache.capture({ id: 'b', revision: 1, w: 32, h: 32 }, 1, {
    width: 32,
    height: 32,
    setAttribute() {},
    remove() {},
  });
  assert.equal(disposed, 1);
  assert.equal(cache.inspect().previewBytes, 4096);
  cache.clear();
  cache.retainLayers(layers());
  cache.refreshFonts();
  assert.equal(disposed, 2);
  cache.disableAll();
});
