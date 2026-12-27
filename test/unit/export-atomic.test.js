const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeExportAtomically, writeAll } = require('../../app/main/export-atomic');
const io = fs.promises;
const original = Buffer.from('previous complete export');
const replacement = Buffer.from('replacement complete export');

async function fixture(t) {
  const root = await io.mkdtemp(path.join(os.tmpdir(), 'soapy-atomic-'));
  t.after(() => io.rm(root, { recursive: true, force: true }));
  const destination = path.join(root, 'export.png');
  await io.writeFile(destination, original, { mode: 0o640 });
  return { root, destination };
}

for (const failure of ['write', 'partial-write', 'sync', 'close', 'rename']) {
  test(`${failure} failure preserves the previous bytes and permissions`, async t => {
    const { root, destination } = await fixture(t);
    const diskError = () => Object.assign(new Error('injected storage failure'), { code: 'EIO' });
    const wrapped = { ...fs, promises: { ...io,
      rename: async (...args) => {
        if (failure === 'rename') throw diskError();
        return io.rename(...args);
      },
      open: async (...args) => {
        const handle = await io.open(...args);
        if (path.basename(args[0]) !== 'output.tmp') return handle;
        const write = handle.write.bind(handle), close = handle.close.bind(handle);
        let calls = 0;
        handle.write = async (buffer, offset, length, position) => {
          if (failure === 'write' || (failure === 'partial-write' && calls++ > 0)) throw diskError();
          return write(buffer, offset, failure === 'partial-write' ? 2 : length, position);
        };
        if (failure === 'sync') handle.sync = async () => { throw diskError(); };
        if (failure === 'close') handle.close = async () => {
          if (calls++ === 0) throw diskError();
          return close();
        };
        return handle;
      },
    }};
    await assert.rejects(writeExportAtomically(destination,
      output => writeAll(output, replacement), { fs: wrapped }), { code: 'EIO' });
    assert.deepEqual(await io.readFile(destination), original);
    assert.equal((await io.stat(destination)).mode & 0o777, 0o640);
    assert.deepEqual(await io.readdir(root), ['export.png']);
  });
}

test('successful replacement becomes visible only after all bytes are ready', async t => {
  const { root, destination } = await fixture(t);
  await writeExportAtomically(destination, async output => {
    await writeAll(output, replacement.subarray(0, 3));
    assert.deepEqual(await io.readFile(destination), original);
    const temporary = (await io.readdir(root)).find(name => name.startsWith('.soapy-export-'));
    assert.equal((await io.stat(path.join(root, temporary))).mode & 0o777, 0o700);
    assert.equal((await output.stat()).mode & 0o777, 0o600);
    await writeAll(output, replacement.subarray(3));
  });
  assert.deepEqual(await io.readFile(destination), replacement);
  assert.equal((await io.stat(destination)).mode & 0o777, 0o640);
  assert.deepEqual(await io.readdir(root), ['export.png']);
});

test('automatic names and names created during writing never overwrite existing files', async t => {
  const { root, destination } = await fixture(t);
  await assert.rejects(writeExportAtomically(destination,
    output => writeAll(output, replacement), { automatic: true }), { code: 'EEXIST' });
  for (const automatic of [true, false]) {
    const target = path.join(root, `appeared-${automatic}.png`);
    await assert.rejects(writeExportAtomically(target, async output => {
      await writeAll(output, replacement);
      await io.writeFile(target, original);
    }, { automatic }), { code: 'EEXIST' });
    assert.deepEqual(await io.readFile(target), original);
  }
  assert.deepEqual(await io.readFile(destination), original);
});

test('new files remain exclusive on filesystems without hard links', async t => {
  const { root } = await fixture(t);
  const wrapped = { ...fs, promises: { ...io,
    link: async () => { throw Object.assign(new Error('not supported'), { code: 'ENOTSUP' }); },
  }};
  const target = path.join(root, 'new.png');
  await writeExportAtomically(target, output => writeAll(output, replacement), { fs: wrapped, automatic: true });
  assert.deepEqual(await io.readFile(target), replacement);
  assert.equal((await io.stat(target)).mode & 0o777, 0o600);
  const collision = path.join(root, 'collision.png');
  await assert.rejects(writeExportAtomically(collision, async output => {
    await writeAll(output, replacement);
    await io.writeFile(collision, original);
  }, { fs: wrapped, automatic: true }), { code: 'EEXIST' });
  assert.deepEqual(await io.readFile(collision), original);
});

test('a changed destination and symlink destinations are rejected', async t => {
  const { root, destination } = await fixture(t);
  const link = path.join(root, 'link.png');
  await io.symlink(destination, link);
  await assert.rejects(writeExportAtomically(link, output => writeAll(output, replacement)),
    { code: 'EXPORT_TARGET_CHANGED' });
  assert.deepEqual(await io.readFile(destination), original);
  await assert.rejects(writeExportAtomically(destination, async output => {
    await writeAll(output, replacement);
    await io.writeFile(destination, 'another application edited this file');
  }), { code: 'EXPORT_TARGET_CHANGED' });
  assert.equal(await io.readFile(destination, 'utf8'), 'another application edited this file');
});

test('cleanup failure after replacement does not falsely report a failed export', async t => {
  const { destination } = await fixture(t);
  const logged = [];
  const wrapped = { ...fs, promises: { ...io,
    rm: async () => { throw Object.assign(new Error('cleanup failure'), { code: 'EACCES' }); },
  }};
  await writeExportAtomically(destination, output => writeAll(output, replacement),
    { fs: wrapped, log: (...args) => logged.push(args) });
  assert.deepEqual(await io.readFile(destination), replacement);
  assert.equal(logged.length, 1);
});
