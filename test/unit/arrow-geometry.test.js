const test = require('node:test');
const assert = require('node:assert/strict');
const geometry = require('../../app/renderer/src/bubbles/arrow-geometry');
const { evaluateCubic } = require('../../app/renderer/src/tails/curve');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);

test('old arrows retain their seven original vertices and have no new saved fields', () => {
  const bubble = { type: 'arrow', w: 200, h: 100 };
  geometry.normalizeFields(bubble);
  assert.equal(bubble.arrowCurve, undefined);
  assert.equal(bubble.arrowHeadMode, undefined);
  const g = geometry.build(bubble, 0, 0, 200, 100);
  assert.equal(g.valid, true);
  assert.deepEqual(g.points, [
    { x: 0, y: 22.499999999999996 },
    { x: 130, y: 22.499999999999996 },
    { x: 130, y: 0 },
    { x: 200, y: 50 },
    { x: 130, y: 100 },
    { x: 130, y: 77.5 },
    { x: 0, y: 77.5 },
  ]);
});

test('normalization bounds malformed input, orders points, limits count and does not mutate input', () => {
  const input = {
    independent: true,
    smoothing: Infinity,
    points: [
      null,
      { t: -50, top: NaN, bottom: 50 },
      { t: 4, top: -99, smoothing: -1 },
      { t: 0.5 },
      { t: 0.5 },
      { t: 0.8 },
    ],
  };
  const before = structuredClone(input),
    curve = geometry.normalize(input);
  assert.deepEqual(input, before);
  assert.equal(curve.points.length, 5);
  assert.equal(curve.smoothing, 70);
  curve.points.forEach((p, i) => {
    assert.ok(p.t >= 0.05 && p.t <= 0.95);
    if (i) assert.ok(p.t - curve.points[i - 1].t >= 0.025 - 1e-10);
    assert.ok(Math.abs(p.top) <= 2 && Math.abs(p.bottom) <= 2);
  });
  assert.equal(geometry.mode('broken'), 'fixed');
  assert.equal(
    geometry.normalize({ points: [{ top: 0.4, bottom: 1 }] }).points[0].bottom,
    0.4,
  );
});

test('both head modes keep the tip and rear fixed, follow mode joins the final shaft tangentially', () => {
  for (const arrowHeadMode of ['fixed', 'follow']) {
    const g = geometry.build(
      { arrowHeadMode, arrowCurve: { points: [{ t: 0.5, top: 0.6 }] } },
      0,
      0,
      300,
      150,
    );
    assert.ok(g.valid);
    assert.deepEqual(g.tip, { x: 300, y: 75 });
    near(g.top[0].start.x, 0);
    near(g.top[0].start.y, 33.75);
    if (arrowHeadMode === 'fixed') assert.equal(g.angle, 0);
    else assert.ok(g.angle < 0);
    for (const edge of [g.top, g.bottom]) {
      const c = edge.at(-1);
      near(Math.atan2(c.end.y - c.cp2.y, c.end.x - c.cp2.x), g.angle);
    }
  }
});

test('independent edges reject crossings, including a crossing produced by an extreme resize', () => {
  const b = {
    arrowCurve: { independent: true, points: [{ t: 0.5, top: 1, bottom: -1 }] },
  };
  assert.equal(geometry.build(b, 0, 0, 300, 150).valid, false);
  assert.equal(geometry.resolve(b, 0, 0, 300, 150).validInput, false);
  const pinched = {
    arrowCurve: {
      independent: true,
      points: [{ t: 0.5, top: 0.275, bottom: -0.275 }],
    },
  };
  assert.equal(
    geometry.build(pinched, 0, 0, 300, 150).valid,
    false,
    'Touching edges must also be rejected',
  );
  const curved = {
    arrowHeadMode: 'follow',
    arrowCurve: { points: [{ t: 0.5, top: 0.5 }] },
  };
  assert.equal(geometry.build(curved, 0, 0, 300, 150).valid, true);
  assert.equal(geometry.build(curved, 0, 0, 40, 400).valid, false);
});

test('curves scale proportionally and rotated hulls contain every sampled edge point', () => {
  const b = {
    type: 'arrow',
    x: 50,
    y: 60,
    w: 300,
    h: 150,
    rot: 37,
    arrowHeadMode: 'follow',
    arrowCurve: {
      points: [
        { t: 0.3, top: -0.8 },
        { t: 0.7, top: -0.3 },
      ],
    },
  };
  const g = geometry.build(b, 0, 0, b.w, b.h);
  const big = geometry.build(b, 0, 0, b.w * 3, b.h * 3);
  for (let i = 0; i < g.top.length; i++)
    for (const key of ['start', 'cp1', 'cp2', 'end']) {
      // The spline helper's endpoint epsilon can introduce sub-pixel differences.
      assert.ok(Math.abs(g.top[i][key].x * 3 - big.top[i][key].x) < 0.1);
      assert.ok(Math.abs(g.top[i][key].y * 3 - big.top[i][key].y) < 0.1);
    }
  const hull = geometry.worldHull(b),
    minX = Math.min(...hull.map((p) => p.x)),
    maxX = Math.max(...hull.map((p) => p.x));
  const minY = Math.min(...hull.map((p) => p.y)),
    maxY = Math.max(...hull.map((p) => p.y));
  const local = geometry.resolve(b, -b.w / 2, -b.h / 2, b.w, b.h);
  for (const command of [...local.top, ...local.bottom])
    for (let i = 0; i <= 100; i++) {
      const p = evaluateCubic(command, i / 100),
        a = (b.rot * Math.PI) / 180;
      const x = b.x + b.w / 2 + p.x * Math.cos(a) - p.y * Math.sin(a);
      const y = b.y + b.h / 2 + p.x * Math.sin(a) + p.y * Math.cos(a);
      assert.ok(
        x >= minX - 1e-7 &&
          x <= maxX + 1e-7 &&
          y >= minY - 1e-7 &&
          y <= maxY + 1e-7,
      );
    }
});

test('smoothing overrides and reset preserve finite outlines at minimum and maximum shaft widths', () => {
  for (const arrowShaftRatio of [0.2, 0.9])
    for (const smoothing of [0, 100]) {
      const b = {
        type: 'arrow',
        w: 400,
        h: 100,
        arrowShaftRatio,
        arrowHeadMode: 'follow',
        arrowCurve: {
          smoothing,
          points: [
            { t: 0.4, top: 0.3, smoothing: 0 },
            { t: 0.8, top: 0.1, smoothing: 100 },
          ],
        },
      };
      assert.ok(geometry.build(b, 0, 0, b.w, b.h).valid);
      b.arrowCurve = geometry.normalize();
      const g = geometry.build(b, 0, 0, b.w, b.h);
      assert.ok(g.valid);
      assert.equal(g.points.length, 7);
      assert.equal(g.angle, 0);
      assert.equal(b.arrowHeadMode, 'follow');
      assert.equal(b.arrowShaftRatio, arrowShaftRatio);
    }
  const invalid = {
    type: 'arrow',
    w: 300,
    h: 150,
    arrowHeadMode: 'unknown',
    arrowCurve: { independent: true, points: [{ top: 2, bottom: -2 }] },
  };
  geometry.normalizeFields(invalid);
  assert.equal(invalid.arrowHeadMode, 'fixed');
  assert.equal(invalid.arrowCurve.points[0].top, 0);
});
