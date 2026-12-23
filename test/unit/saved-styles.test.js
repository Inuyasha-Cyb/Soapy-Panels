const test = require('node:test');
const assert = require('node:assert/strict');
const styles = require('../../app/renderer/src/bubbles/saved-styles');
const { bubble, gradient } = require('../support/bubble-fixtures');

for (const style of ['regular', 'wavy', 'cloud', 'connector']) {
  test(`saved ${style} style retains artwork but removes instance links and regenerates tail IDs`, () => {
    const source = bubble('original', {
      mergedWith: ['other'], mergeStyle: 'merge2', eraseMask: { strokes: [1] },
      paintMask: { strokes: [2] }, _renderCache: { pixels: [] },
      extraTailAutoTargetId: 'other', extraTailAutoColorSourceId: 'other',
      textFillGradient: gradient('radial'),
    });
    source.tail.style = style; source.tail.endTargetId = 'other';
    source.tail.endAx = 0.5; source.tail.endAy = 0.2; source.tail._cache = 1;
    const second = structuredClone(source.tail); second.id = 'second';
    source.tails.push(second); source.tail = second; source.activeTailId = second.id;
    const original = structuredClone(source);
    const snapshot = styles.createSavedStyleSnapshot(source);
    for (const key of ['id', 'x', 'y', 'mergedWith', 'eraseMask', 'paintMask', '_renderCache', 'extraTailAutoTargetId']) {
      assert.equal(snapshot[key], undefined, key);
    }
    assert.equal(snapshot.savedStyleActiveTailIndex, 1);
    assert.equal(snapshot.tails.length, 2);
    for (const tail of snapshot.tails) {
      assert.equal(tail.id, undefined);
      assert.equal(tail.endTargetId, null);
      assert.equal(tail._cache, undefined);
      assert.equal(tail.connectorSolo, style === 'connector');
    }
    let n = 0;
    const make = id => styles.applySavedStyleToBubble(bubble(id, { x: 500, y: 300 }), snapshot, { uid: () => `fresh-${++n}` });
    const first = make('first'), secondCopy = make('second-copy');
    assert.equal(first.id, 'first'); assert.equal(first.x, 500); assert.equal(first.y, 300);
    assert.equal(first.tail, first.tails[1]); assert.equal(first.activeTailId, first.tail.id);
    assert.deepEqual(first.mergedWith, []); assert.deepEqual(first.eraseMask, { strokes: [] });
    assert.equal(first.paintMask, undefined);
    assert.equal(first.rot, source.rot); assert.equal(first.font, source.font);
    assert.deepEqual(first.fillGradient, source.fillGradient);
    assert.deepEqual(first.textFillGradient, source.textFillGradient);
    const allIds = [first, secondCopy].flatMap(b => b.tails.flatMap(t => [t.id, ...t.curve.points.map(p => p.id)]));
    assert.equal(new Set(allIds).size, allIds.length);
    first.tail.curve.points[0].left.offset = 555;
    first.fillGradient.stops[0].color = '#00ff00';
    assert.equal(secondCopy.fillGradient.stops[0].color, '#ff0000');
    assert.deepEqual(source, original);
    assert.deepEqual(styles.createSavedStyleSnapshot(source), snapshot);
  });
}

test('legacy mirrored tail is not duplicated; invalid active index is bounded', () => {
  const source = bubble('legacy');
  source.tail = structuredClone(source.tail);
  assert.equal(styles.createSavedStyleSnapshot(source).tails.length, 1);
  source.savedStyleActiveTailIndex = 999;
  assert.equal(styles.createSavedStyleSnapshot(source).savedStyleActiveTailIndex, 0);
  delete source.tails;
  assert.equal(styles.createSavedStyleSnapshot(source).tails.length, 1);
});
