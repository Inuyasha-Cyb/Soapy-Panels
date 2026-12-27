const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

test('killing an exporter mid-replacement preserves the original file', { timeout: 15000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'soapy-overwrite-crash-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const destination = path.join(root, 'previous.mp4');
  await fs.writeFile(destination, 'previous complete movie');
  const child = spawn(process.execPath, ['-e', `
    const {writeExportAtomically,writeAll}=require('./app/main/export-atomic');
    writeExportAtomically(process.argv[1], async output => {
      await writeAll(output, Buffer.from('partial replacement'));
      process.send('partial-written');
      await new Promise(() => { setInterval(() => {}, 1000); });
    }).catch(error => { console.error(error); process.exit(1); });
  `, destination], { cwd: path.resolve(__dirname, '../..'), stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  let errors = '';
  child.stderr.on('data', value => { errors += value; });
  const message = await Promise.race([
    once(child, 'message').then(([value]) => value),
    once(child, 'exit').then(() => { throw new Error(`Exporter exited early: ${errors}`); }),
  ]);
  assert.equal(message, 'partial-written');
  const ended = once(child, 'exit');
  child.kill('SIGKILL');
  await ended;
  assert.equal(await fs.readFile(destination, 'utf8'), 'previous complete movie');
  const pending = (await fs.readdir(root)).filter(name => name.startsWith('.soapy-export-'));
  assert.equal(pending.length, 1);
  assert.equal((await fs.stat(path.join(root, pending[0]))).mode & 0o777, 0o700);
  assert.equal((await fs.stat(path.join(root, pending[0], 'output.tmp'))).mode & 0o777, 0o600);
});
