(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SoapyPanels.project.continuousPages = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  function geometry(pages, mode = 'continuous', direction = 'rtl') {
    const horizontal = mode === 'horizontal';
    const axis = horizontal ? 'x' : 'y',
      size = horizontal ? 'w' : 'h';
    const cross = horizontal ? 'h' : 'w';
    const extent = pages.reduce((total, page) => total + page[size], 0);
    const breadth = Math.max(1, ...pages.map((page) => page[cross]));
    let offset = 0;
    const rows = pages.map((page, order) => {
      const position =
        horizontal && direction === 'rtl' ? extent - offset - page.w : offset;
      const row = {
        ...page,
        order,
        x: horizontal ? position : (breadth - page.w) / 2,
        y: horizontal ? (breadth - page.h) / 2 : position,
      };
      offset += page[size];
      return row;
    });
    // Document order stays intact; visibility searches ascending physical coordinates.
    const index =
      horizontal && direction === 'rtl' ? rows.slice().reverse() : rows;
    return {
      rows,
      index,
      axis,
      size,
      byId: new Map(rows.map((row) => [row.id, row])),
      width: horizontal ? extent : breadth,
      height: horizontal ? breadth : extent,
    };
  }
  function visibleRows(rows, start, end, axis = 'y') {
    const size = axis === 'x' ? 'w' : 'h';
    let lo = 0,
      hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (rows[mid][axis] + rows[mid][size] <= start) lo = mid + 1;
      else hi = mid;
    }
    const result = [];
    for (let i = lo; i < rows.length && rows[i][axis] < end; i++)
      result.push(rows[i]);
    return result;
  }
  // Rows are indexed in physical order, including horizontal RTL documents.
  function pageAtCenter(model, position, activeId, movement) {
    const { index, axis, size } = model;
    if (!index.length) return null;
    let lo = 0,
      hi = index.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (index[mid][axis] + index[mid][size] < position) lo = mid + 1;
      else hi = mid;
    }
    const row = index[Math.min(lo, index.length - 1)];
    const next = index[lo + 1];
    if (next && position === next[axis]) {
      if (row.id === activeId) return row.id;
      if (next.id === activeId) return next.id;
      return movement < 0 ? row.id : next.id;
    }
    return row.id;
  }
  // One hydration at a time. Scroll input replaces the destination rather than
  // building a queue of every page passed along the way.
  function createScrollSelection(deps) {
    let pending = false,
      running = false,
      generation = 0,
      timer = null;
    function cancel() {
      generation++;
      pending = false;
      if (timer !== null) clearTimeout(timer);
      timer = null;
    }
    async function flush() {
      if (!pending || running) return;
      if (!deps.canSwitch()) {
        if (timer === null)
          timer = setTimeout(() => {
            timer = null;
            deps.wake();
          }, 50);
        return;
      }
      const id = deps.target();
      if (!id || id === deps.activeId()) {
        pending = false;
        return;
      }
      const token = generation;
      running = true;
      try {
        const result = await deps.activate(id);
        // A second wheel tick on the same failed page is not a new destination.
        if (!result && token === generation && deps.target() === id)
          pending = false;
      } finally {
        running = false;
        if (pending) deps.wake();
      }
    }
    return {
      request() {
        pending = true;
      },
      cancel,
      flush,
      pending: () => pending,
    };
  }
  function create(deps) {
    const { document, scroller, sizer, inner, pages, tr } = deps;
    let enabled = false,
      mode = 'single',
      direction = 'rtl',
      model = geometry([]),
      left = 0,
      top = 0;
    let width = 1,
      height = 1,
      frame = 0,
      visible = true,
      revision = 0;
    let singleView = null,
      lastActive = null,
      changing = false;
    let lastInput = 0,
      navigationTimer = null,
      playbackVisible = true;
    let movement = 1;
    const centerTarget = () =>
      pageAtCenter(
        model,
        ((horizontal() ? left + width / 2 : top + height / 2) -
          padding()[model.axis]) /
          zoom(),
        pages.activeId(),
        movement,
      );
    const selection = createScrollSelection({
      activeId: pages.activeId,
      target: centerTarget,
      canSwitch: () =>
        enabled &&
        !changing &&
        !pages.isBusy() &&
        deps.canSwitch() &&
        (!deps.canAutoSelect || deps.canAutoSelect()),
      activate: (id) => activate(id, false, true),
      wake: schedule,
    });
    const singleViews = new Map();
    const surfaces = new Map();
    const listeners = new Set();
    const layer = document.createElement('div');
    layer.className = 'continuous-pages';
    layer.hidden = true;
    scroller.prepend(layer);
    const bars = ['vertical', 'horizontal'].map((orientation) => {
      const bar = document.createElement('input');
      bar.type = 'range';
      bar.min = '0';
      bar.step = '1';
      bar.max = '0';
      bar.className = 'continuous-scrollbar ' + orientation;
      bar.setAttribute('aria-orientation', orientation);
      bar.hidden = true;
      bar.addEventListener('pointerdown', (e) => e.stopPropagation());
      bar.addEventListener('keydown', (e) => e.stopPropagation());
      bar.addEventListener('input', () => {
        if (orientation === 'vertical') scroll(left, Number(bar.value));
        else scroll(Number(bar.value), top);
      });
      scroller.append(bar);
      return bar;
    });
    const zoom = () => deps.zoom();
    const horizontal = () => mode === 'horizontal';
    const padding = (z = zoom()) => ({
      x: Math.max(24, (width - model.width * z) / 2),
      y: horizontal() ? Math.max(24, (height - model.height * z) / 2) : 24,
    });
    const bounds = () => {
      const p = padding();
      return {
        maxLeft: Math.max(0, model.width * zoom() + p.x * 2 - width),
        maxTop: Math.max(0, model.height * zoom() + p.y * 2 - height),
      };
    };
    function origin() {
      const p = padding(),
        row = model.byId.get(pages.activeId());
      return {
        x: p.x + (row?.x || 0) * zoom(),
        y: p.y + (row?.y || 0) * zoom(),
      };
    }
    function schedule() {
      if (!enabled || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        paint();
        void selection.flush();
      });
    }
    function cancelNavigation() {
      revision++;
      selection.cancel();
    }
    function scroll(x, y, interaction = true, select = interaction) {
      const b = bounds();
      const before = horizontal() ? left : top;
      left = clamp(x, 0, b.maxLeft);
      top = clamp(y, 0, b.maxTop);
      const delta = (horizontal() ? left : top) - before;
      if (enabled && select && delta) {
        movement = Math.sign(delta);
        // Cancel before the next animation frame can commit an obsolete page.
        if (pages.switchingTo() && pages.switchingTo() !== centerTarget())
          pages.cancelSwitch();
        selection.request();
      }
      if (interaction) {
        lastInput = performance.now();
        if (navigationTimer !== null) clearTimeout(navigationTimer);
        navigationTimer = setTimeout(() => {
          navigationTimer = null;
          schedule();
        }, 180);
        if (playbackVisible) {
          playbackVisible = false;
          deps.visibility(false);
        }
      }
      schedule();
    }
    function layout(preserveAnchor = true) {
      if (!enabled) return;
      width = scroller.clientWidth || 1;
      height = scroller.clientHeight || 1;
      const bg = deps.dimensions();
      const metadata = pages.metadata();
      const axis = model.axis,
        size = model.size;
      const offset = axis === 'x' ? left : top;
      const viewport = axis === 'x' ? width : height;
      const oldPadding = padding();
      const candidates = preserveAnchor
        ? visibleRows(
            model.index,
            (offset - oldPadding[axis]) / zoom(),
            (offset - oldPadding[axis] + viewport) / zoom(),
            axis,
          )
        : [];
      const anchor =
        horizontal() && direction === 'rtl' ? candidates.at(-1) : candidates[0];
      const anchorOffset = anchor
        ? offset - oldPadding[axis] - anchor[axis] * zoom()
        : 0;
      const crossOffset =
        anchor && horizontal() ? top - oldPadding.y - anchor.y * zoom() : 0;
      model = geometry(metadata, mode, direction);
      for (const id of singleViews.keys())
        if (!model.byId.has(id)) singleViews.delete(id);
      const replacement = anchor && model.byId.get(anchor.id);
      if (replacement) {
        const nextOffset =
          padding()[axis] +
          replacement[axis] * zoom() +
          (replacement[size] === anchor[size]
            ? anchorOffset
            : Math.min(anchorOffset, replacement[size] * zoom() - 1));
        if (axis === 'x') {
          left = nextOffset;
          top =
            padding().y +
            replacement.y * zoom() +
            (replacement.h === anchor.h
              ? crossOffset
              : Math.min(crossOffset, replacement.h * zoom() - 1));
        } else top = nextOffset;
      }
      const o = origin();
      inner.style.width = bg.w + 'px';
      inner.style.height = bg.h + 'px';
      inner.style.transform = '';
      sizer.style.width = bg.w + 'px';
      sizer.style.height = bg.h + 'px';
      sizer.style.margin = '0';
      scroll(left, top, false);
      paint();
      return { marginX: o.x, marginY: o.y, slackX: 0, slackY: 0 };
    }
    function setEditorVisible(value) {
      if (visible === value) return;
      visible = value;
      // Image layers explicitly set visibility:visible. Opacity suppresses the
      // whole subtree without disturbing measurements needed during restore.
      sizer.style.opacity = value ? '' : '0';
      sizer.inert = !value;
    }
    function hideEditor() {
      setEditorVisible(false);
      schedule();
    }
    function paint() {
      if (!enabled) return;
      const z = zoom(),
        p = padding(),
        active = pages.activeId();
      const b = bounds();
      const o = origin();
      const bg = deps.dimensions();
      const live = !pages.isBusy() || !!pages.switchingTo();
      const nextVisible =
        live &&
        o.y + bg.h * z > top &&
        o.y < top + height &&
        o.x + bg.w * z > left &&
        o.x < left + width;
      setEditorVisible(nextVisible);
      sizer.style.transformOrigin = '0 0';
      sizer.style.transform = `translate3d(${o.x - left}px,${o.y - top}px,0) scale(${z})`;
      const nextPlayback = visible && navigationTimer === null;
      if (playbackVisible !== nextPlayback) {
        playbackVisible = nextPlayback;
        deps.visibility(nextPlayback);
      }
      const axis = model.axis,
        size = model.size;
      const offset = horizontal() ? left : top,
        viewport = horizontal() ? width : height;
      const nearby = visibleRows(
        model.index,
        (offset - p[axis] - viewport) / z,
        (offset - p[axis] + viewport * 2) / z,
        axis,
      );
      const ranked = nearby
        .filter((r) => r.id !== active || !live)
        .sort((a, b) => {
          const distance = (r) =>
            Math.max(
              0,
              offset - (p[axis] + (r[axis] + r[size]) * z),
              p[axis] + r[axis] * z - offset - viewport,
            );
          const priority = (r) => {
            const gap = distance(r);
            if (!gap) return 0;
            const ahead = (p[axis] + r[axis] * z - offset) * movement > 0;
            return gap + (ahead ? 0 : viewport);
          };
          return priority(a) - priority(b);
        });
      const visibleIds = new Set(
        visibleRows(
          model.index,
          (offset - p[axis]) / z,
          (offset - p[axis] + viewport) / z,
          axis,
        ).map((row) => row.id),
      );
      layer.style.setProperty('--page-zoom', String(z));
      deps.previews.request(ranked, z, 'continuous', { visibleIds });
      const retained = new Set(
        nearby.filter((r) => r.id !== active || !live).map((r) => r.id),
      );
      for (const [id, node] of surfaces)
        if (!retained.has(id)) {
          node.remove();
          surfaces.delete(id);
        }
      let previousNode = null;
      for (const row of nearby.slice().sort((a, b) => a.order - b.order)) {
        if (row.id === active && live) continue;
        let node = surfaces.get(row.id);
        if (!node) {
          node = document.createElement('button');
          node.type = 'button';
          node.className = 'continuous-page';
          node.dataset.pageId = row.id;
          node.addEventListener('pointerdown', (e) => e.stopPropagation());
          node.addEventListener('keydown', (e) => e.stopPropagation());
          node.addEventListener('click', (e) => {
            e.stopPropagation();
            activate(row.id, false);
          });
          layer.append(node);
          surfaces.set(row.id, node);
        }
        // Keep DOM focus order in document order, even when RTL positions run backwards.
        const nextNode = previousNode
          ? previousNode.nextSibling
          : layer.firstChild;
        if (node !== nextNode) layer.insertBefore(node, nextNode);
        previousNode = node;
        node.setAttribute(
          'aria-label',
          tr('pages.editPage', { name: row.name }),
        );
        node.style.width = row.w * z + 'px';
        node.style.height = row.h * z + 'px';
        node.style.transform = `translate3d(${p.x + row.x * z - left}px,${p.y + row.y * z - top}px,0)`;
        const preview = deps.previews.get(row, z);
        // Use the actual page color while a cold preview is being decoded.
        node.classList.toggle('page-checker', row.checker);
        node.style.backgroundColor = row.baseColor || '';
        if (preview) {
          if (node.firstChild !== preview) node.replaceChildren(preview);
          node.classList.remove('loading');
        } else {
          node.textContent = deps.previews.failed(row.id)
            ? tr('pages.previewRetry')
            : '';
          node.classList.add('loading');
        }
      }
      bars[0].max = String(b.maxTop);
      bars[0].value = String(top);
      bars[0].hidden = !b.maxTop;
      bars[1].max = String(b.maxLeft);
      bars[1].value = String(left);
      bars[1].hidden = !b.maxLeft;
      deps.cameraChanged();
    }
    async function activate(id, navigate = true, automatic = false) {
      if (!automatic) cancelNavigation();
      if (!pages.switchingTo() && (pages.isBusy() || !deps.canSwitch()))
        return false;
      if (id === pages.activeId() && !pages.isBusy()) {
        if (navigate) reveal(id);
        return true;
      }
      const previous = { left, top };
      const token = revision;
      changing = true;
      deps.previews.retry(id);
      try {
        const result = pages.activate(id);
        // Move the camera immediately. The editor stays at its own document
        // coordinates until the destination replaces its preview.
        if (navigate && pages.switchingTo() === id) reveal(id);
        return await result;
      } catch (error) {
        if (token === revision && !selection.pending()) {
          if (navigate) scroll(previous.left, previous.top, false);
          deps.report(error);
        } else if (automatic && token === revision) deps.report(error);
        return false;
      } finally {
        changing = false;
        schedule();
      }
    }
    function reveal(id) {
      const row = model.byId.get(id);
      if (!row) return;
      const p = padding(),
        z = zoom();
      const pageLeft = p.x + row.x * z,
        pageWidth = row.w * z;
      if (horizontal()) {
        const pageTop = p.y + row.y * z,
          pageHeight = row.h * z;
        const x =
          pageWidth <= width
            ? pageLeft + pageWidth / 2 - width / 2
            : direction === 'rtl'
              ? pageLeft + pageWidth - width
              : pageLeft;
        const y =
          pageHeight <= height
            ? pageTop + pageHeight / 2 - height / 2
            : pageTop;
        scroll(x, y, false);
        return;
      }
      let x = left;
      // Mixed page widths can put the newly active page outside the camera.
      if (
        pageLeft + pageWidth <= left ||
        pageLeft >= left + width ||
        (pageWidth <= width &&
          (pageLeft < left || pageLeft + pageWidth > left + width))
      )
        x = pageLeft + pageWidth / 2 - width / 2;
      scroll(x, p.y + row.y * z, false);
    }
    function changed({ replaced = false, switched: activation = false } = {}) {
      if (!enabled) return;
      const active = pages.activeId();
      const switched = replaced || lastActive !== active;
      lastActive = active;
      if (switched && !changing) cancelNavigation();
      if (replaced) singleViews.clear();
      if (activation && changing) {
        const bg = deps.dimensions();
        inner.style.width = sizer.style.width = bg.w + 'px';
        inner.style.height = sizer.style.height = bg.h + 'px';
        paint();
      } else layout(!replaced);
      // Explicit canvas clicks preserve the camera; tab/add/delete navigation reveals it.
      if (switched && !changing) reveal(active);
    }
    function syncControls() {
      for (const [id, selected] of [
        ['mi-layout-single', !enabled],
        ['mi-layout-continuous', mode === 'continuous'],
        ['mi-layout-horizontal', horizontal()],
        ['mi-direction-rtl', direction === 'rtl'],
        ['mi-direction-ltr', direction === 'ltr'],
      ])
        document
          .getElementById(id)
          .setAttribute('aria-pressed', String(selected));
      listeners.forEach((listener) => listener());
    }
    function setMode(value) {
      value = ['continuous', 'horizontal'].includes(value) ? value : 'single';
      if (value === mode) return true;
      if (!deps.canSwitch()) return false;
      cancelNavigation();
      const wasEnabled = enabled;
      mode = value;
      if (value !== 'single' && !wasEnabled) {
        singleView = deps.getSingleView();
        singleViews.set(pages.activeId(), singleView);
        enabled = true;
        document.body.classList.add('continuous-layout');
        layer.hidden = false;
        scroller.scrollLeft = scroller.scrollTop = 0;
        lastActive = pages.activeId();
        deps.previews.enable();
        layout(false);
        reveal(lastActive);
      } else if (value !== 'single') {
        layout(false);
        reveal(pages.activeId());
      } else {
        enabled = false;
        if (navigationTimer !== null) clearTimeout(navigationTimer);
        navigationTimer = null;
        playbackVisible = true;
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        deps.previews.disable();
        layer.replaceChildren();
        surfaces.clear();
        layer.hidden = true;
        bars.forEach((bar) => {
          bar.hidden = true;
        });
        document.body.classList.remove('continuous-layout');
        sizer.style.transform = '';
        setEditorVisible(true);
        sizer.style.margin = '';
        deps.visibility(true);
        deps.restoreSingleView(singleViews.get(pages.activeId()) || singleView);
      }
      syncControls();
      return true;
    }
    function setEnabled(value) {
      return setMode(value ? 'continuous' : 'single');
    }
    function setDirection(value) {
      value = value === 'ltr' ? 'ltr' : 'rtl';
      if (direction === value) return true;
      if (!deps.canSwitch()) return false;
      cancelNavigation();
      direction = value;
      if (horizontal()) {
        layout(false);
        reveal(pages.activeId());
      }
      try {
        localStorage.setItem('soapy.pageReadingDirection', direction);
      } catch {
        /* Optional preference. */
      }
      syncControls();
      return true;
    }
    function zoomAt(previous, next, x, y) {
      cancelNavigation();
      const oldPadding = padding(previous);
      const docX = (left + x - oldPadding.x) / previous;
      const docY = (top + y - oldPadding.y) / previous;
      const p = padding();
      scroll(docX * next + p.x - x, docY * next + p.y - y, true, false);
      layout();
    }
    function wheel(event) {
      // A lone page uses the same cursor-centered zoom as Single Page.
      if (!enabled || pages.count() <= 1 || event.ctrlKey || event.metaKey)
        return false;
      event.preventDefault();
      const factor =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? horizontal() && !event.shiftKey
              ? width
              : height
            : 1;
      if (horizontal()) {
        if (event.shiftKey)
          scroll(left, top + (event.deltaY || event.deltaX) * factor);
        else {
          const delta =
            Math.abs(event.deltaX) > Math.abs(event.deltaY)
              ? event.deltaX
              : event.deltaY * (direction === 'rtl' ? -1 : 1);
          scroll(left + delta * factor, top);
        }
      } else
        scroll(
          left + (event.shiftKey ? event.deltaY : event.deltaX) * factor,
          top + (event.shiftKey ? 0 : event.deltaY) * factor,
        );
      return true;
    }
    function translate() {
      bars[0].setAttribute('aria-label', tr('pages.scrollVertical'));
      bars[1].setAttribute('aria-label', tr('pages.scrollHorizontal'));
      layout();
    }
    for (const type of [
      'pointerdown',
      'pointerup',
      'keydown',
      'input',
      'beforeinput',
    ]) {
      document.addEventListener(
        type,
        () => {
          if (enabled) lastInput = performance.now();
        },
        true,
      );
    }
    document.getElementById('mi-layout-single').onclick = () =>
      setEnabled(false);
    document.getElementById('mi-layout-continuous').onclick = () =>
      setEnabled(true);
    document.getElementById('mi-layout-horizontal').onclick = () =>
      setMode('horizontal');
    document.getElementById('mi-direction-rtl').onclick = () =>
      setDirection('rtl');
    document.getElementById('mi-direction-ltr').onclick = () =>
      setDirection('ltr');
    // Layout is session-only. Restore direction without moving the camera or
    // waiting for fonts, which could overwrite a choice made during startup.
    try {
      if (localStorage.getItem('soapy.pageReadingDirection') === 'ltr')
        direction = 'ltr';
    } catch {
      /* Keep the default when storage is unavailable. */
    }
    syncControls();
    deps.i18n.onChange(translate);
    translate();
    return {
      enabled: () => enabled,
      navigating: () => enabled && navigationTimer !== null,
      visible: () => !enabled || visible,
      layout,
      changed,
      cancelNavigation,
      hideEditor,
      updateRevision(id, value) {
        const row = model.byId.get(id);
        if (!row) return;
        row.revision = value;
        Object.assign(row, pages.backdrop(deps.dimensions()));
      },
      origin,
      bounds,
      scroll,
      left: () => left,
      top: () => top,
      zoomAt,
      wheel,
      activate,
      setEnabled,
      setMode,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      setDirection,
      repaint: schedule,
      idle: () =>
        !changing &&
        !pages.isBusy() &&
        performance.now() - lastInput > 180 &&
        deps.idle(),
      singleView: (id, fallback) => singleViews.get(id) || fallback,
      rememberView: (id, view) => {
        if (view) singleViews.set(id, view);
      },
      inspect: () => ({
        enabled,
        mode,
        direction,
        visible,
        playbackVisible,
        left,
        top,
        width: model.width,
        height: model.height,
        mounted: surfaces.size,
        revision,
        selectionPending: selection.pending(),
        ...deps.previews.inspect(),
      }),
    };
  }
  return { geometry, visibleRows, pageAtCenter, createScrollSelection, create };
});
