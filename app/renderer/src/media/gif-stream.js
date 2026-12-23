(function () {
  window.SoapyPanels.media.gifStream = { create };
  async function create({ width, height, loop, signal, onChunk }) {
    const worker = new Worker('src/media/gif-export-worker.js');
    let pending = null,
      closed = false;
    const abortError = () => new DOMException('Export canceled', 'AbortError');
    function dispose() {
      if (closed) return;
      closed = true;
      worker.terminate();
      signal?.removeEventListener('abort', abort);
      if (pending) {
        clearTimeout(pending.timer);
        pending.reject(abortError());
        pending = null;
      }
    }
    function abort() {
      dispose();
    }
    worker.onmessage = (event) => {
      const own = pending;
      if (!own) return;
      pending = null;
      clearTimeout(own.timer);
      if (event.data.ok) own.resolve(new Uint8Array(event.data.buffer));
      else own.reject(new Error(event.data.error));
    };
    worker.onerror = () => {
      if (pending) pending.reject(new Error('GIF encoding failed'));
      dispose();
    };
    signal?.addEventListener('abort', abort, { once: true });
    async function request(message, transfer = []) {
      if (closed || signal?.aborted) {
        dispose();
        throw abortError();
      }
      if (pending) throw new Error('GIF encoder request already pending');
      const bytes = await new Promise((resolve, reject) => {
        pending = {
          resolve,
          reject,
          timer: setTimeout(() => {
            reject(new Error('GIF encoding timed out'));
            dispose();
          }, 60000),
        };
        worker.postMessage(message, transfer);
      });
      if (bytes.length) await onChunk(bytes);
    }
    try {
      await request({ type: 'begin', width, height, repeat: loop ? 0 : -1 });
    } catch (error) {
      dispose();
      throw error;
    }
    return {
      add: (buffer, delayMs) =>
        request({ type: 'frame', buffer, delayMs }, [buffer]),
      finish: async () => {
        try {
          await request({ type: 'finish' });
        } finally {
          dispose();
        }
      },
      dispose,
    };
  }
})();
