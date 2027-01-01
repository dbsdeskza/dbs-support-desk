#!/usr/bin/env node
'use strict';

// Machine-to-machine git sync for the two-device workflow.
//   node scripts/sync.js push   — commit everything as WIP + push
//   node scripts/sync.js pull   — pull --rebase + npm ci if deps changed
//
// Pair with the other device: push here, pull there, and both machines carry
// identical code. Nothing here requires GitHub Actions minutes.

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function run(args, capture = false) {
  console.log(`> git ${args.join(' ')}`);
  const result = spawnSync('git', args, {
    cwd: ROOT, encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit'
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`git ${args[0]} failed (${result.status})`);
  return (result.stdout || '').trim();
}

function main() {
  const mode = process.argv[2];
  if (!['push', 'pull'].includes(mode)) {
    console.log('Usage: node scripts/sync.js push|pull');
    process.exit(1);
  }

  run(['fetch', 'origin']);

  if (mode === 'push') {
    const status = run(['status', '--porcelain', '--untracked-files=all'], true);
    if (status) {
      console.log('\nChanges to sync:\n' + status);
      run(['add', '-A']);
      const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
      run(['commit', '-m', `wip: sync from ${os.hostname()} ${stamp}`]);
    } else {
      console.log('Nothing to commit — working tree already clean.');
    }
    run(['pull', '--rebase', 'origin', 'main']);
    run(['push', 'origin', 'HEAD']);
    console.log('\nSynced — run sync-pull on the other machine.');
    return;
  }

  const lockBefore = fs.existsSync(path.join(ROOT, 'package-lock.json'))
    ? fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8') : '';
  const status = run(['status', '--porcelain', '--untracked-files=all'], true);
  if (status) {
    console.error('\nWorking tree has uncommitted changes — pull --rebase may fail or mix them in.');
    console.error(status);
    console.error('Run sync-push first (or commit them) before pulling.\n');
    process.exit(1);
  }
  run(['pull', '--rebase', 'origin', 'main']);
  const lockAfter = fs.existsSync(path.join(ROOT, 'package-lock.json'))
    ? fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8') : '';
  if (lockBefore !== lockAfter) {
    console.log('\npackage-lock.json changed — running npm ci...');
    const npm = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['ci'], { cwd: ROOT, stdio: 'inherit' });
    if (npm.status !== 0) throw new Error('npm ci failed');
  }
  console.log('\nUp to date — this machine now matches origin.');
}

main();
