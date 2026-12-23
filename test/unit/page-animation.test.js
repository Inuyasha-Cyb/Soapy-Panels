const test = require('node:test');
const assert = require('node:assert/strict');
const api = require('../../app/renderer/src/media/page-animation');
const transitions = require('../../app/renderer/src/media/page-transitions');
const pages = [
  { id: 'a', data: { bg: { w: 400, h: 300 }, bubbles: [] } },
  { id: 'b', data: { bg: { w: 200, h: 400 }, bubbles: [] } },
];
test('page timeline adds transitions without shortening holds and freezes both endpoints', () => {
  const timeline = api.compile(pages, { format: 'mp4', holdMs: 3000 });
  assert.equal(timeline.durationMs, 6600);
  assert.equal(api.evaluate(timeline, 2999).kind, 'hold');
  assert.deepEqual(
    [
      api.evaluate(timeline, 3300).pageId,
      api.evaluate(timeline, 3300).nextId,
      api.evaluate(timeline, 3300).localTimeMs,
      api.evaluate(timeline, 3300).progress,
    ],
    ['a', 'b', 3000, 0.5],
  );
  assert.equal(api.evaluate(timeline, 3600).localTimeMs, 0);
  assert.equal(api.evaluate(timeline, 6600).pageId, 'b');
});
test('overrides, exclusion, cut, loop and single-page playback follow project order', () => {
  const looping = api.compile(pages, {});
  assert.equal(looping.durationMs, 7200);
  assert.equal(api.evaluate(looping, 7200).nextId, 'a');
  const single = api.compile(pages, {
    overrides: { a: { included: false }, b: { holdMs: 12000 } },
  });
  assert.equal(single.durationMs, 12000);
  assert.equal(single.segments.length, 1);
  const cut = api.compile(pages, {
    format: 'mp4',
    overrides: { a: { holdMs: 1000, transition: { type: 'cut' } } },
  });
  assert.equal(cut.durationMs, 4000);
  assert.equal(api.evaluate(cut, 1000).pageId, 'b');
  assert.equal(
    api.compile(pages, {
      overrides: { a: { included: false }, b: { included: false } },
    }).durationMs,
    0,
  );
});
test('bubble repeats extend only their own hold; videos do not extend holds', () => {
  const p = structuredClone(pages);
  p[0].data.bubbles = [
    {
      id: 'bubble',
      text: 'AB',
      textAnimation: { effect: 'typewriter', charactersPerSecond: 1 },
    },
  ];
  p[0].data.animationPlayback = { repeatCount: 2, repeatDelayMs: 500 };
  p[1].data.bg.images = [{ mediaKind: 'video', durationMs: 120000 }];
  const sequence = api.compile(p, { format: 'mp4', holdMs: 1000 });
  assert.equal(sequence.holds[0].durationMs, 6500);
  assert.equal(sequence.holds[1].durationMs, 1000);
  assert.equal(
    api.compile(p, { format: 'mp4', holdMs: 1000, bubbles: false }).durationMs,
    2600,
  );
});
test('settings normalize invalid timing, page IDs and shape without prototype pollution', () => {
  const value = api.normalize(
    JSON.parse('{"holdMs":-20,"overrides":{"__proto__":{"holdMs":2000}}}'),
  );
  assert.equal(value.holdMs, 100);
  assert.equal(value.overrides.__proto__.holdMs, 2000);
  assert.equal({}.holdMs, undefined);
  assert.equal(
    api.normalize({ transition: { type: 'curl', direction: 'up' } }).transition
      .direction,
    'left',
  );
  assert.deepEqual(api.dimensions(pages[0], api.normalize()), {
    width: 400,
    height: 300,
  });
});
test('curl geometry starts flat and turns the complete sheet offscreen', () => {
  for (const u of [0, 0.25, 0.5, 0.75, 1])
    for (const v of [0, 0.5, 1]) {
      const start = transitions.vertex(u, v, 0, 400, 300),
        end = transitions.vertex(u, v, 1, 400, 300);
      assert.ok(Math.abs(start.x - u * 400) < 1e-8);
      assert.ok(Math.abs(start.y - v * 300) < 1e-8);
      assert.equal(start.z, 0);
      assert.ok(end.x < 0);
    }
  assert.ok(transitions.vertex(0.8, 0.5, 0.5, 400, 300).z > 0);
});
test('project settings history does not overwrite newer settings on another page', () => {
  const before = api.normalize({ holdMs: 1000 }),
    after = api.normalize({ holdMs: 2000 }),
    newer = api.normalize({ holdMs: 4000 });
  const change = { before, after };
  assert.deepEqual(api.applyChange(after, change, 'undo'), before);
  assert.deepEqual(api.applyChange(before, change, 'redo'), after);
  assert.equal(api.applyChange(newer, change, 'undo'), newer);
});
test('settings-only edits create transactional history entries with identical artwork', () => {
  const history =
    require('../../app/renderer/src/history/stack').createHistoryStack();
  history.commit('{"bubbles":[]}');
  history.commit('{"bubbles":[]}', {
    pageAnimationChange: { before: null, after: { holdMs: 4000 } },
  });
  const tx = history.prepare('undo');
  assert.deepEqual(tx.pageAnimationChange.after, { holdMs: 4000 });
  assert.ok(tx.commit());
  const redo = history.prepare('redo');
  assert.equal(redo.pageAnimationChange.before, null);
  assert.ok(redo.commit());
});

test('sequence MP4 frame schedules stay lazy for long timelines', () => {
  const mp4 = require('../../app/renderer/src/media/mp4-export');
  const schedule = mp4.buildFrameSchedule(100000, 30, true);
  assert.equal(schedule.frameCount, 3000000);
  assert.equal(schedule.frames, undefined);
  assert.equal(schedule.frameAt(2999999).index, 2999999);
  assert.ok(schedule.frameAt(2999999).duration > 0);
});
