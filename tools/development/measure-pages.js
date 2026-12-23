#!/usr/bin/env node
// node tools/development/measure-pages.js --app-root=... --counts=1,10,50 --runs=3 --soak-seconds=300
const { _electron: electron } = require('playwright');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { sanitizeElectronEnvironment } = require('./start-electron');
const {
  dismissStartupOverlays,
  closeTestApp,
} = require('../../test/support/electron-app');
const { makeGif } = require('../../test/support/filter-preview');
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')),
);
const root = path.resolve(args['app-root'] || path.join(__dirname, '../..'));
const counts = (args.counts || '1,10,50').split(',').map(Number);
const contentKinds = args.content === 'animated' ? [true] : args.content === 'static' ? [false] : [false, true];
const runs = Number(args.runs || 3);
const continuous = ['continuous', 'horizontal'].includes(args.layout);
const report = {
  cpu: os.cpus()[0].model,
  memoryGiB: os.totalmem() / 2 ** 30,
  platform: process.platform,
  root,
  layout: args.layout || "single",
  direction: args.direction || "rtl",
  navigator: args.navigator || "hidden",
  focused: args["navigator-focused"] === "1",
  switchFocused: args["switch-focused"] === "1",
  cases: [],
};
const stats = (values) => {
  const a = [...values].sort((a, b) => a - b);
  return {
    n: a.length,
    median: a[Math.floor(a.length / 2)],
    p95: a[Math.min(a.length - 1, Math.floor(a.length * 0.95))],
    max: a.at(-1),
  };
};
async function run(count, animated, runIndex) {
  let session;
  const result = { count, animated, run: runIndex };
  report.cases.push(result);
  try {
    const sourceHash = createHash('sha256');
    for (const file of ['app/renderer/src/boot.js', 'app/renderer/src/project/pages.js', 'app/renderer/src/project/continuous-pages.js', 'app/renderer/src/project/page-previews.js', 'app/renderer/src/project/pages-ui.js', 'app/renderer/styles/main.css', 'app/renderer/index.html']) {
      try { sourceHash.update(await fs.readFile(path.join(root, file))); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    result.sourceHash = sourceHash.digest('hex');
    const profile = await fs.mkdtemp(
      path.join(os.tmpdir(), 'soapy-pages-bench-'),
    );
    const projectPath = path.join(profile, 'benchmark.soapy');
    const app = await electron.launch({
      args: [
        path.join(root, 'test/support/recovery-launch.js'),
        '--no-sandbox',
      ],
      env: sanitizeElectronEnvironment({ SOAPY_TEST_PROFILE: profile }),
    });
    let stderr = '';
    app.process().stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-12000);
    });
    app.process().on('exit', (code, signal) => {
      result.processExit = { code, signal };
    });
    const page = await app.firstWindow();
    page.on('crash', () => {
      result.rendererCrashed = true;
    });
    result.pageErrors = [];
    page.on('pageerror', (error) => result.pageErrors.push(error.message));
    result.getStderr = () => stderr;
    session = { app, page, profile, ownedProfile: true };
    await page.waitForFunction(() => window.SoapyPanels?.debug?.effects, null, {
      timeout: 45000,
    });
    await page.exposeFunction('__benchWrite', (text) =>
      fs.writeFile(projectPath, text),
    );
    await page.exposeFunction('__benchRead', () =>
      fs.readFile(projectPath, 'utf8'),
    );
    await dismissStartupOverlays(page);
    await page.evaluate(() => window.SoapyPanels.debug.recovery.ready());
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(1440, 1000),
    );
    report.runtime = await app.evaluate(() => process.versions);
    result.display = await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
      dpr: devicePixelRatio,
    }));
    await page.evaluate(() =>
      document
        .querySelector('.add-bubble-option[data-bubble-type="speech"]')
        .click(),
    );
    const fixture = await page.evaluate(
      ({ count, gif }) => {
        const template =
          window.SoapyPanels.debug.undo.captureState().bubbles[0];
        const pages = Array.from({ length: count }, (_, p) => {
          const images = Array.from({ length: 2 }, (_, i) => {
            const c = document.createElement('canvas');
            c.width = 1920;
            c.height = 1080;
            const x = c.getContext('2d');
            const g = x.createLinearGradient(0, 0, 1920, 1080);
            g.addColorStop(0, `hsl(${p * 7 + i * 55},60%,40%)`);
            g.addColorStop(1, '#eeeeff');
            x.fillStyle = g;
            x.fillRect(0, 0, 1920, 1080);
            x.fillStyle = '#fff';
            x.font = '80px sans-serif';
            x.fillText(`Page ${p} image ${i}`, 200, 500);
            const src = c.toDataURL('image/jpeg', 0.8);
            c.width = c.height = 0;
            return {
              id: `p${p}-i${i}`,
              src,
              name: 'Fixture',
              naturalWidth: 1920,
              naturalHeight: 1080,
              width: 960,
              height: 540,
              x: i * 960,
              y: 450,
              opacity: 1,
              rot: 0,
              ...(i === 0
                ? { colorEffect: { type: 'grayscale', amount: 0.5 } }
                : {}),
            };
          });
          if (gif)
            images.push({
              id: `p${p}-gif`,
              src: gif,
              mediaKind: 'gif',
              mimeType: 'image/gif',
              naturalWidth: 3,
              naturalHeight: 2,
              width: 120,
              height: 80,
              x: 0,
              y: 0,
              opacity: 1,
            });
          return {
            id: `page-${p}`,
            name: `Page ${p + 1}`,
            bg: {
              w: 1920,
              h: 1080,
              color: '#fff',
              opacity: 1,
              images,
              paintMask: {
                strokes: [
                  {
                    size: 25,
                    strength: 1,
                    color: '#ff2d55',
                    points: [
                      { nx: 0.1, ny: 0.1 },
                      { nx: 0.2, ny: 0.2 },
                    ],
                  },
                ],
              },
            },
            bubbles: Array.from({ length: 20 }, (_, i) => ({
              ...JSON.parse(JSON.stringify(template)),
              id: `p${p}-b${i}`,
              x: 100 + (i % 5) * 340,
              y: 100 + Math.floor(i / 5) * 200,
              w: 240,
              h: 120,
              text: `Bubble ${i}`,
            })),
          };
        });
        return {
          version: 2,
          activePageId: pages[0].id,
          pages,
          savedStyles: [],
        };
      },
      { count, gif: animated ? makeGif() : null },
    );
    const multi = await page.evaluate(() => !!window.SoapyPanels.debug.pages);
    if (!multi && count !== 1) throw Error('Baseline supports one page only');
    const input = multi ? fixture : { ...fixture.pages[0], savedStyles: [] };
    const start = Date.now();
    await page.evaluate(
      (d) => window.SoapyPanels.debug.effects.restoreProject(d),
      input,
    );
    result.restoreMs = Date.now() - start;
    if (continuous) await page.evaluate(({layout,direction}) => { const pages = window.SoapyPanels.debug.pages; if(pages.direction) pages.direction(direction); pages.layout(layout); }, {layout:args.layout,direction:args.direction || 'rtl'});
    if (args.navigator && args.navigator !== 'hidden') await page.evaluate(value=>window.SoapyPanels.debug.pages.presentation(value),args.navigator);
    await page.waitForTimeout(2000);
    if (report.switchFocused) {
      if (args.layout !== 'continuous' || !args.navigator || args.navigator === 'hidden')
        throw Error('Use --layout=continuous --navigator=filmstrip for switch measurements');
      const samples = await page.evaluate(async count => {
        const pages = window.SoapyPanels.debug.pages;
        const frame = () => new Promise(requestAnimationFrame);
        const visual = [], activation = [], scrolling = [];
        if (count > 1) {
          for (let i = 0; i < 18; i++) {
            const id = 'page-' + (1 - i % 2);
            const button = document.querySelector('#pageTabs button[data-page-id="' + id + '"]');
            const start = performance.now();
            button.click();
            let first;
            do {
              await frame();
              const elapsed = performance.now() - start;
              if (elapsed > 5000) throw Error('Navigation timed out ' + id);
              const state = pages.inspect();
              const preview = document.querySelector('.continuous-page[data-page-id="' + id + '"] canvas, .page-switch-preview[data-page-id="' + id + '"]');
              if (first == null && (preview || state.activeId === id)) first = elapsed;
              if (!state.busy && state.activeId === id) break;
            } while (true);
            if (i >= 2) {
              visual.push(first);
              activation.push(performance.now() - start);
            }
            await frame();
          }
        }
        await new Promise(resolve => setTimeout(resolve, 500));
        let previous = performance.now();
        for (let i = 0; i < 120; i++) {
          const offset = (i < 60 ? i : 120 - i) * 12;
          pages.scroll(0, offset);
          await frame();
          const now = performance.now();
          scrolling.push(now - previous);
          previous = now;
        }
        return {visual, activation, scrolling};
      }, count);
      for (const [key, values] of Object.entries(samples)) result[key] = stats(values);
      await measureSoak();
      return;
    }
    if (args['ruler-only'] === '1') {
      result.rulers = await require('./measure-rulers').measureRulers(page);
      return;
    }
    result.typingMs = stats(
      await page.evaluate(async () => {
        window.SoapyPanels.debug.undo.selectBubble('p0-b0');
        const values = [];
        const input = document.querySelector('#propText');
        for (let i = 0; i < 90; i++) {
          const t = performance.now();
          input.value = 'Benchmark ' + i;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          await new Promise(requestAnimationFrame);
          values.push(performance.now() - t);
        }
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return values;
      }),
    );
    const position = await page.evaluate(() => {
      const r = document.querySelector('#stage').getBoundingClientRect();
      return {
        x: r.left + (200 * r.width) / 1920,
        y: r.top + (160 * r.height) / 1080,
      };
    });
    await page.mouse.move(position.x, position.y);
    await page.mouse.down();
    const drag = [];
    for (let i = 0; i < 45; i++) {
      const t = Date.now();
      await page.mouse.move(position.x + i, position.y + i / 2);
      await page.evaluate(() => new Promise(requestAnimationFrame));
      drag.push(Date.now() - t);
    }
    await page.mouse.up();
    result.dragRoundTripMs = stats(drag);
    const pan = [];
    for (let i = 0; i < 30; i++) {
      const t = Date.now();
      await page.mouse.wheel(i % 2 ? 40 : -40, i % 2 ? 40 : -40);
      await page.evaluate(() => new Promise(requestAnimationFrame));
      pan.push(Date.now() - t);
    }
    result.panRoundTripMs = stats(pan);
    if (multi && count > 1) {
      const first = [],
        warm = [];
      for (let i = 1; i < (args['navigator-focused'] === '1' ? Math.min(count,5) : count); i++) {
        const t = Date.now();
        await page.evaluate(
          (id) => window.SoapyPanels.debug.pages.activate(id),
          fixture.pages[i].id,
        );
        await page.evaluate(() => new Promise(requestAnimationFrame));
        first.push(Date.now() - t);
      }
      for (let i = 0; i < (args['navigator-focused'] === '1' ? 10 : 20); i++) {
        const t = Date.now();
        await page.evaluate(
          (id) => window.SoapyPanels.debug.pages.activate(id),
          fixture.pages[i % count].id,
        );
        await page.evaluate(() => new Promise(requestAnimationFrame));
        warm.push(Date.now() - t);
      }
      result.firstActivationMs = stats(first);
      result.repeatedActivationMs = stats(warm);
    }
    result.zoomMs = stats(
      await page.evaluate(async () => {
        const values = [],
          input = document.querySelector('#zoom');
        for (let i = 0; i < 30; i++) {
          const t = performance.now();
          input.value = String(40 + (i % 10));
          input.dispatchEvent(new Event('input', { bubbles: true }));
          await new Promise(requestAnimationFrame);
          values.push(performance.now() - t);
        }
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return values;
      }),
    );
    if (args['ruler-metrics'] === '1') {
      result.rulers = await require('./measure-rulers').measureRulers(page);
    }
    const beforeIdle = await app.evaluate(({ app }) =>
      app
        .getAppMetrics()
        .map((p) => ({ pid: p.pid, cpu: p.cpu.cumulativeCPUUsage })),
    );
    const idleStart = Date.now();
    await page.waitForTimeout(1000);
    const afterIdle = await app.evaluate(({ app }) =>
      app
        .getAppMetrics()
        .map((p) => ({ pid: p.pid, cpu: p.cpu.cumulativeCPUUsage })),
    );
    result.idleCpuPercent =
      (afterIdle.reduce(
        (n, p) =>
          n +
          Math.max(
            0,
            p.cpu - (beforeIdle.find((b) => b.pid === p.pid)?.cpu || p.cpu),
          ),
        0,
      ) /
        ((Date.now() - idleStart) / 1000)) *
      100;
    result.processes = await app.evaluate(({ app }) =>
      app
        .getAppMetrics()
        .map((p) => ({ type: p.type, memory: p.memory, cpu: p.cpu })),
    );
    const saveStart = Date.now();
    await page.evaluate(() => {
      window.__benchSaved = null;
      window.showSaveFilePicker = async () => ({
        name: 'benchmark.soapy',
        queryPermission: async () => 'granted',
        createWritable: async () => ({
          write: async (blob) => {
            window.__benchSaved = await blob.text();
            await window.__benchWrite(window.__benchSaved);
          },
          close: async () => {},
        }),
      });
      document.querySelector('#mi-save-as').click();
    });
    await page.waitForFunction(
      () =>
        window.__benchSaved && !document.querySelector('#mi-save-as').disabled,
    );
    result.saveMs = Date.now() - saveStart;
    result.fileBytes = await page.evaluate(
      () => new Blob([window.__benchSaved]).size,
    );
    const openStart = Date.now();
    await page.evaluate(() => {
      window.showOpenFilePicker = async () => [
        {
          getFile: async () => {
            window.__benchReadStarted = true;
            return new File([await window.__benchRead()], 'benchmark.soapy', {
              type: 'application/json',
            });
          },
        },
      ];
      return window.SoapyPanels.debug.projectIO.open();
    });
    await page.waitForFunction(
      () =>
        window.__benchReadStarted &&
        !window.SoapyPanels.debug.projectIO.isBusy(),
    );
    // Wait for the restored first bubble to be editable as well as picker completion.
    await page.waitForFunction(() =>
      window.SoapyPanels.debug.pages
        ? !window.SoapyPanels.debug.pages.inspect().busy
        : !!window.SoapyPanels.debug.undo.captureState().bubbles.length,
    );
    result.openMs = Date.now() - openStart;
    await page.evaluate(() => {
      document
        .querySelector('.add-bubble-option[data-bubble-type="speech"]')
        .click();
    });
    const recoveryStart = Date.now();
    await page.evaluate(() => window.SoapyPanels.debug.recovery.flush());
    result.recoveryMs = Date.now() - recoveryStart;
    result.recoveryStatus = await page
      .locator('#projectRecoveryStatus')
      .textContent();
    if (!result.recoveryStatus.includes('updated'))
      throw Error('Recovery did not finish: ' + result.recoveryStatus);
    result.typingDuringRecoveryMs = stats(
      await page.evaluate(async () => {
        const input = document.querySelector('#propText');
        input.value = 'Recovery overlap';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const pending = new Promise(resolve => setTimeout(() => resolve(window.SoapyPanels.debug.recovery.flush()), 0)),
          values = [];
        for (let i = 0; i < 90; i++) {
          const started = performance.now();
          input.value = 'Recovery overlap ' + i;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          await new Promise(requestAnimationFrame);
          values.push(performance.now() - started);
        }
        await pending;
        return values;
      }),
    );
    if (continuous) {
      result.scrolling = await page.evaluate(async () => {
        const pages = window.SoapyPanels.debug.pages;
        const cold = [], warm = [];
        const initial = pages.continuous();
        const horizontal = initial.mode === 'horizontal', sign = initial.direction === 'rtl' ? -1 : 1;
        const viewport = document.querySelector('#scroller');
        const z = window.SoapyPanels.debug.effects.getEditorState().zoom;
        const maxLeft = Math.max(0, initial.width * z + 48 - viewport.clientWidth);
        const start = horizontal && sign === -1 ? maxLeft : 0;
        const frame = () => new Promise(requestAnimationFrame);
        const measure = async (samples) => {
          let previous = performance.now();
          for (let i = 0; i < 120; i++) {
            const distance = i < 60 ? i * 8 : (120 - i) * 8;
            if (horizontal) pages.scroll(start + sign * distance, initial.top);
            else pages.scroll(0, distance);
            await frame();
            const now = performance.now(); samples.push(now - previous); previous = now;
          }
        };
        await measure(cold);
        await new Promise(resolve => setTimeout(resolve, 2500));
        await measure(warm);
        return {cold,warm,resources:pages.continuous()};
      });
      result.scrolling.cold = stats(result.scrolling.cold);
      result.scrolling.warm = stats(result.scrolling.warm);
    }
    if (args.navigator && args.navigator !== 'hidden') {
      result.navigatorScrolling = await page.evaluate(async () => {
        const tabs=document.querySelector('#pageTabs'), pages=window.SoapyPanels.debug.pages;
        const sidebar=pages.navigator().presentation==='sidebar';
        const measure=async()=>{const values=[];let previous=performance.now();for(let i=0;i<120;i++){const offset=(i<60?i:120-i)*8;if(sidebar)tabs.scrollTop=offset;else tabs.scrollLeft=offset;await new Promise(requestAnimationFrame);const now=performance.now();values.push(now-previous);previous=now;}return values;};
        const cold=await measure();await new Promise(r=>setTimeout(r,2500));const warm=await measure();
        return {cold,warm,navigator:pages.navigator(),resources:pages.continuous()};
      });
      result.navigatorScrolling.cold=stats(result.navigatorScrolling.cold);
      result.navigatorScrolling.warm=stats(result.navigatorScrolling.warm);
    }
    await measureSoak();
    async function measureSoak() {
      if (
        multi &&
        count === 50 &&
        animated &&
        runIndex === 0 &&
        Number(args['soak-seconds']) > 0
      ) {
        result.soak = [];
        const end = Date.now() + Number(args['soak-seconds']) * 1000;
        let i = 0;
        while (Date.now() < end) {
          await page.evaluate(
            (id) => window.SoapyPanels.debug.pages.activate(id),
            fixture.pages[i++ % count].id,
          );
          if (continuous) {
            await page.evaluate(async () => {
              const pages = window.SoapyPanels.debug.pages, position = pages.continuous();
              for (let j=0;j<12;j++) {
                if (position.mode === 'horizontal') pages.scroll(position.left + (position.direction === 'rtl' ? -1 : 1) * j * 30, position.top);
                else pages.scroll(0,position.top+j*30);
                await new Promise(requestAnimationFrame);
              }
            });
          }
          if (args.navigator && args.navigator !== 'hidden') await page.evaluate(async iteration=>{
            const pages=window.SoapyPanels.debug.pages;
            if(iteration%4===0){pages.presentation(iteration%8===0?'filmstrip':'sidebar');pages.navigatorSize(iteration%8===0?180:260);await new Promise(requestAnimationFrame);}
            const tabs=document.querySelector('#pageTabs');if(pages.navigator().presentation==='sidebar')tabs.scrollTop=(iteration%20)*40;else tabs.scrollLeft=(iteration%20)*40;
          },i);
          await page.waitForTimeout(continuous ? 500 : 250);
          if (args['history-soak'] === '1') {
            await page.evaluate(async () => {
              document.querySelector('.add-bubble-option[data-bubble-type="speech"]').click();
              const undo = window.SoapyPanels.debug.undo;
              await undo.undo(); await undo.redo(); await undo.undo();
            });
          }
          if (i % 20 === 0) {
            result.soak.push({
              elapsed: Number(args['soak-seconds']) * 1000 - (end - Date.now()),
              pages: await page.evaluate(() =>
                window.SoapyPanels.debug.pages.inspect(),
              ),
              processes: await app.evaluate(({ app }) =>
                app
                  .getAppMetrics()
                  .map((p) => ({ type: p.type, memory: p.memory, cpu: p.cpu })),
              ),
            });
            const sample = result.soak.at(-1);
            if (continuous) sample.continuous = await page.evaluate(() => window.SoapyPanels.debug.pages.continuous());
            if (args.navigator && args.navigator !== 'hidden') sample.navigator = await page.evaluate(()=>window.SoapyPanels.debug.pages.navigator());
            console.error(JSON.stringify({progress:'soak',elapsed:sample.elapsed,rendererMiB:sample.processes.find(p=>p.type==='Tab')?.memory.workingSetSize/1024}));
          }
        }
      }
    }
  } catch (e) {
    result.error = e.stack;
    result.stderr = result.getStderr?.();
    process.exitCode = 1;
  } finally {
    await closeTestApp(session);
    delete result.getStderr;
    console.error(JSON.stringify(result));
  }
}
(async () => {
  let caseIndex = 0;
  for (let r = 0; r < runs; r++)
    for (const count of counts)
      for (const animated of contentKinds) {
        if (caseIndex++ < Number(args['skip-cases'] || 0)) continue;
        await run(count, animated, r);
      }
  console.log(JSON.stringify(report, null, 2));
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
