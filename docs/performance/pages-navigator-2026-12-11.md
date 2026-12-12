# Pages navigator — 2026-12-11

Filmstrip (B) and Sidebar (C) are implemented and selectable through **View → Pages Presentation** or the navigator header. Both support thumbnails, selection, keyboard navigation, resizing and drag reordering. Presentation and dimensions persist independently of canvas layout and reading direction. The previous show/hide preference is preserved; Filmstrip is the default presentation.

## Measured performance

6 editing/activation comparisons exceeded baseline + max(10%, 2 ms), marked **↑** below. Largest individual warm-scroll p95: **17.3 ms** for the canvas and **17.1 ms** for the navigator (target ≤20 ms). These measurements do not establish zero overhead.

The comparison contains 18 cases: the saved pre-change implementation with navigator hidden, new Filmstrip and new Sidebar; 50 pages; static and GIF content; three runs per condition. Runs were sequential, without concurrent test/benchmark jobs. Other desktop applications remained active, so these are workstation observations, not isolated-lab guarantees. Machine: AMD Ryzen 5 2600 Six-Core Processor, 15.56 GiB RAM, linux; Electron 43.8.4; 1440 × 1000, DPR 1. Each 1920 × 1080 page contains 20 bubbles, two JPEGs, an effect and paint; GIF cases add a small six-frame animation. High DPI and 1,000 pages are covered functionally, not by this timing matrix.

The table uses the median of three per-run p95 values, in milliseconds. Typing measures 90 input-to-animation-frame intervals; drag measures 45 mouse round trips; zoom measures 30 input-to-frame intervals. Focused activation visits four inactive pages initially and then ten pages; with these small samples, p95 is the maximum. These are frame callback / automation timings, not physical presentation latency.

| Content | Metric | Baseline | Filmstrip | Sidebar |
|---|---|---:|---:|---:|
| Static | Typing | 17.6 | 17.4 | 17.4 |
| Static | Drag round trip | 34.0 | 34.0 | 34.0 |
| Static | Zoom | 19.0 | 22.2 **↑** | 99.4 **↑** |
| Static | First activation (4 visits) | 242.0 | 315.0 **↑** | 331.0 **↑** |
| Static | Repeated activation (10 visits) | 320.0 | 307.0 | 351.0 |
| Static | Typing during recovery | 43.2 | 41.5 | 39.0 |
| GIF | Typing | 43.4 | 44.9 | 44.2 |
| GIF | Drag round trip | 83.0 | 83.0 | 83.0 |
| GIF | Zoom | 27.8 | 29.0 | 20.1 |
| GIF | First activation (4 visits) | 446.0 | 425.0 | 413.0 |
| GIF | Repeated activation (10 visits) | 414.0 | 364.0 | 449.0 |
| GIF | Typing during recovery | 46.0 | 69.0 **↑** | 59.2 **↑** |

The editing/activation timing target was not fully met. The largest regression was static Sidebar zoom: median per-run p95 was 99.4 ms versus 19.0 ms at baseline, although typical per-run median zoom intervals remained 16.7–16.9 ms. Static first activation and GIF typing during recovery also exceeded the tolerance. These remain performance limitations; the measurements do not isolate their causes. Ordinary typing, dragging and warm scrolling stayed close to baseline.

Canvas and navigator scrolling each sample 120 frames cold and 120 frames after a 2.5-second pause. “Warm” describes the repeated traversal, not a guarantee that every thumbnail was ready; preview work pauses during active scrolling. Full cold/warm results and save/open/recovery timings are retained in the evidence JSON.

| Content | Presentation | Canvas warm median p95 | Canvas worst p95 | Navigator warm median p95 | Navigator worst p95 |
|---|---|---:|---:|---:|---:|
| Static | baseline | 17.0 | 17.1 | — | — |
| Static | filmstrip | 16.9 | 17.2 | 16.9 | 17.0 |
| Static | sidebar | 17.0 | 17.3 | 16.9 | 17.1 |
| GIF | baseline | 17.0 | 17.1 | — | — |
| GIF | filmstrip | 17.0 | 17.0 | 16.9 | 17.0 |
| GIF | sidebar | 16.9 | 17.1 | 16.9 | 16.9 |

## Resource limits and stability

Cached previews plus private thumbnail backing surfaces peaked at **63.58 MiB** in sampled diagnostics, below the combined 64 MiB cap. The soak retained at most **1** fully decoded editor page. The queue had at most **1** preview job; preview failures: **0**. Maximum instrumented detached-preview step: **38.2 ms**; largest recorded count of steps above 50 ms: **0**. At most 12 navigator cards were mounted in these 50-page runs. The separate 1,000-page test checks viewport virtualization.

The 300-second animated soak repeatedly activates and scrolls pages, alternates Filmstrip/Sidebar, resizes and scrolls the navigator. It produced 14 resource samples, last at 283.5 seconds. Renderer working set ranged from **763.3–985.2 MiB** with a final sampled value of **895.9 MiB**. This includes the editor, decoded media and Electron, and is separate from the preview cap. A finite soak cannot prove absence of leaks.

The implementation keeps one live editor, one shared serial preview queue/decoder and one cache. Thumbnail canvases are private copies, capped at 384 pixels on the long edge and DPR 2, so they cannot detach a canvas from the continuous view. Only viewport cards plus two overscan items per end mount. Background work waits for idle input; active thumbnails refresh after 300 ms idle and at most twice per second. Releasing either consumer preserves resources needed by the other; releasing the last consumer disposes them. Document/font changes invalidate cached artwork.

## Validation

All **58 distinct regression tests** passed: the combined run passed 57, and the remaining canvas-only test passed after correcting its setup to use the real view toggle and account for the intentionally hidden footer. All six navigator tests passed together on the final recheck. The application code was unchanged by that test correction. Coverage includes both presentations; Single/Vertical/Horizontal canvas layouts; RTL/LTR; pixel previews; active edits/undo; drag/drop and Escape cancellation; resize; narrow overlays; saved preferences; localization; high DPI; themes/rulers/canvas-only; center preservation; 1,000-page virtualization; and existing continuous, page-tab, undo/ruler and paint-layering regressions.

Focused ESLint, boot syntax, structure, localization (10 catalogs / 939 keys) and whitespace checks passed. All 18 benchmark cases exited normally without renderer page errors. Project schema, history and export behavior are unchanged by the navigator work.

Actual application screenshots: [Filmstrip](../../out/pages-navigator-filmstrip.png), [Sidebar](../../out/pages-navigator-sidebar.png). [Raw evidence and summary](pages-navigator-2026-12-11.json). Final source SHA-256: `afa746e72328001e39720c2566590291ea71430a419fdbd9089a82edf7c5e706`, over the ordered files listed in the evidence JSON. The baseline snapshot is local under `out/navigator-baseline`; its distinct source hash is retained with every baseline case.

## Reproduction

Run sequentially from the repository root, using the preserved pre-change snapshot for the first command:

```sh
node tools/development/measure-pages.js --app-root=out/navigator-baseline --layout=horizontal --direction=rtl --counts=50 --runs=3 --navigator-focused=1
node tools/development/measure-pages.js --layout=horizontal --direction=rtl --counts=50 --runs=3 --navigator-focused=1 --navigator=filmstrip
node tools/development/measure-pages.js --layout=horizontal --direction=rtl --counts=50 --runs=3 --navigator-focused=1 --navigator=sidebar --soak-seconds=300
node --test --test-concurrency=1 test/unit/continuous-pages.test.js test/unit/pages.test.js test/e2e/pages-navigator.test.js test/e2e/continuous-pages.test.js test/e2e/horizontal-pages.test.js test/e2e/page-tabs.test.js test/e2e/undo-rulers.test.js test/e2e/canvas-paint-layering.test.js
```
