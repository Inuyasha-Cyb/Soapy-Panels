const test = require('node:test');
const assert = require('node:assert/strict');
const { PNG } = require('pngjs');
const { makeScene } = require('../support/shape-matrix');
const { gradient } = require('../support/bubble-fixtures');
const { withApp, templates, restore, exportPng, diagnose, setValue } = require('../support/editor-coverage');

const types = ['thought', 'thought2', 'thought3', 'thought4', 'speech'];
const cyan = (png, offset) => png.data[offset] < 30 && png.data[offset + 1] > 225 &&
  png.data[offset + 2] > 225 && png.data[offset + 3] > 200;

function checkThickness(png) {
  // The three separated dots have radii 20, 15 and 10, but all use a 6px stroke
  // (the existing thought-tail scale of 0.6 times the independent width of 10).
  for (const x of [480, 560, 640]) {
    const runs = [];
    let length = 0;
    for (let y = 325; y <= 395; y++) {
      if (cyan(png, (y * png.width + x) * 4)) length++;
      else if (length) { runs.push(length); length = 0; }
    }
    assert.equal(runs.length, 2, `dot at ${x}: top and bottom outline`);
    for (const width of runs) assert.ok(Math.abs(width - 6) <= 1, `dot at ${x}: outline width ${width}, expected 6`);
  }
}

function compareOutline(actual, expected, label) {
  assert.equal(actual.width, expected.width);
  assert.equal(actual.height, expected.height);
  let ink = 0, differences = 0;
  for (let offset = 0; offset < actual.data.length; offset += 4) {
    const a = cyan(actual, offset), b = cyan(expected, offset);
    if (b) ink++;
    if (a !== b) differences++;
  }
  assert.ok(ink > 100, `${label}: visible tail outlines`);
  assert.ok(differences / ink < 0.02, `${label}: fill changed ${differences}/${ink} outline pixels`);
}

test('thought tail dots retain uniform independent outlines with separate fill', { timeout: 120000 }, async t => {
  await withApp(t, async session => {
    const catalog = await templates(session.page, types);
    const stage = async () => PNG.sync.read(Buffer.from((await session.page.locator('#stage')
      .evaluate(canvas => canvas.toDataURL('image/png'))).split(',')[1], 'base64'));
    for (const shape of types) {
      const scene = makeScene(catalog, { shape, tailStyle: 'cloud', rotation: 0 });
      const bubble = scene.bubbles[0];
      Object.assign(bubble, { separateTailColorEnabled: false, bubbleShadowEnabled: false });
      Object.assign(bubble.tail, { ax: 70, ay: 0, lx: 390, ly: 0, width: 40, dots: 3,
        cloudNormalized: true, cloudProfile: { radii: [1, 0.75, 0.5], offsets: [] },
        outlineEnabled: true, outlineWidth: 10, outlineColor: '#00ffff', outlineOpacity: 1 });
      await restore(session.page, scene);
      await setValue(session.page, '#zoom', 75);
      for (const fill of ['opaque', 'translucent', 'gradient', 'disabled']) {
        await t.test(`${shape} ${fill}`, () => diagnose(session, `${t.name}-${shape}-${fill}`, { shape, fill }, async () => {
          Object.assign(bubble, { separateTailColorEnabled: fill !== 'disabled',
            tailSeparateColor: '#ff0000', tailSeparateColorOpacity: fill === 'translucent' ? 0.5 : 1,
            tailSeparateColorGradient: fill === 'gradient' ? gradient() : null });
          // Match fill opacity so edge antialiasing is comparable as well as the stroke.
          const reference = structuredClone(scene);
          reference.bubbles[0].separateTailColorEnabled = false;
          reference.bubbles[0].fillA = bubble.tailSeparateColorOpacity;
          await restore(session.page, reference);
          const referenceExport = await exportPng(session.page);
          const referenceStage = await stage();
          checkThickness(referenceExport);
          await restore(session.page, scene);
          const png = await exportPng(session.page);
          checkThickness(png);
          compareOutline(png, referenceExport, 'export');
          compareOutline(await stage(), referenceStage, 'editor');
          for (const x of [480, 560, 640]) {
            const offset = (360 * png.width + x) * 4;
            assert.ok(Math.abs(png.data[offset + 3] - (fill === 'translucent' ? 128 : 255)) <= 2,
              `dot at ${x}: fill opacity must be applied once`);
          }
          if (fill === 'gradient') {
            const first = (360 * png.width + 480) * 4;
            const last = (360 * png.width + 640) * 4;
            assert.ok(Math.abs(png.data[first] - png.data[last]) > 15, 'gradient spans the tail dots');
          }
        }));
      }
    }
  });
});
