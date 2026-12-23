const test = require('node:test');
const assert = require('node:assert/strict');
const { PNG } = require('pngjs');
const { GifReader } = require('../../app/renderer/vendor/omggif/omggif');
const {
  withApp,
  snapshot,
  setValue,
  action,
  applyHistory,
  saveReopen,
  templates,
} = require('../support/editor-coverage');
const png = (url) => PNG.sync.read(Buffer.from(url.split(',')[1], 'base64'));
async function setup(page) {
  const data = await snapshot(page);
  data.bg = {
    ...data.bg,
    w: 320,
    h: 240,
    color: '#ff0000',
    opacity: 1,
    images: [],
  };
  data.bubbles = [];
  await page.evaluate(
    (data) =>
      window.SoapyPanels.debug.pages.restore(
        JSON.parse(
          JSON.stringify({
            version: 2,
            activePageId: 'one',
            pages: [
              { id: 'one', name: 'First', ...data },
              {
                id: 'two',
                name: 'Second',
                ...data,
                bg: { ...data.bg, color: '#0000ff' },
              },
            ],
            savedStyles: [],
          }),
        ),
      ),
    data,
  );
}
async function renderFrames(page, settings, times) {
  return page.evaluate(
    async ({ settings, times }) => {
      const session =
        await window.SoapyPanels.debug.pageAnimation.createSession(settings);
      const canvas = document.createElement('canvas');
      try {
        const frames = [];
        for (const time of times) {
          await session.render(time, canvas);
          frames.push(canvas.toDataURL());
        }
        return {
          frames,
          stats: session.inspect(),
          duration: session.durationMs,
        };
      } finally {
        session.dispose();
      }
    },
    { settings, times },
  );
}
test(
  'page animation dialog, draft/apply, settings history, saved overrides and page duplication',
  { timeout: 120000 },
  async (t) => {
    await withApp(t, async (session) => {
      const { page } = session;
      await setup(page);
      await templates(page, ['speech']);
      await action(page, '#pageAnimate');
      assert.equal(
        await page.locator('#pageAnimationDialog').evaluate((el) => el.open),
        true,
      );
      assert.match(
        await page
          .locator('#sequenceFormat')
          .evaluate((el) => getComputedStyle(el).fontFamily),
        /Kalam/,
      );
      await setValue(page, '#sequenceHold', 4);
      await setValue(page, '#sequenceTransition', 'curl');
      await action(page, '#sequenceClose');
      assert.equal(
        await page.evaluate(() =>
          window.SoapyPanels.debug.pageAnimation.settings(),
        ),
        null,
      );
      await action(page, '#pageAnimate');
      await setValue(page, '#sequenceHold', 4);
      await setValue(page, '#sequenceTransition', 'curl');
      await action(page, '#sequenceApply');
      await action(page, '#sequenceClose');
      assert.equal(
        (
          await page.evaluate(() =>
            window.SoapyPanels.debug.pageAnimation.settings(),
          )
        ).holdMs,
        4000,
      );
      await applyHistory(page, 'undo');
      assert.equal(
        await page.evaluate(() =>
          window.SoapyPanels.debug.pageAnimation.settings(),
        ),
        null,
      );
      await applyHistory(page, 'redo');
      assert.equal(
        (
          await page.evaluate(() =>
            window.SoapyPanels.debug.pageAnimation.settings(),
          )
        ).transition.type,
        'curl',
      );
      await page.evaluate(() =>
        window.SoapyPanels.debug.pageAnimation.apply({
          ...window.SoapyPanels.debug.pageAnimation.settings(),
          overrides: { one: { holdMs: 7000 } },
        }),
      );
      await saveReopen(session);
      assert.equal(
        (
          await page.evaluate(() =>
            window.SoapyPanels.debug.pageAnimation.settings(),
          )
        ).overrides.one.holdMs,
        7000,
      );
      const id = await page.evaluate(() =>
        window.SoapyPanels.debug.pages.add(true),
      );
      assert.equal(
        (
          await page.evaluate(() =>
            window.SoapyPanels.debug.pageAnimation.settings(),
          )
        ).overrides[id].holdMs,
        7000,
      );
    });
  },
);
test(
  'cut, crossfade, slide and software curl render deterministic transitions and preserve the editor',
  { timeout: 120000 },
  async (t) => {
    await withApp(t, async ({ page }) => {
      await setup(page);
      const before = await snapshot(page);
      for (const type of ['fade', 'slide', 'curl'])
        for (const direction of type === 'slide'
          ? ['left', 'right', 'up', 'down']
          : ['left', 'right']) {
          const result = await renderFrames(
            page,
            {
              format: 'mp4',
              holdMs: 1000,
              transition: { type, direction, durationMs: 1000 },
            },
            [0, 1000, 1500, 2000, 1500],
          );
          assert.equal(result.duration, 3000);
          assert.ok(result.stats.decodedPages <= 2);
          const frames = result.frames.map(png);
          assert.deepEqual(frames[0].data, frames[1].data);
          assert.notDeepEqual(frames[2].data, frames[0].data);
          assert.notDeepEqual(frames[2].data, frames[3].data);
          assert.deepEqual(frames[2].data, frames[4].data);
          assert.equal(frames[0].data[0], 255);
          assert.equal(frames[3].data[2], 255);
        }
      assert.deepEqual(await snapshot(page), before);
    });
  },
);
test(
  'long GIF export streams a complete sequence, coalesces still holds and honors loop settings',
  { timeout: 120000 },
  async (t) => {
    await withApp(t, async ({ page }) => {
      await setup(page);
      const result = await page.evaluate(() =>
        window.SoapyPanels.debug.pageAnimation.exportDataUrl({
          format: 'gif',
          holdMs: 6000,
          loopBack: false,
          transition: { type: 'fade', durationMs: 500 },
        }),
      );
      assert.equal(result.durationMs, 12500);
      const bytes = Buffer.from(result.dataUrl.split(',')[1], 'base64'),
        reader = new GifReader(bytes);
      let duration = 0;
      for (let i = 0; i < reader.numFrames(); i++)
        duration += reader.frameInfo(i).delay * 10;
      assert.equal(duration, 12500);
      assert.ok(reader.numFrames() < 20);
      assert.equal(reader.loopCount(), null);
      const first = Buffer.alloc(320 * 240 * 4),
        last = Buffer.alloc(first.length);
      reader.decodeAndBlitFrameRGBA(0, first);
      reader.decodeAndBlitFrameRGBA(reader.numFrames() - 1, last);
      assert.ok(first[0] > 240);
      assert.ok(last[2] > 240);
      const loop = await page.evaluate(() =>
        window.SoapyPanels.debug.pageAnimation.exportDataUrl({
          format: 'gif',
          holdMs: 100,
          transition: { type: 'cut' },
          loopBack: true,
        }),
      );
      assert.equal(
        new GifReader(
          Buffer.from(loop.dataUrl.split(',')[1], 'base64'),
        ).loopCount(),
        0,
      );
    });
  },
);
test(
  'MP4 sequence encodes page order and its explicit duration',
  { timeout: 120000 },
  async (t) => {
    await withApp(t, async ({ page }) => {
      await setup(page);
      const result = await page.evaluate(async () => {
        const result =
          await window.SoapyPanels.debug.pageAnimation.exportDataUrl({
            format: 'mp4',
            holdMs: 500,
            transition: { type: 'curl', durationMs: 500 },
          });
        const media = await window.SoapyPanels.media.mediabunny.ensureLoaded();
        const input = new media.Input({
          source: new media.BlobSource(
            new Blob(
              [
                Uint8Array.from(atob(result.dataUrl.split(',')[1]), (c) =>
                  c.charCodeAt(0),
                ),
              ],
              { type: 'video/mp4' },
            ),
          ),
          formats: media.ALL_FORMATS,
        });
        try {
          const sink = new media.CanvasSink(await input.getPrimaryVideoTrack());
          const frames = [];
          for (const time of [0, 0.75, 1.2])
            frames.push((await sink.getCanvas(time)).canvas.toDataURL());
          return { duration: await input.computeDuration(), frames };
        } finally {
          input.dispose();
        }
      });
      assert.ok(Math.abs(result.duration - 1.5) < 0.05);
      assert.ok(png(result.frames[0]).data[0] > 240);
      assert.ok(png(result.frames[2]).data[2] > 240);
      assert.notDeepEqual(
        png(result.frames[0]).data,
        png(result.frames[1]).data,
      );
    });
  },
);
test(
  'preview pause, reverse seeking, replay and cancellation release owned resources',
  { timeout: 120000 },
  async (t) => {
    await withApp(t, async ({ page }) => {
      await setup(page);
      await action(page, '#pageAnimate');
      await action(page, '#sequencePlay');
      await page.waitForFunction(
        () => !document.querySelector('#sequenceSeek').disabled,
      );
      await setValue(page, '#sequenceSeek', 3500);
      await page.waitForFunction(
        () =>
          document.querySelector('#sequenceCanvas').dataset.timeMs === '3500',
      );
      await setValue(page, '#sequenceSeek', 500);
      await page.waitForFunction(
        () =>
          document.querySelector('#sequenceCanvas').dataset.timeMs === '500',
      );
      await page.waitForTimeout(100);
      assert.equal(await page.locator('#sequenceSeek').inputValue(), '500');
      await action(page, '#sequencePlay');
      await page.waitForFunction(
        () => Number(document.querySelector('#sequenceSeek').value) > 500,
      );
      await action(page, '#sequenceClose');
      assert.equal(
        await page.locator('#sequenceCanvas').evaluate((el) => el.width),
        0,
      );
      assert.equal(
        await page.evaluate(async () => {
          const controller = new AbortController();
          controller.abort();
          try {
            await window.SoapyPanels.debug.pageAnimation.exportDataUrl(
              { holdMs: 20000 },
              { signal: controller.signal },
            );
            return false;
          } catch (error) {
            return error.name === 'AbortError';
          }
        }),
        true,
      );
    });
  },
);

test(
  'inactive-page video decoding preserves audio during holds and silence during frozen transitions',
  { timeout: 180000 },
  async (t) => {
    await withApp(t, async ({ page }) => {
      await setup(page);
      const source = await page.evaluate(async () => {
        const m = await window.SoapyPanels.media.mediabunny.ensureLoaded(),
          target = new m.BufferTarget();
        const output = new m.Output({
          format: new m.Mp4OutputFormat({ fastStart: 'in-memory' }),
          target,
        });
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 240;
        const video = new m.CanvasSource(canvas, {
          codec: 'avc',
          bitrate: 500000,
        });
        const audio = new m.AudioSampleSource({
          codec: 'opus',
          bitrate: 128000,
        });
        output.addVideoTrack(video, { frameRate: 10 });
        output.addAudioTrack(audio);
        await output.start();
        await Promise.all([
          (async () => {
            for (let i = 0; i < 20; i++) {
              const ctx = canvas.getContext('2d');
              ctx.fillStyle = i < 10 ? '#00ff00' : '#ffff00';
              ctx.fillRect(0, 0, 320, 240);
              await video.add(i / 10, 0.1);
            }
          })(),
          (async () => {
            for (let start = 0; start < 96000; start += 4096) {
              const count = Math.min(4096, 96000 - start),
                samples = new Float32Array(count * 2);
              for (let i = 0; i < count; i++)
                samples[i] = samples[count + i] =
                  Math.sin(((start + i) / 48000) * 440 * Math.PI * 2) * 0.2;
              const sample = new m.AudioSample({
                data: samples.buffer,
                format: 'f32-planar',
                numberOfChannels: 2,
                sampleRate: 48000,
                timestamp: start / 48000,
              });
              try {
                await audio.add(sample);
              } finally {
                sample.close();
              }
            }
          })(),
        ]);
        await output.finalize();
        return await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(
            new Blob([target.buffer], { type: 'video/mp4' }),
          );
        });
      });
      await page.evaluate(
        (url) =>
          window.SoapyPanels.debug.video.addDataUrlAsBackground(url, {
            width: 320,
            height: 240,
            muted: false,
            loop: false,
          }),
        source,
      );
      await page.waitForFunction(
        () => window.SoapyPanels.debug.video.getEntries()[0]?.readyState >= 2,
      );
      await page.evaluate(() => window.SoapyPanels.debug.pages.activate('two'));
      const result = await page.evaluate(async () => {
        const value =
          await window.SoapyPanels.debug.pageAnimation.exportDataUrl({
            format: 'mp4',
            holdMs: 500,
            transition: { type: 'fade', durationMs: 500 },
          });
        const m = await window.SoapyPanels.media.mediabunny.ensureLoaded();
        const input = new m.Input({
          source: new m.BlobSource(
            new Blob(
              [
                Uint8Array.from(atob(value.dataUrl.split(',')[1]), (c) =>
                  c.charCodeAt(0),
                ),
              ],
              { type: 'video/mp4' },
            ),
          ),
          formats: m.ALL_FORMATS,
        });
        try {
          const track = await input.getPrimaryAudioTrack();
          if (!track) return { audio: false };
          const sink = new m.AudioBufferSink(track),
            sums = [0, 0, 0],
            counts = [0, 0, 0];
          for await (const frame of sink.buffers())
            for (let i = 0; i < frame.buffer.length; i++) {
              const time = frame.timestamp + i / frame.buffer.sampleRate;
              const bin =
                time > 0.1 && time < 0.4
                  ? 0
                  : time > 0.65 && time < 0.85
                    ? 1
                    : time > 1.1 && time < 1.4
                      ? 2
                      : -1;
              if (bin >= 0) {
                const sample = frame.buffer.getChannelData(0)[i];
                sums[bin] += sample * sample;
                counts[bin]++;
              }
            }
          const video = new m.CanvasSink(await input.getPrimaryVideoTrack());
          return {
            audio: true,
            rms: sums.map((sum, i) => Math.sqrt(sum / counts[i])),
            duration: await input.computeDuration(),
            frame: (await video.getCanvas(0.2)).canvas.toDataURL(),
          };
        } finally {
          input.dispose();
        }
      });
      assert.equal(result.audio, true);
      assert.ok(result.rms[0] > 0.05);
      assert.ok(result.rms[1] < 0.005);
      assert.ok(result.rms[2] < 0.005);
      assert.ok(Math.abs(result.duration - 1.5) < 0.08);
      assert.ok(png(result.frame).data[1] > 200);
      assert.equal(
        await page.evaluate(
          () => window.SoapyPanels.debug.pages.inspect().activeId,
        ),
        'two',
      );
      const gif = await page.evaluate(() =>
        window.SoapyPanels.debug.pageAnimation.exportDataUrl({
          format: 'gif',
          holdMs: 500,
          transition: { type: 'cut' },
          loopBack: false,
        }),
      );
      const reader = new GifReader(
        Buffer.from(gif.dataUrl.split(',')[1], 'base64'),
      );
      const pixels = Buffer.alloc(320 * 240 * 4);
      reader.decodeAndBlitFrameRGBA(0, pixels);
      assert.ok(pixels[1] > 200);
    });
  },
);

test(
  'GIF backgrounds and bubble clocks freeze during transitions; cancel releases decoded pages',
  { timeout: 120000 },
  async (t) => {
    await withApp(t, async ({ page }) => {
      const { gif, dataUrl } = require('../support/gif-security');
      await setup(page);
      await templates(page, ['speech']);
      await page.evaluate(
        (url) =>
          window.SoapyPanels.debug.gif.addDataUrlAsBackground(url, {
            width: 320,
            height: 240,
          }),
        dataUrl(gif({ width: 2, height: 2, frames: 2, delay: 10 })),
      );
      const data = await page.evaluate(() =>
        window.SoapyPanels.debug.pages.capture(),
      );
      data.pages[0].bubbles[0].text = 'AB';
      data.pages[0].bubbles[0].textAnimation = {
        effect: 'typewriter',
        charactersPerSecond: 2,
      };
      await page.evaluate(
        (data) => window.SoapyPanels.debug.pages.restore(data),
        JSON.parse(JSON.stringify(data)),
      );
      const before = await page.evaluate(() =>
        window.SoapyPanels.media.gif.getResourceUsage(),
      );
      const result = await page.evaluate(async () => {
        const session =
          await window.SoapyPanels.debug.pageAnimation.createSession({
            format: 'mp4',
            holdMs: 500,
            transition: { type: 'fade', durationMs: 1000 },
          });
        const canvas = document.createElement('canvas');
        try {
          await session.render(2500, canvas);
          const middle = canvas.toDataURL();
          await session.render(3000, canvas);
          const next = canvas.toDataURL();
          return {
            middle,
            next,
            outgoing: window.SoapyPanels.debug.textAnimation.renderFrame(2000),
            duration: session.durationMs,
          };
        } finally {
          session.dispose();
        }
      });
      assert.equal(result.duration, 3500);
      const middle = png(result.middle),
        outgoing = png(result.outgoing),
        next = png(result.next);
      let maxError = 0;
      for (let i = 0; i < middle.data.length; i++)
        maxError = Math.max(
          maxError,
          Math.abs(middle.data[i] - (outgoing.data[i] + next.data[i]) / 2),
        );
      assert.ok(
        maxError <= 2,
        `transition must blend frozen endpoints, maximum error ${maxError}`,
      );
      for (const format of ['gif', 'mp4']) {
        assert.equal(
          await page.evaluate(async (format) => {
            const controller = new AbortController();
            try {
              await window.SoapyPanels.debug.pageAnimation.exportDataUrl(
                { format, holdMs: 3000 },
                {
                  signal: controller.signal,
                  progress: {
                    update: (key, value) => {
                      if (value >= 0.1) controller.abort();
                    },
                  },
                },
              );
              return false;
            } catch (error) {
              return error.name === 'AbortError';
            }
          }, format),
          true,
        );
      }
      await page.waitForFunction(
        (before) =>
          JSON.stringify(window.SoapyPanels.media.gif.getResourceUsage()) ===
          JSON.stringify(before),
        before,
      );
    });
  },
);

test(
  'page animation UI writes a complete GIF through the native streamed file target',
  { timeout: 120000 },
  async (t) => {
    const fs = require('node:fs/promises'),
      path = require('node:path');
    await withApp(t, async ({ app, page, profile }) => {
      await setup(page);
      const destination = path.join(profile, 'pages.gif');
      await app.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
      }, destination);
      await action(page, '#pageAnimate');
      await setValue(page, '#sequenceHold', 6);
      await setValue(page, '#sequenceTransition', 'fade');
      await action(page, '#sequenceExport');
      let bytes;
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        try {
          bytes = await fs.readFile(destination);
          break;
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
      assert.ok(bytes, 'native export must finish');
      const reader = new GifReader(bytes);
      let time = 0;
      for (let i = 0; i < reader.numFrames(); i++)
        time += reader.frameInfo(i).delay * 10;
      assert.equal(time, 13200);
      assert.equal(reader.loopCount(), 0);
    });
  },
);
