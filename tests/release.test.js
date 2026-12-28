const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const release = require('../scripts/release');

const version = '2.4.2';
const tag = `v${version}`;
const installer = `DBS-Support-Desk-Setup-${version}.exe`;
const portable = `DBS-Support-Desk-${version}.exe`;
const macFeed = `version: ${version}
files:
  - url: DBS-Support-Desk-${version}-arm64.zip
    sha512: placeholder
    size: 12
  - url: DBS-Support-Desk-${version}-x64.zip
    sha512: placeholder
    size: 13
`;

function makeArtifacts(root) {
  const dist = path.join(root, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(path.join(dist, installer), 'installer');
  fs.writeFileSync(path.join(dist, installer + '.blockmap'), 'blockmap');
  fs.writeFileSync(path.join(dist, portable), 'portable');
  fs.writeFileSync(path.join(dist, 'latest.yml'), `version: ${version}\npath: ${installer}\n`);
}

function assets(root) {
  return [
    ...[installer, installer + '.blockmap', portable, 'latest.yml']
      .map(name => ({ name, size: fs.statSync(path.join(root, 'dist', name)).size })),
    { name: 'latest-mac.yml', size: 200 },
    { name: `DBS-Support-Desk-${version}-arm64.zip`, size: 12 },
    { name: `DBS-Support-Desk-${version}-x64.zip`, size: 13 },
    { name: `DBS-Support-Desk-${version}-arm64.dmg`, size: 14 },
    { name: `DBS-Support-Desk-${version}-x64.dmg`, size: 15 }
  ];
}

function fakeRunner(root, options = {}) {
  const calls = [];
  let published = false;
  let dispatched = false;
  function run(executable, args) {
    calls.push([executable, ...args]);
    if (executable === 'git') return '';
    if (executable === process.execPath) { makeArtifacts(root); return ''; }
    if (args[0] === 'release' && args[1] === 'view') {
      return JSON.stringify({ tagName: tag, isDraft: !published, isPrerelease: false, assets: assets(root) });
    }
    if (args[0] === 'release' && args[1] === 'download') return options.badFeed ? macFeed.replace('size: 12', 'size: 99') : macFeed;
    if (args[0] === 'release' && args[1] === 'edit') { published = true; return ''; }
    if (args[0] === 'run' && args[1] === 'list') {
      return JSON.stringify(dispatched
        ? [{ databaseId: 2, headSha: 'commit', headBranch: tag, event: 'workflow_dispatch' }]
        : [{ databaseId: 1, headSha: 'commit', headBranch: tag, event: 'workflow_dispatch' }]);
    }
    if (args[0] === 'workflow' && args[1] === 'run') { dispatched = true; return ''; }
    if (args[0] === 'run' && args[1] === 'watch' && options.failedMac) throw new Error('macOS build failed');
    return '';
  }
  return { run, calls };
}

function fakeTagRunner(initialTag, initialTarget = 'old-commit') {
  const calls = [];
  let remoteTag = initialTag;
  let target = initialTarget;
  function run(executable, args) {
    calls.push([executable, ...args]);
    if (executable === 'git' && args[0] === 'ls-remote') {
      return remoteTag ? `${remoteTag}\trefs/tags/${tag}` : '';
    }
    if (executable === 'git' && args[0] === 'push') {
      remoteTag = args[2].split(':')[0];
      return '';
    }
    if (executable === 'gh' && args[0] === 'release' && args[1] === 'view') {
      return JSON.stringify({ tagName: tag, isDraft: true, isPrerelease: false, targetCommitish: target });
    }
    if (executable === 'gh' && args[0] === 'release' && args[1] === 'edit') {
      target = args[args.indexOf('--target') + 1];
      return '';
    }
    throw new Error('Unexpected command');
  }
  return { run, calls };
}

async function main() {
  assert.strictEqual(release.bumpVersion('2.4.1', 'patch'), version);
  assert.strictEqual(release.bumpVersion('2.4.1', 'minor'), '2.5.0');
  assert.strictEqual(release.bumpVersion('2.4.1', 'major'), '3.0.0');
  assert.throws(() => release.parseVersion('2.04.1'), /stable/);
  assert(release.compareVersions('2.4.10', '2.4.9') > 0);

  await release.verifyDownloadsSite(async () => ({
    ok: true, text: async () => '<meta name="support-release-links" content="dynamic-v1">'
  }));
  await assert.rejects(() => release.verifyDownloadsSite(async () => ({
    ok: true, text: async () => '<html>old page</html>'
  })), /does not support/);
  await assert.rejects(() => release.verifyDownloadsSite(async () => ({
    ok: false, status: 503
  })), /503/);

  const fresh = fakeTagRunner('');
  release.ensureRemoteTag(fresh.run, version, 'commit');
  assert(fresh.calls.some(call => call[1] === 'push'));
  const mismatch = fakeTagRunner('other-commit');
  assert.throws(() => release.ensureRemoteTag(mismatch.run, version, 'commit'), /does not point/);
  assert(!mismatch.calls.some(call => call[1] === 'push'));
  const declined = fakeTagRunner('');
  await assert.rejects(() => release.prepareDraftTag(declined.run, async () => 'n', version, 'commit'), /not changed/);
  assert(!declined.calls.some(call => call[1] === 'push' || call[2] === 'edit'));
  const recovery = fakeTagRunner('');
  await release.prepareDraftTag(recovery.run, async () => 'y', version, 'commit');
  assert(recovery.calls.some(call => call[2] === 'edit'));
  assert(recovery.calls.some(call => call[1] === 'push'));

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbs-support-release-'));
  try {
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '2.4.1' }));
    fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ version: '2.1.7', packages: { '': { version: '2.1.7' } } }));
    release.updateVersions(root, version);
    const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json')));
    assert.strictEqual(lock.version, version);
    assert.strictEqual(lock.packages[''].version, version);

    makeArtifacts(root);
    const windows = release.windowsArtifacts(root, version, Date.now());
    const draft = { tagName: tag, isDraft: true, isPrerelease: false, assets: assets(root) };
    release.verifyReleaseAssets(draft, version, windows, macFeed);
    const fetchSite = async () => ({ ok: true, text: async () => '<meta name="support-release-links" content="dynamic-v1">' });
    const latest = { ...draft, isDraft: false };
    await release.verifyPublishedDownloads(version, () => JSON.stringify(latest), fetchSite);
    await assert.rejects(() => release.verifyPublishedDownloads(version, () =>
      JSON.stringify({ ...latest, assets: latest.assets.filter(asset => asset.name !== portable) }), fetchSite), /Missing Windows download/);
    await assert.rejects(() => release.verifyPublishedDownloads(version, () =>
      JSON.stringify({ ...latest, tagName: 'v2.4.1' }), fetchSite), /latest release/);
    assert.throws(() => release.verifyReleaseAssets(draft, version, windows, macFeed.replace('size: 12', 'size: 99')), /does not match/);
    assert.throws(() => release.verifyReleaseAssets({ ...draft, isDraft: false }, version, windows, macFeed), /draft/);
    const unsupportedMac = draft.assets.map(item => item.name.endsWith('-arm64.dmg')
      ? { ...item, name: `other-${version}-arm64.dmg` } : item);
    assert.throws(() => release.verifyReleaseAssets({ ...draft, assets: unsupportedMac }, version, windows, macFeed), /Missing macOS/);
    const wrongWindowsSize = draft.assets.map(item => item.name === installer ? { ...item, size: item.size + 1 } : item);
    assert.throws(() => release.verifyReleaseAssets({ ...draft, assets: wrongWindowsSize }, version, windows, macFeed), /size does not match/);

    for (const [options, answer, expected] of [[{}, 'n', false], [{ badFeed: true }, 'y', 'error'], [{ failedMac: true }, 'y', 'error'], [{}, 'y', true]]) {
      const fake = fakeRunner(root, options);
      const action = release.buildAndPublish({
        root, run: fake.run, ask: async () => answer, version, sha: 'commit', sleep: async () => {},
        verifyPublished: async checkedVersion => assert.strictEqual(checkedVersion, version)
      });
      if (expected === 'error') await assert.rejects(action);
      else assert.strictEqual(await action, expected);
      const published = fake.calls.some(call => call[1] === 'release' && call[2] === 'edit');
      assert.strictEqual(published, expected === true);
    }
    const verificationFailure = fakeRunner(root);
    await assert.rejects(() => release.buildAndPublish({
      root, run: verificationFailure.run, ask: async () => 'y', version, sha: 'commit',
      sleep: async () => {}, verifyPublished: async () => { throw new Error('site unavailable'); }
    }), error => error.releasePublished && /site unavailable/.test(error.message));
    console.log('Release manager tests passed');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
