(function () {
  const root = window.SoapyPanels,
    timelineApi = root.media.pageAnimation;
  root.media.pageSequence = { createSession, encodeGif, estimateGif };
  async function createSession(pages, settings, deps, signal, maximum = 1024) {
    const timeline = timelineApi.compile(pages, settings);
    if (!timeline.pages.length) throw new Error(deps.tr('sequence.noPages'));
    const size =
      deps.size ||
      timelineApi.dimensions(timeline.pages[0], timeline.settings, maximum);
    const cache = new Map();
    let disposed = false;
    const scratch = document.createElement('canvas');
    const surfaces = [
      document.createElement('canvas'),
      document.createElement('canvas'),
    ];
    surfaces.forEach((c) => {
      c.width = size.width;
      c.height = size.height;
    });
    async function renderPage(id, time, target, staticFrame) {
      signal.throwIfAborted();
      if (disposed) throw new DOMException('Canceled', 'AbortError');
      let entry = cache.get(id);
      if (!entry) {
        entry = await deps.loadPage(
          timeline.pages.find((p) => p.id === id),
          signal,
          maximum,
          timeline.settings.bubbles,
        );
        if (disposed || signal.aborted) {
          entry.dispose();
          signal.throwIfAborted();
          throw new DOMException('Canceled', 'AbortError');
        }
        cache.set(id, entry);
      }
      await entry.render(time, scratch, staticFrame);
      signal.throwIfAborted();
      const ctx = target.getContext('2d');
      ctx.globalAlpha = 1;
      ctx.fillStyle = timeline.settings.background;
      ctx.fillRect(0, 0, size.width, size.height);
      const scale = Math.min(
        size.width / scratch.width,
        size.height / scratch.height,
      );
      ctx.drawImage(
        scratch,
        (size.width - scratch.width * scale) / 2,
        (size.height - scratch.height * scale) / 2,
        scratch.width * scale,
        scratch.height * scale,
      );
    }
    function dispose() {
      disposed = true;
      cache.forEach((entry) => entry.dispose());
      cache.clear();
      [scratch, ...surfaces].forEach((c) => {
        c.width = c.height = 0;
      });
    }
    return {
      timeline,
      durationMs: timeline.durationMs,
      ...size,
      dispose,
      inspect: () => ({ decodedPages: cache.size }),
      async render(time, canvas, staticFrame = false) {
        const frame = timelineApi.evaluate(timeline, time);
        signal.throwIfAborted();
        for (const [id, entry] of cache)
          if (id !== frame.pageId && id !== frame.nextId) {
            entry.dispose();
            cache.delete(id);
          }
        await renderPage(
          frame.pageId,
          frame.localTimeMs,
          surfaces[0],
          staticFrame,
        );
        if (frame.nextId)
          await renderPage(frame.nextId, 0, surfaces[1], staticFrame);
        signal.throwIfAborted();
        if (canvas.width !== size.width) canvas.width = size.width;
        if (canvas.height !== size.height) canvas.height = size.height;
        root.media.pageTransitions.render(
          canvas.getContext('2d'),
          surfaces[0],
          frame.nextId ? surfaces[1] : null,
          frame.transition || { type: 'cut' },
          frame.progress,
        );
        return frame;
      },
    };
  }
  async function encodeGif(session, { signal, onChunk, progress = () => {} }) {
    const canvas = document.createElement('canvas'),
      fps = 12;
    const writer = await root.media.gifStream.create({
      width: session.width,
      height: session.height,
      loop: session.timeline.loop,
      signal,
      onChunk,
    });
    const frames = Math.max(1, Math.ceil((session.durationMs * fps) / 1000));
    try {
      for (let i = 0; i < frames; i++) {
        signal.throwIfAborted();
        const start = Math.round((i * 1000) / fps / 10) * 10;
        const end =
          Math.round(
            Math.min(session.durationMs, ((i + 1) * 1000) / fps) / 10,
          ) * 10;
        await session.render(start, canvas);
        await writer.add(
          canvas
            .getContext('2d')
            .getImageData(0, 0, canvas.width, canvas.height).data.buffer,
          Math.max(20, end - start),
        );
        progress((i + 1) / frames);
      }
      await writer.finish();
      return { frameCount: frames, durationMs: session.durationMs };
    } finally {
      writer.dispose();
      canvas.width = canvas.height = 0;
    }
  }
  async function estimateGif(session, signal) {
    const canvas = document.createElement('canvas');
    let bytes = 0;
    const writer = await root.media.gifStream.create({
      width: session.width,
      height: session.height,
      loop: session.timeline.loop,
      signal,
      onChunk: (chunk) => {
        bytes += chunk.byteLength;
      },
    });
    const samples = Math.min(8, Math.max(2, session.timeline.segments.length));
    try {
      for (let i = 0; i < samples; i++) {
        await session.render(
          (session.durationMs * (i + 0.5)) / samples,
          canvas,
        );
        await writer.add(
          canvas
            .getContext('2d')
            .getImageData(0, 0, canvas.width, canvas.height).data.buffer,
          80,
        );
      }
      await writer.finish();
      const dynamic = session.timeline.segments.reduce((sum, segment) => {
        const page = session.timeline.pages.find(
          (p) => p.id === segment.pageId,
        );
        const data = page.data || page;
        const animated =
          segment.kind === 'transition' ||
          data.bg.images?.some((i) => ['gif', 'video'].includes(i.mediaKind)) ||
          (session.timeline.settings.bubbles &&
            root.text.animation.durationMs(
              data.bubbles,
              data.animationPlayback,
            ) > 0);
        return (
          sum +
          (animated
            ? Math.ceil((segment.durationMs * 12) / 1000)
            : Math.ceil(segment.durationMs / 655350))
        );
      }, 0);
      return Math.max(bytes, (bytes / samples) * dynamic);
    } finally {
      writer.dispose();
      canvas.width = canvas.height = 0;
    }
  }
})();
