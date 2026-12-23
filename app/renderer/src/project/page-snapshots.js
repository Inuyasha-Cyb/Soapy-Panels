(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SoapyPanels.project.pageSnapshots = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  function createPageSnapshots(deps) {
    const clone = (value) => JSON.parse(JSON.stringify(value));
    const encodingCache = new Map();
    function content(page) {
      const source = deps.normalize ? deps.normalize(page.data) : page.data;
      // Runtime selection, viewport and session-only videos are not saved artwork.
      const bg = {
        ...source.bg,
        images: (source.bg.images || []).filter((i) => i.mediaKind !== 'video'),
      };
      delete bg.image;
      delete bg.imageSrc;
      const bubbles = source.bubbles.map((b) => ({
        ...b,
        textVertical: b.textVertical === true,
        strokeGradient: b.strokeGradient || null,
      }));
      const value = deps.canonicalString({ bg, bubbles, animationPlayback: source.animationPlayback });
      if (page.dirty !== value) page.dirty = value;
      return page.dirty;
    }
    function takeProjectSnapshot() {
      return {
        pages: deps.pages().map((p) => ({
          id: p.id,
          name: p.name,
          defaultNameNumber: p.defaultNameNumber,
          content:
            p.id === deps.activeId() || p.dirty === null ? content(p) : p.dirty,
        })),
        styles: deps.canonicalString(deps.styles()),
        pageAnimation: deps.canonicalString(deps.pageAnimation ? deps.pageAnimation() : null),
      };
    }
    function equals(a, b) {
      return (
        a === b ||
        !!(
          a &&
          b &&
          a.styles === b.styles &&
          a.pageAnimation === b.pageAnimation &&
          a.pages.length === b.pages.length &&
          a.pages.every(
            (p, i) =>
              p.id === b.pages[i].id &&
              p.name === b.pages[i].name &&
              p.defaultNameNumber === b.pages[i].defaultNameNumber &&
              p.content === b.pages[i].content,
          )
        )
      );
    }
    function capture() {
      const snapshot = takeProjectSnapshot();
      const data = {
        version: 2,
        activePageId: deps.activeId(),
        pages: snapshot.pages.map((p) => ({
          id: p.id,
          name: p.name,
          ...(p.defaultNameNumber === undefined
            ? {}
            : { defaultNameNumber: p.defaultNameNumber }),
          ...JSON.parse(p.content),
        })),
        savedStyles: JSON.parse(snapshot.styles),
        ...(snapshot.pageAnimation && snapshot.pageAnimation !== 'null' ? { pageAnimation: JSON.parse(snapshot.pageAnimation) } : {}),
      };
      const sources = new Map();
      for (const page of data.pages)
        for (const entry of page.bg.images)
          sources.set(entry.id, {
            src: entry.src,
            blob: deps.getBlob(entry.id),
          });
      return { snapshot, data, sources };
    }
    async function toBlob(captured) {
      const data = clone(captured.data),
        used = new Set();
      for (const page of data.pages)
        for (const entry of page.bg.images) {
          const source = captured.sources.get(entry.id),
            key = source.blob || source.src;
          used.add(key);
          if (typeof entry.src === 'string' && entry.src.startsWith('data:'))
            continue;
          if (!encodingCache.has(key))
            encodingCache.set(
              key,
              Promise.resolve(
                source.blob
                  ? deps.blobToDataUrl(source.blob)
                  : deps.sourceToDataUrl(source.src),
              ).catch((e) => {
                encodingCache.delete(key);
                throw e;
              }),
            );
          entry.src = await encodingCache.get(key);
          if (!entry.src?.startsWith('data:'))
            throw new Error('Project media could not be embedded');
        }
      for (const key of encodingCache.keys())
        if (!used.has(key)) encodingCache.delete(key);
      if (deps.validate) deps.validate(data);
      const blob = new Blob([JSON.stringify(data)], { type: deps.mimeType });
      if (deps.maxBytes && blob.size > deps.maxBytes)
        throw new Error('Project exceeds size limit');
      return blob;
    }
    return { takeProjectSnapshot, equals, capture, toBlob };
  }
  return { createPageSnapshots };
});
