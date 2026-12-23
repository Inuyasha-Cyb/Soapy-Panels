(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SoapyPanels.history.styleChanges = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }

  // A page owns its style actions, but the library is shared. Apply only the
  // recorded entry; never replace the library with an older page's snapshot.
  function applyChange(styles, change, command) {
    const undo = command === 'undo';
    const expected = undo ? change.after : change.before;
    const replacement = undo ? change.before : change.after;
    const position = undo ? change.beforeIndex : change.afterIndex;
    const index = styles.findIndex(entry => entry.id === change.id);
    const current = index < 0 ? null : styles[index];
    if (JSON.stringify(canonical(current)) !== JSON.stringify(canonical(expected))) return styles;
    const result = styles.slice();
    if (index >= 0) result.splice(index, 1);
    if (replacement) {
      result.splice(Math.max(0, Math.min(result.length, position)), 0,
        JSON.parse(JSON.stringify(replacement)));
    }
    return result;
  }
  return { applyChange };
});
