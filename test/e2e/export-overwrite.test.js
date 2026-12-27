const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { launchTestApp, dismissStartupOverlays, closeTestApp } = require('../support/electron-app');

test('image and MP4 export IPC preserve existing files after a partial destination write', { timeout: 90000 }, async () => {
  const session = await launchTestApp();
  try {
    await dismissStartupOverlays(session.page);
    for (const [format, mime] of [['png', 'image/png'], ['jpg', 'image/jpeg'], ['gif', 'image/gif'], ['mp4', 'video/mp4']]) {
      const destination = path.join(session.profile, `existing.${format}`);
      await fs.writeFile(destination, 'previous complete export');
      await session.app.evaluate(({ dialog }, destination) => {
        const fs = process.getBuiltinModule('fs');
        global.atomicOriginalOpen ||= fs.promises.open;
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: destination });
        fs.promises.open = async (...args) => {
          const handle = await global.atomicOriginalOpen(...args);
          if (String(args[0]).endsWith('/output.tmp')) {
            const write = handle.write.bind(handle);
            let calls = 0;
            handle.write = async (buffer, offset, length, position) => {
              if (calls++) throw Object.assign(new Error('Injected disk full'), { code: 'ENOSPC' });
              return write(buffer, offset, Math.min(2, length), position);
            };
          }
          return handle;
        };
      }, destination);
      async function exportFile() {
        return session.page.evaluate(async ({ format, mime }) => {
          const api = window.electronApi;
          const target = await api.showExportSaveDialog({ mime, extensions: [format], suggestedName: `generated.${format}` });
          const bytes = new TextEncoder().encode('complete replacement export').buffer;
          if (format !== 'mp4') return api.writeExportFile(target.targetId, bytes);
          const stream = await api.beginExportStream(target.targetId);
          if (!stream.ok) throw new Error(stream.error);
          const written = await api.writeExportStreamChunk(stream.sessionId, 0, bytes);
          if (!written.ok) throw new Error(written.error);
          return api.finishExportStream(stream.sessionId);
        }, { format, mime });
      }
      const failed = await exportFile();
      assert.equal(failed.ok, false, `${format}: injected failure must reach the caller`);
      assert.match(failed.error, /Injected disk full/);
      assert.equal(await fs.readFile(destination, 'utf8'), 'previous complete export');
      assert.equal((await fs.readdir(session.profile)).some(name => name.startsWith('.soapy-export-')), false);
      await session.app.evaluate(() => {
        process.getBuiltinModule('fs').promises.open = global.atomicOriginalOpen;
      });
      assert.equal((await exportFile()).ok, true);
      assert.equal(await fs.readFile(destination, 'utf8'), 'complete replacement export');
    }
    assert.deepEqual(session.errors, []);
  } finally {
    await closeTestApp(session);
  }
});
