(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SoapyPanels.project.pagePreviews = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const MAX_PIXELS = 2 * 1024 * 1024;
  const MAX_BYTES = 64 * 1024 * 1024;
  function resolution(w, h, zoom, dpr = 1) {
    const requested = Math.pow(
      2,
      Math.ceil(Math.log2(Math.max(0.125, zoom * dpr))),
    );
    const scale = Math.min(
      1,
      requested,
      Math.sqrt(MAX_PIXELS / (w * h)),
      4096 / Math.max(w, h),
    );
    return {
      scale,
      width: Math.max(1, Math.floor(w * scale)),
      height: Math.max(1, Math.floor(h * scale)),
    };
  }
  function create(deps) {
    let timer = null,
      active = null,
      generation = 0,
      bytes = 0,
      surfaceBytes = 0;
    let wanted = [],
      durations = [],
      decodePeakPixels = 0,
      maxStepMs = 0,
      longSteps = 0,
      stepCount = 0;
    const cache = new Map(),
      failures = new Map(),
      clients = new Map(),
      surfaces = new Map();
    // Only the most recently left page can retain reusable full-size layers.
    // These are optional and surrender their space before any page preview.
    let layers = null;
    function dropLayers() {
      if (!layers) return;
      bytes -= layers.bytes;
      layers.dispose();
      layers = null;
    }
    const enabled = () => clients.size > 0;
    const notify = () => deps.repaint();
    function taskFor(row, zoom, client = 'continuous', options = {}) {
      const adjacent =
        client === 'continuous' &&
        options.visibleIds &&
        !options.visibleIds.has(row.id);
      let r = resolution(
        row.w,
        row.h,
        adjacent ? Math.min(zoom, 0.25) : zoom,
        deps.dpr(),
      );
      if (client === 'navigator') {
        const scale = Math.min(
          1,
          Math.min(384, (options.edge || 96) * Math.min(2, deps.dpr())) /
            Math.max(row.w, row.h),
        );
        r = {
          scale,
          width: Math.max(1, Math.floor(row.w * scale)),
          height: Math.max(1, Math.floor(row.h * scale)),
        };
      }
      return {
        id: row.id,
        row,
        ...r,
        key: `${row.id}:${row.revision}:${r.width}:${r.height}`,
        priority:
          options.visibleIds && !options.visibleIds.has(row.id)
            ? adjacent
              ? 5
              : 20
            : client === 'navigator'
              ? 10
              : 0,
      };
    }
    function release(record) {
      record.canvas.remove();
      record.canvas.width = record.canvas.height = 0;
      bytes -= record.bytes;
    }
    function releaseSurface(canvas) {
      const record = surfaces.get(canvas);
      if (record) surfaceBytes -= record.bytes;
      surfaces.delete(canvas);
      canvas.hidden = true;
      canvas.width = canvas.height = 0;
    }
    function evict(extra = 0) {
      if (bytes + surfaceBytes + extra > MAX_BYTES) dropLayers();
      while (bytes + surfaceBytes + extra > MAX_BYTES && cache.size) {
        // Prefer cached pages outside both views, then lower-priority thumbnails.
        let victim,
          rank = -1;
        for (const [key, record] of cache) {
          const task = wanted.find((t) => t.id === record.id);
          if (
            record.canvas.isConnected &&
            (task?.priority === 0 ||
              record.canvas.parentElement?.classList.contains(
                'page-switch-preview',
              ))
          )
            continue;
          const score = task ? task.priority : 100;
          if (score > rank) {
            victim = key;
            rank = score;
          }
        }
        if (!victim) break;
        const record = cache.get(victim);
        cache.delete(victim);
        release(record);
      }
    }
    function find(task, fallback = false) {
      let result;
      for (const record of cache.values()) {
        if (record.id !== task.id || record.revision !== task.row.revision)
          continue;
        if (
          fallback ||
          (!record.stale &&
            record.canvas.width >= task.width &&
            record.canvas.height >= task.height)
        )
          result = record;
      }
      if (result) {
        cache.delete(result.key);
        cache.set(result.key, result);
      }
      return result;
    }
    function put(task, canvas) {
      const sufficient = find(task);
      if (sufficient) {
        canvas.width = canvas.height = 0;
        return;
      }
      const size = canvas.width * canvas.height * 4;
      const old = [...cache.values()].find((record) => record.id === task.id);
      if (old) cache.delete(old.key);
      evict(size - (old?.bytes || 0));
      if (bytes + surfaceBytes + size - (old?.bytes || 0) > MAX_BYTES) {
        if (old) cache.set(old.key, old);
        canvas.width = canvas.height = 0;
        return;
      }
      canvas.setAttribute('aria-hidden', 'true');
      if (old) {
        if (old.canvas.isConnected && old.revision === task.row.revision)
          old.canvas.replaceWith(canvas);
        release(old);
      }
      cache.set(task.key, {
        key: task.key,
        generation,
        id: task.id,
        revision: task.row.revision,
        canvas,
        bytes: size,
      });
      bytes += size;
      notify();
    }
    function schedule() {
      if (!enabled() || timer !== null || active) return;
      timer = setTimeout(pump, deps.idle() ? 8 : 100);
    }
    function rebuild() {
      const merged = new Map();
      for (const [client, request] of clients)
        for (const row of request.rows) {
          const task = taskFor(row, request.zoom, client, request.options);
          const old = merged.get(row.id);
          if (old) {
            if (old.width > task.width) {
              old.priority = Math.min(old.priority, task.priority);
              continue;
            }
            task.priority = Math.min(old.priority, task.priority);
          }
          merged.set(row.id, task);
        }
      wanted = [...merged.values()].sort((a, b) => a.priority - b.priority);
      const total = wanted.reduce((sum, t) => sum + t.width * t.height * 4, 0);
      const budget = Math.max(1024 * 1024, MAX_BYTES - surfaceBytes);
      if (total > budget) {
        const reduction = Math.sqrt((budget * 0.85) / total);
        wanted = wanted.map((t) => {
          const width = Math.max(1, Math.floor(t.width * reduction)),
            height = Math.max(1, Math.floor(t.height * reduction));
          return {
            ...t,
            width,
            height,
            scale: t.scale * reduction,
            key: `${t.id}:${t.row.revision}:${width}:${height}`,
          };
        });
      }
      for (const task of wanted)
        if (failures.get(task.id)?.revision !== task.row.revision)
          failures.delete(task.id);
      if (active && !wanted.some((t) => t.key === active.key))
        active.controller.abort();
      schedule();
    }
    async function pump() {
      timer = null;
      if (!enabled() || active || !wanted.length) return;
      if (!deps.idle()) {
        schedule();
        return;
      }
      const task = wanted.find((t) => !find(t) && !failures.has(t.id));
      if (!task) return;
      const token = generation,
        controller = new AbortController();
      active = { ...task, controller };
      const start = performance.now();
      try {
        let canvas;
        if (deps.activeId?.() === task.id && deps.renderActive)
          canvas = await deps.renderActive(task);
        else {
          const data = deps.data(task.id);
          if (!data) return;
          canvas = await deps.render(data, task, controller.signal, {
            yield: async () => {
              do {
                await new Promise((resolve) =>
                  setTimeout(resolve, deps.idle() ? 0 : 50),
                );
                controller.signal.throwIfAborted();
              } while (!deps.idle());
            },
            step: (ms) => {
              maxStepMs = Math.max(maxStepMs, ms);
              stepCount++;
              if (ms > 50) longSteps++;
            },
            decoded: (pixels) => {
              decodePeakPixels = Math.max(decodePeakPixels, pixels);
            },
          });
        }
        if (
          !enabled() ||
          generation !== token ||
          controller.signal.aborted ||
          !wanted.some((t) => t.key === task.key)
        )
          canvas.width = canvas.height = 0;
        else {
          durations.push(performance.now() - start);
          durations = durations.slice(-100);
          put(task, canvas);
        }
      } catch (error) {
        if (!controller.signal.aborted && enabled() && generation === token) {
          failures.set(task.id, {
            revision: task.row.revision,
            message: String(error.stack || error),
          });
          notify();
        }
      } finally {
        active = null;
        schedule();
      }
    }
    function clear() {
      generation++;
      dropLayers();
      if (timer !== null) clearTimeout(timer);
      timer = null;
      active?.controller.abort();
      wanted = [];
      for (const record of cache.values()) release(record);
      cache.clear();
      failures.clear();
      for (const canvas of surfaces.keys()) releaseSurface(canvas);
      for (const request of clients.values()) request.rows = [];
    }
    function disable(client = 'continuous') {
      clients.delete(client);
      if (client === 'navigator')
        for (const canvas of surfaces.keys()) releaseSurface(canvas);
      if (!enabled()) {
        clear();
        deps.dispose();
      } else rebuild();
    }
    return {
      enable(client = 'continuous') {
        if (!clients.has(client))
          clients.set(client, { rows: [], zoom: 1, options: {} });
      },
      disable,
      disableAll() {
        clients.clear();
        clear();
        deps.dispose();
      },
      clear,
      refreshFonts() {
        // Keep visible pixels until their replacements have rendered.
        generation++;
        dropLayers();
        active?.controller.abort();
        for (const record of cache.values()) record.stale = true;
        failures.clear();
        schedule();
      },
      retainLayers(value) {
        dropLayers();
        if (!enabled() || value.bytes + bytes + surfaceBytes > MAX_BYTES) {
          value.dispose();
          return;
        }
        layers = value;
        bytes += value.bytes;
      },
      takeLayers(page) {
        if (layers?.id !== page.id || layers.revision !== page.revision)
          return null;
        const value = layers;
        bytes -= layers.bytes;
        layers = null;
        return value;
      },
      has: (row, zoom) => !!find(taskFor(row, zoom)),
      get(row, zoom) {
        return find(taskFor(row, zoom), true)?.canvas || null;
      },
      request(rows, zoom, client = 'continuous', options = {}) {
        if (!clients.has(client)) return;
        clients.set(client, { rows, zoom, options });
        rebuild();
      },
      capture(row, zoom, canvas) {
        if (enabled()) put(taskFor(row, zoom), canvas);
        else canvas.width = canvas.height = 0;
      },
      paintThumbnail(row, canvas, edge = 96) {
        const request = taskFor(row, 1, 'navigator', { edge });
        const record = find(request, true);
        const old = surfaces.get(canvas);
        if (!record) {
          if (old?.revision !== row.revision) releaseSurface(canvas);
          return !!surfaces.get(canvas);
        }
        // A private small surface avoids stealing the continuous view's cached canvas.
        const stamp = `${record.generation}:${record.key}:${request.width}:${request.height}`;
        if (old?.stamp === stamp) return true;
        const source = record.canvas;
        const size = request.width * request.height * 4;
        // Reserve bytes before allocating, without evicting the source being copied.
        cache.delete(record.key);
        if (old) surfaceBytes -= old.bytes;
        surfaces.delete(canvas);
        evict(size);
        if (bytes + surfaceBytes + size > MAX_BYTES) {
          canvas.width = canvas.height = 0;
          cache.set(record.key, record);
          return false;
        }
        canvas.width = request.width;
        canvas.height = request.height;
        canvas
          .getContext('2d')
          .drawImage(source, 0, 0, canvas.width, canvas.height);
        surfaces.set(canvas, { stamp, revision: row.revision, bytes: size });
        surfaceBytes += size;
        cache.set(record.key, record);
        evict();
        return true;
      },
      releaseSurface,
      retry(id) {
        failures.delete(id);
        schedule();
      },
      failed: (id) => failures.has(id),
      invalidate(id) {
        if (layers?.id === id) dropLayers();
        for (const [key, record] of cache)
          if (record.id === id) {
            cache.delete(key);
            release(record);
          }
        failures.delete(id);
        if (active?.id === id) active.controller.abort();
      },
      inspect: () => ({
        previewBytes: bytes + surfaceBytes,
        previewCacheBytes: bytes,
        thumbnailBytes: surfaceBytes,
        previewConsumers: [...clients.keys()],
        previewCount: cache.size,
        previewJobs: Number(!!active),
        previewQueue: wanted.length,
        previewFailures: failures.size,
        previewErrors: [...failures.values()].map((f) => f.message),
        previewDurations: durations.slice(),
        decodePeakPixels,
        maxStepMs,
        longSteps,
        stepCount,
      }),
    };
  }
  return { resolution, MAX_PIXELS, MAX_BYTES, create };
});
