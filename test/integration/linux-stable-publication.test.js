const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { CASES, REQUIRED_JOBS, createRecord } = require('../../tools/packaging/desktop-validation');

test('stable publication validates exact bytes and evidence before any release mutation', async t => {
  for (const scenario of ['missing-report', 'missing-candidate', 'malformed-report', 'null-report', 'wrong-checksum', 'failed-case', 'untested-case', 'failed-wayland', 'missing-job', 'changed-asset', 'hidden-failure', 'retested', 'passed']) {
    await t.test(scenario, async t => {
      const root = await fs.mkdtemp(path.join(os.tmpdir(), 'soapy-publish-test-'));
      t.after(() => fs.rm(root, { recursive: true, force: true }));
      const tools = path.join(root, 'tools/packaging'), bin = path.join(root, 'bin');
      const records = path.join(root, 'docs/testing/desktop-results');
      await Promise.all([tools, bin, records].map(folder => fs.mkdir(folder, { recursive: true })));
      for (const filename of ['publish-linux-release.js', 'desktop-validation.js', 'linux-artifact.js'])
        await fs.copyFile(path.resolve(__dirname, '../../tools/packaging', filename), path.join(tools, filename));
      await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ version: '1.2.1' }));
      const bytes = 'synthetic candidate bytes', tag = 'v1.2.1', sourceCommit = 'a'.repeat(40);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const identity = { tag, sourceCommit, sha256, runId: 123 };
      const candidate = createRecord(identity), report = createRecord(identity);
      for (const desktop of Object.values(report.desktops)) {
        Object.assign(desktop, { tester: 'tester', testedAt: '2026-12-26T12:00:00Z', desktopVersion: 'version',
          gpu: 'gpu', driver: 'driver', networkDisabled: true, physicalMonitors: true,
          monitors: [{ resolution: '1920x1080', scale: 100 }, { resolution: '2560x1440', scale: 150 }] });
        desktop.inputMethod.engine = 'Japanese engine';
        for (const key of CASES) desktop.cases[key].status = 'passed';
      }
      if (scenario === 'wrong-checksum') report.sha256 = 'f'.repeat(64);
      if (scenario === 'failed-case') report.desktops.kde.cases.clipboard = {
        status: 'failed', notes: 'Clipboard content missing after paste', evidence: ['failure.png'] };
      if (scenario === 'untested-case') report.desktops.gnome.cases['scale-125'].status = 'not-tested';
      if (['hidden-failure', 'retested'].includes(scenario)) {
        candidate.desktops.gnome.cases.clipboard = { status: 'failed', notes: 'Clipboard lost text', evidence: ['failure.png'] };
        report.desktops.gnome.cases.clipboard = scenario === 'retested'
          ? { status: 'passed', notes: 'Retested same candidate successfully', evidence: ['retest.png'] }
          : { status: 'not-tested', notes: '', evidence: [] };
      }
      if (scenario === 'malformed-report') delete report.desktops.kde.cases.launch;
      if (scenario !== 'missing-report') await fs.writeFile(path.join(records, `${tag}.json`), JSON.stringify(scenario === 'null-report' ? null : report));
      const name = 'Soapy.Panels-1.2.1-x64.AppImage';
      const release = { id: 456, tag_name: tag, draft: true, prerelease: false, assets: [
        { id: 1, name, size: bytes.length, digest: `sha256:${sha256}` },
        { id: 2, name: `${name}.sha256`, size: 100, digest: 'checksum-asset-digest' },
        ...(scenario === 'missing-candidate' ? [] : [{ id: 3, name: 'desktop-validation.json', size: 100 }]),
      ] };
      const run = { id: 123, status: 'completed', conclusion: 'success', event: 'push', head_branch: tag,
        head_sha: sourceCommit, path: '.github/workflows/release-linux-appimage.yml' };
      const jobs = REQUIRED_JOBS.map(name => ({ name, conclusion:
        scenario === 'failed-wayland' && name === 'Wayland AppImage (200%)' ? 'failure' : 'success' }));
      if (scenario === 'missing-job') jobs.pop();
      await fs.writeFile(path.join(root, 'fixture.json'), JSON.stringify({ scenario, bytes, name, sha256, candidate, sourceCommit, release, run, jobs }));
      const gh = `#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path');
const root=process.env.SOAPY_PUBLICATION_FIXTURE;
const f=JSON.parse(fs.readFileSync(path.join(root,'fixture.json')));
const a=process.argv.slice(2);
fs.appendFileSync(path.join(root,'calls.jsonl'),JSON.stringify(a)+'\\n');
if(a[0]==='api'){
 const endpoint=a[1];
 let result;
 if(endpoint.includes('/releases/')){
 result=f.release;
 if(f.scenario==='changed-asset'&&endpoint.endsWith('/releases/456'))result.assets[0].id=999;
 }
 else if(endpoint.includes('/jobs?'))result={total_count:f.jobs.length,jobs:f.jobs};
 else if(endpoint.includes('/actions/runs/'))result=f.run;
 else throw Error('Unexpected API call '+endpoint);
 console.log(JSON.stringify(result));
}else if(a[0]==='release'&&a[1]==='download'){
 const dir=a[a.indexOf('--dir')+1];
 fs.writeFileSync(path.join(dir,f.name),f.bytes);
 fs.writeFileSync(path.join(dir,f.name+'.sha256'),f.sha256+'  '+f.name+'\\n');
 fs.writeFileSync(path.join(dir,'desktop-validation.json'),JSON.stringify(f.candidate));
}else if(a[0]==='release'&&a[1]==='edit'){
 fs.copyFileSync(a[a.indexOf('--notes-file')+1],path.join(root,'published-notes.md'));
}else if(!(a[0]==='release'&&a[1]==='upload'))throw Error('Unexpected gh call');
`;
      await fs.writeFile(path.join(bin, 'gh'), gh, { mode: 0o755 });
      await fs.writeFile(path.join(bin, 'git'), `#!/usr/bin/env node\nconsole.log('${sourceCommit}');\n`, { mode: 0o755 });
      const result = spawnSync(process.execPath, [path.join(tools, 'publish-linux-release.js'), 'stable'], {
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, SOAPY_PUBLICATION_FIXTURE: root,
          GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'Inuyasha-Cyb/Soapy-Panels', RELEASE_TAG: tag },
        encoding: 'utf8', timeout: 15000,
      });
      const calls = (await fs.readFile(path.join(root, 'calls.jsonl'), 'utf8').catch(() => ''))
        .trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
      const mutations = calls.filter(args => args[0] === 'release' && ['upload', 'edit', 'create'].includes(args[1]));
      if (['passed', 'missing-report', 'untested-case', 'retested'].includes(scenario)) {
        assert.equal(result.status, 0, result.stderr);
        assert.equal(mutations.length, 2);
        assert.equal(mutations[0][1], 'upload');
        assert.equal(path.basename(mutations[0][3]), 'desktop-validation.json');
        assert.ok(mutations[1].includes('--draft=false'));
        assert.ok(mutations[1].includes('--latest'));
        const notes = await fs.readFile(path.join(root, 'published-notes.md'), 'utf8');
        assert.doesNotMatch(notes, /Automated and required GNOME\/KDE desktop checks passed/);
        if (['missing-report', 'untested-case'].includes(scenario)) assert.match(notes, /scale-125 \(not-tested\)/);
        assert.equal(mutations.some(args => args.some(value => value.endsWith('.AppImage'))), false);
      } else {
        assert.notEqual(result.status, 0);
        assert.deepEqual(mutations, [], 'Rejected evidence must not mutate a release');
      }
    });
  }
});
