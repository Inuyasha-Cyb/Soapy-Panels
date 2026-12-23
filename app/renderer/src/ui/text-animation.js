(function () {
  const root = window.SoapyPanels;
  root.ui = root.ui || {};
  root.ui.textAnimation = { bind };

  function bind(deps) {
    const animation = root.text.animation;
    const element = (name) => document.getElementById('textAnimation' + name);
    const controls = {};
    [
      'Effect',
      'Speed',
      'Delay',
      'After',
      'Entrance',
      'FadeIn',
      'Hold',
      'Erase',
      'EraseSpeed',
      'Exit',
      'FadeOut',
      'Repeats',
      'RepeatDelay',
    ].forEach((name) => {
      controls[name] = element(name);
    });
    const dialog = element('Dialog'),
      canvas = element('Canvas'),
      seek = element('Seek');
    const pause = element('Pause'),
      replay = element('Replay');
    let active = null;

    function valid(run) {
      return (
        active === run &&
        deps.identity().every((value, index) => value === run.identity[index])
      );
    }
    function setStatus(key) {
      element('Status').dataset.i18n = key;
      element('Status').textContent = deps.tr(key);
    }
    function updateTransport(run) {
      const playing = run && run.playing;
      pause.dataset.i18n = playing ? 'animation.pause' : 'animation.resume';
      pause.textContent = deps.tr(pause.dataset.i18n);
      if (run && run.session) {
        seek.max = run.session.durationMs;
        seek.value = run.time;
        element('Time').textContent =
          (run.time / 1000).toFixed(1) +
          ' / ' +
          (run.session.durationMs / 1000).toFixed(1) +
          ' s';
      }
    }
    function stop() {
      const run = active;
      active = null;
      if (!run) return;
      run.controller.abort();
      clearTimeout(run.timer);
      clearInterval(run.watchTimer);
      // A pending decoder render owns its resources until it settles.
      if (!run.rendering) {
        if (run.session) run.session.dispose();
        run.scratch.width = run.scratch.height = 0;
      }
    }
    function dismiss() {
      stop();
      if (dialog.open) dialog.close();
      canvas.width = canvas.height = 0;
    }
    function fail(run, error) {
      if (run.controller.signal.aborted) return;
      console.error('Animation preview failed', error);
      stop();
      setStatus('animation.previewFailed');
      pause.disabled = seek.disabled = true;
      replay.disabled = false;
    }
    // One decoder request at a time. Seeking replaces pending work and obsolete
    // renders never reach the displayed canvas, including after close/replay.
    async function pump(run) {
      if (run.rendering || !valid(run)) return;
      run.rendering = true;
      try {
        while (run.pending !== null && valid(run)) {
          const time = run.pending,
            revision = run.revision;
          run.pending = null;
          await run.session.render(time, run.scratch);
          if (!valid(run)) break;
          if (revision !== run.revision) continue;
          canvas.width = run.scratch.width;
          canvas.height = run.scratch.height;
          canvas.getContext('2d').drawImage(run.scratch, 0, 0);
          canvas.dataset.timeMs = String(time);
          run.time = time;
          updateTransport(run);
          if (run.playing && time >= run.session.durationMs) {
            run.playing = false;
            updateTransport(run);
          }
        }
      } catch (error) {
        fail(run, error);
      } finally {
        run.rendering = false;
        if (!valid(run)) {
          run.session.dispose();
          run.scratch.width = run.scratch.height = 0;
        } else if (run.playing) {
          run.timer = setTimeout(() => {
            if (!valid(run)) return;
            run.pending = Math.min(
              run.session.durationMs,
              run.originTime + performance.now() - run.originClock,
            );
            pump(run);
          }, 1000 / 30);
        }
      }
    }
    function requestFrame(run, time, playing) {
      if (!run || !run.session) return;
      clearTimeout(run.timer);
      run.revision++;
      run.time = time;
      run.pending = time;
      run.playing = playing;
      run.originTime = time;
      run.originClock = performance.now();
      updateTransport(run);
      pump(run);
    }
    async function play() {
      stop();
      const run = {
        controller: new AbortController(),
        identity: deps.identity(),
        session: null,
        playing: true,
        rendering: false,
        pending: null,
        revision: 0,
        time: 0,
        scratch: document.createElement('canvas'),
      };
      active = run;
      run.watchTimer = setInterval(() => {
        if (active === run && !valid(run)) dismiss();
      }, 100);
      if (!dialog.open) dialog.showModal();
      setStatus('animation.preparing');
      pause.disabled = seek.disabled = replay.disabled = true;
      try {
        run.session = await deps.createPreview(run.controller.signal);
        if (!valid(run)) {
          run.session.dispose();
          return;
        }
        pause.disabled = seek.disabled = replay.disabled = false;
        setStatus('animation.silentPreview');
        requestFrame(run, 0, true);
      } catch (error) {
        fail(run, error);
      }
    }
    function sync() {
      if (active && !valid(active)) dismiss();
      const bubble = deps.selected(),
        settings = animation.normalize(bubble && bubble.textAnimation);
      const disabled =
        !bubble || bubble.tailOnly === true || bubble.type === 'soloTail';
      const off = disabled || settings.effect !== 'typewriter';
      const values = {
        Effect: settings.effect,
        Speed: settings.charactersPerSecond,
        Delay: settings.delayMs / 1000,
        Entrance: settings.entrance,
        FadeIn: settings.fadeInMs / 1000,
        Hold: settings.holdMs / 1000,
        EraseSpeed: settings.eraseCharactersPerSecond,
        Exit: settings.exit,
        FadeOut: settings.fadeOutMs / 1000,
      };
      Object.entries(values).forEach(([key, value]) => {
        controls[key].value = value;
        controls[key].disabled = off;
      });
      controls.Effect.disabled = disabled;
      controls.Erase.checked = settings.erase;
      controls.Erase.disabled = off;
      controls.EraseSpeed.disabled = off || !settings.erase;
      controls.FadeIn.disabled = off || settings.entrance !== 'fade';
      controls.FadeOut.disabled = off || settings.exit !== 'fade';
      controls.After.replaceChildren(
        new Option(deps.tr('animation.pageStart'), ''),
      );
      const schedule = animation.compile(deps.bubbles(), deps.playback());
      for (const other of deps.bubbles()) {
        if (
          !bubble ||
          !animation.canFollow(deps.bubbles(), bubble.id, other.id, schedule)
        )
          continue;
        const label = String(other.text || '')
          .replace(/\s+/g, ' ')
          .slice(0, 45);
        controls.After.add(new Option(label || other.id, other.id));
      }
      const invalid = schedule.warnings.some(
        (item) => bubble && item.id === bubble.id,
      );
      controls.After.value = invalid ? '' : settings.startAfterBubbleId || '';
      controls.After.disabled = off;
      element('LinkWarning').hidden = !invalid;
      element('LinkWarning').textContent = deps.tr('animation.invalidLink');
      const playback = animation.normalizePlayback(deps.playback());
      controls.Repeats.value = playback.repeatCount;
      controls.RepeatDelay.value = playback.repeatDelayMs / 1000;
      element('Preview').disabled = !(schedule.durationMs > 0);
      element('Duration').textContent =
        schedule.durationMs > 0
          ? deps.tr('animation.duration', {
              seconds: (deps.durationMs() / 1000).toFixed(1),
            })
          : '';
      element('Warning').hidden = schedule.durationMs <= 10000;
      element('Warning').textContent = deps.tr('animation.gifLimit');
      if (active) updateTransport(active);
    }
    function change(event) {
      const c = controls,
        bubble = deps.selected();
      if (event.target === c.Repeats || event.target === c.RepeatDelay) {
        deps.setPlayback(
          animation.normalizePlayback({
            repeatCount: c.Repeats.valueAsNumber,
            repeatDelayMs: c.RepeatDelay.valueAsNumber * 1000,
          }),
        );
      } else {
        if (!bubble || c.Effect.disabled) return;
        const previous = animation.normalize(bubble.textAnimation);
        const eraseSpeed =
          event.target === c.Speed &&
          !previous.erase &&
          previous.eraseCharactersPerSecond === previous.charactersPerSecond
            ? c.Speed.valueAsNumber
            : c.EraseSpeed.valueAsNumber;
        bubble.textAnimation = animation.normalize({
          effect: c.Effect.value,
          charactersPerSecond: c.Speed.valueAsNumber,
          delayMs: c.Delay.valueAsNumber * 1000,
          startAfterBubbleId: animation.canFollow(
            deps.bubbles(),
            bubble.id,
            c.After.value,
          )
            ? c.After.value
            : null,
          entrance: c.Entrance.value,
          fadeInMs: c.FadeIn.valueAsNumber * 1000,
          holdMs: c.Hold.valueAsNumber * 1000,
          erase: c.Erase.checked,
          eraseCharactersPerSecond: eraseSpeed,
          exit: c.Exit.value,
          fadeOutMs: c.FadeOut.valueAsNumber * 1000,
        });
        deps.changed(bubble);
      }
      sync();
    }
    Object.values(controls).forEach((control) =>
      control.addEventListener('change', change),
    );
    element('Preview').addEventListener('click', play);
    replay.addEventListener('click', () =>
      active && active.session ? requestFrame(active, 0, true) : play(),
    );
    pause.addEventListener('click', () => {
      if (!active || !active.session) return;
      requestFrame(
        active,
        active.time >= active.session.durationMs ? 0 : active.time,
        !active.playing,
      );
    });
    seek.addEventListener('input', () =>
      requestFrame(active, seek.valueAsNumber, false),
    );
    element('Close').addEventListener('click', dismiss);
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      dismiss();
    });
    dialog.addEventListener('close', stop);
    window.addEventListener(
      'keydown',
      (event) => {
        if (!dialog.open) return;
        event.stopImmediatePropagation();
        const allowed = ['Escape', 'Tab', 'Enter', ' '];
        if (event.target === seek)
          allowed.push(
            'ArrowLeft',
            'ArrowRight',
            'ArrowUp',
            'ArrowDown',
            'Home',
            'End',
            'PageUp',
            'PageDown',
          );
        if (
          !allowed.includes(event.key) ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey
        )
          event.preventDefault();
      },
      true,
    );
    window.addEventListener(
      'beforeinput',
      (event) => {
        if (!dialog.open) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      true,
    );
    window.addEventListener('beforeunload', dismiss);
    window.addEventListener('soapy:locale-change', sync);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) dismiss();
    });
    return { sync, dismiss };
  }
})();
