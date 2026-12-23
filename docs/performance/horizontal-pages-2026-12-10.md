# Horizontal continuous pages — 2026-12-10

View → Page Layout → Continuous Horizontal adds a side-by-side strip. Reading Direction defaults to Right to Left (Manga), with Left to Right available. Wheel down advances in reading order; Shift+wheel pans vertically; horizontal trackpad gestures follow physical direction; Ctrl/Cmd+wheel zooms around the pointer. Pages retain their original dimensions, artwork and document order. Single Page remains the default, and existing Continuous preferences remain vertical.

## Measurement results

6 horizontal editing/activation comparisons exceeded the tolerance; marked **↑** below. All measured runs are retained. The largest horizontal cached-scroll p95 across individual runs was **17.6 ms** (target ≤20 ms).

The matrix includes 54 cases: vertical, horizontal RTL and horizontal LTR; 1/10/50 pages; static/GIF content; three runs per combination. Configurations ran sequentially with no concurrent tests or benchmarks. Other desktop applications were active during measurement, so CPU contention can affect individual runs; these are workstation observations, not isolated-lab guarantees. Machine: AMD Ryzen 5 2600 Six-Core Processor, 15.56 GiB RAM, Linux; Electron 43.8.4; 1440 × 1000, DPR 1. Each 1920 × 1080 page contains 20 bubbles, two JPEGs, an effect and paint; animated cases add a small six-frame GIF. This does not cover large-video workloads or every hardware configuration.

Values are milliseconds, using the median of three per-run p95 values for typing, drag round trips, zoom, repeated activation and scrolling. First activation uses the same aggregation over initial visits to inactive pages. The 20-sample repeated-activation series uses the benchmark's upper-index p95 convention, which selects its largest sample. Horizontal editing/activation tolerance is the corresponding vertical result + max(10%, 2 ms). Cold and warm scrolling each sample 120 animation frames, moving along the layout's actual axis. Timings measure animation frames and automation round trips, not physical display presentation. Media pauses during navigation in all continuous modes.

| Pages | Content | Layout | Typing | Drag | Zoom | First activation | Repeat activation | Cold scroll | Cached scroll |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Static | VERTICAL | 18.5 | 34.0 | 19.2 | — | — | 17.0 | 17.0 |
| 1 | Static | RTL | 18.2 | 34.0 | 19.1 | — | — | 16.9 | 16.9 |
| 1 | Static | LTR | 17.9 | 34.0 | 18.0 | — | — | 17.0 | 16.9 |
| 1 | GIF | VERTICAL | 46.9 | 83.0 | 20.6 | — | — | 17.1 | 17.1 |
| 1 | GIF | RTL | 47.2 | 83.0 | 18.7 | — | — | 16.9 | 16.9 |
| 1 | GIF | LTR | 45.0 | 83.0 | 19.1 | — | — | 17.0 | 17.0 |
| 10 | Static | VERTICAL | 18.3 | 34.0 | 19.0 | 256.0 | 323.0 | 17.6 | 17.1 |
| 10 | Static | RTL | 18.5 | 34.0 | 19.1 | 255.0 | 347.0 | 17.1 | 17.0 |
| 10 | Static | LTR | 17.9 | 34.0 | 18.3 | 264.0 | 318.0 | 17.3 | 17.0 |
| 10 | GIF | VERTICAL | 46.5 | 83.0 | 20.8 | 454.0 | 360.0 | 17.2 | 17.1 |
| 10 | GIF | RTL | 46.8 | 83.0 | 19.9 | 465.0 | 417.0 **↑** | 17.3 | 17.1 |
| 10 | GIF | LTR | 46.9 | 83.0 | 33.7 **↑** | 435.0 | 364.0 | 17.2 | 17.0 |
| 50 | Static | VERTICAL | 17.8 | 34.0 | 18.2 | 373.0 | 314.0 | 17.3 | 17.0 |
| 50 | Static | RTL | 17.6 | 34.0 | 19.8 | 367.0 | 422.0 **↑** | 17.3 | 17.1 |
| 50 | Static | LTR | 17.9 | 34.0 | 20.1 | 361.0 | 317.0 | 17.2 | 17.1 |
| 50 | GIF | VERTICAL | 45.0 | 83.0 | 22.7 | 382.0 | 378.0 | 17.2 | 17.1 |
| 50 | GIF | RTL | 46.5 | 83.0 | 21.4 | 385.0 | 422.0 **↑** | 17.1 | 17.2 |
| 50 | GIF | LTR | 45.3 | 79.0 | 47.2 **↑** | 387.0 | 784.0 **↑** | 17.3 | 17.0 |

The largest recorded synchronous preview composition step across the matrix was 27.0 ms. A passing p95 does not exclude occasional slower frames. Raw timing, process memory, CPU, save/open/recovery and error results are included in the [complete evidence](horizontal-pages-2026-12-10.json).

## Review of timing misses

The six marked comparisons remain above the planned tolerance; they are not treated as passes. At 50 pages, the median of each run's typical switch time was 240 ms vertical / 247 ms RTL / 245 ms LTR for static pages, and 312 / 316 / 336 ms for animated pages. Thus typical switching stayed close, while the slowest switches caused the larger p95 differences. Individual animated-zoom runs reached p95 values of 143.3 ms in RTL and 109.2 ms in LTR. Desktop CPU contention was observed, but these measurements do not establish how much of the difference comes from contention versus the layout itself.

The implementation is functionally complete, and horizontal scrolling and preview-resource targets passed. The stricter editing/activation timing target was not fully met. Further profiling of animated zoom and activation tails is a remaining performance opportunity, not a claimed result of this change. Review finalized on 2026-12-11; measurements were collected on 2026-12-10.

## Resource limits and soak

The 600-second RTL soak repeatedly activated and scrolled through 50 animated pages. It collected 29 samples, last at 590.1 seconds. Renderer working set ranged from 787.9 to 964.1 MiB and ended at 873.6 MiB. This is total renderer memory, not just previews; a finite soak cannot prove absence of leaks.

Preview cache peak: **63.28 MiB**, against the unchanged 64 MiB cap. Samples showed at most 1 fully decoded editor page and 1 preview job. Preview failures: 0. Maximum synchronous preview step during the soak: 17.6 ms; steps exceeding 50 ms: 0.

The horizontal implementation uses the existing serial preview queue, source decoder, cache and media suspension. It mounts only nearby surfaces and searches a coordinate-sorted index; logical scroll bounds avoid a document-wide canvas or DOM spacer. Each preview remains capped at 2 Mi pixels and 4,096 pixels on either axis; four full-page compositor scratch surfaces remain capped at 32 MiB combined. Source decoding, editor buffers and the rest of Electron consume additional memory. Orientation/direction changes reuse valid cached previews; leaving continuous mode releases them.

## Validation and compatibility

**50 tests passed, 0 failed**. Coverage includes both reading directions, exact seams and mixed dimensions, pixel colors, preview reuse, activation without camera movement, wheel/trackpad behavior, cursor-centered zoom, vertical panning, high DPI, page-local editing and undo, resizing, reordering, deletion confirmation, busy gesture guards, locale changes, preference restart, video pause/resume and 1,000-page virtualization. Existing vertical, page-tab, ruler/undo and paint-layering suites passed. Syntax, focused ESLint, structure, localization (10 catalogs / 930 keys), and whitespace checks passed.

No project schema, undo format or export behavior changed. The local `soapy.pageLayout` preference accepts `single`, legacy `continuous` (vertical), and `horizontal`; `soapy.pageReadingDirection` stores `rtl`/`ltr`. Debug controls add `pages.direction(value)` and accept `pages.layout('horizontal')`; diagnostics expose mode/direction. Invalid preferences fall back to Single Page and RTL.

All benchmark cases used source hash `e2877602b623623456634e3a0273cf55b3553f777fda2f11e09271bd31bb3b4f`. It is SHA-256 of the concatenated files listed in the evidence JSON. The final implementation matches this hash. Intermediate test failures caused by test setup were corrected before measurement; early logs remain under `out/`.

Reproduce sequentially from the repository root, writing each output to a distinct file:

```sh
node tools/development/measure-pages.js --layout=continuous --counts=1,10,50 --runs=3
node tools/development/measure-pages.js --layout=horizontal --direction=rtl --counts=1,10,50 --runs=3 --soak-seconds=600
node tools/development/measure-pages.js --layout=horizontal --direction=ltr --counts=1,10,50 --runs=3
node --test --test-concurrency=1 test/unit/continuous-pages.test.js test/unit/pages.test.js test/e2e/continuous-pages.test.js test/e2e/horizontal-pages.test.js test/e2e/page-tabs.test.js test/e2e/undo-rulers.test.js test/e2e/canvas-paint-layering.test.js
```
