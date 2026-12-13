// electron-builder afterPack hook — ad-hoc sign the macOS .app, inside-out.
//
// Why this exists:
// - electron-builder v24 skips signing entirely when no Developer ID identity
//   exists, and arm64 macOS requires at least an ad-hoc signature on every
//   Mach-O — a fully unsigned download reports as "damaged".
// - `codesign --deep` is NOT safe for Electron: it leaves nested binaries
//   (Electron Framework, helpers) with signatures from a different identity
//   than the main executable -> dyld aborts at launch with
//   "mapped file (non-platform) have different Team IDs".
// So we sign EVERY Mach-O file individually with the same ad-hoc identity,
// deepest paths first, then the bundle last (matching Team IDs everywhere —
// ad-hoc has none, which is consistent).
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const MACHO_MAGICS = new Set([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xcafebabf]);

function isMachO(file) {
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(4);
    fs.readSync(fd, buf, 0, 4, 0);
    fs.closeSync(fd);
    return MACHO_MAGICS.has(buf.readUInt32BE(0)) || MACHO_MAGICS.has(buf.readUInt32LE(0));
  } catch { return false; }
}

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(p);
    else if (entry.isFile()) yield p;
  }
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  // Universal builds call afterPack once per arch on '-temp' dirs, then once
  // more on the merged output. Signing the temp bundles makes their
  // CodeResources differ → the lipo merge fails ("identical SHAs" check).
  if (/-temp$/.test(context.appOutDir)) return;
  const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  // Deepest-first so nested bundles/frameworks are sealed before the outer bundle
  const targets = [...walk(appPath)].filter(isMachO).sort((a, b) => b.length - a.length);
  for (const bin of targets) {
    try {
      execFileSync('codesign', ['--force', '--sign', '-', bin], { stdio: 'inherit' });
    } catch (e) {
      // Some bundled legacy binaries (e.g. phantomjs) reject re-signing —
      // they run in their own process so the bundle still launches; warn only.
      console.warn(`[ad-hoc-sign] skipping unsignable binary: ${path.relative(appPath, bin)}`);
    }
  }
  execFileSync('codesign', ['--force', '--sign', '-', appPath], { stdio: 'inherit' });
  try {
    execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' });
  } catch {
    console.warn('[ad-hoc-sign] strict verify reported issues (likely skipped binaries above) — continuing');
  }
};
