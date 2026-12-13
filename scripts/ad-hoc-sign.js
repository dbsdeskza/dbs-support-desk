// electron-builder afterPack hook — ad-hoc sign the macOS .app.
// Why: electron-builder v24 skips signing entirely when no Developer ID
// identity exists (no automatic ad-hoc fallback). arm64 macOS requires at
// least an ad-hoc signature — a fully unsigned app reports as "damaged".
// This runs BEFORE dmg/zip creation, so all shipped artifacts are signed.
const { execFileSync } = require('child_process');
const path = require('path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const fs = require('fs');
  const os = require('os');
  const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  const args = ['--force', '--deep', '--sign', '-'];
  const entitlements = path.join(context.packager.projectDir, 'assets/mac/entitlements.mac.plist');
  try {
    // Normalize to LF — the file is committed with CRLF on Windows and
    // codesign's plist parser rejects it ("AMFIUnserializeXML: syntax error").
    const tmp = path.join(os.tmpdir(), 'dbs-entitlements.plist');
    fs.writeFileSync(tmp, fs.readFileSync(entitlements, 'utf8').replace(/\r\n/g, '\n'));
    args.push('--entitlements', tmp, '--options', 'runtime');
  } catch {}
  execFileSync('codesign', [...args, appPath], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' });
};
