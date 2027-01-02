#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const REPO = 'dbsdeskza/dbs-support-desk';
const WORKFLOW = 'build-mac.yml';
const WINDOWS_WORKFLOW = 'build-windows.yml';
const THIS_PLATFORM = process.platform === 'darwin' ? 'mac' : 'windows';
const OTHER_PLATFORM = THIS_PLATFORM === 'mac' ? 'windows' : 'mac';
const PLATFORM_LABEL = { windows: 'Windows', mac: 'macOS' };
const DOWNLOADS_URL = 'https://dbsedudesk360.web.app/downloads/';

function command(root, executable, args, capture = false) {
  console.log(`\n> ${executable} ${args.join(' ')}`);
  const result = spawnSync(executable, args, {
    cwd: root,
    encoding: 'utf8',
    // Never inherit stdin — release prompts go through readline, and an
    // inherited open stdin pipe deadlocks spawnSync children on Windows.
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit']
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${executable} failed (${result.status}): ${(result.stderr || '').trim()}`);
  }
  return capture ? result.stdout.trim() : '';
}

function parseVersion(value) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value);
  if (!match) throw new Error('Version must be a stable X.Y.Z version');
  const parts = match.slice(1).map(Number);
  if (!parts.every(Number.isSafeInteger)) throw new Error('Version components are too large');
  return parts;
}

function compareVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  for (let i = 0; i < 3; i++) {
    if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
  }
  return 0;
}

function bumpVersion(version, kind) {
  const parts = parseVersion(version);
  const index = { major: 0, minor: 1, patch: 2 }[kind];
  if (index === undefined) throw new Error('Invalid version increment');
  parts[index]++;
  if (!Number.isSafeInteger(parts[index])) throw new Error('Version component is too large');
  for (let i = index + 1; i < parts.length; i++) parts[i] = 0;
  return parts.join('.');
}

function updateVersions(root, version) {
  const packagePath = path.join(root, 'package.json');
  const lockPath = path.join(root, 'package-lock.json');
  const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  if (!lock.packages || !lock.packages['']) throw new Error('Unsupported package-lock format');
  pkg.version = version;
  lock.version = version;
  lock.packages[''].version = version;
  fs.writeFileSync(packagePath, JSON.stringify(pkg, null, 2) + '\n');
  fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n');
}

function windowsArtifacts(root, version, buildStarted) {
  const dist = path.join(root, 'dist');
  const feedPath = path.join(dist, 'latest.yml');
  const feed = fs.readFileSync(feedPath, 'utf8');
  const feedVersion = /^version:\s*['"]?([^'"\s]+)['"]?\s*$/m.exec(feed);
  const feedInstaller = /^path:\s*(?:"([^"]+)"|'([^']+)'|([^#\r\n]+))\s*$/m.exec(feed);
  if (!feedVersion || feedVersion[1] !== version || !feedInstaller) {
    throw new Error('Windows update feed is missing or has the wrong version');
  }
  const installer = decodeURIComponent((feedInstaller[1] || feedInstaller[2] || feedInstaller[3]).trim());
  if (installer !== `DBS-Support-Desk-Setup-${version}.exe`) {
    throw new Error('Windows update feed has an unexpected installer filename');
  }
  const portable = fs.readdirSync(dist).filter(name =>
    name.toLowerCase().endsWith('.exe') && name !== installer && name.includes(version));
  if (portable.length !== 1 || portable[0] !== `DBS-Support-Desk-${version}.exe`) {
    throw new Error('Expected exactly one correctly named portable executable for this version');
  }
  const names = [installer, `${installer}.blockmap`, portable[0], 'latest.yml'];
  for (const name of names) {
    const stat = fs.statSync(path.join(dist, name));
    if (!stat.isFile() || !stat.size || stat.mtimeMs < buildStarted - 10000) {
      throw new Error(`Missing, empty or stale Windows artifact: ${name}`);
    }
  }
  return names.map(name => path.join(dist, name));
}

function windowsArtifactNames(version) {
  return [
    `DBS-Support-Desk-Setup-${version}.exe`,
    `DBS-Support-Desk-Setup-${version}.exe.blockmap`,
    `DBS-Support-Desk-${version}.exe`,
    'latest.yml'
  ];
}

function macArtifacts(root, version, buildStarted) {
  const dist = path.join(root, 'dist');
  const names = ['latest-mac.yml'];
  for (const arch of ['x64', 'arm64']) {
    for (const ext of ['dmg', 'zip', 'dmg.blockmap', 'zip.blockmap']) {
      names.push(`DBS-Support-Desk-${version}-${arch}.${ext}`);
    }
  }
  const present = names.filter(name => {
    try { return fs.statSync(path.join(dist, name)).isFile(); } catch { return false; }
  });
  const feed = present.find(name => name === 'latest-mac.yml');
  const required = ['latest-mac.yml'];
  for (const arch of ['x64', 'arm64']) {
    for (const ext of ['dmg', 'zip']) required.push(`DBS-Support-Desk-${version}-${arch}.${ext}`);
  }
  for (const name of required) {
    if (!present.includes(name)) throw new Error(`Missing macOS build artifact: dist/${name}`);
  }
  for (const name of present) {
    const stat = fs.statSync(path.join(dist, name));
    if (!stat.size || stat.mtimeMs < buildStarted - 10000) {
      throw new Error(`Missing, empty or stale macOS artifact: ${name}`);
    }
  }
  return present.map(name => path.join(dist, name));
}

function verifyReleaseAssets(release, version, windows, macFeed) {
  if (!release.isDraft || release.isPrerelease || release.tagName !== `v${version}`) {
    throw new Error('Expected the version release to remain a non-prerelease draft');
  }
  const available = new Map((release.assets || []).map(asset => [asset.name, asset]));
  const required = [...windowsArtifactNames(version), 'latest-mac.yml'];
  for (const name of required) {
    if (!available.has(name) || !Number.isFinite(available.get(name).size) || available.get(name).size <= 0) {
      throw new Error(`Release artifact is missing or empty: ${name}`);
    }
  }
  for (const file of windows) {
    if (available.get(path.basename(file)).size !== fs.statSync(file).size) {
      throw new Error(`Uploaded Windows artifact size does not match: ${path.basename(file)}`);
    }
  }
  for (const arch of ['x64', 'arm64']) {
    for (const ext of ['dmg', 'zip']) {
      const names = [`DBS-Support-Desk-${version}-${arch}.${ext}`, `DBS.Support.Desk-${version}-${arch}.${ext}`];
      const match = names.map(name => available.get(name)).find(asset => asset && asset.size > 0);
      if (!match) throw new Error(`Missing macOS ${arch} ${ext} for v${version}`);
    }
  }
  const feedVersion = /^version:\s*['"]?([^'"\s]+)['"]?\s*$/m.exec(macFeed);
  if (!feedVersion || feedVersion[1] !== version) throw new Error('macOS update feed has the wrong version');
  const feedFiles = [...macFeed.matchAll(/^\s*-\s*url:\s*['"]?([^'"\r\n]+?)['"]?\s*\r?\n\s*sha512:\s*\S+\s*\r?\n\s*size:\s*(\d+)/gm)]
    .map(match => ({ name: decodeURIComponent(match[1].trim()), size: Number(match[2]) }));
  for (const arch of ['x64', 'arm64']) {
    const zip = feedFiles.find(file => file.name.endsWith(`-${version}-${arch}.zip`));
    if (!zip || path.basename(zip.name) !== zip.name || !available.has(zip.name) ||
        available.get(zip.name).size !== zip.size) {
      throw new Error(`macOS ${arch} update feed does not match an uploaded zip`);
    }
  }
}

function readJson(run, executable, args) {
  return JSON.parse(run(executable, args, true));
}

async function verifyDownloadsSite(fetchPage = fetch) {
  const response = await fetchPage(DOWNLOADS_URL, {
    cache: 'no-store',
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error(`Downloads page returned HTTP ${response.status}`);
  const html = await response.text();
  if (!html.includes('<meta name="support-release-links" content="dynamic-v1">')) {
    throw new Error('The public downloads page does not support automatic Support Desk release links');
  }
}

async function verifyPublishedDownloads(version, run, fetchPage = fetch) {
  await verifyDownloadsSite(fetchPage);
  const latest = readJson(run, 'gh', ['release', 'view', '--repo', REPO,
    '--json', 'tagName,isDraft,isPrerelease,assets']);
  if (latest.tagName !== `v${version}` || latest.isDraft || latest.isPrerelease) {
    throw new Error(`GitHub latest release is not v${version}`);
  }
  const available = new Set((latest.assets || []).filter(asset => asset.size > 0).map(asset => asset.name));
  const required = [`DBS-Support-Desk-Setup-${version}.exe`, `DBS-Support-Desk-${version}.exe`];
  for (const arch of ['x64', 'arm64']) {
    for (const ext of ['dmg', 'zip']) {
      const names = [`DBS-Support-Desk-${version}-${arch}.${ext}`, `DBS.Support.Desk-${version}-${arch}.${ext}`];
      if (!names.some(name => available.has(name))) throw new Error(`Missing ${arch} ${ext} download`);
    }
  }
  for (const name of required) {
    if (!available.has(name)) throw new Error(`Missing Windows download: ${name}`);
  }
}

function ensureRemoteTag(run, version, sha) {
  const ref = `refs/tags/v${version}`;
  let remote = run('git', ['ls-remote', '--tags', 'origin', ref], true);
  if (!remote) {
    run('git', ['push', 'origin', `${sha}:${ref}`]);
    remote = run('git', ['ls-remote', '--tags', 'origin', ref], true);
  }
  if (!remote || remote.split(/\s+/)[0] !== sha) {
    throw new Error('Release tag does not point to this commit; draft was not published');
  }
}

async function prepareDraftTag(run, ask, version, sha) {
  const tag = `v${version}`;
  const args = ['release', 'view', tag, '--repo', REPO, '--json', 'tagName,isDraft,isPrerelease,targetCommitish'];
  const draft = readJson(run, 'gh', args);
  if (draft.tagName !== tag || !draft.isDraft || draft.isPrerelease) {
    throw new Error('Resume requires the correct unpublished, non-prerelease draft');
  }
  const ref = `refs/tags/${tag}`;
  const remote = run('git', ['ls-remote', '--tags', 'origin', ref], true);
  if (!remote && draft.targetCommitish !== sha) {
    console.log(`Draft ${tag} targets ${draft.targetCommitish}, but the release commit is ${sha}.`);
    if ((await ask('Update the draft target to this commit? (y/N): ')).toLowerCase() !== 'y') {
      throw new Error('Draft target was not changed');
    }
    run('gh', ['release', 'edit', tag, '--repo', REPO, '--target', sha]);
    const updated = readJson(run, 'gh', args);
    if (updated.tagName !== tag || !updated.isDraft || updated.isPrerelease || updated.targetCommitish !== sha) {
      throw new Error('Could not verify the draft target');
    }
  }
  ensureRemoteTag(run, version, sha);
}

async function runCiWorkflow(run, workflow, tag, sha, sleep) {
  const runArgs = ['run', 'list', '--repo', REPO, '--workflow', workflow, '--limit', '100',
    '--json', 'databaseId,headSha,headBranch,event,status,conclusion'];
  const previous = new Set(readJson(run, 'gh', runArgs).map(item => item.databaseId));
  run('gh', ['workflow', 'run', workflow, '--repo', REPO, '--ref', tag]);
  let build;
  for (let i = 0; i < 20 && !build; i++) {
    await sleep(3000);
    build = readJson(run, 'gh', runArgs).find(item =>
      !previous.has(item.databaseId) && item.event === 'workflow_dispatch' &&
      item.headSha === sha && item.headBranch === tag);
  }
  if (!build) throw new Error(`Could not identify the new ${workflow} run; release remains a draft`);
  console.log(`\n[${workflow}] Waiting for workflow run ${build.databaseId}...`);
  run('gh', ['run', 'watch', String(build.databaseId), '--repo', REPO, '--exit-status']);
}

// Which platform artifacts are already on the draft release.
function releaseAssetStatus(release, version) {
  const available = new Set((release.assets || []).filter(a => a.size > 0).map(a => a.name));
  const windowsDone = windowsArtifactNames(version).every(name => available.has(name));
  const macDone = available.has('latest-mac.yml');
  return { windowsDone, macDone };
}

async function buildAndPublish({ root, run, ask, version, sha, sleep, verifyPublished = verifyPublishedDownloads, autoPublish = false, plan = { windows: 'local', mac: 'ci' } }) {
  const tag = `v${version}`;
  const releaseArgs = ['release', 'view', tag, '--repo', REPO, '--json', 'tagName,isDraft,isPrerelease,assets'];
  const draft = readJson(run, 'gh', releaseArgs);
  if (draft.tagName !== tag || !draft.isDraft || draft.isPrerelease) {
    throw new Error('Resume requires the correct unpublished, non-prerelease draft');
  }
  if (run('git', ['status', '--porcelain', '--untracked-files=all'], true)) {
    throw new Error('Working tree changed after the release commit; do not build from uncommitted changes');
  }

  // plan: { windows: 'local'|'ci'|'skip', mac: 'local'|'ci'|'skip' }
  // 'skip' means the other device will fill that platform in via the draft —
  // the release itself is the transport, so no CI minutes are spent.
  const localWindows = [];
  if (plan.windows === 'local') {
    const started = Date.now();
    run(process.execPath, [
      path.join(root, 'node_modules', 'electron-builder', 'cli.js'), '--win', '--publish', 'never',
      '--config.nsis.artifactName=DBS-Support-Desk-Setup-${version}.${ext}',
      '--config.portable.artifactName=DBS-Support-Desk-${version}.${ext}'
    ]);
    const windows = windowsArtifacts(root, version, started);
    if (run('git', ['status', '--porcelain', '--untracked-files=all'], true)) {
      throw new Error('Working tree changed during the Windows build; release remains a draft');
    }
    run('gh', ['release', 'upload', tag, ...windows, '--repo', REPO, '--clobber']);
    localWindows.push(...windows);
  } else if (plan.windows === 'ci') {
    await runCiWorkflow(run, WINDOWS_WORKFLOW, tag, sha, sleep);
  }

  if (plan.mac === 'local') {
    const started = Date.now();
    run(process.execPath, [
      path.join(root, 'node_modules', 'electron-builder', 'cli.js'), '--mac', '--publish', 'never'
    ]);
    const mac = macArtifacts(root, version, started);
    if (run('git', ['status', '--porcelain', '--untracked-files=all'], true)) {
      throw new Error('Working tree changed during the macOS build; release remains a draft');
    }
    run('gh', ['release', 'upload', tag, ...mac, '--repo', REPO, '--clobber']);
  } else if (plan.mac === 'ci') {
    await runCiWorkflow(run, WORKFLOW, tag, sha, sleep);
  }

  const ready = readJson(run, 'gh', releaseArgs);
  const status = releaseAssetStatus(ready, version);
  if (!status.windowsDone || !status.macDone) {
    const missing = [!status.windowsDone && 'Windows', !status.macDone && 'macOS'].filter(Boolean).join(' + ');
    console.log(`\nDraft v${version} updated — ${missing} artifact(s) still missing.`);
    console.log('Run the release on the other device (or re-run here with a CI build) and choose "Resume draft" to finish.');
    return false;
  }

  const macFeed = run('gh', ['release', 'download', tag, '--repo', REPO,
    '--pattern', 'latest-mac.yml', '--output', '-'], true);
  verifyReleaseAssets(ready, version, localWindows, macFeed);
  if (run('git', ['status', '--porcelain', '--untracked-files=all'], true)) {
    throw new Error('Working tree changed during the release; draft was not published');
  }
  if (!autoPublish) {
    const answer = (await ask(`Both platforms are ready. Publish v${version} to users? (y/N): `)).toLowerCase();
    if (answer !== 'y') {
      console.log(`Release v${version} remains a draft. Use the resume option when ready.`);
      return false;
    }
  } else {
    console.log(`\nBoth platforms are ready. Auto-publishing v${version} to users...`);
  }
  run('gh', ['release', 'edit', tag, '--repo', REPO, '--draft=false', '--latest']);
  try {
    const published = readJson(run, 'gh', releaseArgs);
    if (published.isDraft || published.isPrerelease || published.tagName !== tag) {
      throw new Error('Could not verify the published release state');
    }
    await verifyPublished(version, run);
  } catch (error) {
    const failure = new Error(`Publish was requested for v${version}, but verification failed: ${error.message}. Check GitHub before retrying.`);
    failure.releasePublished = true;
    throw failure;
  }
  console.log(`\nDBS Support Desk v${version} is published. Downloads page is ready: ${DOWNLOADS_URL}`);
  return true;
}

async function askBuildPlan(ask) {
  const local = THIS_PLATFORM, other = OTHER_PLATFORM;
  console.log('\nBuild plan:');
  console.log(`  [1] Build ${PLATFORM_LABEL[local]} here + ${PLATFORM_LABEL[other]} on GitHub CI`);
  console.log(`  [2] Build ${PLATFORM_LABEL[local]} here only — finish on my ${PLATFORM_LABEL[other]} machine (no CI minutes)`);
  console.log('  [3] Build both on GitHub CI (this device only commits + publishes)');
  const pick = await ask('Select build plan: ');
  if (pick === '2') return { [local]: 'local', [other]: 'skip' };
  if (pick === '3') return { windows: 'ci', mac: 'ci' };
  return { [local]: 'local', [other]: 'ci' };
}

async function main() {
  const root = ROOT;
  const run = (executable, args, capture) => command(root, executable, args, capture);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = question => new Promise(resolve => rl.question(question, value => resolve(value.trim())));
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const current = pkg.version;
    parseVersion(current);
    console.log(`\nDBS Support Desk Release Manager (current: v${current})`);
    console.log(`  [1] Patch release  v${bumpVersion(current, 'patch')}`);
    console.log(`  [2] Minor release  v${bumpVersion(current, 'minor')}`);
    console.log(`  [3] Major release  v${bumpVersion(current, 'major')}`);
    console.log('  [4] Custom version');
    console.log(`  [5] Resume draft v${current}`);
    console.log('  [0] Cancel');
    const choice = await ask('Select option: ');
    if (!choice || choice === '0') return;
    if (!['1', '2', '3', '4', '5'].includes(choice)) throw new Error('Invalid selection');

    const repoRoot = run('git', ['rev-parse', '--show-toplevel'], true);
    if (path.resolve(repoRoot).toLowerCase() !== root.toLowerCase()) throw new Error('Incorrect repository root');
    const remote = run('git', ['remote', 'get-url', 'origin'], true);
    if (!/github\.com[:/]dbsdeskza\/dbs-support-desk(?:\.git)?$/i.test(remote)) throw new Error('Unexpected origin repository');
    if (run('git', ['branch', '--show-current'], true) !== 'main') throw new Error('Run releases from main');
    if (!fs.existsSync(path.join(root, 'node_modules', 'electron-builder', 'cli.js'))) {
      throw new Error('Dependencies are missing; run npm ci first');
    }
    run('gh', ['auth', 'status', '--hostname', 'github.com']);
    await verifyDownloadsSite();
    console.log('Public downloads page supports automatic Support Desk releases.');
    run('git', ['fetch', 'origin', 'main']);
    const counts = run('git', ['rev-list', '--left-right', '--count', 'HEAD...refs/remotes/origin/main'], true).split(/\s+/).map(Number);
    if (counts.length !== 2 || !counts.every(Number.isSafeInteger) || counts[1] !== 0) {
      throw new Error('Local main is behind origin/main or its status could not be determined');
    }
    const latest = readJson(run, 'gh', ['release', 'view', '--repo', REPO, '--json', 'tagName']);
    const latestVersion = String(latest.tagName || '').replace(/^v/, '');
    parseVersion(latestVersion);

    let version = current;
    let refreshDbsConnect = false;
    let autoPublish = false;
    let plan = { windows: 'local', mac: 'ci' };
    if (choice !== '5') {
      version = choice === '4' ? await ask('New version (X.Y.Z): ')
        : bumpVersion(current, { '1': 'patch', '2': 'minor', '3': 'major' }[choice]);
      if (compareVersions(version, current) <= 0 || compareVersions(version, latestVersion) <= 0) {
        throw new Error('New version must be newer than both the local and latest published versions');
      }
      if (run('git', ['ls-remote', '--tags', 'origin', `refs/tags/v${version}`], true)) {
        throw new Error(`Tag v${version} already exists; choose a different version`);
      }
      const notes = (await ask('Short release notes: ')) || `DBS Support Desk v${version} maintenance update`;
      refreshDbsConnect = (await ask('Refresh bundled DBS Connect client from the latest dbs-connect release? (y/N): ')).toLowerCase() === 'y';
      plan = await askBuildPlan(ask);
      if (plan.windows !== 'skip' && plan.mac !== 'skip') {
        autoPublish = !/^n/i.test(await ask(`Auto-publish v${version} to users once both builds pass? (Y/n): `));
      }
      const status = run('git', ['status', '--short', '--untracked-files=all'], true);
      console.log('\nChanges to include:\n' + (status || '  (version files only)'));
      console.log('Review every file, including untracked files. Do not include secrets.');
      const planText = [plan.windows === 'local' && 'Windows locally', plan.windows === 'ci' && 'Windows on GitHub',
        plan.mac === 'local' && 'macOS locally', plan.mac === 'ci' && 'macOS on GitHub'].filter(Boolean).join(', ');
      console.log(`\nRelease v${version}: commit ALL changes, build ${planText}, then ${autoPublish ? 'publish automatically' : plan.windows === 'skip' || plan.mac === 'skip' ? 'finish on the other device' : 'leave as draft'}.`);
      console.log('DBS360 Cloud Functions are deployed separately.');
      if ((await ask('Include these changes and proceed? (y/N): ')).toLowerCase() !== 'y') return;
      updateVersions(root, version);
      console.log('\nRunning unattended from here — you can leave this window open.');
      run('git', ['add', '-A']);
      run('git', ['commit', '-m', `Release v${version} - ${notes}`, '-m', 'Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>']);
      run('git', ['push', 'origin', 'main']);
      const sha = run('git', ['rev-parse', 'HEAD'], true);
      ensureRemoteTag(run, version, sha);
      run('gh', ['release', 'create', `v${version}`, '--repo', REPO, '--verify-tag', '--target', sha, '--draft',
        '--title', `DBS Support Desk ${version}`, '--notes', notes]);
    } else {
      if (compareVersions(version, latestVersion) <= 0) throw new Error('Draft version is not newer than the latest published release');
      const draft = readJson(run, 'gh', ['release', 'view', `v${version}`, '--repo', REPO,
        '--json', 'tagName,isDraft,isPrerelease,assets']);
      if (draft.tagName !== `v${version}` || !draft.isDraft || draft.isPrerelease) {
        throw new Error('Resume requires the correct unpublished, non-prerelease draft');
      }
      // Fill in whichever platform artifacts are still missing from the draft.
      // The local platform builds here; the other goes to CI or stays skipped
      // so the remaining device can finish via this same resume path.
      const status0 = releaseAssetStatus(draft, version);
      plan = { windows: status0.windowsDone ? 'skip' : 'missing', mac: status0.macDone ? 'skip' : 'missing' };
      for (const platform of ['windows', 'mac']) {
        if (plan[platform] !== 'missing') continue;
        if (platform === THIS_PLATFORM) {
          console.log(`\n${PLATFORM_LABEL[platform]} artifacts are missing — building them on this device.`);
          plan[platform] = 'local';
        } else {
          const pick = (await ask(`${PLATFORM_LABEL[platform]} artifacts are missing. Build on GitHub CI? (y = CI / anything else = leave for my ${PLATFORM_LABEL[platform]} machine): `)).toLowerCase();
          plan[platform] = pick === 'y' ? 'ci' : 'skip';
        }
      }
      refreshDbsConnect = (await ask('Refresh bundled DBS Connect client from the latest dbs-connect release? (y/N): ')).toLowerCase() === 'y';
      if (plan.windows !== 'skip' && plan.mac !== 'skip') {
        autoPublish = !/^n/i.test(await ask(`Auto-publish v${version} to users once both builds pass? (Y/n): `));
      }
      const changes = run('git', ['status', '--short', '--untracked-files=all'], true);
      if (changes) {
        if (run('git', ['ls-remote', '--tags', 'origin', `refs/tags/v${version}`], true)) {
          throw new Error('The draft tag already exists; uncommitted changes cannot be added to that version');
        }
        console.log('\nChanges to include in the draft:\n' + changes);
        console.log('Review every file, including untracked files. Do not include secrets.');
        if ((await ask('Commit and push ALL listed changes before resuming? (y/N): ')).toLowerCase() !== 'y') return;
        run('git', ['add', '-A']);
        run('git', ['commit', '-m', `Fix release preparation for v${version}`, '-m', 'Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>']);
      }
      if (run('git', ['status', '--porcelain', '--untracked-files=all'], true)) throw new Error('Resume requires a clean working tree');
      console.log('\nRunning unattended from here — you can leave this window open.');
      run('git', ['push', 'origin', 'main']);
    }

    const sha = run('git', ['rev-parse', 'HEAD'], true);

    if (refreshDbsConnect) {
      const fetch = spawnSync(process.execPath, [path.join(root, 'scripts', 'fetch-dbs-connect.js')], { stdio: 'inherit' });
      if (fetch.status !== 0) throw new Error('DBS Connect fetch failed — fix it or rerun and answer N to bundle the existing copy.');
    }

    await prepareDraftTag(run, ask, version, sha);
    await buildAndPublish({ root, run, ask, version, sha, sleep: ms => new Promise(resolve => setTimeout(resolve, ms)), autoPublish, plan });
  } catch (error) {
    console.error(error.releasePublished ? '\n[PUBLISH REQUESTED — VERIFICATION FAILED]' : '\n[RELEASE FAILED]', error.message);
    if (!error.releasePublished) {
      console.error('If a draft already exists, resolve the issue and use the resume option. Nothing is published until the final confirmation.');
    }
    process.exitCode = 1;
  } finally {
    rl.close();
  }
}

if (require.main === module) main();
module.exports = { parseVersion, compareVersions, bumpVersion, updateVersions, windowsArtifacts, verifyReleaseAssets, verifyDownloadsSite, verifyPublishedDownloads, ensureRemoteTag, prepareDraftTag, buildAndPublish };
