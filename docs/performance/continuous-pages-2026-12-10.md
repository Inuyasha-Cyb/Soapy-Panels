# Continuous pages — 2026-12-10

Implemented in View → Page Layout → Continuous. Pages touch vertically at their original relative sizes; clicking a preview activates its editor. Single Page remains the default. The preference is local and does not change project files, history or active-page exports.

The completed benchmark meets the editing tolerance in all six workload aggregates and the 20 ms cached-scroll target in every run. These are measurements on one Linux workstation, not a guarantee for all documents or hardware. Animated media pauses during navigation and resumes when the selected page is visible and navigation has been idle for 180 ms; the improved animated zoom timings include that behavior.

## Measurements

AMD Ryzen 5 2600, 15.56 GiB RAM, Linux, Electron 43.8.4, Chromium 150.0.7871.250; 1440 × 1000 viewport, DPR 1. Three runs per combination of 1/10/50 pages and static/GIF content, 18 baseline and 18 continuous cases. Each 1920 × 1080 page has 20 bubbles, two JPEGs, a grayscale effect and paint; animated cases add a small six-frame GIF. This is not a large-video stress benchmark.

Cells show baseline → Continuous in milliseconds: median of each run's p95 for typing, drag round trips, zoom and repeated activation; first activation uses the median of three single measurements. The tolerance is baseline + max(10% of baseline, 2 ms). Scrolling shows the median of three p95 values. Cold and warm scrolling each sample 120 animation frames. These are animation-frame/automation timings, not physical display latency.

| Pages | Content | Typing | Drag | Zoom | First activation | Repeat activation | Cold scroll | Cached scroll |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Static | 17.8 → 17.5 | 34.0 → 34.0 | 17.4 → 18.7 | — | — | 16.9 | 16.9 |
| 1 | GIF | 45.0 → 44.2 | 80.0 → 83.0 | 51.7 → 20.5 | — | — | 16.9 | 16.8 |
| 10 | Static | 17.8 → 17.8 | 34.0 → 34.0 | 18.2 → 18.1 | 284.0 → 245.0 | 335.0 → 284.0 | 17.0 | 16.9 |
| 10 | GIF | 45.5 → 44.8 | 84.0 → 83.0 | 46.1 → 19.1 | 430.0 → 451.0 | 468.0 → 337.0 | 17.1 | 16.9 |
| 50 | Static | 18.0 → 17.4 | 34.0 → 34.0 | 18.6 → 18.8 | 329.0 → 345.0 | 448.0 → 322.0 | 17.1 | 16.9 |
| 50 | GIF | 45.5 → 42.7 | 83.0 → 83.0 | 52.1 → 35.1 | 473.0 → 349.0 | 497.0 → 400.0 | 17.1 | 16.9 |

All 18 cases completed without page errors or process failures. Cached-scroll p95 was at most 17.0 ms across individual runs. The largest recorded preview composition step across these cases was 25.9 ms: occasional slower steps are still possible even when p95 scrolling meets the target. Connected bubble groups render together to preserve their appearance.

## Memory and scheduling

A completed 600-second soak repeatedly activated and scrolled through 50 animated pages, with 29 resource samples (last sample at 584.7 seconds). The renderer working set ranged from 808.3 to 984.7 MiB and ended at 960.0 MiB. Memory fluctuated; this finite run does not prove an absence of leaks or impose a total application memory cap.

The preview cache peaked at 63.28 MiB, below its 64 MiB cap. Samples retained one fully decoded editor page and at most one preview job. No preview failures occurred; the largest measured synchronous preview step during the soak was 15.9 ms, with no steps above the 50 ms diagnostic long-step threshold.

Only nearby preview surfaces mount. Logical scroll coordinates avoid enormous DOM/canvas extents, including the separately tested 1,000-page case. Each cached preview is capped at 2 Mi pixels and 4,096 pixels per axis. Four compositor scratch surfaces total at most 32 MiB at that limit; source decoding, active-editor buffers, effects and the rest of Electron consume additional memory. Preview source decoding is serial and cancellation releases resources. Leaving Continuous disposes its preview cache and worker.

## Validation and evidence

Final regression suite: **38 passed, 0 failed**, in 108 seconds. Syntax, focused ESLint, structure and localization checks passed; localization covers 10 catalogs with 926 keys each. Tests cover layout, mixed widths, page activation, click handling, coordinate mapping, independent undo, previews against exported pixels, high DPI, cancellation/failure recovery, live localization, media suspension and 1,000-page virtualization. Existing page tabs, ruler/undo and paint-layering regressions are included.

Supplementary Single Page measurements are retained in the JSON. They preceded final preview-only optimizations; they are not final-source claims. Their animated zoom p95 changed from 51.7 to 57.0 ms (10.3%), slightly outside the 10% tolerance; the primary table above assesses the requested Continuous mode.

All runs are retained in [machine-readable evidence](continuous-pages-2026-12-10.json). Earlier interrupted runs that wrote overlapping output to `out/continuous-final-measurements.json` were excluded from the final comparisons; the clean verified run has a unique output file and one source hash throughout.

Benchmark source hash: `b59be71df67e877d0bdd67e571c663a8c808845bfab74ffd83d0bd88bd29f233`.
Final source hash: `d0da61bc8168a7dbe5462c5729ac19be9897c675504e2ef19fef2b933ca58c6c`.
Hashes concatenate `boot.js`, `project/pages.js`, `project/continuous-pages.js` and `project/page-previews.js` in that order. After timing, only two controller fixes were made: horizontal reveal for mixed-width pages and automatic page-label refresh on locale change. Final regression checks cover these; performance was not remeasured after these fixes. Rendering, decoding, cache budgets and scheduling were unchanged.

Reproduce from the repository root:

```sh
node tools/development/measure-pages.js --layout=continuous --counts=1,10,50 --runs=3 --soak-seconds=600
node --test --test-concurrency=1 test/unit/continuous-pages.test.js test/unit/pages.test.js test/e2e/continuous-pages.test.js test/e2e/page-tabs.test.js test/e2e/undo-rulers.test.js test/e2e/canvas-paint-layering.test.js
```

Use a distinct output file and run benchmarks without another test/benchmark process competing for resources. The baseline is the preserved working tree before this feature, including existing unpublished page work.
