const test = require('node:test');
const assert = require('node:assert/strict');
const { coreCases, shapes, makeScene } = require('../support/shape-matrix');
const { runShapeMatrix } = require('../support/shape-render-checks');
const { withApp, templates, restore, exportPng, diagnose } = require('../support/editor-coverage');

test('core shape rendering', { timeout: 240000 }, t => runShapeMatrix(t, coreCases()));

test('high DPI connector rendering', { timeout: 90000 }, t =>
  runShapeMatrix(t, coreCases().filter(row => ['chain', 'merged2'].includes(row.topology)),
    { args: ['--force-device-scale-factor=1.5'] }));

test('straight connector joins have continuous fill without holes or double opacity', { timeout: 90000 }, async t => {
  await withApp(t, async session => {
    const catalog = await templates(session.page, shapes);
    for (const alpha of [1, 0.5]) for (const appearance of ['matching', 'linear']) {
      const settings = { topology: 'single', tailStyle: 'connector', variant: 'current', rotation: 0, alpha, appearance };
      await t.test(`${appearance} alpha ${alpha}`, () => diagnose(session, `${t.name}-${appearance}-${alpha}`, settings, async () => {
        await restore(session.page, makeScene(catalog, settings));
        const png = await exportPng(session.page);
        for (const x of [410, 418, 420, 422, 440, 460, 480, 498, 500, 502, 510]) {
          const offset = (360 * png.width + x) * 4;
          assert.ok(Math.abs(png.data[offset + 3] - Math.round(alpha * 255)) <= 2, `join at ${x}: alpha ${png.data[offset + 3]}`);
          if (appearance === 'matching') assert.ok(png.data[offset] > 245 && png.data[offset + 1] < 10 && png.data[offset + 2] < 10, `join at ${x}: fill/outline seam`);
        }
      }));
    }
  });
});
