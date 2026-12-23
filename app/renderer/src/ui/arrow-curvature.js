(function (root) {
  'use strict';
  function createEditor(deps) {
    const geometry = root.SoapyPanels.bubbles.arrowGeometry;
    const panel = document.querySelector('#arrowCurvature');
    const controls = panel.querySelector('[data-arrow-controls]');
    const toggle = panel.querySelector('[data-arrow-edit]');
    const status = panel.querySelector('[data-arrow-status]');
    const layer = document.createElement('div');
    layer.className = 'arrow-curve-handles';
    layer.hidden = true;
    document.body.appendChild(layer);
    let editing = false,
      selected = 0,
      target = null,
      gesture = null,
      frame = null;
    const inputs = Object.fromEntries(
      Array.from(panel.querySelectorAll('[data-arrow-field]')).map((el) => [
        el.dataset.arrowField,
        el,
      ]),
    );
    const rangeFields = ['position', 'offset', 'bottom', 'pointSmoothing'];
    for (const key of rangeFields) {
      inputs[key].id = 'arrowCurve-' + key;
      const range = root.SoapyPanels.ui.bubbleSliders.createRange(inputs[key]);
      range.dataset.arrowField = key + 'Range';
      inputs[key + 'Range'] = range;
    }
    const tr = deps.tr;
    function snapshot(b) {
      return {
        curve:
          b.arrowCurve == null
            ? null
            : JSON.parse(JSON.stringify(b.arrowCurve)),
        mode: b.arrowHeadMode ?? null,
      };
    }
    function restore(b, value) {
      if (value.curve === null) delete b.arrowCurve;
      else b.arrowCurve = value.curve;
      if (value.mode === null) delete b.arrowHeadMode;
      else b.arrowHeadMode = value.mode;
      deps.preview(b);
    }
    function begin(b) {
      if (gesture) return;
      deps.commit();
      gesture = { bubble: b, before: snapshot(b) };
    }
    function finish(cancel = false) {
      if (!gesture) return;
      const old = gesture;
      gesture = null;
      if (!deps.contains(old.bubble)) return;
      if (cancel) restore(old.bubble, old.before);
      else if (
        JSON.stringify(snapshot(old.bubble)) !== JSON.stringify(old.before)
      )
        deps.commit();
      refresh();
    }
    function setLimit() {
      root.SoapyPanels.i18n.setText(status, 'arrowCurve.limit');
    }
    function apply(b, curve, mode) {
      const normalized = geometry.normalize(curve);
      const candidate = {
        ...b,
        arrowCurve: normalized,
        arrowHeadMode: geometry.mode(mode),
      };
      if (!geometry.build(candidate, -b.w / 2, -b.h / 2, b.w, b.h).valid) {
        setLimit();
        return false;
      }
      b.arrowCurve = normalized;
      b.arrowHeadMode = candidate.arrowHeadMode;
      status.textContent = '';
      deps.preview(b);
      return true;
    }
    function change(update) {
      const b = deps.selected();
      if (!b || b.type !== 'arrow') return;
      begin(b);
      const curve = geometry.normalize(b.arrowCurve);
      const updated = update(curve, b);
      if (updated === false) {
        finish();
        return;
      }
      const mode = updated || geometry.mode(b.arrowHeadMode);
      apply(b, curve, mode);
      finish();
    }
    function close() {
      editing = false;
      target = null;
      layer.hidden = true;
      finish(true);
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      refresh();
    }
    function refresh() {
      const b = deps.selected();
      if (editing && (!b || b.type !== 'arrow' || b !== target)) {
        close();
        return;
      }
      const available = !!b && b.type === 'arrow';
      toggle.disabled = !available;
      controls.hidden = !editing || !available;
      toggle.setAttribute('aria-pressed', String(editing));
      inputs.head.disabled = !available;
      if (!available) return;
      const curve = geometry.normalize(b.arrowCurve);
      selected = Math.max(0, Math.min(curve.points.length - 1, selected));
      const point = curve.points[selected];
      const values = {
        point: String(selected),
        position: Math.round(point.t * 1000) / 10,
        offset: Math.round(point.top * 1000) / 10,
        bottom: Math.round(point.bottom * 1000) / 10,
        smoothing: curve.smoothing,
        smoothingRange: curve.smoothing,
        pointSmoothing: point.smoothing ?? curve.smoothing,
        head: geometry.mode(b.arrowHeadMode),
      };
      const options = curve.points.map((p, i) => ({
        value: String(i),
        text: tr('arrowCurve.point') + ' ' + (i + 1),
      }));
      if (inputs.point.options.length !== options.length)
        inputs.point.replaceChildren(
          ...options.map((o) => new Option(o.text, o.value)),
        );
      else
        options.forEach((o, i) => {
          inputs.point.options[i].textContent = o.text;
        });
      Object.entries(values).forEach(([key, value]) => {
        if (document.activeElement !== inputs[key]) inputs[key].value = value;
      });
      for (const key of rangeFields) inputs[key + 'Range'].value = values[key];
      inputs.independent.checked = curve.independent;
      inputs.override.checked = point.smoothing !== null;
      inputs.pointSmoothing.disabled = !inputs.override.checked;
      inputs.pointSmoothingRange.disabled = !inputs.override.checked;
      panel.querySelector('[data-arrow-bottom]').hidden = !curve.independent;
      panel.querySelector('[data-arrow-add]').disabled =
        curve.points.length >= 5;
      panel.querySelector('[data-arrow-remove]').disabled =
        curve.points.length <= 1;
      syncHandles();
    }
    function screenToLocal(b, clientX, clientY) {
      const rect = deps.canvas.getBoundingClientRect(),
        size = deps.canvasSize();
      return deps.toLocal(b, {
        x: ((clientX - rect.left) * size.w) / rect.width,
        y: ((clientY - rect.top) * size.h) / rect.height,
      });
    }
    function syncHandles() {
      if (!editing || !target) {
        layer.hidden = true;
        return;
      }
      const rect = deps.canvas.getBoundingClientRect(),
        viewport = deps.viewport.getBoundingClientRect(),
        size = deps.canvasSize();
      layer.hidden = false;
      Object.assign(layer.style, {
        left: viewport.left + 'px',
        top: viewport.top + 'px',
        width: viewport.width + 'px',
        height: viewport.height + 'px',
      });
      const g = geometry.resolve(
        target,
        -target.w / 2,
        -target.h / 2,
        target.w,
        target.h,
      );
      const keys = g.handles.flatMap((p, i) =>
        (g.curve.independent ? ['top', 'bottom'] : ['linked']).map((side) => ({
          i,
          side,
          p,
        })),
      );
      const signature = keys.map((k) => k.i + ':' + k.side).join('|');
      if (layer.dataset.signature !== signature) {
        layer.replaceChildren();
        layer.dataset.signature = signature;
        for (const key of keys) {
          const button = document.createElement('button');
          button.type = 'button';
          button.dataset.arrowHandle = String(key.i);
          button.dataset.side = key.side;
          button.textContent = String(key.i + 1);
          layer.appendChild(button);
          button.addEventListener('pointerdown', (event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.stopPropagation();
            button.focus();
            selected = key.i;
            begin(target);
            gesture.start = screenToLocal(target, event.clientX, event.clientY);
            gesture.point = geometry.normalize(target.arrowCurve).points[
              selected
            ];
            gesture.pointerId = event.pointerId;
            gesture.side = key.side;
            button.setPointerCapture(event.pointerId);
            refresh();
          });
          button.addEventListener('pointermove', (event) => {
            if (
              !gesture ||
              gesture.pointerId !== event.pointerId ||
              target !== gesture.bubble
            )
              return;
            event.preventDefault();
            event.stopPropagation();
            const local = screenToLocal(target, event.clientX, event.clientY),
              curve = geometry.normalize(target.arrowCurve);
            const p = curve.points[selected];
            const lo = selected ? curve.points[selected - 1].t + 0.025 : 0.05;
            const hi =
              selected < curve.points.length - 1
                ? curve.points[selected + 1].t - 0.025
                : 0.95;
            p.t = Math.max(
              lo,
              Math.min(
                hi,
                gesture.point.t +
                  (local.x - gesture.start.x) / (target.w * 0.65),
              ),
            );
            const delta = (local.y - gesture.start.y) / target.h;
            if (gesture.side !== 'bottom') p.top = gesture.point.top + delta;
            if (gesture.side !== 'top') p.bottom = gesture.point.bottom + delta;
            apply(target, curve, target.arrowHeadMode);
            refresh();
          });
          button.addEventListener('pointerup', (event) => {
            if (gesture?.pointerId === event.pointerId) finish();
          });
          button.addEventListener('pointercancel', () => finish(true));
          button.addEventListener('lostpointercapture', () => finish());
          button.addEventListener('blur', () => finish());
          button.addEventListener('keydown', (event) => {
            if (
              !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(
                event.key,
              )
            )
              return;
            event.preventDefault();
            event.stopPropagation();
            selected = key.i;
            begin(target);
            const curve = geometry.normalize(target.arrowCurve),
              p = curve.points[selected],
              step = event.shiftKey ? 0.05 : 0.01;
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              const lo = selected ? curve.points[selected - 1].t + 0.025 : 0.05;
              const hi =
                selected < curve.points.length - 1
                  ? curve.points[selected + 1].t - 0.025
                  : 0.95;
              p.t = Math.max(
                lo,
                Math.min(hi, p.t + (event.key === 'ArrowLeft' ? -step : step)),
              );
            } else {
              const delta = event.key === 'ArrowUp' ? -step : step;
              if (key.side !== 'bottom') p.top += delta;
              if (key.side !== 'top') p.bottom += delta;
            }
            apply(target, curve, target.arrowHeadMode);
            refresh();
          });
          button.addEventListener('keyup', (event) => {
            if (event.key.startsWith('Arrow')) {
              event.stopPropagation();
              finish();
            }
          });
        }
      }
      Array.from(layer.children).forEach((button, index) => {
        const key = keys[index];
        const local =
          key.side === 'linked'
            ? { x: key.p.top.x, y: (key.p.top.y + key.p.bottom.y) / 2 }
            : key.p[key.side];
        const world = deps.toWorld(target, local);
        button.style.left =
          rect.left - viewport.left + (world.x * rect.width) / size.w + 'px';
        button.style.top =
          rect.top - viewport.top + (world.y * rect.height) / size.h + 'px';
        button.setAttribute(
          'aria-label',
          tr('arrowCurve.point') +
            ' ' +
            (key.i + 1) +
            (key.side === 'linked' ? '' : ' — ' + tr('arrowCurve.' + key.side)),
        );
        button.setAttribute('aria-pressed', String(key.i === selected));
      });
    }
    function tick() {
      frame = null;
      if (!editing) return;
      refresh();
      if (editing) frame = requestAnimationFrame(tick);
    }
    toggle.addEventListener('click', () => {
      if (editing) {
        close();
        return;
      }
      const b = deps.selected();
      if (!b || b.type !== 'arrow') return;
      deps.beginEdit();
      editing = true;
      target = b;
      selected = 0;
      refresh();
      frame = requestAnimationFrame(tick);
    });
    inputs.point.addEventListener('change', () => {
      selected = Number(inputs.point.value);
      refresh();
    });
    function editField(curve, key, source) {
      const p = curve.points[selected];
      const number = source.valueAsNumber;
      if (key === 'head') return inputs.head.value;
      if (key === 'independent') curve.independent = inputs.independent.checked;
      else if (key === 'override')
        p.smoothing = inputs.override.checked ? curve.smoothing : null;
      else if (!Number.isFinite(number)) return false;
      else if (key === 'position')
        p.t = Math.max(
          selected ? curve.points[selected - 1].t + 0.025 : 0.05,
          Math.min(
            selected < curve.points.length - 1
              ? curve.points[selected + 1].t - 0.025
              : 0.95,
            number / 100,
          ),
        );
      else if (key === 'offset') {
        p.top = number / 100;
        if (!curve.independent) p.bottom = p.top;
      } else if (key === 'bottom') p.bottom = number / 100;
      else if (key === 'smoothing') curve.smoothing = number;
      else if (key === 'pointSmoothing') p.smoothing = number;
    }
    for (const key of [
      ...rangeFields,
      'smoothing',
      'head',
      'independent',
      'override',
    ]) {
      inputs[key].addEventListener('change', () =>
        change((curve) => editField(curve, key, inputs[key])),
      );
      const range = inputs[key + 'Range'];
      if (!range) continue;
      inputs[key].addEventListener('input', () => {
        if (inputs[key].value !== '') range.value = inputs[key].value;
      });
      range.addEventListener('input', () => {
        const b = deps.selected();
        if (!b || b.type !== 'arrow' || range.disabled) return;
        begin(b);
        const curve = geometry.normalize(b.arrowCurve);
        editField(curve, key, range);
        apply(b, curve, b.arrowHeadMode);
        refresh();
      });
      range.addEventListener('change', () => finish());
      range.addEventListener('pointercancel', () => finish(true));
    }
    panel.addEventListener('focusout', () => {
      if (!gesture) setTimeout(refresh, 0);
    });
    panel.querySelector('[data-arrow-add]').addEventListener('click', () =>
      change((curve) => {
        if (curve.points.length >= 5) return;
        const knots = [
          { t: 0, top: 0, bottom: 0 },
          ...curve.points,
          { t: 1, top: 0, bottom: 0 },
        ];
        let index = 0;
        for (let i = 1; i < knots.length - 1; i++)
          if (knots[i + 1].t - knots[i].t > knots[index + 1].t - knots[index].t)
            index = i;
        const a = knots[index],
          b = knots[index + 1];
        curve.points.splice(index, 0, {
          t: (a.t + b.t) / 2,
          top: (a.top + b.top) / 2,
          bottom: (a.bottom + b.bottom) / 2,
          smoothing: null,
        });
        selected = index;
      }),
    );
    panel.querySelector('[data-arrow-remove]').addEventListener('click', () =>
      change((curve) => {
        if (curve.points.length > 1) curve.points.splice(selected, 1);
        selected = Math.max(0, selected - 1);
      }),
    );
    panel.querySelector('[data-arrow-reset]').addEventListener('click', () =>
      change((curve) => {
        Object.assign(curve, geometry.normalize());
        selected = 0;
      }),
    );
    document.addEventListener(
      'keydown',
      (event) => {
        if (editing && event.key === 'Escape') {
          event.preventDefault();
          event.stopImmediatePropagation();
          close();
          toggle.focus();
        }
      },
      true,
    );
    window.addEventListener('blur', () => finish(true));
    return { refresh, close, setLimit, isEditing: () => editing };
  }
  root.SoapyPanels.ui = root.SoapyPanels.ui || {};
  root.SoapyPanels.ui.arrowCurvature = { createEditor };
})(window);
