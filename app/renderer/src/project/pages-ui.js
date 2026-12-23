(function (root) {
  root.SoapyPanels.project.pagesUI = function (deps) {
    const {
      document,
      pages,
      tr,
      i18n,
      report,
      updateLayout,
      navigate = pages.activate,
    } = deps;
    const win = document.defaultView,
      bar = document.querySelector('#pageTabsBar');
    const tabs = document.querySelector('#pageTabs'),
      menu = document.querySelector('#pageMenu');
    const visibilityToggle = document.querySelector('#mi-toggle-pages'),
      visibilityLabel = visibilityToggle.querySelector('span');
    const add = document.querySelector('#pageAdd'),
      toggle = document.querySelector('#pageMenuButton');
    const wrap = bar.parentElement;
    const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
    const read = (key, fallback) => {
      try {
        return win.localStorage.getItem(key) ?? fallback;
      } catch {
        return fallback;
      }
    };
    const save = (key, value) => {
      try {
        win.localStorage.setItem(key, String(value));
      } catch {
        /* Optional preferences. */
      }
    };
    let presentation =
      read('soapy.pagesPresentation', 'filmstrip') === 'sidebar'
        ? 'sidebar'
        : 'filmstrip';
    const storedSize = (key, fallback, min, max) => {
      const n = Number(read(key, fallback));
      return Number.isFinite(n) ? clamp(n, min, max) : fallback;
    };
    let filmstripHeight = storedSize(
      'soapy.pagesFilmstripHeight',
      160,
      120,
      260,
    );
    let sidebarWidth = storedSize('soapy.pagesSidebarWidth', 240, 200, 360);
    let previews = null,
      layoutControl = null,
      gesture = null,
      frame = 0,
      layoutFrame = 0,
      inputTimer = null;
    let lastInput = 0,
      lastActive = null,
      lastPresentation = null,
      lastActivePreview = 0,
      current = [],
      info = { pages: [], activeId: null, busy: false };
    const nodes = new Map();
    const header = document.createElement('div');
    header.className = 'pages-heading';
    const title = document.createElement('strong');
    title.dataset.i18n = 'pages.title';
    const count = document.createElement('span');
    count.className = 'pages-count';
    const selector = document.createElement('select');
    selector.id = 'pagesPresentation';
    for (const value of ['filmstrip', 'sidebar']) {
      const option = document.createElement('option');
      option.value = value;
      selector.append(option);
    }
    const hide = document.createElement('button');
    hide.type = 'button';
    hide.className = 'pages-hide';
    const svgNS = 'http://www.w3.org/2000/svg';
    const eye = document.createElementNS(svgNS, 'svg');
    eye.setAttribute('viewBox', '0 0 24 24');
    eye.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute(
      'd',
      'M3 3l18 18M9.5 5.4C10.3 5.1 11.1 5 12 5c5 0 8.4 4.1 10 7a16 16 0 0 1-3.1 4M6.1 6.1A17 17 0 0 0 2 12c1.6 2.9 5 7 10 7 1.7 0 3.3-.5 4.7-1.3M10 10a3 3 0 0 0 4 4',
    );
    eye.append(path);
    const hideLabel = document.createElement('span');
    const hideShort = document.createElement('span');
    hideShort.className = 'hide-short';
    hide.append(eye, hideLabel, hideShort);
    const actions = document.createElement('div');
    actions.className = 'pages-actions';
    const animate = document.querySelector('#pageAnimate');
    actions.append(add, ...(animate ? [animate] : []), toggle, hide);
    header.append(title, count, selector, actions);
    bar.prepend(header);
    const track = document.createElement('div');
    track.className = 'pages-track';
    tabs.replaceChildren(track);
    const controls = document.createElement('div');
    controls.className = 'pages-layout-controls';
    const layoutSelect = document.createElement('select');
    layoutSelect.id = 'pagesCanvasLayout';
    for (const value of ['single', 'continuous', 'horizontal']) {
      const option = document.createElement('option');
      option.value = value;
      layoutSelect.append(option);
    }
    const directionSelect = document.createElement('select');
    directionSelect.id = 'pagesReadingDirection';
    for (const value of ['rtl', 'ltr']) {
      const option = document.createElement('option');
      option.value = value;
      directionSelect.append(option);
    }
    controls.append(layoutSelect, directionSelect);
    bar.append(controls);
    const resize = document.createElement('div');
    resize.className = 'pages-resize';
    resize.tabIndex = 0;
    resize.role = 'separator';
    bar.append(resize);
    const marker = document.createElement('div');
    marker.className = 'pages-insertion';
    marker.hidden = true;
    track.append(marker);
    const live = document.createElement('span');
    live.className = 'sr-only';
    live.setAttribute('aria-live', 'polite');
    bar.append(live);
    const isSidebar = () => presentation === 'sidebar';
    const step = () => (isSidebar() ? 88 : 120);
    const scrollPosition = () =>
      isSidebar() ? tabs.scrollTop : tabs.scrollLeft;
    const extent = () => (isSidebar() ? tabs.clientHeight : tabs.clientWidth);
    const setScroll = (value) => {
      if (isSidebar()) tabs.scrollTop = value;
      else tabs.scrollLeft = value;
    };
    const allowed = () =>
      !info.busy && !gesture && (!deps.canSwitch || deps.canSwitch());
    function close() {
      menu.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
    }
    function run(task) {
      close();
      Promise.resolve().then(task).catch(report);
    }
    function dialog(titleKey, name, editing) {
      return new Promise((resolve) => {
        const d = document.createElement('dialog');
        d.className = 'page-dialog';
        d.addEventListener('keydown', (event) => event.stopPropagation());
        const form = document.createElement('form');
        form.method = 'dialog';
        const label = document.createElement('label');
        const title = document.createElement('span');
        label.append(title);
        const input = document.createElement('input');
        input.value = typeof name === 'function' ? name() : name;
        input.maxLength = 120;
        input.required = true;
        let pageName;
        if (editing) {
          label.append(input);
        } else {
          pageName = document.createElement('p');
          label.append(pageName);
        }
        form.append(label);
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.textContent = tr('pages.cancel');
        cancel.onclick = () => d.close('cancel');
        const ok = document.createElement('button');
        ok.type = 'submit';
        ok.textContent = tr(editing ? 'pages.rename' : 'pages.delete');
        const translate = () => {
          title.textContent = tr(titleKey);
          cancel.textContent = tr('pages.cancel');
          ok.textContent = tr(editing ? 'pages.rename' : 'pages.delete');
          if (pageName)
            pageName.textContent = typeof name === 'function' ? name() : name;
        };
        translate();
        const unsubscribe = i18n.onChange(translate);
        form.append(cancel, ok);
        form.onsubmit = (e) => {
          e.preventDefault();
          if (!editing || input.value.trim()) d.close('ok');
        };
        d.append(form);
        document.body.append(d);
        d.addEventListener(
          'close',
          () => {
            const result =
              d.returnValue === 'ok'
                ? editing
                  ? input.value.trim()
                  : true
                : false;
            unsubscribe();
            d.remove();
            resolve(result);
          },
          { once: true },
        );
        d.showModal();
        if (editing) {
          input.focus();
          input.select();
        } else cancel.focus();
      });
    }
    function revealCard(id) {
      const index = current.findIndex((p) => p.id === id);
      if (index < 0) return;
      const start = index * step(),
        offset = scrollPosition();
      if (start < offset) setScroll(start);
      else if (start + step() > offset + extent())
        setScroll(start + step() - extent());
    }
    function schedule() {
      if (!frame)
        frame = win.requestAnimationFrame(() => {
          frame = 0;
          paint();
        });
    }
    function releaseNode(id, node) {
      previews?.releaseSurface(node.canvas);
      node.row.remove();
      nodes.delete(id);
    }
    function releaseNodes() {
      for (const [id, node] of nodes) releaseNode(id, node);
    }
    function makeNode(page) {
      const row = document.createElement('div');
      row.className = 'page-card';
      row.dataset.pageId = page.id;
      const drag = document.createElement('button');
      drag.type = 'button';
      drag.className = 'page-drag';
      drag.textContent = '⠿';
      drag.tabIndex = -1;
      const button = document.createElement('button');
      button.type = 'button';
      button.role = 'tab';
      button.dataset.pageId = page.id;
      button.id = 'page-tab-' + page.id;
      const image = document.createElement('span');
      image.className = 'page-thumbnail';
      const canvas = document.createElement('canvas');
      canvas.hidden = true;
      canvas.width = canvas.height = 0;
      canvas.setAttribute('aria-hidden', 'true');
      const placeholder = document.createElement('span');
      placeholder.className = 'page-placeholder';
      placeholder.setAttribute('aria-hidden', 'true');
      image.append(canvas, placeholder);
      const label = document.createElement('span');
      label.className = 'page-card-label';
      const number = document.createElement('span');
      number.className = 'page-number';
      const name = document.createElement('span');
      name.className = 'page-name';
      label.append(number, name);
      button.append(image, label);
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'page-preview-retry';
      retry.hidden = true;
      retry.textContent = '↻';
      retry.onclick = () => {
        previews?.retry(page.id);
        schedule();
      };
      button.onclick = () => {
        if (!gesture) run(() => navigate(page.id));
      };
      button.ondblclick = () =>
        run(async () => {
          if (pages.isBusy()) return;
          const target = pages.inspect().pages.find((p) => p.id === page.id);
          if (!target) return;
          const name = await dialog('pages.rename', target.name, true);
          if (name) pages.rename(page.id, name);
        });
      button.onkeydown = (e) => {
        const index = current.findIndex((p) => p.id === page.id);
        let next;
        if (e.key === (isSidebar() ? 'ArrowDown' : 'ArrowRight'))
          next = (index + 1) % current.length;
        else if (e.key === (isSidebar() ? 'ArrowUp' : 'ArrowLeft'))
          next = (index + current.length - 1) % current.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = current.length - 1;
        if (next !== undefined) {
          e.preventDefault();
          run(async () => {
            const id = current[next]?.id;
            if (!id) return;
            await navigate(id);
            render();
            revealCard(pages.activeId());
            paint();
            nodes.get(pages.activeId())?.button.focus({ preventScroll: true });
          });
        }
      };
      drag.onpointerdown = (e) => beginReorder(e, page.id);
      row.append(button, drag, retry);
      track.append(row);
      return { row, button, canvas, placeholder, name, number, drag, retry };
    }
    function paint() {
      if (bar.hidden) {
        releaseNodes();
        previews?.disable('navigator');
        return;
      }
      const sidebar = isSidebar(),
        stride = step(),
        position = scrollPosition(),
        length = extent();
      const first = Math.max(0, Math.floor(position / stride) - 2),
        end = Math.min(
          current.length,
          Math.ceil((position + length) / stride) + 2,
        );
      const visibleFirst = Math.floor(position / stride),
        visibleEnd = Math.ceil((position + length) / stride);
      track.style.width = sidebar ? '100%' : current.length * stride + 'px';
      track.style.height = sidebar ? current.length * stride + 'px' : '100%';
      const nearby = current.slice(first, end),
        keep = new Set(nearby.map((p) => p.id));
      for (const [id, node] of nodes) if (!keep.has(id)) releaseNode(id, node);
      const visibleIds = new Set(
        current.slice(visibleFirst, visibleEnd).map((p) => p.id),
      );
      const edge = sidebar ? 64 : Math.max(48, bar.clientHeight - 72);
      previews?.enable('navigator');
      // Editing/animation never forces continuous thumbnail captures.
      const requested = nearby.filter(
        (p) =>
          p.id !== info.activeId ||
          performance.now() - lastActivePreview >= 500 ||
          previews?.has(p, Math.min(1, edge / Math.max(p.w, p.h))),
      );
      previews?.request(requested, 1, 'navigator', { edge, visibleIds });
      if (requested.length < nearby.length && inputTimer === null)
        inputTimer = win.setTimeout(
          () => {
            inputTimer = null;
            render();
          },
          Math.max(1, 501 - (performance.now() - lastActivePreview)),
        );
      let previous = null;
      for (let i = first; i < end; i++) {
        const page = current[i];
        let node = nodes.get(page.id);
        if (!node) {
          node = makeNode(page);
          nodes.set(page.id, node);
        }
        const { row, button, canvas, placeholder, name, number, drag, retry } =
          node;
        row.style.transform = `translate3d(${sidebar ? 0 : i * stride}px,${sidebar ? i * stride : 0}px,0)`;
        row.classList.toggle('selected', page.id === info.activeId);
        button.setAttribute('aria-selected', String(page.id === info.activeId));
        button.setAttribute('aria-controls', 'scroller');
        button.setAttribute('aria-label', page.name);
        button.title = page.name;
        button.tabIndex = page.id === info.activeId ? 0 : -1;
        button.disabled = info.busy && !info.switchingTo;
        drag.disabled = info.busy;
        if (name.textContent !== page.name) name.textContent = page.name;
        const index = String(i + 1).padStart(2, '0');
        if (number.textContent !== index) number.textContent = index;
        drag.setAttribute('aria-label', tr('pages.reorder'));
        retry.setAttribute('aria-label', tr('pages.previewRetry'));
        canvas.classList.toggle('thumbnail-checker', page.checker);
        const ready = previews?.paintThumbnail(page, canvas, edge);
        canvas.hidden = !ready;
        placeholder.hidden = !!ready;
        const hint = previews?.failed(page.id) ? '!' : '▧';
        if (placeholder.textContent !== hint) placeholder.textContent = hint;
        retry.hidden = !previews?.failed(page.id);
        if (
          ready &&
          page.id === info.activeId &&
          node.revision !== page.revision
        ) {
          lastActivePreview = performance.now();
          node.revision = page.revision;
        }
        const next = previous ? previous.nextSibling : track.firstChild;
        if (next !== row) track.insertBefore(row, next);
        previous = row;
      }
      if (gesture?.kind === 'reorder' && gesture.started) showInsertion();
    }
    function render(options) {
      info = pages.inspect();
      if (info.switchingTo) info.activeId = info.switchingTo;
      if (info.busy && gesture) {
        finishGesture(false);
        return;
      }
      current = pages.metadata();
      const selected = current.find((p) => p.id === info.activeId);
      const scroller = document.querySelector('#scroller');
      scroller.setAttribute('role', 'tabpanel');
      scroller.removeAttribute('aria-labelledby');
      scroller.setAttribute('aria-label', selected?.name || tr('pages.title'));
      if (options?.switched && !add.disabled) {
        // Navigation changes neither the page count nor toolbar labels.
        if (lastActive !== info.activeId) {
          lastActive = info.activeId;
          lastActivePreview = 0;
          if (!bar.hidden) revealCard(info.activeId);
        }
        if (!bar.hidden) schedule();
        return;
      }
      title.textContent = tr('pages.title');
      count.textContent = String(current.length);
      count.setAttribute(
        'aria-label',
        tr('pages.pageCount', { count: current.length }),
      );
      selector.value = presentation;
      selector.setAttribute('aria-label', tr('pages.presentation'));
      for (const option of selector.options)
        option.textContent = tr('pages.' + option.value);
      add.textContent = '+ ' + tr('pages.add');
      hideLabel.textContent = tr('menu.pages.hide');
      hideShort.textContent = tr('pages.hideShort');
      hide.title = tr('pages.hideHint');
      hide.setAttribute('aria-label', hideLabel.textContent);
      resize.setAttribute('aria-label', tr('pages.resize'));
      resize.setAttribute(
        'aria-orientation',
        isSidebar() ? 'vertical' : 'horizontal',
      );
      resize.setAttribute('aria-valuemin', isSidebar() ? '200' : '120');
      resize.setAttribute('aria-valuemax', isSidebar() ? '360' : '260');
      resize.setAttribute(
        'aria-valuenow',
        String(isSidebar() ? sidebarWidth : filmstripHeight),
      );
      tabs.setAttribute(
        'aria-orientation',
        isSidebar() ? 'vertical' : 'horizontal',
      );
      const state = layoutControl?.inspect() || {
        mode: 'single',
        direction: 'rtl',
      };
      layoutSelect.value = state.mode;
      layoutSelect.setAttribute('aria-label', tr('pages.layout'));
      for (const option of layoutSelect.options)
        option.textContent = tr(
          'pages.' +
            (option.value === 'continuous' ? 'continuous' : option.value),
        );
      directionSelect.value = state.direction;
      directionSelect.hidden = state.mode !== 'horizontal';
      directionSelect.setAttribute('aria-label', tr('pages.readingDirection'));
      directionSelect.options[0].textContent = tr('pages.rightToLeft');
      directionSelect.options[1].textContent = tr('pages.leftToRight');
      for (const el of [
        add,
        toggle,
        selector,
        layoutSelect,
        directionSelect,
        hide,
      ])
        el.disabled = info.busy;
      for (const b of menu.querySelectorAll('[data-page-action]'))
        b.textContent = tr(
          'pages.' +
            (b.dataset.pageAction === 'left'
              ? 'earlier'
              : b.dataset.pageAction === 'right'
                ? 'later'
                : b.dataset.pageAction),
        );
      for (const view of ['filmstrip', 'sidebar']) {
        const b = document.querySelector('#mi-pages-' + view);
        b?.setAttribute('aria-pressed', String(presentation === view));
      }
      visibilityToggle.setAttribute('aria-pressed', String(!bar.hidden));
      const key = bar.hidden ? 'menu.pages.show' : 'menu.pages.hide';
      visibilityLabel.dataset.i18n = key;
      visibilityLabel.textContent = tr(key);
      if (lastPresentation !== presentation) {
        tabs.scrollTop = tabs.scrollLeft = 0;
        lastPresentation = presentation;
        revealCard(info.activeId);
      }
      if (lastActive !== info.activeId) {
        lastActive = info.activeId;
        lastActivePreview = 0;
        revealCard(info.activeId);
      }
      schedule();
    }
    function applyGeometry() {
      const overlay = isSidebar() && wrap.clientWidth < 520;
      bar.dataset.presentation = presentation;
      bar.classList.toggle('pages-narrow', wrap.clientWidth < 900);
      bar.classList.toggle('pages-overlay', overlay);
      const height = Math.min(
        filmstripHeight,
        Math.max(96, wrap.clientHeight - 240),
      );
      bar.style.setProperty('--navigator-height', height + 'px');
      bar.style.setProperty(
        '--navigator-width',
        Math.min(sidebarWidth, wrap.clientWidth) + 'px',
      );
      wrap.style.setProperty(
        '--pages-bar-height',
        !bar.hidden && !isSidebar() ? height + 'px' : '0px',
      );
      wrap.style.setProperty(
        '--pages-panel-width',
        !bar.hidden && isSidebar() && !overlay ? sidebarWidth + 'px' : '0px',
      );
      document.body.classList.toggle('pages-visible', !bar.hidden);
    }
    function relayout() {
      if (layoutFrame) return;
      layoutFrame = win.requestAnimationFrame(() => {
        layoutFrame = 0;
        if (updateLayout) updateLayout(applyGeometry);
        else applyGeometry();
        render();
      });
    }
    function setVisible(value) {
      if (!allowed()) return false;
      close();
      bar.hidden = !value;
      if (!value) {
        releaseNodes();
        previews?.disable('navigator');
        if (bar.contains(document.activeElement))
          document.querySelector('#menu-view')?.focus({ preventScroll: true });
      }
      relayout();
      render();
      return true;
    }
    function setPresentation(value, show = true) {
      if (!['filmstrip', 'sidebar'].includes(value) || !allowed()) return false;
      presentation = value;
      save('soapy.pagesPresentation', value);
      close();
      releaseNodes();
      if (show) bar.hidden = false;
      relayout();
      render();
      return true;
    }
    function setSize(value, persist = true) {
      if (!Number.isFinite(value)) return;
      if (isSidebar()) sidebarWidth = clamp(value, 200, 360);
      else filmstripHeight = clamp(value, 120, 260);
      if (persist)
        save(
          isSidebar()
            ? 'soapy.pagesSidebarWidth'
            : 'soapy.pagesFilmstripHeight',
          isSidebar() ? sidebarWidth : filmstripHeight,
        );
      relayout();
    }
    function finishGesture(commit) {
      const old = gesture;
      if (!old) return;
      gesture = null;
      if (old.auto) win.cancelAnimationFrame(old.auto);
      marker.hidden = true;
      bar.classList.remove('pages-dragging', 'pages-resizing');
      if (old.kind === 'resize') {
        if (!commit) setSize(old.size, false);
        else setSize(isSidebar() ? sidebarWidth : filmstripHeight);
      } else if (commit && old.started) {
        const from = current.findIndex((p) => p.id === old.id);
        const index = clamp(
          old.slot - (old.slot > from ? 1 : 0),
          0,
          current.length - 1,
        );
        if (pages.moveTo(old.id, index))
          live.textContent = tr('pages.moved', { position: index + 1 });
      }
      try {
        bar.releasePointerCapture(old.pointer);
      } catch {
        /* Pointer already released. */
      }
      render();
    }
    function beginResize(e) {
      if (e.button !== 0 || !allowed()) return;
      e.preventDefault();
      close();
      gesture = {
        kind: 'resize',
        pointer: e.pointerId,
        start: isSidebar() ? e.clientX : e.clientY,
        size: isSidebar() ? sidebarWidth : filmstripHeight,
      };
      bar.setPointerCapture(e.pointerId);
      bar.classList.add('pages-resizing');
    }
    function beginReorder(e, id) {
      if (e.button !== 0 || !allowed()) return;
      e.preventDefault();
      e.stopPropagation();
      close();
      gesture = {
        kind: 'reorder',
        id,
        pointer: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
        slot: current.findIndex((p) => p.id === id),
        started: false,
      };
      bar.setPointerCapture(e.pointerId);
    }
    function showInsertion() {
      if (!gesture || gesture.kind !== 'reorder') return;
      marker.hidden = false;
      marker.style.transform = `translate3d(${isSidebar() ? 0 : gesture.slot * step()}px,${isSidebar() ? gesture.slot * step() : 0}px,0)`;
    }
    function reorderFrame() {
      if (!gesture || gesture.kind !== 'reorder' || !gesture.started) return;
      const r = tabs.getBoundingClientRect(),
        point = isSidebar() ? gesture.y - r.top : gesture.x - r.left;
      const view = extent();
      if (point < 28) setScroll(scrollPosition() - 12);
      else if (point > view - 28) setScroll(scrollPosition() + 12);
      gesture.slot = clamp(
        Math.floor((point + scrollPosition() + step() / 2) / step()),
        0,
        current.length,
      );
      showInsertion();
      schedule();
      gesture.auto = win.requestAnimationFrame(reorderFrame);
    }
    bar.addEventListener('pointermove', (e) => {
      if (!gesture || gesture.pointer !== e.pointerId) return;
      if (gesture.kind === 'resize') {
        setSize(
          gesture.size + (isSidebar() ? e.clientX : e.clientY) - gesture.start,
          false,
        );
        return;
      }
      gesture.x = e.clientX;
      gesture.y = e.clientY;
      if (
        !gesture.started &&
        Math.hypot(e.clientX - gesture.startX, e.clientY - gesture.startY) > 6
      ) {
        gesture.started = true;
        bar.classList.add('pages-dragging');
        reorderFrame();
      }
    });
    bar.addEventListener('pointerup', (e) => {
      if (gesture?.pointer === e.pointerId) finishGesture(true);
    });
    bar.addEventListener('pointercancel', () => finishGesture(false));
    bar.addEventListener('lostpointercapture', () => finishGesture(false));
    document.addEventListener(
      'keydown',
      (e) => {
        if (gesture && e.key === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          finishGesture(false);
        }
      },
      true,
    );
    resize.onpointerdown = beginResize;
    resize.onkeydown = (e) => {
      let delta;
      if (['ArrowRight', 'ArrowDown'].includes(e.key)) delta = 10;
      else if (['ArrowLeft', 'ArrowUp'].includes(e.key)) delta = -10;
      if (delta !== undefined && allowed()) {
        e.preventDefault();
        setSize((isSidebar() ? sidebarWidth : filmstripHeight) + delta);
      }
    };
    bar.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (gesture) finishGesture(false);
        else if (!menu.hidden) {
          close();
          toggle.focus();
        } else if (bar.classList.contains('pages-overlay')) setVisible(false);
        e.preventDefault();
      }
      if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
    });
    tabs.addEventListener(
      'scroll',
      () => {
        lastInput = performance.now();
        schedule();
      },
      { passive: true },
    );
    tabs.addEventListener(
      'wheel',
      (e) => {
        e.stopPropagation();
        if (
          !isSidebar() &&
          !e.ctrlKey &&
          !e.metaKey &&
          Math.abs(e.deltaY) >= Math.abs(e.deltaX)
        ) {
          e.preventDefault();
          tabs.scrollLeft +=
            e.deltaY *
            (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? tabs.clientWidth : 1);
        }
      },
      { passive: false },
    );
    bar.addEventListener('wheel', (e) => e.stopPropagation(), {
      passive: true,
    });
    selector.onchange = () => {
      if (!setPresentation(selector.value)) render();
    };
    hide.onclick = () => setVisible(false);
    layoutSelect.onchange = () => {
      if (!gesture) layoutControl?.setMode(layoutSelect.value);
      render();
    };
    directionSelect.onchange = () => {
      if (!gesture) layoutControl?.setDirection(directionSelect.value);
      render();
    };
    visibilityToggle.addEventListener('click', () => setVisible(bar.hidden));
    for (const view of ['filmstrip', 'sidebar'])
      document
        .querySelector('#mi-pages-' + view)
        ?.addEventListener('click', () => setPresentation(view));
    add.onclick = () => {
      if (allowed()) run(() => pages.add());
    };
    toggle.onclick = () => {
      if (!menu.hidden) {
        close();
        return;
      }
      if (!allowed()) return;
      const selected = current.find((p) => p.id === info.activeId);
      if (!selected) return;
      menu.replaceChildren();
      const actions = [
        [
          'rename',
          async () => {
            const name = await dialog('pages.rename', selected.name, true);
            if (name) pages.rename(selected.id, name);
          },
        ],
        ['duplicate', () => pages.add(true)],
        ['left', () => pages.move(selected.id, -1)],
        ['right', () => pages.move(selected.id, 1)],
        ['delete', () => pages.remove(selected.id)],
      ];
      for (const [key, action] of actions) {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.pageAction = key;
        b.textContent = tr(
          'pages.' +
            (key === 'left' ? 'earlier' : key === 'right' ? 'later' : key),
        );
        b.disabled =
          (key === 'delete' && current.length === 1) ||
          (key === 'left' && selected === current[0]) ||
          (key === 'right' && selected === current.at(-1));
        b.onclick = () => run(action);
        menu.append(b);
      }
      menu.hidden = false;
      toggle.setAttribute('aria-expanded', 'true');
      menu.querySelector('button')?.focus();
    };
    document.addEventListener('pointerdown', (e) => {
      if (!menu.contains(e.target) && e.target !== toggle) close();
      if (
        !bar.hidden &&
        bar.classList.contains('pages-overlay') &&
        !bar.contains(e.target) &&
        !gesture &&
        e.target !== visibilityToggle
      )
        setVisible(false);
    });
    for (const type of [
      'pointerdown',
      'pointerup',
      'keydown',
      'input',
      'beforeinput',
    ])
      document.addEventListener(
        type,
        () => {
          if (bar.hidden) return;
          lastInput = performance.now();
          if (inputTimer) win.clearTimeout(inputTimer);
          inputTimer = win.setTimeout(
            () => {
              inputTimer = null;
              render();
            },
            Math.max(300, 500 - (performance.now() - lastActivePreview)),
          );
        },
        true,
      );
    new win.ResizeObserver(relayout).observe(wrap);
    i18n.onChange(render);
    // Remember the navigator's presentation and size only. Visibility is session-only.
    bar.hidden = true;
    applyGeometry();
    render();
    return {
      render,
      pending(id) {
        // Retarget only the mounted tabs. Measuring the strip and repainting
        // thumbnails on every wheel crossing competes with the canvas frame.
        const previous = info.activeId;
        info = { ...info, busy: true, switchingTo: id, activeId: id };
        for (const key of [previous, id]) {
          const node = nodes.get(key);
          if (!node) continue;
          node.row.classList.toggle('selected', key === id);
          node.button.setAttribute('aria-selected', String(key === id));
          node.button.tabIndex = key === id ? 0 : -1;
        }
      },
      repaint: schedule,
      refresh: () => {
        if (bar.hidden || inputTimer !== null) return;
        inputTimer = win.setTimeout(
          () => {
            inputTimer = null;
            render();
          },
          Math.max(300, 501 - (performance.now() - lastActivePreview)),
        );
      },
      setVisible,
      setPresentation,
      setSize,
      interacting: () => !!gesture,
      idle: () =>
        !gesture && (bar.hidden || performance.now() - lastInput > 300),
      attach(previewService, controller) {
        previews = previewService;
        layoutControl = controller;
        controller.subscribe(render);
        render();
      },
      inspect: () => ({
        visible: !bar.hidden,
        presentation,
        filmstripHeight,
        sidebarWidth,
        overlay: bar.classList.contains('pages-overlay'),
        mounted: nodes.size,
        interacting: !!gesture,
      }),
      confirmDelete: (name) => dialog('pages.confirmDelete', name, false),
    };
  };
})(window);
