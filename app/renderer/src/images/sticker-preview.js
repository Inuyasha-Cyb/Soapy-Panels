(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.SoapyPanels = root.SoapyPanels || {};
    root.SoapyPanels.images = root.SoapyPanels.images || {};
    root.SoapyPanels.images.stickerPreview = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const DEFAULT_BUDGET = 32 * 1024 * 1024;
  function size(source) {
    return { width: source.naturalWidth || source.width || 0, height: source.naturalHeight || source.height || 0 };
  }
  // The context already contains its backing-store scale. Do not multiply by
  // window zoom or DPR again; exports have their own destination transform.
  function desiredScale(source, width, height, transform, rotation = 0) {
    const dimensions = size(source);
    const t = transform || { a: 1, b: 0, c: 0, d: 1 };
    const angle = rotation * Math.PI / 180;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const x = Math.hypot(t.a * cos + t.c * sin, t.b * cos + t.d * sin);
    const y = Math.hypot(t.c * cos - t.a * sin, t.d * cos - t.b * sin);
    const scale = Math.max(width * x / dimensions.width, height * y / dimensions.height);
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
  }
  function createCache(options = {}) {
    const budget = options.budget ?? DEFAULT_BUDGET;
    const makeCanvas = options.makeCanvas || (() => document.createElement('canvas'));
    const records = new Map();
    const lru = new Map();
    let bytes = 0;
    function dispose(level) {
      if (!lru.delete(level)) return;
      bytes -= level.bytes;
      level.record.levels.delete(level.scale);
      level.canvas.width = level.canvas.height = 0;
      if (!level.record.levels.size) records.delete(level.record.key);
    }
    function release(key) {
      const record = records.get(key);
      if (record) for (const level of Array.from(record.levels.values())) dispose(level);
      records.delete(key);
    }
    function touch(level) {
      lru.delete(level);
      lru.set(level, true);
    }
    function select(key, source, revision, scale) {
      if (!source) return source;
      const dimensions = size(source);
      const sourceUrl = source.currentSrc || source.src || '';
      let record = records.get(key);
      if (record && (record.source !== source || record.revision !== revision ||
          record.sourceUrl !== sourceUrl || record.width !== dimensions.width || record.height !== dimensions.height)) {
        release(key);
        record = null;
      }
      if (!(scale > 0 && scale <= 0.5) || !(dimensions.width > 0 && dimensions.height > 0)) return source;
      let target = 1;
      while (target / 2 >= scale && Math.max(dimensions.width, dimensions.height) * target > 1) target /= 2;
      const hit = record?.levels.get(target);
      if (hit) { touch(hit); return hit.canvas; }
      record = record || { key, source, sourceUrl, revision, ...dimensions, levels: new Map() };
      let previous = source;
      let currentScale = 1;
      for (const level of record.levels.values()) {
        if (level.scale > target && level.scale < currentScale) {
          currentScale = level.scale;
          previous = level.canvas;
        }
      }
      let pending = null;
      let previousOwned = false;
      try {
        while (currentScale > target) {
          currentScale /= 2;
          const width = Math.max(1, Math.ceil(dimensions.width * currentScale));
          const height = Math.max(1, Math.ceil(dimensions.height * currentScale));
          const cost = width * height * 4;
          // Very large sources may skip their first intermediate level. Never
          // retain a surface larger than the whole cache budget.
          if (cost > budget) {
            if (currentScale === target) return source;
            continue;
          }
          pending = makeCanvas();
          pending.width = width; pending.height = height;
          const context = pending.getContext('2d');
          if (!context) throw new Error('Sticker preview canvas unavailable');
          context.imageSmoothingEnabled = true;
          context.imageSmoothingQuality = 'high';
          context.drawImage(previous, 0, 0, width, height);
          if (previousOwned) previous.width = previous.height = 0;
          previous = pending;
          previousOwned = true;
          pending = null;
        }
        // Retain only requested sizes, not every construction intermediate.
        // This keeps a canvas full of tiny stickers from churning large levels.
        const cost = previous.width * previous.height * 4;
        const level = { canvas: previous, scale: target, bytes: cost, record };
        while (bytes + cost > budget && lru.size) dispose(lru.keys().next().value);
        records.set(key, record);
        record.levels.set(target, level);
        lru.set(level, true);
        bytes += cost;
        return previous;
      } catch {
        if (pending) pending.width = pending.height = 0;
        if (previousOwned) previous.width = previous.height = 0;
        release(key);
        return source;
      }
    }
    return {
      select, release,
      clear() { for (const key of Array.from(records.keys())) release(key); },
      inspect() { return { bytes, budget, levels: lru.size, entries: records.size }; },
    };
  }
  return { createCache, desiredScale, DEFAULT_BUDGET };
});
