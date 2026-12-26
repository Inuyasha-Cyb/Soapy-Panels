const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const helper = path.resolve('packaging/linux/install-sandbox-profile.py');
const preview = executable => spawnSync('python3', [helper, '--print', executable], { encoding: 'utf8' });
async function fixture(run) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'soapy-profile-'));
  try { await run(root); } finally { await fs.rm(root, { recursive: true, force: true }); }
}
test('sandbox profile grants namespaces to one exact executable, including paths with spaces', async () => {
  await fixture(async root => {
    const directory = path.join(root, 'My Apps'); await fs.mkdir(directory);
    const file = path.join(directory, 'Soapy-Panels.AppImage');
    await fs.writeFile(file, '', { mode: 0o755 });
    const result = preview(file);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /profile soapy-panels-[a-f0-9]{64} /);
    assert.ok(result.stdout.includes(`"${file}" flags=(unconfined)`));
    assert.match(result.stdout, /\{\n {2}userns,\n\}/);
    assert.equal(preview(file).stdout, result.stdout);
  });
});
test('sandbox profile rejects wildcard/control paths and non-executables', async () => {
  await fixture(async root => {
    for (const name of ['Soapy-Panels*.AppImage', 'Soapy-Panels[ab].AppImage', 'Soapy-Panels".AppImage', 'Soapy-Panels\n.AppImage', 'AppRun']) {
      const file = path.join(root, name); await fs.writeFile(file, '', { mode: 0o755 });
      assert.equal(preview(file).status, 1, name);
    }
    const file = path.join(root, 'Soapy-Panels.AppImage'); await fs.writeFile(file, '', { mode: 0o644 });
    assert.equal(preview(file).status, 1);
    assert.equal(preview(path.join(root, 'missing.AppImage')).status, 1);
  });
});
test('sandbox profile resolves a symlink to the exact underlying executable', async () => {
  await fixture(async root => {
    const file = path.join(root, 'soapy-panels'); await fs.writeFile(file, '', { mode: 0o755 });
    const alias = path.join(root, 'shortcut'); await fs.symlink(file, alias);
    const result = preview(alias);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(`"${file}" flags=(unconfined)`));
    assert.equal(result.stdout.includes(alias), false);
  });
});
