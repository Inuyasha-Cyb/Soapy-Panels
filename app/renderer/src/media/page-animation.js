(function (root, factory) {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('../text/animation'));
  else
    root.SoapyPanels.media.pageAnimation = factory(
      root.SoapyPanels.text.animation,
    );
})(
  typeof window !== 'undefined' ? window : globalThis,
  function (textAnimation) {
    const kinds = ['cut', 'fade', 'slide', 'curl'];
    const directions = ['left', 'right', 'up', 'down'];
    const finite = (v, fallback, min, max) =>
      Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
    function transition(value, fallback = {}) {
      const s = value || {};
      const type = kinds.includes(s.type) ? s.type : fallback.type || 'fade';
      let direction = directions.includes(s.direction)
        ? s.direction
        : fallback.direction || 'left';
      if (type === 'curl' && !['left', 'right'].includes(direction))
        direction = 'left';
      return {
        type,
        direction,
        durationMs:
          type === 'cut'
            ? 0
            : finite(s.durationMs, fallback.durationMs || 600, 100, 10000),
      };
    }
    function normalize(value) {
      const s = value || {},
        overrides = Object.create(null);
      if (s.overrides && typeof s.overrides === 'object') {
        for (const [id, entry] of Object.entries(s.overrides)) {
          if (!entry || typeof entry !== 'object') continue;
          overrides[id] = {
            ...(entry.included === false ? { included: false } : {}),
            ...(Number.isFinite(entry.holdMs)
              ? { holdMs: finite(entry.holdMs, 3000, 100, 600000) }
              : {}),
            ...(entry.transition
              ? {
                  transition: transition(
                    entry.transition,
                    transition(s.transition),
                  ),
                }
              : {}),
          };
        }
      }
      return {
        holdMs: finite(s.holdMs, 3000, 100, 600000),
        transition: transition(s.transition),
        bubbles: s.bubbles !== false,
        format: s.format === 'mp4' ? 'mp4' : 'gif',
        loopBack: typeof s.loopBack === 'boolean' ? s.loopBack : null,
        aspect: ['page', 'landscape', 'portrait', 'square'].includes(s.aspect)
          ? s.aspect
          : 'page',
        background: /^#[0-9a-f]{6}$/i.test(s.background)
          ? s.background
          : '#ffffff',
        resolutionId: ['1080p', '1440p', '4k'].includes(s.resolutionId)
          ? s.resolutionId
          : '1080p',
        fps: s.fps === 60 ? 60 : 30,
        overrides,
      };
    }
    function compile(pages, value) {
      const settings = normalize(value),
        loop = settings.loopBack ?? settings.format === 'gif';
      const selected = pages.filter(
        (p) => settings.overrides[p.id]?.included !== false,
      );
      const segments = [],
        holds = [];
      let durationMs = 0;
      selected.forEach((page, i) => {
        const data = page.data || page,
          own = settings.overrides[page.id] || {};
        const duration = Math.max(
          own.holdMs ?? settings.holdMs,
          settings.bubbles
            ? textAnimation.durationMs(data.bubbles, data.animationPlayback)
            : 0,
        );
        const hold = {
          kind: 'hold',
          pageId: page.id,
          pageIndex: i,
          startMs: durationMs,
          durationMs: duration,
        };
        segments.push(hold);
        holds.push(hold);
        durationMs += duration;
        const next =
          selected[i + 1] || (loop && selected.length > 1 ? selected[0] : null);
        const effect = transition(own.transition || settings.transition);
        if (next && effect.durationMs) {
          segments.push({
            kind: 'transition',
            pageId: page.id,
            nextId: next.id,
            pageIndex: i,
            startMs: durationMs,
            durationMs: effect.durationMs,
            outgoingTimeMs: duration,
            transition: effect,
          });
          durationMs += effect.durationMs;
        }
      });
      return { settings, pages: selected, segments, holds, durationMs, loop };
    }
    function evaluate(timeline, timeMs) {
      if (!timeline.segments.length) return null;
      const time = finite(timeMs, 0, 0, timeline.durationMs);
      let low = 0,
        high = timeline.segments.length - 1;
      while (low < high) {
        const mid = Math.floor((low + high + 1) / 2);
        if (timeline.segments[mid].startMs <= time) low = mid;
        else high = mid - 1;
      }
      const segment = timeline.segments[low],
        local = Math.min(segment.durationMs, time - segment.startMs);
      return {
        ...segment,
        localTimeMs: segment.kind === 'hold' ? local : segment.outgoingTimeMs,
        progress:
          segment.kind === 'transition' ? local / segment.durationMs : 0,
      };
    }
    function dimensions(page, settings, maximum = 1920) {
      const bg = (page.data || page).bg;
      const ratio =
        settings.aspect === 'landscape'
          ? 16 / 9
          : settings.aspect === 'portrait'
            ? 9 / 16
            : settings.aspect === 'square'
              ? 1
              : bg.w / bg.h;
      const height = Math.min(bg.h, bg.w / ratio),
        width = height * ratio;
      const scale = Math.min(1, maximum / Math.max(width, height));
      return {
        width: Math.max(2, Math.floor((width * scale) / 2) * 2),
        height: Math.max(2, Math.floor((height * scale) / 2) * 2),
      };
    }
    function applyChange(current, change, command) {
      const expected = command === 'undo' ? change.after : change.before;
      const replacement = command === 'undo' ? change.before : change.after;
      return JSON.stringify(normalize(current)) ===
        JSON.stringify(normalize(expected))
        ? replacement
        : current;
    }
    return {
      normalize,
      transition,
      compile,
      evaluate,
      dimensions,
      applyChange,
    };
  },
);
