const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validateProjectData,
} = require('../../app/renderer/src/project/validation');
const { createHistoryStack } = require('../../app/renderer/src/history/stack');
const {
  createPageSnapshots,
} = require('../../app/renderer/src/project/page-snapshots');
const { createLifecycle } = require('../../app/renderer/src/project/lifecycle');
const { createPages } = require('../../app/renderer/src/project/pages');
const blank = () => ({
  bg: {
    w: 1280,
    h: 720,
    color: '#000',
    opacity: 0,
    images: [],
    paintMask: { strokes: [] },
  },
  bubbles: [],
});
const fixtureDocument = () => ({
  version: 2,
  activePageId: 'a',
  pages: [
    { id: 'a', name: 'A', ...blank() },
    { id: 'b', name: 'B', ...blank() },
  ],
  savedStyles: [],
});
test('versioned pages validate every page and aggregate resources', () => {
  assert.equal(validateProjectData(fixtureDocument()).pages.length, 2);
  for (const mutate of [
    (d) => (d.version = 3),
    (d) => (d.pages = []),
    (d) => (d.activePageId = 'missing'),
    (d) => (d.pages[1].id = 'a'),
    (d) => (d.pages[1].bg.w = 17000),
    (d) => (d.pages[1].name = ''),
    (d) => (d.pages[1].bubbles = [{ id: 'same' }, { id: 'same' }]),
  ]) {
    const d = fixtureDocument();
    mutate(d);
    assert.throws(() => validateProjectData(d));
  }
  const d = fixtureDocument();
  d.pages[0].bubbles = Array.from({ length: 1001 }, (_, i) => ({
    id: 'a' + i,
  }));
  d.pages[1].bubbles = Array.from({ length: 1000 }, (_, i) => ({
    id: 'b' + i,
  }));
  assert.throws(() => validateProjectData(d), { code: 'PROJECT_TOO_COMPLEX' });
  assert.doesNotThrow(() => validateProjectData(blank()));
});
test('per-page histories share an eviction budget without mixing their edits', () => {
  const budget = { members: new Set(), sequence: 0, maxEntries: 3 };
  const a = createHistoryStack({ budget }),
    b = createHistoryStack({ budget });
  a.reset('a0');
  b.reset('b0');
  a.commit('a1');
  a.commit('a2');
  b.commit('b1');
  b.commit('b2');
  assert.equal(
    [...budget.members].reduce((n, m) => n + m.count(), 0),
    3,
  );
  assert.equal(a.undo(), 'a1');
  assert.equal(a.undo(), null);
  assert.equal(b.undo(), 'b1');
  assert.equal(b.redo(), 'b2');
  b.dispose();
  assert.equal(budget.members.size, 1);
});
test('page snapshots exclude navigation and video, and acknowledge only the saved revision', async () => {
  let active = 'a';
  const pages = fixtureDocument().pages.map((p) => ({
    ...p,
    data: { bg: p.bg, bubbles: p.bubbles },
    dirty: null,
  }));
  const snapshots = createPageSnapshots({
    pages: () => pages,
    activeId: () => active,
    styles: () => [],
    canonicalString: JSON.stringify,
    getBlob: () => null,
    mimeType: 'application/json',
  });
  const lifecycle = createLifecycle({ snapshots });
  lifecycle.initialize();
  active = 'b';
  assert.equal(lifecycle.hasUnsavedChanges(), false);
  pages[1].data.bubbles.push({ id: 'b1', text: 'before' });
  pages[1].dirty = null;
  const capture = lifecycle.capture();
  pages[1].data.bubbles[0].text = 'after';
  pages[1].dirty = null;
  await lifecycle.saved(capture);
  assert.equal(lifecycle.needsRecovery(), true);
  const saved = JSON.parse(
    await (await snapshots.toBlob(capture.content)).text(),
  );
  assert.equal(saved.pages[1].bubbles[0].text, 'before');
  pages[1].data.bubbles[0].text = 'before';
  pages[1].dirty = null;
  assert.equal(lifecycle.needsRecovery(), false);
  pages[1].data.bg.images.push({
    id: 'v',
    mediaKind: 'video',
    src: 'blob:session',
  });
  pages[1].dirty = null;
  assert.equal(snapshots.capture().data.pages[1].bg.images.length, 0);
});
test('page controller isolates contents and history, cancels deletion, and preserves order', async () => {
  let id = 0,
    current = blank(),
    history = createHistoryStack();
  history.reset(JSON.stringify(current));
  let confirm = false;
  const store = createPages({
    uid: () => String(++id),
    defaultName: (n) => 'Page ' + n,
    capture: () => structuredClone(current),
    getHistory: () => history,
    setHistory: (h) => (history = h),
    createHistory: () => createHistoryStack(),
    getView: () => ({ zoom: 1 }),
    render: () => {},
    canSwitch: () => true,
    finishEdit: () => {},
    setBusy: () => {},
    restore: async (data) => {
      current = structuredClone(data);
    },
    resetHistory: () => history.reset(JSON.stringify(current)),
    duplicate: structuredClone,
    pruneSources: () => {},
    confirmDelete: async () => confirm,
  });
  store.reset();
  const first = store.activeId();
  current.bubbles.push({ id: 'bubble' });
  const second = await store.add();
  assert.equal(current.bubbles.length, 0);
  await store.activate(first);
  assert.equal(current.bubbles.length, 1);
  assert.equal(await store.remove(first), false);
  assert.equal(store.read().length, 2);
  store.rename(second, 'Renamed');
  store.move(second, -1);
  assert.equal(store.read()[0].name, 'Renamed');
  const historyBefore = store.read().find((p) => p.id === first).history;
  const activeBefore = store.activeId();
  assert.equal(store.moveTo(first, 0), true);
  assert.equal(store.read()[0].id, first);
  assert.equal(store.activeId(), activeBefore);
  assert.equal(store.read()[0].history, historyBefore);
  assert.equal(store.moveTo(first, -1), false);
  assert.equal(store.moveTo(first, 20), false);
  assert.equal(store.moveTo(first, 0), false);
  confirm = true;
  assert.equal(await store.remove(first), true);
  assert.equal(store.activeId(), second);
  assert.equal(await store.remove(second), false);
});

test('hydration defaults on an inactive image page do not make a saved project dirty', () => {
  const serialization = require('../../app/renderer/src/project/serialization');
  const page = { id: 'a', name: 'A', data: blank(), dirty: null };
  page.data.bg.images = [
    {
      id: 'image',
      src: 'data:image/png;base64,AAAA',
      width: 10,
      height: 10,
      naturalWidth: 10,
      naturalHeight: 10,
    },
  ];
  const snapshots = createPageSnapshots({
    pages: () => [page],
    activeId: () => page.id,
    styles: () => [],
    canonicalString: JSON.stringify,
    normalize: serialization.snapshotState,
  });
  const before = snapshots.takeProjectSnapshot();
  Object.assign(page.data.bg.images[0], {
    name: null,
    isSticker: false,
    stickerId: null,
    renderAboveBubbles: false,
    rot: 0,
    x: 0,
    y: 0,
    opacity: 1,
    eraseMask: { strokes: [] },
    paintMask: { strokes: [] },
  });
  assert.ok(snapshots.equals(before, snapshots.takeProjectSnapshot()));
  page.data.bg.images[0].x = 10;
  assert.equal(
    snapshots.equals(before, snapshots.takeProjectSnapshot()),
    false,
  );
});

test('automatic names follow locale without dirtying; numbering, rename and persistence remain stable', async () => {
  let id = 0,
    current = blank(),
    history = createHistoryStack(),
    language = 'Page';
  const store = createPages({
    uid: () => String(++id),
    defaultName: (n) => `${language} ${n}`,
    capture: () => structuredClone(current),
    getHistory: () => history,
    setHistory: (h) => {
      history = h;
    },
    createHistory: () => createHistoryStack(),
    getView: () => null,
    render() {},
    canSwitch: () => true,
    finishEdit() {},
    setBusy() {},
    restore: async (data) => {
      current = structuredClone(data);
    },
    resetHistory: () => history.reset(JSON.stringify(current)),
    duplicate: structuredClone,
    pruneSources() {},
    confirmDelete: async () => true,
  });
  store.reset();
  const first = store.activeId(),
    second = await store.add(),
    third = await store.add(true);
  await store.remove(second);
  store.move(third, -1);
  const replacement = await store.add();
  assert.deepEqual(
    store.read().map((p) => p.defaultNameNumber),
    [3, 2, 1],
  );
  const snapshots = createPageSnapshots({
    pages: store.read,
    activeId: store.activeId,
    styles: () => [],
    canonicalString: JSON.stringify,
    getBlob: () => null,
    validate: validateProjectData,
  });
  const before = snapshots.takeProjectSnapshot();
  language = 'Página';
  assert.equal(
    store.inspect().pages.find((p) => p.id === first).name,
    'Página 1',
  );
  assert.equal(snapshots.equals(before, snapshots.takeProjectSnapshot()), true);
  // Even an explicit rename to the fallback name makes the name user-owned.
  store.rename(first, 'Page 1');
  assert.equal(
    snapshots.equals(before, snapshots.takeProjectSnapshot()),
    false,
  );
  assert.equal(
    store.inspect().pages.find((p) => p.id === first).defaultNameNumber,
    undefined,
  );
  const saved = JSON.parse(
    await (await snapshots.toBlob(snapshots.capture())).text(),
  );
  await store.replace(saved);
  assert.equal(
    store.inspect().pages.find((p) => p.id === replacement).name,
    'Página 2',
  );
  assert.equal(
    store.inspect().pages.find((p) => p.id === first).name,
    'Page 1',
  );
  const older = fixtureDocument();
  older.pages[0].name = 'Page 1';
  await store.replace(older);
  assert.equal(store.inspect().pages[0].name, 'Page 1');
  assert.equal(store.read()[0].defaultNameNumber, undefined);
  await store.replace(blank());
  assert.equal(store.inspect().pages[0].name, 'Página 1');
  assert.equal(store.read()[0].defaultNameNumber, 1);
});

test('automatic page name numbers must be positive safe integers', () => {
  for (const value of [0, -1, 1.5, '1', null, Number.MAX_SAFE_INTEGER + 1]) {
    const data = fixtureDocument();
    data.pages[0].defaultNameNumber = value;
    assert.throws(() => validateProjectData(data), {
      code: 'PROJECT_MALFORMED',
    });
  }
  const data = fixtureDocument();
  data.pages[0].defaultNameNumber = Number.MAX_SAFE_INTEGER;
  assert.doesNotThrow(() => validateProjectData(data));
});

test('layout metadata never captures artwork and preview data is detached', () => {
  let captures = 0;
  const data = blank();
  data.bg.images.push({
    id: 'image',
    src: 'data:image/png;base64,AAAA',
    paintMask: { strokes: [] },
  });
  const history = createHistoryStack();
  const store = createPages({
    uid: () => 'one',
    defaultName: () => 'Page',
    capture: () => {
      captures++;
      return structuredClone(data);
    },
    getHistory: () => history,
    createHistory: () => createHistoryStack(),
    render() {},
  });
  store.reset();
  const before = captures;
  for (let i = 0; i < 100; i++) store.metadata();
  assert.equal(captures, before);
  const copy = store.previewData('one');
  copy.bg.images[0].paintMask.strokes.push({ x: 1 });
  assert.deepEqual(store.previewData('one').bg.images[0].paintMask.strokes, []);
  store.invalidate();
  assert.equal(store.metadata()[0].revision, 1);
});

test('page switching serializes preparation, drops obsolete targets and keeps history on failure', async () => {
  let history = createHistoryStack(),
    pending,
    live = 0,
    peak = 0;
  const starts = [],
    commits = [],
    disposed = [];
  const pages = createPages({
    uid: () => 'initial',
    defaultName: String,
    createHistory: () => createHistoryStack(),
    getHistory: () => history,
    setHistory: (h) => {
      history = h;
    },
    resetHistory: () => history.reset('initial snapshot'),
    getView: () => null,
    capture: blank,
    canSwitch: () => true,
    finishEdit() {},
    setBusy() {},
    render() {},
    restore() {},
    prepareSwitch: async (page, signal) => {
      starts.push(page.id);
      peak = Math.max(peak, ++live);
      await new Promise((resolve) => {
        pending = { signal, resolve };
      });
      live--;
      return page.id;
    },
    commitSwitch: (page) => {
      if (page.id === 'bad') throw Error('failed redraw');
      commits.push(page.id);
    },
    disposeSwitch: (id) => disposed.push(id),
  });
  const doc = fixtureDocument();
  for (const id of ['c', 'd', 'bad'])
    doc.pages.push({ id, name: id, ...blank() });
  await pages.replace(doc);
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  const first = pages.activate('b');
  await tick();
  const skipped = pages.activate('c');
  const last = pages.activate('d');
  assert.equal(pending.signal.aborted, true);
  assert.equal(pages.activeId(), 'a');
  pending.resolve();
  await tick();
  assert.deepEqual(starts, ['b', 'd']);
  pending.resolve();
  assert.deepEqual(await Promise.all([first, skipped, last]), [
    false,
    false,
    true,
  ]);
  assert.deepEqual(commits, ['d']);
  assert.equal(peak, 1);
  const saved = history;
  const failure = pages.activate('bad');
  await tick();
  pending.resolve();
  await assert.rejects(failure, /failed redraw/);
  assert.equal(history, saved);
  assert.equal(pages.activeId(), 'd');
  assert.equal(pages.isBusy(), false);
  const back = pages.activate('b');
  await tick();
  const cancel = pages.activate('d');
  pending.resolve();
  await Promise.all([back, cancel]);
  assert.deepEqual(disposed, ['b', 'd', 'bad', 'b']);
  assert.deepEqual(commits, ['d']);
  assert.equal(pages.isBusy(), false);
});
