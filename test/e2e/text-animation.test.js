const test = require('node:test');
const assert = require('node:assert/strict');
const { PNG } = require('pngjs');
const { GifReader } = require('../../app/renderer/vendor/omggif/omggif');
const { gif, dataUrl } = require('../support/gif-security');
const {
  withApp,
  templates,
  snapshot,
  selected,
  select,
  restore,
  setValue,
  action,
  applyHistory,
  saveReopen,
  exportPng,
} = require('../support/editor-coverage');

const png = (value) =>
  PNG.sync.read(
    Buffer.isBuffer(value) ? value : Buffer.from(value.split(',')[1], 'base64'),
  );
const frame = (page, time) =>
  page.evaluate(
    (time) => window.SoapyPanels.debug.textAnimation.renderFrame(time),
    time,
  );

async function setup(page, overrides = {}) {
  const { speech } = await templates(page, ['speech']);
  const data = await snapshot(page);
  data.bg.w = 400;
  data.bg.h = 240;
  data.bg.color = '#ffffff';
  data.bg.opacity = 1;
  data.bubbles = [
    {
      ...speech,
      id: 'animated',
      x: 20,
      y: 20,
      w: 360,
      h: 200,
      text: 'ABCDE',
      font: 'Arial, sans-serif',
      fontSize: 36,
      textFill: '#000000',
      textA: 1,
      textAnimation: {
        effect: 'typewriter',
        charactersPerSecond: 5,
        delayMs: 0,
      },
      ...overrides,
    },
  ];
  await restore(page, data);
  await select(page, 'animated');
  return data;
}

test(
  'typewriter UI, history, persistence, static output and preview lifecycle',
  { timeout: 120000 },
  async (t) => {
    await withApp(t, async (session) => {
      const { page } = session;
      await setup(page, { textAnimation: undefined });
      await setValue(page, '#textAnimationEffect', 'typewriter');
      assert.equal(
        (await selected(page)).textAnimation.charactersPerSecond,
        20,
      );
      await applyHistory(page, 'undo');
      assert.notEqual(
        (await selected(page)).textAnimation?.effect,
        'typewriter',
      );
      await applyHistory(page, 'redo');
      await setValue(page, '#textAnimationSpeed', 5);
      await setValue(page, '#textAnimationDelay', 0.5);
      assert.equal((await selected(page)).textAnimation.delayMs, 500);
      const full = await exportPng(page);
      assert.deepEqual(png(await frame(page, 2000)).data, full.data);
      assert.notDeepEqual(png(await frame(page, 0)).data, full.data);
      const before = await snapshot(page);
      await action(page, '#textAnimationPreview');
      await page.waitForFunction(
        () => document.querySelector('#textAnimationCanvas').width === 400,
      );
      await page.keyboard.press('Control+z');
      await page.keyboard.press('Delete');
      await page.keyboard.press('Tab');
      assert.equal(
        await page.evaluate(() =>
          document
            .querySelector('#textAnimationDialog')
            .contains(document.activeElement),
        ),
        true,
      );
      assert.deepEqual((await snapshot(page)).bubbles, before.bubbles);
      await action(page, '#textAnimationReplay');
      await page.keyboard.press('Escape');
      assert.equal(
        await page.locator('#textAnimationDialog').evaluate((el) => el.open),
        false,
      );
      assert.deepEqual((await snapshot(page)).bubbles, before.bubbles);
      assert.deepEqual((await exportPng(page)).data, full.data);
      await saveReopen(session);
      assert.deepEqual(
        (await snapshot(page)).bubbles[0].textAnimation,
        before.bubbles[0].textAnimation,
      );
      await select(page, 'animated');
      await setValue(page, '#textAnimationDelay', 10);
      assert.equal(
        await page.locator('#textAnimationWarning').evaluate((el) => el.hidden),
        false,
      );
      const spec = await page.evaluate(() =>
        window.SoapyPanels.debug.textAnimation.gifSpec(),
      );
      assert.equal(spec.durationMs, 10000);
      assert.equal(spec.frameCount, 120);
    });
  },
);

test(
  'real GIF and MP4 frames reveal progressively and finish with the static rendering',
  { timeout: 180000 },
  async (t) => {
    await withApp(t, async ({ page }) => {
      await setup(page);
      const empty = png(await frame(page, 0));
      const partial = png(await frame(page, 500));
      const complete = png(await frame(page, 1500));
      assert.notDeepEqual(partial.data, empty.data);
      assert.notDeepEqual(partial.data, complete.data);
      assert.deepEqual(complete.data, (await exportPng(page)).data);
      const result = await page.evaluate(() =>
        window.SoapyPanels.debug.gif.exportDataUrl(),
      );
      const reader = new GifReader(
        Buffer.from(result.dataUrl.split(',')[1], 'base64'),
      );
      assert.ok(reader.numFrames() > 1);
      let gifDuration = 0;
      for (let i = 0; i < reader.numFrames(); i++)
        gifDuration += reader.frameInfo(i).delay * 10;
      assert.equal(
        gifDuration,
        2000,
        'GIF centisecond delays preserve typing time',
      );
      const pixels = (index) => {
        const out = Buffer.alloc(reader.width * reader.height * 4);
        reader.decodeAndBlitFrameRGBA(index, out);
        return out;
      };
      assert.notDeepEqual(pixels(0), pixels(6));
      assert.notDeepEqual(pixels(6), pixels(reader.numFrames() - 1));
      // Decode the encoded MP4 with the bundled media library, including its final frame.
      const decoded = await page.evaluate(async () => {
        const result = await window.SoapyPanels.debug.video.exportMp4DataUrl({
          fps: 30,
        });
        const media = await window.SoapyPanels.media.mediabunny.ensureLoaded();
        const input = new media.Input({
          source: new media.BlobSource(
            new Blob(
              [
                Uint8Array.from(atob(result.dataUrl.split(',')[1]), (char) =>
                  char.charCodeAt(0),
                ),
              ],
              { type: 'video/mp4' },
            ),
          ),
          formats: media.ALL_FORMATS,
        });
        try {
          const track = await input.getPrimaryVideoTrack();
          const sink = new media.CanvasSink(track);
          const frames = [];
          for (const time of [0, 0.5, 1.5]) {
            const frame = await sink.getCanvas(time);
            frames.push(frame.canvas.toDataURL('image/png'));
          }
          return { duration: await input.computeDuration(), frames };
        } finally {
          input.dispose();
        }
      });
      assert.ok(Math.abs(decoded.duration - 2) < 0.05);
      const mp4 = decoded.frames.map(png);
      assert.notDeepEqual(mp4[0].data, mp4[1].data);
      assert.notDeepEqual(mp4[1].data, mp4[2].data);
      for (let i = 0; i < mp4.length; i++) {
        const expected = [empty, partial, complete][i].data;
        let error = 0;
        for (let j = 0; j < expected.length; j += 4)
          error += Math.abs(mp4[i].data[j] - expected[j]);
        assert.ok(
          error / (expected.length / 4) < 5,
          'decoded MP4 matches the compositor within codec tolerance',
        );
      }
    });
  },
);

test(
  'alignment, Unicode, vertical text, decorations and masks keep their completed layout',
  { timeout: 120000 },
  async (t) => {
    await withApp(t, async ({ page }) => {
      const data = await setup(page);
      const base = data.bubbles[0];
      const variants = [
        { align: 'left', text: 'ABCDE\nFGHIJ' },
        { align: 'center', text: 'ABCDE\nFGHIJ' },
        { align: 'right', text: 'ABCDE\nFGHIJ' },
        {
          align: 'justify',
          text: 'AB CD EF GH IJ KL MN OP QR ST UV WX YZ',
          w: 220,
        },
        { text: 'e\u0301 👩‍👩‍👧‍👦 日本語' },
        { text: 'ABCDE', textVertical: true, fontSize: 24 },
        { text: 'ABCDE', textRot: 25, rot: 10, isTextOnly: true },
        {
          text: 'ABCDE',
          textStrokeW: 3,
          textStrokeOpacity: 1,
          textStroke: '#ff0000',
          textShadowEnabled: true,
          textShadowColor: '#0000ff',
          textShadowOpacity: 0.7,
          textShadowDistance: 5,
          textShadowAngle: 45,
          textHighlight: '#ffff00',
          textHighlightOpacity: 0.6,
          textUnderline: true,
          textStrike: true,
        },
        {
          text: 'ABCDE',
          textSpacingEnabled: true,
          textLetterSpacing: 4,
          paintMask: {
            strokes: [
              {
                size: 0.05,
                strength: 1,
                color: '#ff0000',
                points: [{ nx: 0.1, ny: 0.8 }],
              },
            ],
          },
          eraseMask: {
            strokes: [
              {
                size: 0.05,
                strength: 1,
                points: [
                  { nx: 0.1, ny: 0.1 },
                  { nx: 0.2, ny: 0.2 },
                ],
              },
            ],
          },
        },
      ];
      for (const variant of variants) {
        data.bubbles = [{ ...base, ...variant }];
        await restore(page, data);
        const blank = png(await frame(page, 0));
        const partial = png(await frame(page, 400));
        const full = png(await frame(page, 100000));
        assert.deepEqual(
          full.data,
          (await exportPng(page)).data,
          JSON.stringify(variant),
        );
        let visible = 0,
          displaced = 0;
        for (let i = 0; i < partial.data.length; i += 4) {
          const differs = (a, b) =>
            Math.max(
              ...[0, 1, 2, 3].map((k) => Math.abs(a[i + k] - b[i + k])),
            ) > 12;
          if (!differs(partial.data, blank.data)) continue;
          visible++;
          if (!differs(full.data, blank.data)) displaced++;
        }
        assert.ok(
          visible > 0,
          'prefix must be visible: ' + JSON.stringify(variant),
        );
        assert.ok(
          displaced / visible < 0.03,
          'revealed text stays in its final position: ' +
            JSON.stringify(variant),
        );
      }
    });
  },
);

test(
  'staggered merged bubbles, duplication, copy/paste and page changes preserve animation',
  { timeout: 120000 },
  async (t) => {
    await withApp(t, async ({ page }) => {
      const data = await setup(page, {
        x: 20,
        w: 200,
        mergedWith: ['second'],
        mergeStyle: 'merge2',
      });
      data.bubbles.push({
        ...structuredClone(data.bubbles[0]),
        id: 'second',
        x: 180,
        mergedWith: ['animated'],
        text: 'FGHIJ',
        textAnimation: {
          effect: 'typewriter',
          charactersPerSecond: 5,
          delayMs: 1000,
        },
      });
      await restore(page, data);
      await select(page, 'animated');
      assert.notDeepEqual(
        png(await frame(page, 1000)).data,
        png(await frame(page, 2000)).data,
      );
      assert.deepEqual(
        png(await frame(page, 3000)).data,
        (await exportPng(page)).data,
      );
      const originals = (await snapshot(page)).bubbles;
      await action(page, '#btnDuplicate');
      assert.deepEqual(
        (await snapshot(page)).bubbles.slice(2).map((b) => b.textAnimation),
        originals.map((b) => b.textAnimation),
      );
      await page.click('#menu-edit');
      await page.click('#mi-copy');
      await page.click('#menu-edit');
      await page.click('#mi-paste');
      assert.deepEqual(
        (await snapshot(page)).bubbles.slice(-2).map((b) => b.textAnimation),
        originals.map((b) => b.textAnimation),
      );
      const before = (await snapshot(page)).bubbles.map((b) => b.textAnimation);
      await page.evaluate(() => window.SoapyPanels.debug.pages.add(true));
      assert.deepEqual(
        (await snapshot(page)).bubbles.map((b) => b.textAnimation),
        before,
      );
      await select(page, (await snapshot(page)).bubbles[0].id);
      await action(page, '#textAnimationPreview');
      await page.waitForFunction(
        () => document.querySelector('#textAnimationCanvas').width > 1,
      );
      await page.evaluate(() => window.SoapyPanels.debug.pages.add(false));
      await page.waitForFunction(
        () => !document.querySelector('#textAnimationDialog').open,
      );
      assert.equal((await snapshot(page)).bubbles.length, 0);
    });
  },
);

test(
  'GIF backgrounds extend for typing and cancellation releases export and preview resources',
  { timeout: 120000 },
  async (t) => {
    await withApp(t, async ({ page }) => {
      await setup(page, {
        textAnimation: {
          effect: 'typewriter',
          charactersPerSecond: 2,
          delayMs: 0,
        },
      });
      await page.evaluate(
        (url) =>
          window.SoapyPanels.debug.gif.addDataUrlAsBackground(url, {
            width: 400,
            height: 240,
          }),
        dataUrl(gif()),
      );
      await select(page, 'animated');
      const spec = await page.evaluate(() =>
        window.SoapyPanels.debug.textAnimation.gifSpec(),
      );
      assert.equal(spec.durationMs, 3500);
      const usage = () =>
        page.evaluate(() => window.SoapyPanels.media.gif.getResourceUsage());
      const before = await usage();
      const result = await page.evaluate(() =>
        window.SoapyPanels.debug.gif.exportDataUrl(),
      );
      assert.equal(result.durationMs, 3500);
      for (const kind of ['gif', 'mp4']) {
        const canceled = await page.evaluate(async (kind) => {
          const controller = new AbortController();
          const promise =
            kind === 'gif'
              ? window.SoapyPanels.debug.gif.exportDataUrl({
                  signal: controller.signal,
                })
              : window.SoapyPanels.debug.video.exportMp4DataUrl({
                  signal: controller.signal,
                });
          setTimeout(() => controller.abort(), 10);
          try {
            await promise;
            return false;
          } catch (error) {
            return error.name === 'AbortError';
          }
        }, kind);
        assert.equal(canceled, true);
      }
      await action(page, '#textAnimationPreview');
      await page.waitForFunction(
        () => document.querySelector('#textAnimationCanvas').width === 400,
      );
      await action(page, '#textAnimationClose');
      await page.waitForFunction(
        (before) =>
          JSON.stringify(window.SoapyPanels.media.gif.getResourceUsage()) ===
          JSON.stringify(before),
        before,
      );
      assert.deepEqual(await usage(), before);
      assert.equal((await snapshot(page)).bubbles[0].text, 'ABCDE');
    });
  },
);

test(
  'video preview uses independent decoding and preserves the editor playback position',
  { timeout: 120000 },
  async (t) => {
    await withApp(t, async ({ page }) => {
      await setup(page, { textAnimation: undefined });
      const source = await page.evaluate(() =>
        window.SoapyPanels.debug.video.exportMp4DataUrl({
          stillDurationMs: 500,
        }),
      );
      await setup(page, {
        textAnimation: {
          effect: 'typewriter',
          charactersPerSecond: 2,
          delayMs: 0,
        },
      });
      await page.evaluate(
        (url) =>
          window.SoapyPanels.debug.video.addDataUrlAsBackground(url, {
            width: 400,
            height: 240,
            muted: true,
            loop: false,
          }),
        source.dataUrl,
      );
      await page.waitForFunction(
        () => window.SoapyPanels.debug.video.getEntries()[0]?.readyState >= 2,
      );
      await select(page, 'animated');
      const before = await page.evaluate(() =>
        window.SoapyPanels.debug.video.getEntries(),
      );
      await action(page, '#textAnimationPreview');
      await page.waitForFunction(
        () => document.querySelector('#textAnimationCanvas').width === 400,
      );
      assert.match(
        await page.locator('#textAnimationStatus').textContent(),
        /Silent preview/,
      );
      await action(page, '#textAnimationClose');
      const after = await page.evaluate(() =>
        window.SoapyPanels.debug.video.getEntries(),
      );
      assert.equal(after[0].paused, before[0].paused);
      assert.equal(after[0].muted, before[0].muted);
      assert.ok(Math.abs(after[0].currentTime - before[0].currentTime) < 0.01);
      const duration = await page.evaluate(async () => {
        const exported =
          await window.SoapyPanels.debug.video.exportMp4DataUrl();
        const media = await window.SoapyPanels.media.mediabunny.ensureLoaded();
        const input = new media.Input({
          formats: media.ALL_FORMATS,
          source: new media.BlobSource(
            new Blob(
              [
                Uint8Array.from(atob(exported.dataUrl.split(',')[1]), (char) =>
                  char.charCodeAt(0),
                ),
              ],
              { type: 'video/mp4' },
            ),
          ),
        });
        try {
          return await input.computeDuration();
        } finally {
          input.dispose();
        }
      });
      assert.ok(
        Math.abs(duration - 3.5) < 0.05,
        'typing extends the half-second background video',
      );
    });
  },
);

test(
  'advanced controls, page repetitions, history, duplication and saved dialogue references',
  { timeout: 120000 },
  async (t) => {
    await withApp(t, async (session) => {
      const { page } = session;
      const data = await setup(page);
      data.bubbles.push({
        ...structuredClone(data.bubbles[0]),
        id: 'reply',
        text: 'Reply',
        x: 190,
        w: 180,
      });
      data.bubbles[0].w = 180;
      await restore(page, data);
      await select(page, 'reply');
      await page.locator('#textAnimationAdvanced').evaluate((el) => {
        el.open = true;
      });
      await setValue(page, '#textAnimationAfter', 'animated');
      await setValue(page, '#textAnimationEntrance', 'fade');
      await setValue(page, '#textAnimationFadeIn', 0.5);
      await setValue(page, '#textAnimationHold', 0.3);
      await action(page, '#textAnimationErase');
      await setValue(page, '#textAnimationEraseSpeed', 10);
      await setValue(page, '#textAnimationExit', 'fade');
      await setValue(page, '#textAnimationFadeOut', 0.4);
      await setValue(page, '#textAnimationRepeats', 3);
      assert.equal((await snapshot(page)).animationPlayback.repeatCount, 3);
      await applyHistory(page, 'undo');
      assert.equal(
        (await snapshot(page)).animationPlayback?.repeatCount || 1,
        1,
      );
      await applyHistory(page, 'redo');
      await setValue(page, '#textAnimationRepeatDelay', 0.2);
      const saved = await snapshot(page);
      assert.equal(
        saved.bubbles[1].textAnimation.startAfterBubbleId,
        'animated',
      );
      assert.equal(saved.bubbles[1].textAnimation.erase, true);
      assert.deepEqual(saved.animationPlayback, {
        repeatCount: 3,
        repeatDelayMs: 200,
      });
      // A dependent bubble cannot be selected as its predecessor's parent.
      await select(page, 'animated');
      assert.equal(
        await page.locator('#textAnimationAfter option[value="reply"]').count(),
        0,
      );
      await saveReopen(session);
      assert.deepEqual(
        (await snapshot(page)).animationPlayback,
        saved.animationPlayback,
      );
      assert.deepEqual(
        (await snapshot(page)).bubbles.map((b) => b.textAnimation),
        saved.bubbles.map((b) => b.textAnimation),
      );
      await page.evaluate(() => window.SoapyPanels.debug.pages.add(true));
      const duplicated = await snapshot(page);
      assert.deepEqual(duplicated.animationPlayback, saved.animationPlayback);
      assert.equal(
        duplicated.bubbles[1].textAnimation.startAfterBubbleId,
        duplicated.bubbles[0].id,
      );
      assert.notEqual(duplicated.bubbles[0].id, 'animated');
      await page.evaluate(() => window.SoapyPanels.debug.pages.add(false));
      assert.equal(
        (await snapshot(page)).animationPlayback?.repeatCount || 1,
        1,
      );
    });
  },
);

test(
  'whole bubble fades, reverse erasing and repeated GIF/MP4 frames follow the shared timeline',
  { timeout: 180000 },
  async (t) => {
    await withApp(t, async ({ page }) => {
      const data = await setup(page, {
        text: 'AB',
        fill: '#ff0000',
        fillA: 1,
        textAnimation: {
          effect: 'typewriter',
          charactersPerSecond: 4,
          delayMs: 0,
          entrance: 'fade',
          fadeInMs: 400,
          holdMs: 200,
          erase: true,
          eraseCharactersPerSecond: 4,
          exit: 'fade',
          fadeOutMs: 400,
        },
      });
      data.animationPlayback = { repeatCount: 2, repeatDelayMs: 200 };
      await restore(page, data);
      const stored = await snapshot(page);
      const blank = png(await frame(page, 0));
      const half = png(await frame(page, 200));
      const body = png(await frame(page, 400));
      assert.notDeepEqual(half.data, blank.data);
      assert.notDeepEqual(half.data, body.data);
      const center = (120 * 400 + 200) * 4;
      for (let c = 0; c < 3; c++)
        assert.ok(
          Math.abs(
            half.data[center + c] -
              (blank.data[center + c] + body.data[center + c]) / 2,
          ) <= 2,
        );
      assert.deepEqual(png(await frame(page, 2000)).data, blank.data);
      assert.deepEqual(png(await frame(page, 2199)).data, blank.data);
      assert.deepEqual(png(await frame(page, 2400)).data, half.data);
      assert.deepEqual(png(await frame(page, 4200)).data, blank.data);
      assert.deepEqual(
        png(await frame(page, 900)).data,
        (await exportPng(page)).data,
      );
      assert.deepEqual(png(await frame(page, 1600)).data, body.data);
      assert.deepEqual((await snapshot(page)).bubbles, stored.bubbles);
      const result = await page.evaluate(() =>
        window.SoapyPanels.debug.gif.exportDataUrl(),
      );
      const reader = new GifReader(
        Buffer.from(result.dataUrl.split(',')[1], 'base64'),
      );
      let duration = 0;
      for (let i = 0; i < reader.numFrames(); i++)
        duration += reader.frameInfo(i).delay * 10;
      assert.equal(duration, 4200);
      const gifAt = (time) => {
        let elapsed = 0,
          index = 0;
        while (
          index + 1 < reader.numFrames() &&
          elapsed + reader.frameInfo(index).delay * 10 <= time
        ) {
          elapsed += reader.frameInfo(index++).delay * 10;
        }
        const rgba = Buffer.alloc(reader.width * reader.height * 4);
        reader.decodeAndBlitFrameRGBA(index, rgba);
        return rgba;
      };
      assert.deepEqual(gifAt(0), gifAt(2050));
      assert.notDeepEqual(gifAt(0), gifAt(1000));
      const mp4 = await page.evaluate(async () => {
        const result = await window.SoapyPanels.debug.video.exportMp4DataUrl({
          fps: 10,
          includeAudio: false,
        });
        const media = await window.SoapyPanels.media.mediabunny.ensureLoaded();
        const input = new media.Input({
          source: new media.BlobSource(
            new Blob(
              [
                Uint8Array.from(atob(result.dataUrl.split(',')[1]), (char) =>
                  char.charCodeAt(0),
                ),
              ],
              { type: 'video/mp4' },
            ),
          ),
          formats: media.ALL_FORMATS,
        });
        try {
          const duration = await input.computeDuration();
          const sink = new media.CanvasSink(await input.getPrimaryVideoTrack());
          const frames = [];
          for (const time of [0, 1, 2.1, 3.2]) {
            const sample = await sink.getCanvas(time);
            frames.push(sample.canvas.toDataURL());
          }
          return { duration, frames };
        } finally {
          input.dispose();
        }
      });
      assert.ok(Math.abs(mp4.duration - 4.2) < 0.15);
      const a = png(mp4.frames[0]),
        b = png(mp4.frames[1]),
        gap = png(mp4.frames[2]),
        repeat = png(mp4.frames[3]);
      assert.notDeepEqual(a.data, b.data);
      assert.notDeepEqual(gap.data, repeat.data);
    });
  },
);

test(
  'Kalam animation controls and pause, reverse seek, resume and replay leave artwork untouched',
  { timeout: 120000 },
  async (t) => {
    await withApp(t, async ({ page }) => {
      const data = await setup(page, {
        textAnimation: {
          effect: 'typewriter',
          charactersPerSecond: 2,
          delayMs: 500,
          entrance: 'instant',
        },
      });
      await page.evaluate(() => document.fonts.load('16px Kalam'));
      assert.equal(
        await page.evaluate(() =>
          Array.from(document.fonts).some(
            (face) =>
              face.family.replaceAll('"', '') === 'Kalam' &&
              face.status === 'loaded',
          ),
        ),
        true,
      );
      for (const selector of [
        '.text-animation-controls',
        '#textAnimationEffect',
        '#textAnimationHold',
        '#textAnimationPreview',
        '#textAnimationDialog',
        '#textAnimationPause',
      ]) {
        assert.match(
          await page
            .locator(selector)
            .evaluate((el) => getComputedStyle(el).fontFamily),
          /Kalam/,
        );
      }
      const stored = await snapshot(page);
      await action(page, '#textAnimationPreview');
      await page.waitForFunction(
        () => !document.querySelector('#textAnimationPause').disabled,
      );
      await action(page, '#textAnimationPause');
      const seekTo = async (time) => {
        await setValue(page, '#textAnimationSeek', time);
        await page.waitForFunction(
          (time) =>
            document.querySelector('#textAnimationCanvas').dataset.timeMs ===
            String(time),
          time,
        );
        return page
          .locator('#textAnimationCanvas')
          .evaluate((el) => el.toDataURL());
      };
      const later = await seekTo(3000);
      const earlier = await seekTo(700);
      assert.notDeepEqual(png(later).data, png(earlier).data);
      assert.deepEqual(png(earlier).data, png(await frame(page, 700)).data);
      await page.waitForTimeout(150);
      assert.equal(
        await page.locator('#textAnimationSeek').inputValue(),
        '700',
      );
      await action(page, '#textAnimationPause');
      await page.waitForFunction(
        () => Number(document.querySelector('#textAnimationSeek').value) > 700,
      );
      await seekTo(3000);
      await action(page, '#textAnimationReplay');
      await page.waitForFunction(
        () =>
          Number(
            document.querySelector('#textAnimationCanvas').dataset.timeMs,
          ) < 500,
      );
      await action(page, '#textAnimationClose');
      assert.deepEqual((await snapshot(page)).bubbles, stored.bubbles);
      assert.equal(
        (await snapshot(page)).bubbles[0].font,
        data.bubbles[0].font,
      );
    });
  },
);

test(
  'hidden and fading merged members rebuild the visible union without changing saved geometry',
  { timeout: 120000 },
  async (t) => {
    await withApp(t, async ({ page }) => {
      const data = await setup(page, {
        x: 20,
        w: 200,
        text: 'AB',
        mergedWith: ['second'],
        mergeStyle: 'merge2',
      });
      data.bubbles.push({
        ...structuredClone(data.bubbles[0]),
        id: 'second',
        x: 180,
        text: 'CD',
        mergedWith: ['animated'],
        textAnimation: {
          effect: 'typewriter',
          charactersPerSecond: 5,
          delayMs: 1000,
          entrance: 'fade',
          fadeInMs: 400,
        },
      });
      await restore(page, data);
      const before = await snapshot(page);
      const hidden = png(await frame(page, 900));
      const fading = png(await frame(page, 1200));
      const complete = png(await frame(page, 2000));
      assert.notDeepEqual(fading.data, hidden.data);
      assert.notDeepEqual(fading.data, complete.data);
      assert.deepEqual(complete.data, (await exportPng(page)).data);
      assert.deepEqual((await snapshot(page)).bubbles, before.bubbles);
      const isolated = structuredClone(before);
      isolated.bubbles = [isolated.bubbles[0]];
      isolated.bubbles[0].mergedWith = [];
      await restore(page, isolated);
      assert.deepEqual(hidden.data, (await exportPng(page)).data);
    });
  },
);
