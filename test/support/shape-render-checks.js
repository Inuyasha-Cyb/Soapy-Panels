const assert = require('node:assert/strict');
const { PNG } = require('pngjs');
const { shapes, makeScene } = require('./shape-matrix');
const { withApp, templates, restore, snapshot, select, action, setValue, settle, exportPng,
  comparePixels, artifactDirectory, diagnose } = require('./editor-coverage');

function inspectPixels(png, settings) {
  let painted = 0;
  for (let i = 3; i < png.data.length; i += 4) if (png.data[i]) painted++;
  if (settings.alpha === 0) assert.equal(painted, 0, 'fully transparent artwork must not leave visible pixels');
  else assert.ok(painted > 20, 'artwork must render');
  // A generous canvas surrounds the authored scenes: ink touching its edges is clipping.
  for (let x = 0; x < png.width; x++) {
    assert.equal(png.data[x * 4 + 3], 0, 'clipped top edge');
    assert.equal(png.data[((png.height - 1) * png.width + x) * 4 + 3], 0, 'clipped bottom edge');
  }
  for (let y = 0; y < png.height; y++) {
    assert.equal(png.data[(y * png.width) * 4 + 3], 0, 'clipped left edge');
    assert.equal(png.data[(y * png.width + png.width - 1) * 4 + 3], 0, 'clipped right edge');
  }
  if (settings.alpha > 0 && ['speech', 'square'].includes(settings.shape) && settings.topology === 'single') {
    const pixel = (x, y) => [...png.data.subarray((Math.round(y) * png.width + Math.round(x)) * 4, (Math.round(y) * png.width + Math.round(x)) * 4 + 4)];
    const center = pixel(330, 360);
    assert.ok(Math.abs(center[3] - Math.round(settings.alpha * 255)) <= 2, `fill alpha: ${center}`);
    if (['matching', 'contrasting'].includes(settings.appearance)) {
      assert.ok(center[0] > 245 && center[1] < 10 && center[2] < 10, `red body: ${center}`);
    } else {
      const r = settings.rotation * Math.PI / 180;
      const offset = pixel(330 + 40 * Math.cos(r), 360 + 40 * Math.sin(r));
      assert.ok(Math.abs(center[0] - offset[0]) + Math.abs(center[2] - offset[2]) > 15, 'gradient must change color across the body');
    }
  }
}

async function runShapeMatrix(t, cases, options = {}) {
  await withApp(t, async session => {
    const { page } = session;
    const allTemplates = await templates(page, shapes);
    const menuTypes = await page.locator('[data-bubble-type]').evaluateAll(elements => [...new Set(elements.map(el => el.dataset.bubbleType))]);
    assert.deepEqual([...shapes].sort(), menuTypes.sort(), 'new bubble types must be added to the shape matrix');
    for (const [i, settings] of cases.entries()) {
      const name = `${t.name}-${i}-${settings.shape}-${settings.topology}-${settings.variant}-${settings.rotation}-${settings.appearance}`;
      await t.test(name, async () => diagnose(session, name, settings, async () => {
        await page.evaluate(() => window.SoapyPanels.debug.connectorTailPerformance.setOptimizationsDisabled(false));
        await restore(page, makeScene(allTemplates, settings));
        await setValue(page, '#zoom', settings.zoom);
        await page.mouse.move(0, 0); await settle(page);
        const state = await snapshot(page);
        assert.ok(state.bubbles.length > 0);
        for (const b of state.bubbles) {
          for (const field of ['x', 'y', 'w', 'h', 'rot']) assert.ok(Number.isFinite(b[field]), `${b.id}.${field}`);
          for (const tail of b.tails || []) if (tail.endTargetId) {
            assert.ok(state.bubbles.some(other => other.id === tail.endTargetId), 'connector target must exist');
          }
        }
        const rendered = await exportPng(page);
        inspectPixels(rendered, settings);
        const captureStage = async () => PNG.sync.read(Buffer.from((await page.locator('#stage').evaluate(canvas => canvas.toDataURL('image/png'))).split(',')[1], 'base64'));
        const stage = await captureStage();
        await page.evaluate(() => {
          const api = window.SoapyPanels.debug.connectorTailPerformance;
          api.setOptimizationsDisabled(true);
          api.requestFullStageRender({ bypassConnectorCache: true });
        });
        await settle(page);
        const fullStage = await captureStage();
        const dir = artifactDirectory(name);
        // Ignore antialias-only differences; remaining disagreement is a regression.
        await comparePixels(stage, fullStage, dir, 'optimized-full-stage');
        await comparePixels(await exportPng(page), rendered, dir, 'optimized-full-export');
        const roundTrip = JSON.parse(JSON.stringify(state));
        await restore(page, roundTrip);
        await comparePixels(await exportPng(page), rendered, dir, 'project-round-trip');
        await select(page, state.bubbles[0].id);
        await action(page, '#btnDuplicate');
        const duplicated = await snapshot(page);
        const oldIds = new Set(state.bubbles.map(b => b.id));
        const clones = duplicated.bubbles.filter(b => !oldIds.has(b.id));
        assert.equal(clones.length, state.bubbles.length, 'duplicate must retain the complete connected group');
        assert.deepEqual(duplicated.bubbles.filter(b => oldIds.has(b.id)), state.bubbles, 'duplication must not change originals');
        const newIds = new Set(clones.map(b => b.id));
        for (const b of clones) {
          for (const id of b.mergedWith) assert.ok(newIds.has(id), 'merged copy must not link to originals');
          for (const tail of b.tails) if (tail.enabled && tail.endTargetId) {
            assert.ok(newIds.has(tail.endTargetId), 'connector copy must not link to originals');
          }
        }
        assert.deepEqual(session.errors, []);
      }));
    }
  }, options);
}

module.exports = { runShapeMatrix, inspectPixels };
