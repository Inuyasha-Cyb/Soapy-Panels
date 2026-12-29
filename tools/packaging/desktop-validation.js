const assert = require('node:assert/strict');

const DESKTOPS = { gnome: 'Ubuntu 24.04 GNOME', kde: 'Kubuntu 24.04 KDE Plasma' };
const CASES = ['launch', 'native-dialogs', 'scale-100', 'scale-125', 'scale-150', 'scale-200',
  'mixed-monitors', 'drag-and-drop', 'clipboard', 'input-method', 'window-controls'];
const STATUSES = ['passed', 'failed', 'not-tested'];
const REQUIRED_JOBS = ['Build Linux x64 on Ubuntu 22.04',
  ...[1, 2, 3, 4].map(shard => `Electron UI suite (${shard}/4)`),
  'Run AppImage on ubuntu-22.04', 'Run AppImage on ubuntu-24.04',
  'Wayland AppImage (100%)', 'Wayland AppImage (200%)', 'Publish validated tag assets'];

function validTag(tag, stable = false) {
  assert.match(tag, stable ? /^v\d+\.\d+\.\d+$/ : /^v\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/,
    'Invalid release tag');
  return tag;
}

function createRecord({ tag, sourceCommit, sha256, runId }) {
  return { schemaVersion: 1, tag: validTag(tag), sourceCommit, sha256, runId,
    desktops: Object.fromEntries(Object.entries(DESKTOPS).map(([id, distribution]) => [id, {
      distribution, desktopVersion: '', sessionType: 'wayland', gpu: '', driver: '',
      tester: '', testedAt: '', networkDisabled: false, physicalMonitors: false, monitors: [],
      inputMethod: { framework: id === 'gnome' ? 'IBus' : 'Fcitx5', engine: '' },
      cases: Object.fromEntries(CASES.map(name => [name, { status: 'not-tested', notes: '', evidence: [] }])),
    }])) };
}

function nonempty(value, label) {
  assert.ok(typeof value === 'string' && value.trim(), `${label} is required`);
}

function validateRecord(record, expected, { requirePassed = true } = {}) {
  assert.equal(record.schemaVersion, 1, 'Unknown desktop record version');
  validTag(record.tag);
  assert.match(record.sourceCommit, /^[a-f0-9]{40}$/);
  assert.match(record.sha256, /^[a-f0-9]{64}$/);
  assert.ok(Number.isSafeInteger(record.runId) && record.runId > 0);
  for (const key of ['tag', 'sourceCommit', 'sha256', 'runId'])
    assert.equal(record[key], expected[key], `Desktop record ${key} does not match candidate`);
  assert.deepEqual(Object.keys(record.desktops).sort(), Object.keys(DESKTOPS).sort());
  for (const [id, distribution] of Object.entries(DESKTOPS)) {
    const desktop = record.desktops[id];
    assert.equal(desktop.distribution, distribution);
    assert.deepEqual(Object.keys(desktop.cases).sort(), [...CASES].sort());
    for (const name of CASES) {
      const result = desktop.cases[name];
      assert.ok(STATUSES.includes(result.status), `${id}/${name}: invalid status`);
      assert.equal(typeof result.notes, 'string');
      assert.ok(Array.isArray(result.evidence) && result.evidence.every(item => typeof item === 'string'));
      if (result.status === 'failed') {
        nonempty(result.notes, `${id}/${name} reproduction steps`);
        assert.ok(result.evidence.length, `${id}/${name} failure evidence is required`);
      }
      if (requirePassed) assert.equal(result.status, 'passed', `${id}/${name} has not passed`);
    }
    if (requirePassed) {
      for (const key of ['desktopVersion', 'gpu', 'driver', 'tester', 'testedAt'])
        nonempty(desktop[key], `${id}/${key}`);
      assert.ok(Number.isFinite(Date.parse(desktop.testedAt)), `${id}: invalid test date`);
      assert.equal(desktop.sessionType, 'wayland');
      assert.equal(desktop.networkDisabled, true, `${id}: offline validation required`);
      assert.equal(desktop.physicalMonitors, true, `${id}: physical monitor validation required`);
      assert.ok(Array.isArray(desktop.monitors) && desktop.monitors.length >= 2);
      for (const monitor of desktop.monitors) {
        assert.match(monitor.resolution, /^\d+x\d+$/);
        assert.ok([100, 125, 150, 200].includes(monitor.scale));
      }
      assert.ok(new Set(desktop.monitors.map(item => item.resolution)).size >= 2,
        `${id}: mixed resolutions required`);
      assert.ok(new Set(desktop.monitors.map(item => item.scale)).size >= 2,
        `${id}: mixed scaling required`);
      assert.equal(desktop.inputMethod.framework, id === 'gnome' ? 'IBus' : 'Fcitx5');
      nonempty(desktop.inputMethod.engine, `${id}: real input-method engine`);
    }
  }
  return record;
}

function validatePublicationRecord(record, expected, candidateRecord = record) {
  validateRecord(record, expected, { requirePassed: false });
  validateRecord(candidateRecord, expected, { requirePassed: false });
  for (const id of Object.keys(DESKTOPS)) {
    for (const name of CASES) {
      const result = record.desktops[id].cases[name];
      assert.notEqual(result.status, 'failed', `${id}/${name}: known failure blocks regular publication`);
      if (candidateRecord.desktops[id].cases[name].status === 'failed') {
        assert.equal(result.status, 'passed', `${id}/${name}: a known failure requires a passing retest`);
        nonempty(result.notes, `${id}/${name} retest notes`);
        assert.ok(result.evidence.some(item => item.trim()), `${id}/${name} retest evidence is required`);
      }
    }
  }
  return record;
}

function validateRun(run, jobs, record) {
  assert.equal(run.id, record.runId);
  assert.equal(run.status, 'completed');
  assert.equal(run.conclusion, 'success');
  assert.equal(run.event, 'push');
  assert.equal(run.head_branch, record.tag);
  assert.equal(run.head_sha, record.sourceCommit);
  assert.equal(run.path, '.github/workflows/release-linux-appimage.yml');
  for (const name of REQUIRED_JOBS) {
    const matches = jobs.filter(job => job.name === name);
    assert.equal(matches.length, 1, `Missing or duplicated release check: ${name}`);
    assert.equal(matches[0].conclusion, 'success', `Release check did not pass: ${name}`);
  }
}

function desktopNotes(record) {
  const lines = ['## Linux desktop validation', '',
    `Candidate: ${record.tag} · SHA-256: \`${record.sha256}\``, '',
    'Automated checks include native Wayland at 100% and 200% compositor scale, with external networking disabled and Chromium sandboxing enabled.',
    'Native dialogs, fractional scaling, real input methods and physical monitors are assessed separately below.', ''];
  for (const [id, name] of Object.entries(DESKTOPS)) {
    const incomplete = CASES.filter(key => record.desktops[id].cases[key].status !== 'passed');
    lines.push(`- **${name}:** ${incomplete.length ? incomplete.map(key => `${key} (${record.desktops[id].cases[key].status})`).join(', ') : 'all required desktop checks passed'}`);
  }
  lines.push('', 'See the attached desktop-validation.json for the test record and docs/testing/linux-desktop-checklist.md in the source for the procedure.');
  return lines.join('\n') + '\n';
}

module.exports = { DESKTOPS, CASES, REQUIRED_JOBS, validTag, createRecord, validateRecord, validatePublicationRecord, validateRun, desktopNotes };
