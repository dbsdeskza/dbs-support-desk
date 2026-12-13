// electron-builder afterPack hook — ad-hoc sign the macOS .app.
// Why: electron-builder v24 skips signing entirely when no Developer ID
// identity exists (no automatic ad-hoc fallback). arm64 macOS requires at
// least an ad-hoc signature — a fully unsigned app reports as "damaged".
// This runs BEFORE dmg/zip creation, so all shipped artifacts are signed.
const { execFileSync } = require('child_process');
const path = require('path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  // Plain ad-hoc signature — satisfies the arm64 "must be signed" rule.
  // Do NOT pass --options runtime: hardened-runtime enforcement on an
  // ad-hoc-signed Electron app kills it at launch (no notarized
  // entitlements to satisfy the JIT/unsigned-memory restrictions).
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' });
};
