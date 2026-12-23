(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory();
  else root.SoapyPanels.text.animation = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const cache = new Map();
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const number = (value, fallback, min, max) =>
    Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
  const choice = (value, values, fallback) =>
    values.includes(value) ? value : fallback;

  function normalize(value) {
    const s = value && typeof value === 'object' ? value : {};
    const speed = number(s.charactersPerSecond, 20, 1, 120);
    return {
      effect: s.effect === 'typewriter' ? 'typewriter' : 'none',
      charactersPerSecond: speed,
      delayMs: number(s.delayMs, 0, 0, 600000),
      startAfterBubbleId:
        typeof s.startAfterBubbleId === 'string' && s.startAfterBubbleId
          ? s.startAfterBubbleId
          : null,
      entrance: choice(s.entrance, ['visible', 'instant', 'fade'], 'visible'),
      fadeInMs: number(s.fadeInMs, 250, 0, 600000),
      holdMs: number(s.holdMs, 1000, 0, 600000),
      erase: s.erase === true,
      eraseCharactersPerSecond: number(
        s.eraseCharactersPerSecond,
        speed,
        1,
        120,
      ),
      exit: choice(s.exit, ['visible', 'instant', 'fade'], 'visible'),
      fadeOutMs: number(s.fadeOutMs, 250, 0, 600000),
    };
  }

  function normalizePlayback(value) {
    const s = value || {};
    return {
      repeatCount: Math.floor(number(s.repeatCount, 1, 1, 100)),
      repeatDelayMs: number(s.repeatDelayMs, 0, 0, 600000),
    };
  }

  function characterEnds(text) {
    text = typeof text === 'string' ? text : '';
    if (cache.has(text)) return cache.get(text);
    const ends = [];
    for (const item of segmenter.segment(text)) {
      if (!/^[\r\n]+$/.test(item.segment))
        ends.push(item.index + item.segment.length);
    }
    if (text.length <= 10000) {
      cache.set(text, ends);
      if (cache.size > 100) cache.delete(cache.keys().next().value);
    }
    return ends;
  }

  // Compile once for a frozen export/preview scene. Graph traversal is iterative
  // so long imported dialogue chains cannot overflow the call stack.
  function compile(bubbles, playback) {
    const nodes = new Map(),
      warnings = [];
    for (const b of bubbles || []) {
      if (!b || b.tailOnly || b.type === 'soloTail') continue;
      const settings = normalize(b.textAnimation),
        ends = characterEnds(b.text);
      if (settings.effect !== 'typewriter' || !ends.length) continue;
      const key = b.id == null ? b : b.id;
      nodes.set(key, {
        key,
        text: b.text,
        ends,
        settings,
        parent: settings.startAfterBubbleId,
      });
    }
    for (const node of nodes.values()) {
      if (node.parent && !nodes.has(node.parent)) {
        warnings.push({ id: node.key, reason: 'missing' });
        node.parent = null;
      }
    }
    const visited = new Set();
    for (const node of nodes.values()) {
      const path = [],
        positions = new Map();
      let next = node;
      while (next && !visited.has(next.key) && !positions.has(next.key)) {
        positions.set(next.key, path.length);
        path.push(next);
        next = nodes.get(next.parent);
      }
      if (next && positions.has(next.key)) {
        for (const member of path.slice(positions.get(next.key))) {
          member.parent = null;
          warnings.push({ id: member.key, reason: 'cycle' });
        }
      }
      path.forEach((member) => visited.add(member.key));
    }
    let cycleMs = 0;
    for (const node of nodes.values()) {
      const path = [];
      let next = node;
      while (next && next.endMs === undefined) {
        path.push(next);
        next = nodes.get(next.parent);
      }
      while (path.length) {
        const n = path.pop(),
          s = n.settings,
          parent = nodes.get(n.parent);
        n.startMs = (parent ? parent.typingEndMs : 0) + s.delayMs;
        n.typingStartMs = n.startMs + (s.entrance === 'fade' ? s.fadeInMs : 0);
        n.typingEndMs =
          n.typingStartMs + (n.ends.length * 1000) / s.charactersPerSecond;
        n.holdEndMs = n.typingEndMs + s.holdMs;
        n.eraseEndMs =
          n.holdEndMs +
          (s.erase ? (n.ends.length * 1000) / s.eraseCharactersPerSecond : 0);
        n.endMs = n.eraseEndMs + (s.exit === 'fade' ? s.fadeOutMs : 0);
        cycleMs = Math.max(cycleMs, n.endMs);
      }
    }
    cycleMs = Math.ceil(cycleMs);
    const settings = normalizePlayback(playback);
    return {
      nodes,
      warnings,
      cycleMs,
      playback: settings,
      durationMs: cycleMs
        ? cycleMs * settings.repeatCount +
          settings.repeatDelayMs * (settings.repeatCount - 1)
        : 0,
    };
  }

  function localTime(schedule, timeMs) {
    const t = Math.max(0, Number.isFinite(timeMs) ? timeMs : 0);
    if (t >= schedule.durationMs) return schedule.cycleMs;
    return Math.min(
      schedule.cycleMs,
      t % (schedule.cycleMs + schedule.playback.repeatDelayMs),
    );
  }

  function evaluateNode(n, t) {
    const s = n.settings;
    let count = 0,
      opacity = 1,
      phase = 'waiting';
    if (t < n.startMs) opacity = s.entrance === 'visible' ? 1 : 0;
    else if (t < n.typingStartMs) {
      phase = 'entering';
      opacity = (t - n.startMs) / s.fadeInMs;
    } else if (t < n.typingEndMs) {
      phase = 'typing';
      count = Math.floor(
        ((t - n.typingStartMs) * s.charactersPerSecond) / 1000 + 1e-9,
      );
    } else if (t < n.holdEndMs) {
      phase = 'holding';
      count = n.ends.length;
    } else if (s.erase && t < n.eraseEndMs) {
      phase = 'erasing';
      count =
        n.ends.length -
        Math.floor(
          ((t - n.holdEndMs) * s.eraseCharactersPerSecond) / 1000 + 1e-9,
        );
    } else {
      count = s.erase ? 0 : n.ends.length;
      phase = t < n.endMs ? 'exiting' : 'finished';
      if (s.exit !== 'visible')
        opacity = t < n.endMs ? 1 - (t - n.eraseEndMs) / s.fadeOutMs : 0;
    }
    count = Math.max(0, Math.min(n.ends.length, count));
    return {
      phase,
      opacity,
      visible: opacity > 0,
      visibleEnd:
        count >= n.ends.length ? n.text.length : count ? n.ends[count - 1] : 0,
    };
  }

  function evaluate(schedule, timeMs) {
    const frames = new Map(),
      time = localTime(schedule, timeMs);
    for (const [key, node] of schedule.nodes)
      frames.set(key, evaluateNode(node, time));
    return frames;
  }

  function completionMs(bubble) {
    const node = compile([bubble]).nodes.values().next().value;
    return node ? node.typingEndMs : 0;
  }
  function durationMs(bubbles, playback) {
    return compile(bubbles, playback).durationMs;
  }
  function visibleEnd(bubble, timeMs) {
    const text = typeof bubble.text === 'string' ? bubble.text : '';
    if (!Number.isFinite(timeMs)) return text.length;
    const schedule = compile([bubble]);
    const frame = evaluate(schedule, timeMs).get(
      bubble.id == null ? bubble : bubble.id,
    );
    return frame ? frame.visibleEnd : text.length;
  }
  function visibleLines(bubble, lines, timeMs, frame) {
    const text = typeof bubble.text === 'string' ? bubble.text : '';
    const end = frame ? frame.visibleEnd : visibleEnd(bubble, timeMs);
    if (end >= text.length) return lines;
    let cursor = 0;
    return lines.map(function (line) {
      if (!line) return '';
      const found = text.indexOf(line, cursor);
      const start = found >= 0 ? found : cursor;
      cursor = start + line.length;
      return line.slice(0, Math.max(0, end - start));
    });
  }

  function canFollow(bubbles, id, parentId, schedule) {
    if (!parentId) return true;
    const nodes = (schedule || compile(bubbles)).nodes;
    if (!nodes.has(parentId) || parentId === id) return false;
    const seen = new Set([id]);
    let next = nodes.get(parentId);
    while (next) {
      if (seen.has(next.key)) return false;
      seen.add(next.key);
      next = nodes.get(next.settings.startAfterBubbleId);
    }
    return true;
  }

  return {
    normalize,
    normalizePlayback,
    characterEnds,
    compile,
    evaluate,
    canFollow,
    completionMs,
    durationMs,
    visibleEnd,
    visibleLines,
  };
});
