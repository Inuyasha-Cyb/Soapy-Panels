(function (root) {
  'use strict';

  // Keep the original input, its steppers and its translated label intact.
  function createRange(number) {
    const range = document.createElement('input');
    range.type = 'range';
    range.className = 'bubble-slider';
    range.id = number.id + 'Range';
    range.step = number.step || '1';
    range.min = number.min;
    range.max = number.max;
    range.disabled = number.disabled;

    const mini = number.closest('label');
    const control = number.closest('.outline-thickness-input') || number;
    const caption = mini
      ? mini.querySelector('span')
      : control.previousElementSibling;
    if (!caption.id) caption.id = number.id + 'LabelText';
    range.setAttribute('aria-labelledby', caption.id);
    if (mini) {
      mini.htmlFor = number.id;
      mini.classList.add('bubble-slider-mini');
      mini.append(range);
    } else {
      caption.htmlFor = number.id;
      const pair = document.createElement('div');
      pair.className = 'bubble-value-pair';
      control.closest('.row')?.classList.add('bubble-slider-row');
      control.before(pair);
      pair.append(range, control);
    }
    return range;
  }

  function bind({ pageSize, bindSelection, dragging }) {
    const pairs = [];
    const transforms = [];
    for (const number of document.querySelectorAll('[data-bubble-slider]')) {
      const range = createRange(number);
      const dialog = number.id === 'textEditorOpacity';
      const geometry = ['propX', 'propY', 'propW', 'propH'].includes(number.id);
      if (!dialog) range.dataset.bubbleProperty = number.id;

      function sync() {
        const value = number.valueAsNumber;
        if (range.disabled !== number.disabled)
          range.disabled = number.disabled;
        // Some sections set aria-disabled on all descendants before applying
        // the actual per-property state. Native disabled is authoritative.
        if (range.hasAttribute('aria-disabled'))
          range.removeAttribute('aria-disabled');
        if (range.hidden !== number.hidden) range.hidden = number.hidden;
        if (!Number.isFinite(value)) return;
        // Freeze the scale during a drag, including for oversized bubbles.
        if (geometry && !dragging(range)) {
          const { w, h } = pageSize();
          const extent = number.id === 'propX' || number.id === 'propW' ? w : h;
          const min = number.min
            ? Number(number.min)
            : Math.min(0, Math.floor(value));
          const max = Math.max(min + 1, Math.ceil(extent), Math.ceil(value));
          if (range.min !== String(min)) range.min = min;
          if (range.max !== String(max)) range.max = max;
        }
        if (range.valueAsNumber !== value) range.value = number.value;
      }

      // Allow a leading minus, decimal point or partial width while typing.
      if (!dialog) {
        const incomplete = () =>
          !number.value || number.validity.rangeUnderflow;
        number.addEventListener(
          'input',
          (event) => {
            if (document.activeElement === number && incomplete()) {
              event.stopImmediatePropagation();
            }
          },
          true,
        );
        number.addEventListener(
          'change',
          () => {
            if (incomplete()) {
              number.value = number.value ? number.min : range.value;
              number.dispatchEvent(new Event('input', { bubbles: true }));
            }
          },
          true,
        );
      }
      range.addEventListener('input', () => {
        if (number.disabled) return;
        if (!dialog) bindSelection(number);
        number.value = range.value;
        number.dispatchEvent(new Event('input', { bubbles: true }));
      });
      range.addEventListener('change', () => {
        if (number.disabled) return;
        number.dispatchEvent(new Event('change', { bubbles: true }));
        sync();
      });
      number.addEventListener('input', sync);
      number.addEventListener('change', sync);
      if (dialog) continue;
      pairs.push(sync);
      if (geometry || number.id === 'propRot') transforms.push(sync);
    }

    return {
      sync: () => pairs.forEach((update) => update()),
      syncGeometry: () => transforms.forEach((update) => update()),
    };
  }

  root.SoapyPanels.ui = root.SoapyPanels.ui || {};
  root.SoapyPanels.ui.bubbleSliders = { bind, createRange };
})(window);
