// Used by measure-pages with --ruler-metrics=1. Instruments canvas methods in
// both builds identically; each viewport gesture is repeated three times.
async function measureRulers(page) {
  return page.evaluate(async () => {
    const results = [];
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    for (let run = 0; run < 3; run++) {
      await sleep(300);
      const top = document.querySelector('#rulerTop').getContext('2d');
      const left = document.querySelector('#rulerLeft').getContext('2d');
      const clear = top.clearRect, restore = left.restore;
      const draws = [], inputs = [], frames = [];
      top.clearRect = function (...args) {
        draws.push({ start: performance.now(), end: performance.now() });
        return clear.apply(this, args);
      };
      left.restore = function (...args) {
        const result = restore.apply(this, args);
        if (draws.length) draws[draws.length - 1].end = performance.now();
        return result;
      };
      try {
        for (let i = 0; i < 60; i++) {
          const zoom = document.querySelector('#zoom');
          zoom.value = 40 + i % 30 * 3;
          inputs.push(performance.now());
          zoom.dispatchEvent(new Event('input', { bubbles: true }));
          await new Promise(requestAnimationFrame);
          frames.push(performance.now());
        }
        await sleep(250);
        const intervals = frames.slice(1).map((t, i) => t - frames[i]);
        const percentile = values => [...values].sort((a, b) => a - b)[Math.floor(values.length * 0.95)] ?? null;
        results.push({
          drawsDuringGesture: draws.filter(d => d.start <= frames[frames.length - 1]).length,
          inputs: inputs.length,
          inputToRulerP95Ms: percentile(inputs.map(t => draws.find(d => d.start >= t)?.end - t).filter(Number.isFinite)),
          drawP95Ms: percentile(draws.map(d => d.end - d.start)),
          frameP95Ms: percentile(intervals),
          framesOver25msPercent: intervals.filter(t => t > 25).length / intervals.length * 100,
          finalRulerLagMs: draws.find(d => d.start >= inputs[inputs.length - 1])?.end - inputs[inputs.length - 1],
        });
      } finally { top.clearRect = clear; left.restore = restore; }
    }
    return results;
  });
}
module.exports = { measureRulers };
