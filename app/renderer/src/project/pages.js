(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.SoapyPanels.project.pages = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const clone = (value) => JSON.parse(JSON.stringify(value));
  // Source strings are immutable; preserve them without serializing embedded media.
  function copyPreview(value) {
    if (Array.isArray(value)) return value.map(copyPreview);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, copyPreview(entry)]),
    );
  }
  // The preview bitmap retains its alpha. The checker belongs to the editor,
  // and partially transparent artwork shows the workspace underneath.
  function backdrop(bg) {
    const opacity = bg.opacity ?? 0;
    return {
      checker: opacity <= 0.001,
      baseColor: opacity >= 0.999 && !bg.gradient ? bg.color : null,
    };
  }
  function createPages(deps) {
    let pages = [],
      activeId = null,
      busy = false;
    const makeId = deps.uid;
    function makePage(data, name, id, defaultNameNumber) {
      return {
        id: id || makeId(),
        name,
        ...(defaultNameNumber === undefined ? {} : { defaultNameNumber }),
        data,
        history: deps.createHistory(),
        view: null,
        dirty: null,
        revision: 0,
      };
    }
    function displayName(page) {
      return page.defaultNameNumber === undefined
        ? page.name
        : deps.defaultName(page.defaultNameNumber);
    }
    function nextDefaultNumber() {
      const used = new Set(pages.map((p) => p.defaultNameNumber));
      let number = 1;
      while (used.has(number)) number++;
      return number;
    }
    function active() {
      return pages.find((page) => page.id === activeId);
    }
    function sync() {
      if (busy || !active()) return;
      active().data = deps.capture();
      active().dirty = null;
      active().history = deps.getHistory();
      active().view = deps.getView();
    }
    function changed() {
      deps.render();
      if (deps.changed) deps.changed();
    }
    function reset() {
      deps.resetNavigation?.();
      pages.forEach((p) => {
        if (p.history !== deps.getHistory()) p.history.dispose();
      });
      pages = [makePage(deps.capture(), deps.defaultName(1), undefined, 1)];
      activeId = pages[0].id;
      pages[0].history.dispose();
      pages[0].history = deps.getHistory();
      changed();
    }
    async function show(page, options = {}) {
      busy = true;
      let restored = false;
      try {
        deps.setBusy(true);
        if (deps.beforeShow) await deps.beforeShow(active(), page, options);
        deps.setHistory(page.history);
        await deps.restore(page.data, page.view, options);
        if (!page.history.getState().past.length) deps.resetHistory();
        activeId = page.id;
        restored = true;
      } finally {
        busy = false;
        deps.setBusy(false);
        // Replacement installs the new page list immediately after show().
        // Never position the incoming editor using the previous document's rows.
        if (!options.replace || !restored) deps.render();
      }
    }
    // Keep the live page and history intact until the destination is ready.
    // Each burst owns a single preparation loop, even for non-abortable decoders.
    let switching = null;
    function retarget(target) {
      if (switching.target !== target) {
        switching.target = target;
        switching.controller?.abort();
        deps.previewSwitch?.(target);
      }
      return switching.done;
    }
    async function drain(job, outgoing) {
      try {
        deps.setBusy(true);
        deps.previewSwitch?.(job.target);
        await deps.beforeShow?.(outgoing, job.target, { switching: true });
        while (job.target !== outgoing) {
          const page = job.target;
          const controller = (job.controller = new AbortController());
          let prepared;
          try {
            prepared = await deps.prepareSwitch(page, controller.signal);
            if (controller.signal.aborted) continue;
            deps.setHistory(page.history);
            try {
              deps.commitSwitch(page, prepared, outgoing);
            } catch (error) {
              deps.setHistory(outgoing.history);
              throw error;
            }
            activeId = page.id;
            if (!page.history.getState().past.length) deps.resetHistory();
            return page;
          } catch (error) {
            if (!controller.signal.aborted) throw error;
          } finally {
            if (prepared) deps.disposeSwitch(prepared);
          }
        }
        return null;
      } finally {
        switching = null;
        busy = false;
        deps.setBusy(false);
        deps.render({ switched: true });
      }
    }
    async function activate(id) {
      if (deps.prepareSwitch) {
        const target = pages.find((page) => page.id === id);
        if (!target) return false;
        if (switching) return (await retarget(target)) === target;
        if (busy || id === activeId || !deps.canSwitch()) return false;
        deps.finishEdit();
        sync();
        busy = true;
        const job = (switching = { target });
        job.done = drain(job, active());
        return (await job.done) === target;
      }
      if (busy || id === activeId || !deps.canSwitch()) return false;
      const target = pages.find((page) => page.id === id);
      if (!target) return false;
      deps.finishEdit();
      sync();
      const outgoing = active();
      try {
        await show(target);
      } catch (error) {
        await show(outgoing);
        throw error;
      }
      sync();
      return true;
    }
    async function replace(document, options) {
      if (busy) throw new Error('Page transition already in progress');
      deps.resetNavigation?.();
      const incoming = document.pages || [
        {
          bg: document.bg,
          bubbles: document.bubbles || [],
          animationPlayback: document.animationPlayback,
          name: deps.defaultName(1),
          defaultNameNumber: 1,
        },
      ];
      const next = incoming.map((p, i) =>
        makePage(
          clone(
            deps.normalize
              ? deps.normalize(p)
              : { bg: p.bg, bubbles: p.bubbles || [], animationPlayback: p.animationPlayback },
          ),
          p.name || deps.defaultName(i + 1),
          p.id,
          p.defaultNameNumber,
        ),
      );
      const target =
        next.find((p) => p.id === document.activePageId) || next[0];
      // Validation happens before this point; only active-page resources are hydrated.
      await show(target, {
        ...options,
        replace: true,
        savedStyles: document.savedStyles || [],
      });
      pages.forEach((p) => p.history.dispose());
      pages = next;
      activeId = target.id;
      deps.replaced?.(document);
      deps.resetHistory();
      sync();
      deps.render({ replaced: true });
    }
    async function add(duplicate = false) {
      if (busy || !deps.canSwitch() || pages.length >= 1000) return false;
      deps.finishEdit();
      sync();
      const source = active();
      let data;
      if (duplicate) data = deps.duplicate(source.data);
      else
        data = {
          bg: {
            ...clone(source.data.bg),
            images: [],
            paintMask: { strokes: [] },
          },
          bubbles: [],
        };
      delete data.bg.image;
      delete data.bg.imageSrc;
      const number = nextDefaultNumber();
      const page = makePage(data, deps.defaultName(number), undefined, number);
      pages.splice(pages.indexOf(source) + 1, 0, page);
      try {
        await show(page);
      } catch (error) {
        pages.splice(pages.indexOf(page), 1);
        await show(source);
        throw error;
      }
      deps.duplicated?.(duplicate ? source.id : null, page.id);
      deps.resetHistory();
      sync();
      changed();
      return page.id;
    }
    function rename(id, name) {
      if (busy || !deps.canSwitch()) return false;
      const p = pages.find((p) => p.id === id);
      name = String(name || '')
        .trim()
        .slice(0, 120);
      if (!p || !name) return false;
      p.name = name;
      delete p.defaultNameNumber;
      changed();
      return true;
    }
    function moveTo(id, index) {
      if (
        busy ||
        !deps.canSwitch() ||
        !Number.isInteger(index) ||
        index < 0 ||
        index >= pages.length
      )
        return false;
      const from = pages.findIndex((page) => page.id === id);
      if (from < 0 || from === index) return false;
      const [page] = pages.splice(from, 1);
      pages.splice(index, 0, page);
      changed();
      return true;
    }
    function move(id, direction) {
      if (![-1, 1].includes(direction)) return false;
      const from = pages.findIndex((page) => page.id === id);
      return from >= 0 && moveTo(id, from + direction);
    }
    async function remove(id) {
      if (busy || pages.length === 1 || !deps.canSwitch()) return false;
      deps.finishEdit();
      sync();
      const i = pages.findIndex((p) => p.id === id);
      if (i < 0) return false;
      const page = pages[i];
      if (
        (page.data.bubbles.length ||
          page.data.bg.opacity > 0 ||
          page.data.bg.gradient ||
          page.data.bg.images.length ||
          page.data.bg.paintMask?.strokes?.length) &&
        !(await deps.confirmDelete(() => displayName(page)))
      )
        return false;
      if (id === activeId) await show(pages[i + 1] || pages[i - 1]);
      pages.splice(i, 1);
      page.history.dispose();
      deps.pruneSources(pages);
      changed();
      return true;
    }
    function read() {
      sync();
      return pages;
    }
    return {
      backdrop,
      metadata: () => {
        // Live edits can precede the next history snapshot.
        const live = !busy && deps.getActiveBackground?.();
        return pages.map((p) => {
          const bg = live && p.id === activeId ? live : p.data.bg;
          return {
            id: p.id,
            name: displayName(p),
            w: bg.w,
            h: bg.h,
            revision: p.revision,
            ...backdrop(bg),
          };
        });
      },
      previewData: (id) => {
        const p = pages.find((page) => page.id === id);
        return p ? copyPreview(p.data) : null;
      },
      invalidate: () => {
        const p = active();
        if (p && !busy) {
          p.revision++;
          deps.previewChanged?.(p.id);
        }
      },
      reset,
      replace,
      activate,
      add,
      rename,
      move,
      moveTo,
      remove,
      read,
      mediaImages: () =>
        pages.flatMap((p) =>
          p.id === activeId && !busy
            ? deps.getImages()
            : p.data.bg.images || [],
        ),
      count: () => pages.length,
      activeId: () => activeId,
      isBusy: () => busy,
      switchingTo: () => switching?.target.id,
      cancelSwitch: () => {
        if (switching) retarget(active());
      },
      inspect: () => ({
        activeId,
        busy,
        switchingTo: switching?.target.id,
        pages: pages.map((p) => ({
          id: p.id,
          name: displayName(p),
          ...(p.defaultNameNumber === undefined
            ? {}
            : { defaultNameNumber: p.defaultNameNumber }),
        })),
      }),
    };
  }
  return { createPages };
});
