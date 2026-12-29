// Invoked by GitHub Actions. GitHub credentials stay in the environment.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { checksumLine } = require('./linux-artifact');
const { validTag, createRecord, validateRecord, validatePublicationRecord, validateRun, desktopNotes } = require('./desktop-validation');
const repository = 'Inuyasha-Cyb/Soapy-Panels';
const root = path.resolve(__dirname, '../..');

function gh(...args) { return execFileSync('gh', args, { encoding: 'utf8', cwd: root }); }
function api(endpoint) { return JSON.parse(gh('api', `repos/${repository}/${endpoint}`)); }
function git(...args) { return execFileSync('git', args, { encoding: 'utf8', cwd: root }).trim(); }
async function recordFromSource(tag) {
  try {
    const record = JSON.parse(await fs.readFile(path.join(root, 'docs/testing/desktop-results', `${tag}.json`), 'utf8'));
    assert.ok(record && typeof record === 'object' && !Array.isArray(record), 'Invalid committed desktop record');
    return record;
  }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
async function writeNotes(directory, record, prefix = '') {
  const notes = path.join(directory, 'release-notes.md');
  const guide = `https://github.com/${repository}/blob/${record.tag}/docs/linux-sandbox.md`;
  await fs.writeFile(notes, `${prefix}\n\nThe editor runs locally without internet or Microsoft Store services. Optional donation links open in your browser only after a click, without project data.\n\nUbuntu 24.04 may require the bundled [one-time offline sandbox setup](${guide}); Chromium sandboxing remains enabled. Download the AppImage and its matching checksum file, verify with sha256sum, and make the AppImage executable before launching.\n\n${desktopNotes(record)}`);
  return notes;
}
async function candidate(directory) {
  const tag = validTag(process.env.GITHUB_REF_NAME);
  const version = tag.slice(1);
  assert.equal(require('../../package.json').version, version);
  const name = `Soapy.Panels-${version}-x64.AppImage`;
  const artifact = path.join(root, 'dist/linux', name);
  const checksum = await checksumLine(artifact);
  assert.equal(await fs.readFile(`${artifact}.sha256`, 'utf8'), checksum);
  const expected = { tag, sourceCommit: git('rev-parse', 'HEAD'), sha256: checksum.split(/\s/)[0],
    runId: Number(process.env.GITHUB_RUN_ID) };
  assert.equal(git('rev-parse', `${tag}^{commit}`), expected.sourceCommit);
  const record = (await recordFromSource(tag)) || createRecord(expected);
  validateRecord(record, expected, { requirePassed: false });
  const recordPath = path.join(directory, 'desktop-validation.json');
  await fs.writeFile(recordPath, JSON.stringify(record, null, 2) + '\n');
  const notes = await writeNotes(directory, record, tag.includes('-')
    ? 'Linux x64 test prerelease. Manual desktop cases may remain untested; see their status below.'
    : 'Regular release candidate awaiting final automated-run and artifact verification. Manual cases may remain untested and are disclosed below.');
  // --verify-tag and gh release create refuse missing tags/existing releases.
  gh('release', 'create', tag, artifact, `${artifact}.sha256`, recordPath, '--repo', repository,
    '--verify-tag', '--title', `Soapy Panels ${tag}`, '--notes-file', notes,
    tag.includes('-') ? '--prerelease' : '--draft');
}
async function publishStable(directory) {
  const tag = validTag(process.env.RELEASE_TAG, true);
  const sourceRecord = await recordFromSource(tag);
  const release = api(`releases/tags/${tag}`);
  assert.equal(release.tag_name, tag);
  assert.equal(release.draft, true, 'Only an existing stable draft can be published');
  assert.equal(release.prerelease, false);
  const name = `Soapy.Panels-${tag.slice(1)}-x64.AppImage`;
  const asset = release.assets.find(item => item.name === name);
  assert.ok(asset, 'Candidate AppImage is missing');
  assert.ok(release.assets.find(item => item.name === `${name}.sha256`));
  assert.ok(release.assets.find(item => item.name === 'desktop-validation.json'), 'Candidate desktop record is missing');
  gh('release', 'download', tag, '--repo', repository, '--dir', directory,
    '--pattern', name, '--pattern', `${name}.sha256`, '--pattern', 'desktop-validation.json');
  const checksum = await checksumLine(path.join(directory, name));
  assert.equal(await fs.readFile(path.join(directory, `${name}.sha256`), 'utf8'), checksum);
  const sha256 = checksum.split(/\s/)[0];
  if (asset.digest) assert.equal(asset.digest, `sha256:${sha256}`);
  const candidateRecord = JSON.parse(await fs.readFile(path.join(directory, 'desktop-validation.json'), 'utf8'));
  const sourceCommit = git('rev-parse', `${tag}^{commit}`);
  const expected = { tag, sourceCommit, sha256, runId: candidateRecord.runId };
  validateRecord(candidateRecord, expected, { requirePassed: false });
  const record = sourceRecord || candidateRecord;
  validatePublicationRecord(record, expected, candidateRecord);
  const run = api(`actions/runs/${record.runId}`);
  const jobResponse = api(`actions/runs/${record.runId}/jobs?per_page=100`);
  assert.equal(jobResponse.total_count, jobResponse.jobs.length, 'Incomplete release job list');
  validateRun(run, jobResponse.jobs, record);
  // Check again immediately before publication; never rebuild or upload AppImage bytes.
  const current = api(`releases/${release.id}`);
  assert.equal(current.draft, true);
  assert.deepEqual(current.assets.filter(item => [name, `${name}.sha256`, 'desktop-validation.json'].includes(item.name))
    .map(item => [item.id, item.size, item.digest]),
  release.assets.filter(item => [name, `${name}.sha256`, 'desktop-validation.json'].includes(item.name))
    .map(item => [item.id, item.size, item.digest]), 'Candidate assets changed during validation');
  const recordPath = path.join(directory, 'desktop-validation.json');
  await fs.writeFile(recordPath, JSON.stringify(record, null, 2) + '\n');
  const notes = await writeNotes(directory, record, 'Linux x64 release. Automated release checks passed for these exact AppImage bytes. No failed manual cases are recorded; untested desktop cases are disclosed below.');
  gh('release', 'upload', tag, recordPath, '--repo', repository, '--clobber');
  gh('release', 'edit', tag, '--repo', repository, '--notes-file', notes, '--draft=false', '--latest');
}
async function main() {
  assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Use the guarded GitHub Actions publication workflows');
  assert.equal(process.env.GITHUB_REPOSITORY, repository);
  const operation = process.argv[2];
  assert.ok(['candidate', 'stable'].includes(operation));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'soapy-release-'));
  try { await (operation === 'candidate' ? candidate(directory) : publishStable(directory)); }
  finally { await fs.rm(directory, { recursive: true, force: true }); }
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
