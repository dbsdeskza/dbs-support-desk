#!/usr/bin/env node
'use strict';

// Downloads the latest DBS Connect end-user executable from the dbs-connect
// GitHub releases into tools/dbs-utilities/DBSConnect.exe, so the widget
// installer bundles it. Run before building the widget, or use the prompt
// in release.js.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const REPO = 'dbsdeskza/dbs-connect';
const TARGET = path.join(ROOT, 'tools', 'dbs-utilities', 'DBSConnect.exe');

function run(args, capture = false) {
  const result = spawnSync('gh', args, {
    cwd: ROOT, encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    shell: process.platform === 'win32'
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`gh failed (${result.status}): ${(result.stderr || '').trim()}`);
  return capture ? (result.stdout || '').trim() : '';
}

function main() {
  const release = run(['release', 'view', '--repo', REPO, '--json', 'tagName,assets', '--jq', '.tagName'], true);
  if (!release) throw new Error('No DBS Connect release found. Build and publish one first (release.bat in the dbs-connect project).');
  console.log(`Latest DBS Connect release: ${release}`);

  const tmp = path.join(ROOT, '.dbs-connect-download');
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  run(['release', 'download', '--repo', REPO, '--pattern', 'DBSConnect-unsigned-x86_64.exe', '--dir', tmp, '--clobber']);

  const downloaded = path.join(tmp, 'DBSConnect-unsigned-x86_64.exe');
  if (!fs.existsSync(downloaded)) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw new Error('DBSConnect-unsigned-x86_64.exe not found in the latest release assets.');
  }
  fs.mkdirSync(path.dirname(TARGET), { recursive: true });
  fs.copyFileSync(downloaded, TARGET);
  fs.rmSync(tmp, { recursive: true, force: true });
  const sizeMB = (fs.statSync(TARGET).size / 1048576).toFixed(1);
  console.log(`Bundled DBS Connect ${release} -> tools/dbs-utilities/DBSConnect.exe (${sizeMB} MB)`);
}

try {
  main();
} catch (error) {
  console.error('Could not fetch DBS Connect:', error.message);
  process.exit(1);
}
