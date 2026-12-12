(function (root, factory) {
  const api = factory(
    typeof module !== 'undefined' && module.exports
      ? require('../tails/curve')
      : root.SoapyPanels.tails.curve,
  );
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.SoapyPanels.bubbles = root.SoapyPanels.bubbles || {};
    root.SoapyPanels.bubbles.arrowGeometry = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function (spline) {
  'use strict';
  const cache = new WeakMap();
  const normalizedFields = new WeakMap();
  const finite = (v, d) =>
    typeof v === 'number' && Number.isFinite(v) ? v : d;
  const clamp = (v, lo, hi, d) => Math.max(lo, Math.min(hi, finite(v, d)));
  function normalize(value) {
    const src = value && typeof value === 'object' ? value : {};
    const independent = src.independent === true;
    const points = (
      Array.isArray(src.points) && src.points.length ? src.points : [{}]
    )
      .slice(0, 5)
      .map((p, i) => {
        p = p && typeof p === 'object' ? p : {};
        const top = clamp(p.top, -2, 2, 0);
        return {
          id: 'arrow-point-' + (i + 1),
          t: clamp(p.t, 0.05, 0.95, 0.5),
          top,
          bottom: independent ? clamp(p.bottom, -2, 2, top) : top,
          smoothing:
            p.smoothing == null ? null : clamp(p.smoothing, 0, 100, 70),
        };
      })
      .sort((a, b) => a.t - b.t);
    for (let i = 0; i < points.length; i++) {
      points[i].t = Math.max(
        i ? points[i - 1].t + 0.025 : 0.05,
        Math.min(0.95 - (points.length - 1 - i) * 0.025, points[i].t),
      );
      points[i].id = 'arrow-point-' + (i + 1);
    }
    return { points, independent, smoothing: clamp(src.smoothing, 0, 100, 70) };
  }
  const mode = (value) => (value === 'follow' ? 'follow' : 'fixed');
  function flatten(command, output, depth = 0) {
    const { start: a, cp1: b, cp2: c, end: d } = command;
    const distance = (p) => {
      const dx = d.x - a.x,
        dy = d.y - a.y,
        len = Math.hypot(dx, dy);
      return len
        ? Math.abs(dy * p.x - dx * p.y + d.x * a.y - d.y * a.x) / len
        : Math.hypot(p.x - a.x, p.y - a.y);
    };
    if (depth >= 10 || Math.max(distance(b), distance(c)) <= 0.2) {
      output.push(d);
      return;
    }
    const mid = (p, q) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
    const ab = mid(a, b),
      bc = mid(b, c),
      cd = mid(c, d),
      abc = mid(ab, bc),
      bcd = mid(bc, cd),
      center = mid(abc, bcd);
    flatten({ start: a, cp1: ab, cp2: abc, end: center }, output, depth + 1);
    flatten({ start: center, cp1: bcd, cp2: cd, end: d }, output, depth + 1);
  }
  function crosses(a, b, c, d) {
    const cross = (p, q, r) =>
      (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    const ab1 = cross(a, b, c),
      ab2 = cross(a, b, d),
      cd1 = cross(c, d, a),
      cd2 = cross(c, d, b);
    if (ab1 * ab2 < -1e-8 && cd1 * cd2 < -1e-8) return true;
    const on = (p, q, r, area) =>
      Math.abs(area) < 1e-8 &&
      r.x >= Math.min(p.x, q.x) - 1e-8 &&
      r.x <= Math.max(p.x, q.x) + 1e-8 &&
      r.y >= Math.min(p.y, q.y) - 1e-8 &&
      r.y <= Math.max(p.y, q.y) + 1e-8;
    return (
      on(a, b, c, ab1) ||
      on(a, b, d, ab2) ||
      on(c, d, a, cd1) ||
      on(c, d, b, cd2)
    );
  }
  function build(bubble, x, y, w, h) {
    const curve = normalize(bubble.arrowCurve);
    const ratio = clamp(bubble.arrowShaftRatio, 0.2, 0.9, 0.55);
    const headW = w * 0.35,
      shaft = h * ratio,
      mid = y + h / 2;
    const tip = { x: x + w, y: mid };
    const last = curve.points[curve.points.length - 1];
    const lastCenter = {
      x: x + w * 0.65 * last.t,
      y: mid + ((last.top + last.bottom) * h) / 2,
    };
    const angle =
      mode(bubble.arrowHeadMode) === 'follow'
        ? Math.atan2(tip.y - lastCenter.y, tip.x - lastCenter.x)
        : 0;
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    const atHead = (offset) => ({
      x: tip.x - headW * cos - offset * sin,
      y: tip.y - headW * sin + offset * cos,
    });
    const topNeck = atHead(-shaft / 2),
      bottomNeck = atHead(shaft / 2);
    const topStart = { x, y: mid - shaft / 2 },
      bottomStart = { x, y: mid + shaft / 2 };
    const handles = curve.points.map((p) => ({
      id: p.id,
      t: p.t,
      top: { x: x + w * 0.65 * p.t, y: mid - shaft / 2 + p.top * h },
      bottom: { x: x + w * 0.65 * p.t, y: mid + shaft / 2 + p.bottom * h },
    }));
    const smoothing = [
      curve.smoothing,
      ...curve.points.map((p) => p.smoothing ?? curve.smoothing),
      curve.smoothing,
    ];
    function edge(start, side, end) {
      const commands = spline.buildCentripetalSplineCommands(
        [start, ...handles.map((p) => p[side]), end],
        smoothing,
      );
      // Force a smooth join to the neck; the head's tip remains stationary.
      if (curve.smoothing > 0) {
        const final = commands[commands.length - 1];
        const length =
          (Math.min(
            Math.hypot(
              final.end.x - final.start.x,
              final.end.y - final.start.y,
            ) / 3,
            w * 0.15,
          ) *
            curve.smoothing) /
          100;
        final.cp2 = { x: end.x - cos * length, y: end.y - sin * length };
      }
      return commands;
    }
    const top = edge(topStart, 'top', topNeck),
      bottom = edge(bottomStart, 'bottom', bottomNeck);
    const shoulders = [atHead(-h / 2), tip, atHead(h / 2), bottomNeck];
    const points = [topStart];
    top.forEach((c) => flatten(c, points));
    points.push(...shoulders);
    spline.reverseSplineCommands(bottom).forEach((c) => flatten(c, points));
    if (curve.points.every((p) => p.top === 0 && p.bottom === 0)) {
      points.splice(
        0,
        points.length,
        topStart,
        topNeck,
        ...shoulders,
        bottomStart,
      );
    }
    let valid =
      w > 0 &&
      h > 0 &&
      points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
    for (let i = 0; valid && i < points.length; i++)
      for (let j = i + 2; j < points.length; j++) {
        if (i === 0 && j === points.length - 1) continue;
        if (
          crosses(
            points[i],
            points[(i + 1) % points.length],
            points[j],
            points[(j + 1) % points.length],
          )
        ) {
          valid = false;
          break;
        }
      }
    // Control hull bounds conservatively contain the complete cubic outline.
    const hull = points.concat(
      top.flatMap((c) => [c.cp1, c.cp2]),
      bottom.flatMap((c) => [c.cp1, c.cp2]),
    );
    return {
      curve,
      top,
      bottom,
      shoulders,
      points,
      hull,
      handles,
      angle,
      tip,
      valid,
    };
  }
  function resolve(bubble, x, y, w, h) {
    const key = JSON.stringify([
      x,
      y,
      w,
      h,
      bubble.arrowShaftRatio,
      bubble.arrowHeadMode,
      bubble.arrowCurve,
    ]);
    let entries = cache.get(bubble);
    if (!entries) {
      entries = new Map();
      cache.set(bubble, entries);
    }
    if (entries.has(key)) return entries.get(key);
    let geometry = build(bubble, x, y, w, h);
    const validInput = geometry.valid;
    if (!validInput)
      geometry = build({ arrowShaftRatio: bubble.arrowShaftRatio }, x, y, w, h);
    geometry.validInput = validInput;
    if (entries.size >= 6) entries.delete(entries.keys().next().value);
    entries.set(key, geometry);
    return geometry;
  }
  function trace(context, bubble, x, y, w, h) {
    const g = resolve(bubble, x, y, w, h);
    context.beginPath();
    context.moveTo(g.points[0].x, g.points[0].y);
    const draw = (c) =>
      context.bezierCurveTo(
        c.cp1.x,
        c.cp1.y,
        c.cp2.x,
        c.cp2.y,
        c.end.x,
        c.end.y,
      );
    g.top.forEach(draw);
    g.shoulders.forEach((p) => context.lineTo(p.x, p.y));
    spline.reverseSplineCommands(g.bottom).forEach(draw);
    context.closePath();
  }
  function worldHull(bubble) {
    const w = bubble.w,
      h = bubble.h,
      cx = bubble.x + w / 2,
      cy = bubble.y + h / 2;
    const a = (finite(bubble.rot, 0) * Math.PI) / 180,
      cos = Math.cos(a),
      sin = Math.sin(a);
    return resolve(bubble, -w / 2, -h / 2, w, h).hull.map((p) => ({
      x: cx + p.x * cos - p.y * sin,
      y: cy + p.x * sin + p.y * cos,
    }));
  }
  function normalizeFields(bubble) {
    if (!bubble || bubble.type !== 'arrow') return;
    const key = JSON.stringify([
      bubble.arrowCurve,
      bubble.arrowHeadMode,
      bubble.arrowShaftRatio,
    ]);
    if (normalizedFields.get(bubble) === key) return;
    if (bubble.arrowCurve != null) {
      const value = normalize(bubble.arrowCurve);
      const candidate = { ...bubble, arrowCurve: value };
      bubble.arrowCurve = build(
        candidate,
        0,
        0,
        Math.max(1, bubble.w),
        Math.max(1, bubble.h),
      ).valid
        ? value
        : normalize();
    }
    if (bubble.arrowHeadMode != null)
      bubble.arrowHeadMode = mode(bubble.arrowHeadMode);
    normalizedFields.set(
      bubble,
      JSON.stringify([
        bubble.arrowCurve,
        bubble.arrowHeadMode,
        bubble.arrowShaftRatio,
      ]),
    );
  }
  return { normalize, mode, build, resolve, trace, worldHull, normalizeFields };
});
