(function () {
  const root = window.SoapyPanels;
  root.ui.pageAnimation = { bind };
  function bind(deps) {
    const api = root.media.pageAnimation;
    const dialog = document.createElement('dialog');
    dialog.id = 'pageAnimationDialog';
    dialog.className = 'page-animation-dialog';
    dialog.setAttribute('aria-labelledby', 'pageAnimationTitle');
    document.body.append(dialog);
    const create = (tag, parent, text) => {
      const el = document.createElement(tag);
      if (text) {
        el.dataset.i18n = text;
        el.textContent = deps.tr(text);
      }
      parent.append(el);
      return el;
    };
    const title = create('h2', dialog, 'sequence.title');
    title.id = 'pageAnimationTitle';
    const description = create('p', dialog, 'sequence.description');
    const editor = create('fieldset', dialog);
    editor.className = 'page-animation-editor';
    const controls = create('div', editor);
    controls.className = 'page-animation-options';
    const fields = {};
    function option(value, key) {
      const el = new Option(deps.tr(key), value);
      el.dataset.i18n = key;
      return el;
    }
    function field(name, key, type, options, parent = controls) {
      const label = create('label', parent, key);
      label.htmlFor = 'sequence' + name;
      const input = create(options ? 'select' : 'input', parent);
      input.id = label.htmlFor;
      if (options)
        options.forEach(([value, text]) => input.add(option(value, text)));
      else input.type = type;
      fields[name] = input;
      return input;
    }
    field('Format', 'sequence.format', null, [
      ['gif', 'sequence.gif'],
      ['mp4', 'sequence.mp4'],
    ]);
    Object.assign(field('Hold', 'sequence.hold', 'number'), {
      min: '.1',
      max: '600',
      step: '.1',
    });
    field(
      'Transition',
      'sequence.transition',
      null,
      ['cut', 'fade', 'slide', 'curl'].map((v) => [v, 'sequence.' + v]),
    );
    Object.assign(field('Duration', 'sequence.duration', 'number'), {
      min: '.1',
      max: '10',
      step: '.1',
    });
    field(
      'Direction',
      'sequence.direction',
      null,
      ['left', 'right', 'up', 'down'].map((v) => [v, 'sequence.' + v]),
    );
    field('Bubbles', 'sequence.bubbles', 'checkbox');
    field('Loop', 'sequence.loop', 'checkbox');
    field(
      'Aspect',
      'sequence.aspect',
      null,
      ['page', 'landscape', 'portrait', 'square'].map((v) => [
        v,
        'sequence.' + v,
      ]),
    );
    field('Background', 'sequence.background', 'color');
    field('Resolution', 'mp4Settings.resolution', null, [
      ['1080p', 'mp4Settings.resolution1080'],
      ['1440p', 'mp4Settings.resolution1440'],
      ['4k', 'mp4Settings.resolution4k'],
    ]);
    field('Fps', 'mp4Settings.frameRate', null, [
      ['30', 'mp4Settings.fps30'],
      ['60', 'mp4Settings.fps60'],
    ]);
    const pageList = create('div', editor);
    pageList.className = 'page-animation-pages';
    pageList.setAttribute('aria-label', deps.tr('pages.title'));
    const summary = create('p', dialog);
    summary.id = 'sequenceSummary';
    summary.setAttribute('aria-live', 'polite');
    const canvas = create('canvas', dialog);
    canvas.id = 'sequenceCanvas';
    canvas.width = canvas.height = 0;
    const transport = create('div', dialog);
    transport.className = 'page-animation-transport';
    const play = create('button', transport, 'sequence.preview');
    play.id = 'sequencePlay';
    play.type = 'button';
    const replay = create('button', transport, 'animation.preview');
    replay.id = 'sequenceReplay';
    replay.type = 'button';
    const seek = field('Seek', 'animation.seek', 'range', null, transport);
    seek.min = '0';
    seek.max = '1';
    seek.step = '1';
    const time = create('output', transport);
    time.id = 'sequenceTime';
    const status = create('p', dialog);
    status.id = 'sequenceStatus';
    status.setAttribute('role', 'status');
    const actions = create('div', dialog);
    actions.className = 'page-animation-actions';
    const estimate = create('button', actions, 'sequence.estimate');
    estimate.id = 'sequenceEstimate';
    const cancelWork = create('button', actions, 'sequence.cancelWork');
    cancelWork.id = 'sequenceCancelWork';
    cancelWork.hidden = true;
    const apply = create('button', actions, 'sequence.apply');
    apply.id = 'sequenceApply';
    const exportButton = create('button', actions, 'sequence.export');
    exportButton.id = 'sequenceExport';
    const close = create('button', actions, 'sequence.close');
    close.id = 'sequenceClose';
    [estimate, cancelWork, apply, exportButton, close].forEach(
      (b) => (b.type = 'button'),
    );
    let pages = [],
      draft = null,
      run = null,
      work = null,
      thumbnails = null,
      watch = null,
      generation = 0;
    const tr = deps.tr;
    function stop() {
      const old = run;
      run = null;
      if (old) {
        old.controller.abort();
        clearTimeout(old.timer);
        if (!old.rendering) {
          old.session?.dispose();
          old.scratch.width = old.scratch.height = 0;
        }
      }
      play.textContent = tr('sequence.preview');
      seek.disabled = true;
    }
    function stopThumbnails() {
      if (thumbnails) {
        thumbnails.abort();
        thumbnails = null;
      }
    }
    function cancel() {
      if (work) work.abort();
      work = null;
      cancelWork.hidden = true;
      editor.disabled = false;
      estimate.disabled = false;
    }
    function dismiss() {
      stop();
      cancel();
      stopThumbnails();
      clearInterval(watch);
      if (dialog.open) dialog.close();
      canvas.width = canvas.height = 0;
    }
    function update() {
      const timeline = api.compile(pages, draft);
      const enabled = timeline.pages.length > 0;
      play.disabled =
        replay.disabled =
        estimate.disabled =
        exportButton.disabled =
          !enabled;
      fields.Duration.disabled = draft.transition.type === 'cut';
      fields.Direction.disabled = !['slide', 'curl'].includes(
        draft.transition.type,
      );
      Array.from(fields.Direction.options).forEach(
        (o) =>
          (o.disabled =
            draft.transition.type === 'curl' &&
            ['up', 'down'].includes(o.value)),
      );
      fields.Resolution.disabled = fields.Fps.disabled = draft.format !== 'mp4';
      Array.from(fields.Resolution.options).forEach(
        (o) => (o.disabled = o.value !== '1080p' && !deps.hasPremium()),
      );
      fields.Fps.options[1].disabled = !deps.hasPremium();
      summary.textContent = tr('sequence.summary', {
        count: timeline.pages.length,
        seconds: (timeline.durationMs / 1000).toFixed(1),
      });
      for (const row of pageList.children) {
        const hold = timeline.holds.find(
          (item) => item.pageId === row.dataset.pageId,
        );
        const output = row.querySelector('[data-sequence-duration]');
        if (output)
          output.textContent = hold
            ? tr('sequence.pageTime', {
                seconds: (hold.durationMs / 1000).toFixed(1),
              })
            : '';
      }
      seek.max = timeline.durationMs;
    }
    function fill() {
      const s = draft;
      Object.entries({
        Format: s.format,
        Hold: s.holdMs / 1000,
        Transition: s.transition.type,
        Duration: (s.transition.durationMs || 600) / 1000,
        Direction: s.transition.direction,
        Aspect: s.aspect,
        Background: s.background,
        Resolution: s.resolutionId,
        Fps: s.fps,
      }).forEach(([k, v]) => (fields[k].value = v));
      fields.Bubbles.checked = s.bubbles;
      fields.Loop.checked = s.loopBack ?? s.format === 'gif';
      update();
    }
    function changed(event) {
      stop();
      cancel();
      status.textContent = '';
      if (event?.target === fields.Format && draft.loopBack === null)
        fields.Loop.checked = fields.Format.value === 'gif';
      draft = api.normalize({
        ...draft,
        format: fields.Format.value,
        holdMs: fields.Hold.valueAsNumber * 1000,
        transition: {
          type: fields.Transition.value,
          durationMs: fields.Duration.valueAsNumber * 1000,
          direction: fields.Direction.value,
        },
        bubbles: fields.Bubbles.checked,
        loopBack:
          event?.target === fields.Loop ? fields.Loop.checked : draft.loopBack,
        aspect: fields.Aspect.value,
        background: fields.Background.value,
        resolutionId: fields.Resolution.value,
        fps: Number(fields.Fps.value),
      });
      fields.Direction.value = draft.transition.direction;
      fill();
    }
    Object.entries(fields).forEach(([key, control]) => {
      if (key !== 'Seek') control.addEventListener('change', changed);
    });
    function pageRows() {
      pageList.replaceChildren();
      pages.forEach((page, index) => {
        const row = create('div', pageList);
        row.className = 'page-animation-row';
        row.dataset.pageId = page.id;
        const include = create('input', row);
        include.type = 'checkbox';
        include.checked = draft.overrides[page.id]?.included !== false;
        include.setAttribute(
          'aria-label',
          tr('sequence.include', { name: page.name }),
        );
        const thumb = create('canvas', row);
        thumb.width = 120;
        thumb.height = 80;
        thumb.setAttribute('aria-hidden', 'true');
        const name = create('strong', row);
        name.textContent = index + 1 + '. ' + page.name;
        const timing = create('small', name);
        timing.dataset.sequenceDuration = '';
        timing.style.display = 'block';
        const options = create('div', row);
        options.className = 'page-animation-row-options';
        const override = draft.overrides[page.id] || {};
        const holdLabel = create('label', options);
        create('span', holdLabel, 'sequence.hold');
        const hold = create('input', holdLabel);
        hold.type = 'number';
        hold.min = '.1';
        hold.max = '600';
        hold.step = '.1';
        hold.placeholder = String(draft.holdMs / 1000);
        hold.value = override.holdMs == null ? '' : override.holdMs / 1000;
        const effectLabel = create('label', options);
        create('span', effectLabel, 'sequence.transition');
        const effect = create('select', effectLabel);
        [
          ['', 'sequence.inherit'],
          ...['cut', 'fade', 'slide', 'curl'].map((v) => [v, 'sequence.' + v]),
        ].forEach(([value, key]) => effect.add(option(value, key)));
        effect.value = override.transition?.type || '';
        const durationLabel = create('label', options);
        create('span', durationLabel, 'sequence.duration');
        const duration = create('input', durationLabel);
        duration.type = 'number';
        duration.min = '.1';
        duration.max = '10';
        duration.step = '.1';
        duration.value =
          (override.transition?.durationMs ||
            draft.transition.durationMs ||
            600) / 1000;
        const directionLabel = create('label', options);
        create('span', directionLabel, 'sequence.direction');
        const direction = create('select', directionLabel);
        ['left', 'right', 'up', 'down'].forEach((v) =>
          direction.add(option(v, 'sequence.' + v)),
        );
        direction.value =
          override.transition?.direction || draft.transition.direction;
        function rowState() {
          duration.disabled = !effect.value || effect.value === 'cut';
          direction.disabled = !['slide', 'curl'].includes(effect.value);
          Array.from(direction.options).forEach(
            (o) =>
              (o.disabled =
                effect.value === 'curl' && ['up', 'down'].includes(o.value)),
          );
        }
        rowState();
        [include, hold, effect, duration, direction].forEach((el) =>
          el.addEventListener('change', () => {
            draft.overrides[page.id] = {
              ...(include.checked ? {} : { included: false }),
              ...(hold.value === ''
                ? {}
                : { holdMs: hold.valueAsNumber * 1000 }),
              ...(effect.value
                ? {
                    transition: api.transition({
                      type: effect.value,
                      durationMs: duration.valueAsNumber * 1000,
                      direction: direction.value,
                    }),
                  }
                : {}),
            };
            if (draft.overrides[page.id].transition)
              direction.value = draft.overrides[page.id].transition.direction;
            rowState();
            changed();
          }),
        );
      });
    }
    async function loadThumbnails() {
      stopThumbnails();
      const controller = new AbortController();
      thumbnails = controller;
      let session;
      try {
        session = await deps.createSession(
          pages,
          api.normalize({
            ...draft,
            bubbles: false,
            overrides: {},
            loopBack: false,
          }),
          controller.signal,
          true,
        );
        for (const hold of session.timeline.holds) {
          controller.signal.throwIfAborted();
          const row = Array.from(pageList.children).find(
            (el) => el.dataset.pageId === hold.pageId,
          );
          if (!row) continue;
          // Render sequentially; only a pair of page sources is resident at once.
          const scratch = document.createElement('canvas');
          try {
            await session.render(hold.startMs, scratch, true);
            const thumb = row.querySelector('canvas');
            thumb
              .getContext('2d')
              .drawImage(scratch, 0, 0, thumb.width, thumb.height);
          } finally {
            scratch.width = scratch.height = 0;
          }
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      } catch {
        if (!controller.signal.aborted)
          status.textContent = tr('sequence.missingMedia');
      } finally {
        session?.dispose();
        if (thumbnails === controller) thumbnails = null;
      }
    }
    function transportState(own) {
      play.textContent = tr(
        own.playing ? 'animation.pause' : 'animation.resume',
      );
      seek.disabled = false;
      seek.value = own.time;
      const frame = api.evaluate(own.session.timeline, own.time),
        page = pages.find((p) => p.id === frame.pageId);
      time.textContent =
        (page?.name || '') +
        ' · ' +
        (own.time / 1000).toFixed(1) +
        ' / ' +
        (own.session.durationMs / 1000).toFixed(1) +
        ' s';
    }
    async function pump(own) {
      if (own.rendering || run !== own) return;
      own.rendering = true;
      try {
        while (own.pending !== null && run === own) {
          const value = own.pending,
            revision = own.revision;
          own.pending = null;
          await own.session.render(value, own.scratch);
          if (run !== own || revision !== own.revision) continue;
          canvas.width = own.scratch.width;
          canvas.height = own.scratch.height;
          canvas.getContext('2d').drawImage(own.scratch, 0, 0);
          canvas.dataset.timeMs = String(value);
          own.time = value;
          if (value >= own.session.durationMs) {
            if (own.session.timeline.loop && own.playing) {
              own.originTime = 0;
              own.originClock = performance.now();
            } else own.playing = false;
          }
          transportState(own);
        }
      } catch {
        if (!own.controller.signal.aborted) {
          status.textContent = tr('sequence.failed');
          stop();
        }
      } finally {
        own.rendering = false;
        if (run !== own) {
          own.session.dispose();
          own.scratch.width = own.scratch.height = 0;
        } else if (own.playing)
          own.timer = setTimeout(() => {
            own.pending = Math.min(
              own.session.durationMs,
              own.originTime + performance.now() - own.originClock,
            );
            pump(own);
          }, 1000 / 30);
      }
    }
    function requestFrame(timeMs, playing) {
      if (!run?.session) return;
      clearTimeout(run.timer);
      run.revision++;
      run.time = timeMs;
      run.pending = timeMs;
      run.playing = playing;
      run.originTime = timeMs;
      run.originClock = performance.now();
      transportState(run);
      pump(run);
    }
    async function start() {
      stop();
      stopThumbnails();
      cancel();
      const own = {
        controller: new AbortController(),
        scratch: document.createElement('canvas'),
        rendering: false,
        session: null,
        revision: 0,
        pending: null,
        time: 0,
        playing: true,
      };
      run = own;
      status.textContent = tr('animation.preparing');
      play.disabled = true;
      try {
        own.session = await deps.createSession(
          pages,
          draft,
          own.controller.signal,
          true,
        );
        if (run !== own) {
          own.session.dispose();
          return;
        }
        status.textContent = tr('sequence.silent');
        play.disabled = false;
        requestFrame(0, true);
      } catch {
        if (!own.controller.signal.aborted) {
          status.textContent = tr('sequence.failed');
          stop();
          update();
        }
      }
    }
    play.addEventListener('click', () =>
      run?.session
        ? requestFrame(
            run.time >= run.session.durationMs ? 0 : run.time,
            !run.playing,
          )
        : start(),
    );
    replay.addEventListener('click', () =>
      run?.session ? requestFrame(0, true) : start(),
    );
    seek.addEventListener('input', () =>
      requestFrame(seek.valueAsNumber, false),
    );
    close.addEventListener('click', dismiss);
    cancelWork.addEventListener('click', cancel);
    apply.addEventListener('click', () => {
      deps.apply(draft);
      status.textContent = tr('sequence.applied');
    });
    exportButton.addEventListener('click', async () => {
      const captured = pages,
        value = api.normalize(draft);
      deps.apply(value);
      dismiss();
      await deps.export(captured, value);
    });
    estimate.addEventListener('click', async () => {
      stop();
      stopThumbnails();
      cancel();
      const controller = new AbortController();
      work = controller;
      editor.disabled = true;
      estimate.disabled = true;
      cancelWork.hidden = false;
      status.textContent = tr('sequence.estimating');
      let session;
      try {
        session = await deps.createSession(
          pages,
          draft,
          controller.signal,
          false,
        );
        const bytes =
          draft.format === 'gif'
            ? await root.media.pageSequence.estimateGif(
                session,
                controller.signal,
              )
            : deps.estimateMp4(pages, draft, session.durationMs);
        if (work === controller)
          status.textContent = tr('sequence.estimateResult', {
            size: (bytes / 1048576).toFixed(1),
          });
      } catch {
        if (!controller.signal.aborted)
          status.textContent = tr('sequence.failed');
      } finally {
        session?.dispose();
        if (work === controller) {
          work = null;
          cancelWork.hidden = true;
          editor.disabled = false;
          update();
        }
      }
    });
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      dismiss();
    });
    dialog.addEventListener('close', () => {
      stop();
      cancel();
      stopThumbnails();
      clearInterval(watch);
    });
    window.addEventListener(
      'keydown',
      (event) => {
        if (!dialog.open) return;
        event.stopImmediatePropagation();
        if (
          (event.ctrlKey || event.metaKey) &&
          !['a', 'c', 'v', 'x'].includes(event.key.toLowerCase())
        )
          event.preventDefault();
      },
      true,
    );
    window.addEventListener(
      'beforeinput',
      (event) => {
        if (dialog.open) event.stopImmediatePropagation();
      },
      true,
    );
    window.addEventListener('beforeunload', dismiss);
    window.addEventListener('soapy:locale-change', () => {
      if (draft) update();
    });
    return {
      dismiss,
      async open() {
        if (dialog.open) return;
        if (!(await deps.ready())) return;
        pages = deps.capture();
        generation = deps.generation();
        draft = api.normalize(
          deps.settings() || { transition: { direction: deps.direction() } },
        );
        status.textContent = '';
        time.textContent = '';
        description.textContent = tr('sequence.description');
        fill();
        pageRows();
        update();
        dialog.showModal();
        fields.Format.focus({ preventScroll: true });
        dialog.scrollTop = 0;
        seek.disabled = true;
        watch = setInterval(() => {
          if (deps.generation() !== generation) dismiss();
        }, 100);
        loadThumbnails();
      },
    };
  }
})();
