const test = require('node:test');
const assert = require('node:assert/strict');
const duplication = require('../../app/renderer/src/bubbles/duplication');
const { bubble, graph } = require('../support/bubble-fixtures');

function ids() {
  let n = 0;
  return { uid: () => `new-${++n}` };
}

test('duplication copies cyclic connectors, merged groups and attached tails once, preserving links and originals', () => {
  const source = graph(), before = structuredClone(source);
  const result = duplication.duplicateBubbleGraph(source, source[0], ids());
  assert.deepEqual(result.sourceBubbles.map(b => b.id), ['a', 'b', 'extra', 'c']);
  assert.equal(result.clones.length, 4);
  const map = Object.fromEntries(result.sourceBubbles.map((b, i) => [b.id, result.clones[i]]));
  for (const [i, copy] of result.clones.entries()) {
    const original = result.sourceBubbles[i];
    assert.ok(!source.some(b => b.id === copy.id));
    assert.equal(copy.x, original.x + 20);
    assert.equal(copy.y, original.y + 20);
    assert.deepEqual(copy.mergedWith, original.mergedWith.map(id => map[id].id));
    assert.notEqual(copy.tail.id, original.tail.id);
    assert.equal(copy.activeTailId, copy.tail.id);
    assert.equal(copy.tail, copy.tails[0]);
    assert.deepEqual(copy.fillGradient, original.fillGradient);
    if (original.tail.endTargetId) assert.equal(copy.tail.endTargetId, map[original.tail.endTargetId].id);
  }
  assert.equal(map.extra.extraTailAutoTargetId, map.a.id);
  assert.equal(map.extra.extraTailAutoColorSourceId, map.b.id);
  map.a.fillGradient.stops[0].color = '#00ff00';
  map.a.tail.curve.points[0].left.offset = 99;
  assert.deepEqual(source, before);
});

test('copy captures a snapshot and repeated paste has independent IDs, links and nested appearance', () => {
  const source = graph(), options = ids();
  const clipboard = duplication.createClipboardBubblePayload(source, source[1]);
  const before = structuredClone(clipboard);
  source[0].fill = '#00ff00'; source[0].tail.curve.points[0].left.offset = 200;
  const first = duplication.duplicateClipboardPayload(clipboard, options);
  const second = duplication.duplicateClipboardPayload(clipboard, options);
  const allIds = [...first.clones, ...second.clones].flatMap(b => [b.id, ...b.tails.map(t => t.id)]);
  assert.equal(new Set(allIds).size, allIds.length);
  assert.equal(first.clones[0].fill, '#ff0000');
  first.clones[0].fillGradient.stops[0].color = '#ffffff';
  assert.equal(second.clones[0].fillGradient.stops[0].color, '#ff0000');
  assert.deepEqual(clipboard, before);
});

test('multiple tails retain active selection and appearance at all rotations, with legacy clipboard support', () => {
  for (const rot of [0, 45, 89.9, 90, 90.1, 135, 180, 225, 270, 315, 359.9]) {
    const original = bubble('source', { rot });
    const second = structuredClone(original.tail); second.id = 'second'; second.style = 'cloud';
    original.tails.push(second); original.tail = second; original.activeTailId = second.id;
    const { clones: [copy] } = duplication.duplicateClipboardPayload(original, ids());
    assert.equal(copy.rot, rot);
    assert.equal(copy.tails.length, 2);
    assert.equal(copy.tail, copy.tails[1]);
    assert.equal(copy.activeTailId, copy.tails[1].id);
    assert.equal(copy.tail.style, 'cloud');
    assert.equal(copy.text, original.text);
    assert.deepEqual(copy.fillGradient, original.fillGradient);
  }
  assert.deepEqual(duplication.duplicateClipboardPayload(null, ids()).clones, []);
});
