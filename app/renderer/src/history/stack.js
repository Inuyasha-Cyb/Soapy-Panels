const historyStackHelpers = (() => {
  function resolveSnapshot(snapshotOrFactory) {
    return typeof snapshotOrFactory === 'function'
      ? snapshotOrFactory()
      : snapshotOrFactory;
  }

  function isSnapshot(value) {
    return typeof value === 'string' && value.length > 0;
  }

  function createHistoryStack(options = {}) {
    const maxEntries =
      Number.isFinite(options.maxEntries) && options.maxEntries > 0
        ? Math.floor(options.maxEntries)
        : 200;
    const setTimer =
      typeof options.setTimeout === 'function'
        ? options.setTimeout
        : setTimeout;
    const clearTimer =
      typeof options.clearTimeout === 'function'
        ? options.clearTimeout
        : clearTimeout;

    const budget = options.budget;
    let revision = 0;
    let past = [];
    let ages = [];
    const ticket = () => (budget ? ++budget.sequence : 0);
    const member = {
      count: () => Math.max(0, past.length - 1) + future.length,
      age: () => ages[0] || 0,
      evict: () => {
        revision++;
        if (past.length > 1) {
          past.shift();
          ages.shift();
        } else future.shift();
      },
    };
    if (budget) budget.members.add(member);
    function enforceBudget() {
      if (!budget) return;
      while (
        [...budget.members].reduce((sum, m) => sum + m.count(), 0) >
        budget.maxEntries
      ) {
        const candidates = [...budget.members]
          .filter((m) => m.count())
          .sort((a, b) => a.age() - b.age());
        candidates[0].evict();
      }
    }
    let future = [];
    let pendingTimer = null;
    let pendingSnapshot = null;

    function trimPast() {
      while (past.length > maxEntries) {
        past.shift();
        ages.shift();
      }
    }

    function hasPending() {
      return pendingTimer !== null || pendingSnapshot !== null;
    }

    function clearPendingTimer() {
      if (pendingTimer === null) return;
      clearTimer(pendingTimer);
      pendingTimer = null;
    }

    function clearPendingSnapshot() {
      clearPendingTimer();
      pendingSnapshot = null;
    }

    function pushSnapshot(snapshot, options = {}) {
      if (!isSnapshot(snapshot)) return false;
      if (past.length && past[past.length - 1].snapshot === snapshot && !options.styleChange && !options.pageAnimationChange) return false;
      revision++;
      past.push({ snapshot, styleChange: options.styleChange ? JSON.parse(JSON.stringify(options.styleChange)) : null, pageAnimationChange: options.pageAnimationChange ? JSON.parse(JSON.stringify(options.pageAnimationChange)) : null });
      ages.push(ticket());
      trimPast();
      if (options.clearFuture !== false) future = [];
      enforceBudget();
      return true;
    }

    function commit(snapshotOrFactory, options = {}) {
      clearPendingSnapshot();
      return pushSnapshot(resolveSnapshot(snapshotOrFactory), options);
    }

    function schedule(snapshotFactory, delay = 300) {
      revision++;
      clearPendingTimer();
      pendingSnapshot = snapshotFactory;
      future = [];
      pendingTimer = setTimer(() => {
        const provider = pendingSnapshot;
        pendingTimer = null;
        pendingSnapshot = null;
        pushSnapshot(resolveSnapshot(provider));
      }, delay);
    }

    function flushPending() {
      if (!hasPending()) return false;
      const provider = pendingSnapshot;
      clearPendingTimer();
      pendingSnapshot = null;
      return pushSnapshot(resolveSnapshot(provider));
    }

    function cancelPending() {
      clearPendingSnapshot();
    }

    function reset(snapshotOrFactory) {
      revision++;
      clearPendingSnapshot();
      past = [];
      ages = [];
      future = [];
      const snapshot = resolveSnapshot(snapshotOrFactory);
      if (isSnapshot(snapshot)) {
        past.push({ snapshot, styleChange: null });
        ages.push(ticket());
      }
    }

    function undo() {
      flushPending();
      if (past.length < 2) return null;
      revision++;
      future.push(past.pop());
      ages.pop();
      return past[past.length - 1].snapshot;
    }

    function redo() {
      cancelPending();
      if (!future.length) return null;
      revision++;
      const entry = future.pop();
      past.push(entry);
      ages.push(ticket());
      trimPast();
      enforceBudget();
      return entry.snapshot;
    }

    // Prepare asynchronous restoration without advancing history on load failure.
    function prepare(command) {
      if (command !== 'undo' && command !== 'redo') return null;
      flushPending();
      const entry = command === 'undo'
        ? past.length > 1 ? past[past.length - 2] : null
        : future[future.length - 1];
      if (!entry) return null;
      const snapshot = entry.snapshot;
      const change = command === 'undo' ? past[past.length - 1].styleChange : entry.styleChange;
      const animationChange = command === 'undo' ? past[past.length - 1].pageAnimationChange : entry.pageAnimationChange;
      const expectedRevision = revision;
      let finished = false;
      return {
        snapshot,
        command,
        styleChange: change ? JSON.parse(JSON.stringify(change)) : null,
        pageAnimationChange: animationChange ? JSON.parse(JSON.stringify(animationChange)) : null,
        isCurrent: () => !finished && revision === expectedRevision,
        commit() {
          if (finished || revision !== expectedRevision) return false;
          finished = true;
          return (command === 'undo' ? undo() : redo()) === snapshot;
        },
        cancel() { finished = true; },
      };
    }

    function getState() {
      return {
        past: past.map((entry) => entry.snapshot),
        future: future.map((entry) => entry.snapshot),
        pending: hasPending(),
      };
    }

    return {
      commit,
      schedule,
      flushPending,
      cancelPending,
      reset,
      undo,
      redo,
      prepare,
      getState,
      dispose: () => {
        cancelPending();
        if (budget) budget.members.delete(member);
      },
      canUndo: () => past.length > 1 || hasPending(),
      canRedo: () => future.length > 0,
    };
  }

  return {
    createHistoryStack,
  };
})();

if (typeof module !== 'undefined') {
  module.exports = historyStackHelpers;
} else {
  const root = typeof self !== 'undefined' ? self : window;
  root.SoapyPanels = root.SoapyPanels || {};
  root.SoapyPanels.history = root.SoapyPanels.history || {};
  root.SoapyPanels.history.stack = historyStackHelpers;
}
