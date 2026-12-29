const test = require('node:test');
const assert = require('node:assert/strict');
const { CASES, REQUIRED_JOBS, validTag, createRecord, validateRecord, validatePublicationRecord, validateRun, desktopNotes } = require('../../tools/packaging/desktop-validation');
const identity = { tag: 'v1.2.1', sourceCommit: 'a'.repeat(40), sha256: 'b'.repeat(64), runId: 123 };
function passedRecord() {
  const record = createRecord(identity);
  for (const desktop of Object.values(record.desktops)) {
    Object.assign(desktop, { desktopVersion: 'tested version', gpu: 'test GPU', driver: 'test driver',
      tester: 'tester', testedAt: '2026-12-26T12:00:00Z', networkDisabled: true, physicalMonitors: true,
      monitors: [{ resolution: '1920x1080', scale: 100 }, { resolution: '2560x1440', scale: 150 }] });
    desktop.inputMethod.engine = 'Japanese engine';
    for (const name of CASES) desktop.cases[name].status = 'passed';
  }
  return record;
}
test('new records list every untested case and cannot qualify as fully desktop-tested', () => {
  const record = createRecord(identity);
  validateRecord(record, identity, { requirePassed: false });
  assert.throws(() => validateRecord(record, identity), /has not passed/);
  assert.match(desktopNotes(record), /scale-125 \(not-tested\)/);
  assert.match(desktopNotes(record), /input-method \(not-tested\)/);
  validateRecord(passedRecord(), identity);
});
test('mismatched candidate identity and missing, failed, or skipped desktop cases fail closed', () => {
  for (const key of ['tag', 'sourceCommit', 'sha256', 'runId']) {
    assert.throws(() => validateRecord(passedRecord(), { ...identity, [key]: 'different' }));
  }
  for (const status of ['failed', 'not-tested', 'skipped']) {
    const record = passedRecord();
    record.desktops.kde.cases['mixed-monitors'] = { status, notes: 'reproduce by disconnecting monitor', evidence: ['failure.png'] };
    assert.throws(() => validateRecord(record, identity));
  }
  const record = passedRecord();
  delete record.desktops.gnome.cases['native-dialogs'];
  assert.throws(() => validateRecord(record, identity));
});
test('simulated monitors, X11, missing input methods and online checks cannot count as desktop passes', () => {
  for (const changes of [{ physicalMonitors: false }, { networkDisabled: false }, { sessionType: 'x11' },
    { inputMethod: { framework: 'IBus', engine: '' } }, { monitors: [{ resolution: '1920x1080', scale: 100 }] }]) {
    const record = passedRecord();
    Object.assign(record.desktops.gnome, changes);
    assert.throws(() => validateRecord(record, identity));
  }
});
test('stable publication requires the exact tag run and every automated release gate', () => {
  const record = passedRecord();
  const run = { id: 123, status: 'completed', conclusion: 'success', event: 'push',
    head_branch: identity.tag, head_sha: identity.sourceCommit, path: '.github/workflows/release-linux-appimage.yml' };
  const jobs = REQUIRED_JOBS.map(name => ({ name, conclusion: 'success' }));
  validateRun(run, jobs, record);
  for (const conclusion of ['failure', 'skipped', null]) {
    assert.throws(() => validateRun(run, jobs.map(job => job.name === 'Wayland AppImage (200%)' ? { ...job, conclusion } : job), record));
  }
  assert.throws(() => validateRun(run, jobs.filter(job => job.name !== 'Wayland AppImage (100%)'), record));
  for (const change of [{ event: 'workflow_dispatch' }, { head_sha: 'c'.repeat(40) }, { conclusion: 'failure' }, { head_branch: 'main' }])
    assert.throws(() => validateRun({ ...run, ...change }, jobs, record));
});
test('release tag validation rejects paths and non-stable tags for stable publication', () => {
  for (const tag of ['../v1.2.1', 'v1.2.1;echo hi', '--help', 'v1.2.1-rc.10'])
    assert.throws(() => validTag(tag, true));
  assert.equal(validTag('v1.2.1-rc.10'), 'v1.2.1-rc.10');
});

test('regular publication allows untested cases but cannot hide known failures', () => {
  const candidate = createRecord(identity);
  validatePublicationRecord(candidate, identity);
  candidate.desktops.gnome.cases.clipboard = { status: 'failed', notes: 'Missing text', evidence: ['failure.png'] };
  assert.throws(() => validatePublicationRecord(candidate, identity), /known failure/);
  const report = createRecord(identity);
  assert.throws(() => validatePublicationRecord(report, identity, candidate), /passing retest/);
  report.desktops.gnome.cases.clipboard.status = 'passed';
  assert.throws(() => validatePublicationRecord(report, identity, candidate), /retest notes/);
  report.desktops.gnome.cases.clipboard.notes = 'Verified paste on the same candidate';
  assert.throws(() => validatePublicationRecord(report, identity, candidate), /retest evidence/);
  report.desktops.gnome.cases.clipboard.evidence = ['retest.png'];
  validatePublicationRecord(report, identity, candidate);
});
