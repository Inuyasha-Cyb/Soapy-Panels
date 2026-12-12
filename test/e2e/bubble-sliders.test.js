const test = require('node:test');
const assert = require('node:assert/strict');
const {
  launchTestApp,
  dismissStartupOverlays,
  closeTestApp,
} = require('../support/electron-app');

async function setup(t, type = 'speech') {
  const session = await launchTestApp({
    executablePath: process.env.SOAPY_SLIDER_APP,
  });
  t.after(async () => {
    await closeTestApp(session);
    assert.deepEqual(session.errors, []);
  });
  const { page } = session;
  page.setDefaultTimeout(6000);
  await dismissStartupOverlays(page);
  await page.evaluate(() => window.SoapyPanels.debug.recovery.ready());
  await addBubble(page, type);
  await page.evaluate(() =>
    document
      .querySelector('#dropHint .drop-message .drop-close-button')
      ?.click(),
  );
  return page;
}

const addBubble = (page, type) =>
  page.evaluate(
    (type) =>
      document.querySelector('[data-bubble-type="' + type + '"]').click(),
    type,
  );
const dock = (page, name) =>
  page.click('[data-modern-docker="' + name + '"]:visible');
const selected = (page) =>
  page.evaluate(
    () => window.SoapyPanels.debug.undo.captureState().selectedBubble,
  );
const applyHistory = (page, key) =>
  page.evaluate(async (key) => {
    await window.SoapyPanels.debug.undo[key]();
  }, key);

const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );

async function setValue(page, selector, value) {
  await page
    .waitForFunction((sel) => !document.querySelector(sel).disabled, selector)
    .catch(() => {
      throw Error(selector + ' remained disabled');
    });
  return page.locator(selector).evaluate((el, next) => {
    if (el.disabled) throw Error(el.id + ' disabled');
    el.value = next;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

async function checkPair(page, id, first, second) {
  const input = '#' + id;
  const range = input + 'Range';
  await setValue(page, range, first);
  await settle(page);
  assert.equal(
    await page.inputValue(input),
    String(first),
    id + ' slider to number',
  );
  await setValue(page, input, second);
  await settle(page);
  assert.equal(
    await page.inputValue(range),
    String(second),
    id + ' number to slider',
  );
}

test('bubble sliders preserve live opacity, undo boundaries and selection', async (t) => {
  const page = await setup(t);
  await dock(page, 'text');
  await page.click('#textToolModeAdvanced');
  const slider = page.locator('#propTextShadowOpacityRange');
  assert.ok(await slider.isDisabled());
  await page.click('#btnTextShadowToggle');
  await slider.waitFor({ state: 'visible' });
  for (const value of [0, 100, 50]) {
    await setValue(page, '#propTextShadowOpacityRange', value);
    assert.equal((await selected(page)).textShadowOpacity, value / 100);
  }
  const firstId = (await selected(page)).id;
  const box = await slider.boundingBox();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(420);
  const live = (await selected(page)).textShadowOpacity;
  assert.ok(live > 0.18 && live < 0.22);
  await page.mouse.move(box.x + box.width * 0.83, box.y + box.height / 2, {
    steps: 6,
  });
  await page.mouse.up();
  const final = (await selected(page)).textShadowOpacity;
  assert.ok(final > 0.81 && final < 0.85);
  await applyHistory(page, 'undo');
  assert.equal((await selected(page)).textShadowOpacity, 0.5);
  assert.equal(await slider.inputValue(), '50');
  await applyHistory(page, 'redo');
  assert.equal((await selected(page)).textShadowOpacity, final);
  await addBubble(page, 'speech');
  await page.waitForFunction(
    () => !document.querySelector('#propTextShadowEnabled').checked,
  );
  await page.evaluate(() => {
    const b = document.querySelector('#btnTextShadowToggle');
    if (b.getAttribute('aria-pressed') === 'false') b.click();
  });
  await page.waitForFunction(
    () => !document.querySelector('#propTextShadowOpacityRange').disabled,
  );
  await setValue(page, '#propTextShadowOpacityRange', 12);
  assert.equal((await selected(page)).textShadowOpacity, 0.12);
  await page.evaluate(
    (id) => window.SoapyPanels.debug.undo.selectBubble(id),
    firstId,
  );
  await settle(page);
  assert.equal(Number(await slider.inputValue()) / 100, final);
  await page.evaluate(() =>
    document.querySelector('#btnTextShadowToggle').click(),
  );
  assert.ok(await slider.isDisabled());
});

test('bubble numeric and range pairs cover text, outlines, tails, transforms and the text dialog', async (t) => {
  const page = await setup(t);
  const metadata = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.bubble-slider'), (range) => {
      const input = document.getElementById(range.id.slice(0, -5));
      return input &&
        range.type === 'range' &&
        range.step === (input.step || '1') &&
        document
          .getElementById(range.getAttribute('aria-labelledby'))
          ?.textContent.trim()
        ? true
        : range.id;
    }),
  );
  assert.equal(metadata.length, 44);
  assert.deepEqual(
    metadata.filter((ok) => ok !== true),
    [],
  );
  await dock(page, 'text');
  await checkPair(page, 'propTextOx', -80, 24);
  await checkPair(page, 'propTextOy', -1000, 1000);
  await page.click('[data-text-step-target="propTextOx"][data-text-step="1"]');
  assert.equal(await page.inputValue('#propTextOxRange'), '25');
  await page.locator('#propTextOxRange').press('ArrowRight');
  assert.equal(await page.inputValue('#propTextOx'), '26');
  await page.click('#textToolModeAdvanced');
  for (const id of [
    'btnTextShadowToggle',
    'btnTextOutlineToggle',
    'btnTextSpacingToggle',
    'btnTextHighlightToggle',
    'btnEditTextOnCanvas',
  ]) {
    await page.click('#' + id);
  }
  for (const [name, v, w] of [
    ['Rot', -18, 14],
    ['ShadowDistance', 23, 45],
    ['ShadowAngle', 120, 230],
    ['StrokeOpacity', 35, 61],
    ['StrokeW', 4, 6],
    ['LineHeight', 1.35, 0.85],
    ['LetterSpacing', -1.5, 3.5],
    ['HighlightOpacity', 70, 80],
    ['HighlightSize', 115, 125],
  ])
    await checkPair(page, 'propText' + name, v, w);
  await page.evaluate(() =>
    document.querySelector('#btnEditTextOnCanvas').click(),
  );
  await page.evaluate(() =>
    document.querySelector('#btnOpenTextEditor').click(),
  );
  await checkPair(page, 'textEditorOpacity', 0, 64);
  await page.click('#btnTextEditorSave');
  assert.equal((await selected(page)).textA, 64);
  await dock(page, 'appearance');
  await setValue(page, '#propStrokeStyle', 'broken');
  await checkPair(page, 'propStrokeDash', 30, 18);
  await checkPair(page, 'propStrokeGap', 20, 15);
  await page.evaluate(() => {
    for (const id of [
      'appearanceToolModeAdvanced',
      'btnBubbleShadowToggle',
      'btnTailOutlineToggle',
    ])
      document.getElementById(id).click();
  });
  for (const name of ['Opacity', 'Distance', 'Blur', 'Angle'])
    await checkPair(page, 'propBubbleShadow' + name, 34, 57);
  await setValue(page, '#propTailOutlineStyle', 'broken');
  for (const name of ['Opacity', 'Width', 'Offset', 'Dash', 'Gap']) {
    const sign = name === 'Offset' ? -1 : 1;
    const id = 'propTailOutline' + name;
    await checkPair(page, id, sign * 13, sign * 8);
    await page.waitForFunction(
      ([id, v]) =>
        document.getElementById(id + 'TailRange').valueAsNumber === v,
      [id, sign * 8],
    );
    await checkPair(page, id + 'Tail', sign * 4, sign * 5);
    await page.waitForFunction(
      ([id, v]) => document.getElementById(id + 'Range').valueAsNumber === v,
      [id, sign * 5],
    );
  }
  await dock(page, 'tail');
  await page.evaluate(() => {
    for (const id of [
      'tailToolModeAdvanced',
      'btnTailSeparateColor',
      'btnTailCurvature',
    ])
      document.getElementById(id).click();
  });
  await checkPair(page, 'propTailSeparateColorOpacity', 33, 45);
  await checkPair(page, 'propTailCurveLeftPos', 42, 62);
  await checkPair(page, 'propTailCurveBothOffset', -21, 14);
  await page.evaluate(() =>
    document.getElementById('btnTailCurveIndependentToggle').click(),
  );
  await checkPair(page, 'propTailCurveLeftOffset', -10, -15);
  await checkPair(page, 'propTailCurveRightOffset', 19, 27);
  await setValue(page, '#propTailStyle', 'cloud');
  await checkPair(page, 'propTailDots', 5, 6);
  await dock(page, 'transform');
  const size = await page.evaluate(
    () => window.SoapyPanels.debug.effects.takeProjectSnapshot().bg,
  );
  for (const [name, max] of [
    ['X', size.w],
    ['Y', size.h],
    ['W', size.w],
    ['H', size.h],
  ]) {
    const id = 'prop' + name;
    assert.equal(
      await page.getAttribute('#' + id + 'Range', 'max'),
      String(max),
    );
    await checkPair(page, id, 155, max + 100);
    assert.equal(
      await page.getAttribute('#' + id + 'Range', 'max'),
      String(max + 100),
    );
  }
  await checkPair(page, 'propX', 100, -90);
  assert.equal(await page.getAttribute('#propXRange', 'min'), '-90');
  await checkPair(page, 'propRot', -22, 33);
});

test('arrow sliders respect independent edges and point smoothing overrides', async (t) => {
  const page = await setup(t, 'arrow');
  await dock(page, 'arrow');
  await page.click('[data-arrow-edit]');
  await checkPair(page, 'arrowCurve-position', 45, 51);
  await checkPair(page, 'arrowCurve-offset', -15, 20);
  assert.equal((await selected(page)).arrowCurve.points[0].bottom, 0.2);
  await page.click('[data-arrow-field="independent"]');
  await checkPair(page, 'arrowCurve-bottom', 14, 16);
  assert.equal((await selected(page)).arrowCurve.points[0].top, 0.2);
  assert.ok(await page.isDisabled('#arrowCurve-pointSmoothingRange'));
  await page.click('[data-arrow-field="override"]');
  await checkPair(page, 'arrowCurve-pointSmoothing', 55, 65);
  assert.equal((await selected(page)).arrowCurve.points[0].smoothing, 65);
});

test('keyboard entry keeps signed and decimal values and the slider fits both layouts in each theme', async (t) => {
  const page = await setup(t);
  await dock(page, 'text');
  await page.click('#textToolModeAdvanced');
  await page.click('#btnTextSpacingToggle');
  await page.click('#btnTextShadowToggle');
  async function type(id, value) {
    const number = page.locator('#' + id);
    await number.focus();
    await number.press('Control+a');
    await number.pressSequentially(value, { delay: 65 });
    await number.press('Tab');
    assert.equal(await number.inputValue(), value);
    assert.equal(await page.inputValue('#' + id + 'Range'), value);
  }
  await type('propTextLetterSpacing', '-2.5');
  await type('propTextLineHeight', '0.85');
  await type('propTextShadowOpacity', '29');
  await dock(page, 'transform');
  await type('propW', '1800');
  await type('propY', '-120');
  await dock(page, 'text');
  await page.setViewportSize({ width: 950, height: 740 });
  for (const mode of ['modern', 'classic']) {
    if (mode === 'classic') {
      await page.click('#menu-view');
      await page.click('#mi-dock-layout-chooser');
      await page.click('[data-dock-layout-option="classic"]');
      await page.waitForFunction(
        () =>
          document.querySelector('#dockerTabs').dataset.dockLayout ===
          'classic',
      );
      if (!(await page.isVisible('#textPanel')))
        await page.click('[data-docker="text"]:visible');
    }
    const slider = page.locator('#propTextShadowOpacityRange');
    await slider.waitFor({ state: 'visible' });
    const failures = await page.evaluate(() => {
      const themes = window.SoapyPanels.ui.themes.getThemes();
      const failures = [];
      const panel = document.querySelector('#asidePanel');
      panel.style.width = '280px';
      panel.style.minWidth = '0px';
      for (const theme of themes) {
        for (const item of themes)
          document.body.classList.remove(item.className);
        document.body.classList.add(theme.className);
        document.body.classList.toggle('theme-dark', theme.mode === 'dark');
        const bounds = panel.getBoundingClientRect();
        for (const range of panel.querySelectorAll('.bubble-slider')) {
          if (!range.getClientRects().length) continue;
          const thumb = getComputedStyle(range, '::-webkit-slider-thumb');
          const r = range.getBoundingClientRect();
          const input = document
            .getElementById(range.id.slice(0, -5))
            .getBoundingClientRect();
          if (
            r.width < 60 ||
            r.left < bounds.left ||
            r.right > bounds.right ||
            input.right > bounds.right ||
            thumb.visibility !== 'visible' ||
            (r.right > input.left &&
              r.top < input.bottom &&
              r.bottom > input.top)
          )
            failures.push([
              theme.id,
              range.id,
              r.width,
              r.left,
              r.right,
              input.right,
              bounds.right,
            ]);
        }
      }
      return failures;
    });
    assert.deepEqual(failures, [], mode);
  }
});

test('geometry ranges and text shadow follow the active page across project restore', async (t) => {
  const page = await setup(t);
  await page.evaluate(async () => {
    const debug = window.SoapyPanels.debug;
    const base = debug.effects.takeProjectSnapshot();
    await debug.pages.restore({
      version: 2,
      activePageId: 'p0',
      savedStyles: [],
      pages: [0, 1].map((i) => ({
        id: 'p' + i,
        name: 'Page ' + i,
        bg: { ...structuredClone(base.bg), w: 800 + i * 200, h: 600 + i * 100 },
        bubbles: [
          {
            ...structuredClone(base.bubbles[0]),
            id: 'speech' + i,
            textShadowEnabled: true,
            textShadowOpacity: i ? 0.25 : 0.75,
          },
        ],
      })),
    });
  });
  for (const i of [0, 1, 0]) {
    await page.evaluate(async (i) => {
      const debug = window.SoapyPanels.debug;
      if (debug.pages.inspect().activeId !== 'p' + i)
        await debug.pages.activate('p' + i);
      debug.undo.selectBubble('speech' + i);
    }, i);
    await page.waitForFunction(
      (i) =>
        document.getElementById('propWRange').max === String(800 + i * 200),
      i,
    );
    assert.equal(
      await page.getAttribute('#propYRange', 'max'),
      String(600 + i * 100),
    );
    assert.equal(
      await page.inputValue('#propTextShadowOpacityRange'),
      i ? '25' : '75',
    );
  }
});
