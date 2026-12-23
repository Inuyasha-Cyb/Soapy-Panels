const test = require('node:test');
const assert = require('node:assert/strict');
const curve = require('../../app/renderer/src/tails/curve');
const outline = require('../../app/renderer/src/tails/outline');
const hit = require('../../app/renderer/src/bubbles/hit-testing');
const { gradient: makeGradient } = require('../support/bubble-fixtures');

test('rotated hit bounds include independently transformed corners at quadrant boundaries', () => {
  for (const rot of [0, 45, 89.9, 90, 90.1, 135, 180, 225, 270, 315, 359.9]) {
    const bubble = { x: -30, y: 40, w: 160, h: 60, rot };
    const bounds = hit.getRotatedBubbleBounds(bubble, 1);
    const radians = rot * Math.PI / 180;
    for (const x of [-80, 80]) for (const y of [-30, 30]) {
      const px = 50 + x * Math.cos(radians) - y * Math.sin(radians);
      const py = 70 + x * Math.sin(radians) + y * Math.cos(radians);
      assert.equal(hit.pointInBounds(px, py, bounds), true, `rotation ${rot}`);
    }
    assert.equal(hit.isPointNearRotatedBubbleBounds(bubble, 50, 70), true);
    assert.equal(hit.pointInBounds(bounds.r + 2, bounds.b + 2, bounds), false);
  }
  assert.equal(hit.getRotatedBubbleBounds({ x: 0, y: 0, w: 0, h: 2 }), null);
  assert.equal(hit.getRotatedBubbleBounds({ x: NaN, y: 0, w: 2, h: 2 }), null);
});

test('tail normalization bounds malformed curves, preserves independent sides and limits ordered points', () => {
  const input = { independentSides: true, smoothing: Infinity, points: Array.from({ length: 8 }, (_, i) => ({
    id: `p${i}`, left: { t: 2 - i, offset: i % 2 ? -9999 : NaN },
    right: { t: i - 2, offset: 9999 }, smoothing: i % 2 ? -3 : 500,
  })) };
  const before = structuredClone(input), normalized = curve.normalizeTailCurve(input);
  assert.deepEqual(input, before);
  assert.equal(normalized.points.length, 5);
  assert.equal(normalized.independentSides, true);
  for (const side of ['left', 'right']) {
    normalized.points.forEach((point, i) => {
      assert.ok(point[side].t >= 0.05 && point[side].t <= 0.95);
      assert.ok(Number.isFinite(point[side].offset) && Math.abs(point[side].offset) <= 600);
      if (i) assert.ok(point[side].t - normalized.points[i - 1][side].t >= 0.025 - 1e-9);
    });
  }
  assert.deepEqual(normalized.left, normalized.points[0].left);
});

test('tail spline reversal preserves sampled geometry for straight and opposite bends', () => {
  for (const bend of [0, 40, -40]) {
    const commands = curve.buildCentripetalSplineCommands([{ x: 0, y: 0 }, { x: 50, y: bend }, { x: 100, y: 0 }], [70, 70, 70]);
    const reversed = curve.reverseSplineCommands(commands);
    assert.equal(commands.length, 2);
    for (let i = 0; i < commands.length; i++) for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const a = curve.evaluateCubic(commands[i], t);
      const b = curve.evaluateCubic(reversed[commands.length - 1 - i], 1 - t);
      assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y));
      assert.ok(Math.abs(a.x - b.x) < 1e-8 && Math.abs(a.y - b.y) < 1e-8);
    }
  }
});

test('tail outlines inherit bubble appearance or retain independent color, opacity, gradient and broken lines', () => {
  const gradient = makeGradient();
  const bubble = { stroke: '#123456', strokeA: 0.5, strokeW: 8, strokeStyle: 'broken', strokeDash: 12, strokeGap: 5, strokeGradient: gradient };
  const inherited = outline.resolveTailOutline({ style: 'regular' }, bubble);
  assert.equal(inherited.inherited, true); assert.equal(inherited.color, '#123456');
  assert.equal(inherited.opacity, 0.5); assert.equal(inherited.width, 8);
  assert.deepEqual(inherited.dashArray, [12, 5]); assert.deepEqual(inherited.gradient, gradient);
  const separate = outline.resolveTailOutline({ style: 'wavy', outlineEnabled: true,
    outlineColor: '#ff0000', outlineOpacity: 0.25, outlineWidth: 5,
    outlineStyle: 'broken', outlineDash: 8, outlineGap: 2, outlineGradient: gradient }, bubble);
  assert.equal(separate.inherited, false); assert.equal(separate.color, '#ff0000');
  assert.equal(separate.opacity, 0.25); assert.equal(separate.width, 5);
  assert.deepEqual(separate.dashArray, [8, 2]); assert.deepEqual(separate.gradient, gradient);
  for (const style of ['regular', 'wavy', 'cloud', 'connector']) {
    const tail = outline.normalizeTailOutline({ style, roundness: 99, outlineWidth: Infinity, outlineOpacity: -9 });
    assert.ok(Number.isFinite(tail.outlineWidth)); assert.equal(tail.outlineOpacity, 0);
    assert.equal(tail.rounded, ['regular', 'wavy'].includes(style));
  }
});
