# Switching pages by mouse wheel and thumbnail

## Results on December 11, 2026

Each timing below is the 95th percentile in milliseconds, shown as before → after. A one-page document has no switch to measure.

| Pages | Media | First preview or editor | Editable page | Scrolling frame interval |
| ---: | --- | ---: | ---: | ---: |
| 1 | Static | — | — | 17.1 → 17.1 |
| 1 | GIF | — | — | 17.1 → 17.1 |
| 10 | Static | 255.8 → 48.9 | 496.9 → 135.1 | 255.1 → 28.1 |
| 10 | GIF | 225.8 → 50.8 | 650.1 → 235.7 | 231.3 → 23.2 |
| 50 | Static | 277.8 → 41.7 | 535.7 → 130.5 | 253.7 → 31.1 |
| 50 | GIF | 239.2 → 41.3 | 789.1 → 342.2 | 233.4 → 24.3 |

The targets were 33 ms for a cached visual response, 250 ms for static activation, 350 ms for animated activation and 20 ms for warm scrolling. See [the recorded timings and memory samples](page-switching-2026-12-11.json) for the medians, maxima, sample counts and renderer source hashes.

Both activation targets were met in this run. The 33 ms first-response and 20 ms scrolling targets were missed on the multipage fixtures. The median scrolling interval remained close to 16.7 ms. Individual long frames still occurred when crossing pages.

CPU sampling during development identified bubble rasterization and canvas composition as the largest sources of synchronous work. Reusing the previous bubble layer and filter results reduced repeated activation times. A new or evicted page can still require a full redraw, and image decoding, composing canvas layers and updating controls can delay a frame. The profile does not attribute each individual delay. First response and scrolling should be checked on a physical display with the user's own files.

## Method

The benchmark used Electron 43.8.4 on Linux with a Ryzen 5 2600, 15.56 GiB RAM and an X11 virtual display. The window was 1440 × 1000 at DPR 1. Each 1920 × 1080 page had 20 bubbles, two JPEG images, paint and a grayscale filter. Animated cases added a six-frame GIF.

The test clicked alternating filmstrip buttons for the first two pages 18 times, discarding two warm-ups. First response records the first animation frame callback observing a mounted destination preview or committed editor. An adjacent preview may already be mounted. Activation waits for the destination to become active and editable. With 16 observations, p95 is the slowest switch. Each case also sampled 120 frame intervals over a vertical round trip of 720 CSS pixels after a 500 ms pause. The benchmark uses one run per condition and measures browser callbacks. Physical display latency and behavior on other hardware may differ.

Separate Electron tests held decoding open and sampled preview and editor visibility on consecutive animation frames. They compared screenshot pixels during the delay and after the handoff, tried editing while busy, reversed the wheel, retargeted a click, and injected decode and drawing failures.

## Five-minute stress test

An animated 50-page session traversed pages, scrolled the canvas, alternated navigator layouts, resized the navigator and scrolled its cards. Nine samples through 294.5 seconds showed one live editor, at most one background preview job, no preview errors and up to 63.8 MiB of cached preview resources. Renderer working set ranged from 1,491 to 1,678 MiB, ending at 1,653 MiB. That figure includes Electron, artwork and decoded media. The stress run preceded final navigator and drop-hint adjustments. It cannot rule out longer-term memory growth.

## Reproduction

```sh
node tools/development/measure-pages.js --layout=continuous --navigator=filmstrip --switch-focused=1 --counts=1,10,50 --runs=1
node tools/development/measure-pages.js --layout=continuous --navigator=filmstrip --switch-focused=1 --counts=50 --content=animated --runs=1 --soak-seconds=300
node --test --test-concurrency=1 test/e2e/scroll-selection.test.js
```
