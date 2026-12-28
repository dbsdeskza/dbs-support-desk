'use strict';

// Remote support provider helper shared by the DBS Support Desk widget (customer side)
// and DBS360 (technician side). Windows and macOS.
//
//  - Works out nothing about organisations itself: the caller passes the effective
//    remote support option (rustdesk, teamviewer, anydesk, custom).
//  - Finds an installed TeamViewer / AnyDesk, or downloads the latest official copy
//    from the vendor (never bundled) into a per-user folder, so no admin rights are needed.
//  - Reads the TeamViewer / AnyDesk ID of this computer.
//  - Builds the command that opens the matching viewer with the device ID.
//
// Custom apps are never downloaded: DBS360 cannot know where an unknown app comes from.

const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const { execFile, spawn } = require('child_process');

const PROVIDERS = new Set(['dbsconnect', 'rustdesk', 'teamviewer', 'anydesk', 'custom']);
const LABELS = { dbsconnect: 'DBS Connect', rustdesk: 'RustDesk', teamviewer: 'TeamViewer', anydesk: 'AnyDesk', custom: 'Custom app' };

// Official vendor downloads only.
const DOWNLOADS = {
    teamviewer: {
        // Customer side: QuickSupport is portable and only accepts incoming sessions.
        host: {
            win32: 'https://download.teamviewer.com/download/TeamViewerQS_x64.exe',
            darwin: 'https://download.teamviewer.com/download/TeamViewerQS.dmg'
        },
        // Technician side: the full client, which can start outgoing sessions.
        viewer: {
            win32: 'https://download.teamviewer.com/download/TeamViewer_Setup_x64.exe',
            darwin: 'https://download.teamviewer.com/download/TeamViewer.dmg'
        }
    },
    anydesk: {
        // AnyDesk's standard download can both accept and start sessions.
        host: {
            win32: 'https://download.anydesk.com/AnyDesk.exe',
            darwin: 'https://download.anydesk.com/anydesk.dmg'
        },
        viewer: {
            win32: 'https://download.anydesk.com/AnyDesk.exe',
            darwin: 'https://download.anydesk.com/anydesk.dmg'
        }
    }
};

const ALLOWED_DOWNLOAD_HOSTS = new Set(['download.teamviewer.com', 'dl.teamviewer.com', 'download.anydesk.com']);

function label(provider, customName) {
    if (provider === 'custom') return customName ? String(customName) : 'custom app';
    return LABELS[provider] || String(provider || '');
}

function existsFile(p) {
    try { return !!p && fs.existsSync(p) && fs.statSync(p).isFile(); } catch { return false; }
}
function existsDir(p) {
    try { return !!p && fs.existsSync(p) && fs.statSync(p).isDirectory(); } catch { return false; }
}
function firstExisting(list, check = existsFile) {
    for (const c of list) if (c && check(c)) return c;
    return null;
}

function run(command, args, options = {}) {
    return new Promise((resolve) => {
        execFile(command, args, { timeout: 20000, windowsHide: true, maxBuffer: 4 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
            resolve({ ok: !error, stdout: String(stdout || ''), stderr: String(stderr || ''), error });
        });
    });
}

// ---------------------------------------------------------------- locating apps

function findTeamViewer(platform, env, cacheDir) {
    if (platform === 'darwin') {
        return firstExisting(['/Applications/TeamViewer.app', path.posix.join(env.HOME || '', 'Applications', 'TeamViewer.app')], existsDir);
    }
    if (platform !== 'win32') return null;
    const pf = env['ProgramFiles'] || 'C:\\Program Files';
    const pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const installed = firstExisting([
        path.win32.join(pf, 'TeamViewer', 'TeamViewer.exe'),
        path.win32.join(pf86, 'TeamViewer', 'TeamViewer.exe')
    ]);
    if (installed) return installed;
    if (cacheDir) return firstExisting([path.win32.join(cacheDir, 'teamviewer', 'TeamViewerQS.exe')]);
    return null;
}

function anydeskCacheCandidates(cacheDir, platform) {
    if (!cacheDir) return [];
    if (platform === 'darwin') return [path.posix.join(cacheDir, 'anydesk', 'AnyDesk.app')];
    return [path.win32.join(cacheDir, 'anydesk', 'AnyDesk.exe')];
}

function findAnyDesk(platform, env, cacheDir) {
    if (platform === 'darwin') {
        return firstExisting(['/Applications/AnyDesk.app', path.posix.join(env.HOME || '', 'Applications', 'AnyDesk.app')], existsDir)
            || firstExisting(anydeskCacheCandidates(cacheDir, platform), existsDir);
    }
    if (platform !== 'win32') return null;
    const pf = env['ProgramFiles'] || 'C:\\Program Files';
    const pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const list = [
        path.win32.join(pf86, 'AnyDesk', 'AnyDesk.exe'),
        path.win32.join(pf, 'AnyDesk', 'AnyDesk.exe')
    ];
    if (env.APPDATA) list.push(path.win32.join(env.APPDATA, 'AnyDesk', 'AnyDesk.exe'));
    if (env.LOCALAPPDATA) list.push(path.win32.join(env.LOCALAPPDATA, 'AnyDesk', 'AnyDesk.exe'));
    if (env.ProgramData) {
        // Installed AnyDesk keeps its executable under %ProgramData%\AnyDesk\ad_<prefix>\
        try {
            const root = path.win32.join(env.ProgramData, 'AnyDesk');
            if (existsDir(root)) {
                for (const name of fs.readdirSync(root)) {
                    if (/^ad_/i.test(name)) list.push(path.win32.join(root, name, 'AnyDesk.exe'));
                }
            }
        } catch { /* ignore */ }
    }
    return firstExisting(list) || firstExisting(anydeskCacheCandidates(cacheDir, platform));
}

// ---------------------------------------------------------------- downloads

function downloadFile(url, dest, redirects = 0) {
    return new Promise((resolve, reject) => {
        let parsed;
        try { parsed = new URL(url); } catch { return reject(new Error('Invalid download address.')); }
        if (parsed.protocol !== 'https:' || !ALLOWED_DOWNLOAD_HOSTS.has(parsed.hostname)) {
            return reject(new Error('Refused a download that is not from the official vendor site.'));
        }
        const req = https.get(parsed, { timeout: 60000 }, (res) => {
            if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
                res.resume();
                if (redirects >= 5) return reject(new Error('Too many download redirects.'));
                return resolve(downloadFile(new URL(res.headers.location, parsed).toString(), dest, redirects + 1));
            }
            if (res.statusCode !== 200) {
                res.resume();
                return reject(new Error('Download failed with HTTP ' + res.statusCode + '.'));
            }
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            const tmp = dest + '.part';
            const out = fs.createWriteStream(tmp);
            res.pipe(out);
            out.on('finish', () => out.close(() => {
                try {
                    const size = fs.statSync(tmp).size;
                    if (size < 1024 * 1024) { fs.unlinkSync(tmp); return reject(new Error('The downloaded file is too small to be the app.')); }
                    fs.renameSync(tmp, dest);
                    resolve({ path: dest, size });
                } catch (e) { reject(e); }
            }));
            out.on('error', reject);
        });
        req.on('timeout', () => req.destroy(new Error('Download timed out.')));
        req.on('error', reject);
    });
}

async function macExtractAppFromDmg(dmgPath, destDir) {
    const mountPoint = destDir + '-mount';
    fs.mkdirSync(destDir, { recursive: true });
    fs.mkdirSync(mountPoint, { recursive: true });
    try { await run('/usr/bin/hdiutil', ['detach', mountPoint, '-quiet']); } catch { /* none */ }
    const attach = await run('/usr/bin/hdiutil', ['attach', dmgPath, '-nobrowse', '-readonly', '-mountpoint', mountPoint], { timeout: 120000 });
    if (!attach.ok) throw new Error('macOS could not open the downloaded disk image.');
    try {
        const bundle = fs.readdirSync(mountPoint).find(f => f.endsWith('.app'));
        if (!bundle) throw new Error('No app was found inside the downloaded disk image.');
        const target = path.join(destDir, bundle);
        try { fs.rmSync(target, { recursive: true, force: true }); } catch { /* none */ }
        const cp = await run('/bin/cp', ['-R', path.join(mountPoint, bundle), destDir + '/'], { timeout: 180000 });
        if (!cp.ok) throw new Error('Could not copy the app out of the downloaded disk image.');
        return target;
    } finally {
        await run('/usr/bin/hdiutil', ['detach', mountPoint, '-quiet']);
    }
}

// Downloads the latest official copy for the customer side (host) into cacheDir.
// Returns the path to the executable (Windows) or .app bundle (macOS).
async function downloadHostApp(provider, platform, cacheDir) {
    const spec = DOWNLOADS[provider];
    if (!spec || !spec.host[platform]) throw new Error('No official download is configured for ' + label(provider) + '.');
    const url = spec.host[platform];
    const dir = path.join(cacheDir, provider);
    fs.mkdirSync(dir, { recursive: true });
    if (platform === 'darwin') {
        const dmg = path.join(dir, path.basename(new URL(url).pathname));
        await downloadFile(url, dmg);
        return await macExtractAppFromDmg(dmg, path.join(dir, 'app'));
    }
    const exe = path.join(dir, provider === 'teamviewer' ? 'TeamViewerQS.exe' : 'AnyDesk.exe');
    await downloadFile(url, exe);
    return exe;
}

// ---------------------------------------------------------------- starting apps

function macBinary(appBundle) {
    try {
        const macos = path.join(appBundle, 'Contents', 'MacOS');
        const files = fs.readdirSync(macos);
        const preferred = files.find(f => /^(TeamViewer|AnyDesk)$/i.test(f)) || files.find(f => !/\./.test(f)) || files[0];
        return preferred ? path.join(macos, preferred) : null;
    } catch { return null; }
}

async function startApp(target, platform, args = []) {
    if (platform === 'darwin') {
        const r = await run('/usr/bin/open', ['-n', target, ...(args.length ? ['--args', ...args] : [])]);
        if (!r.ok) throw new Error('macOS could not open ' + path.basename(target) + '.');
        return;
    }
    await new Promise((resolve, reject) => {
        const child = spawn(target, args, { detached: true, stdio: 'ignore', windowsHide: false });
        child.once('error', reject);
        child.once('spawn', () => { child.unref(); resolve(); });
    });
}

async function isRunning(provider, platform) {
    if (platform === 'win32') {
        const r = await run('tasklist', ['/FO', 'CSV', '/NH']);
        const names = r.stdout.toLowerCase();
        if (provider === 'teamviewer') return /"teamviewer(_desktop)?\.exe"|"teamviewerqs\.exe"/.test(names);
        if (provider === 'anydesk') return /"anydesk\.exe"/.test(names);
        return false;
    }
    if (platform === 'darwin') {
        const pattern = provider === 'teamviewer' ? 'TeamViewer' : 'AnyDesk';
        const r = await run('/usr/bin/pgrep', ['-i', pattern]);
        return r.ok && r.stdout.trim().length > 0;
    }
    return false;
}

// ---------------------------------------------------------------- reading IDs

function cleanId(value) {
    const s = String(value == null ? '' : value).trim().replace(/\s+/g, '');
    return /^\d{6,12}$/.test(s) ? s : '';
}

async function readTeamViewerIdWindows() {
    const keys = [
        'HKLM\\SOFTWARE\\TeamViewer',
        'HKLM\\SOFTWARE\\WOW6432Node\\TeamViewer',
        'HKCU\\SOFTWARE\\TeamViewer'
    ];
    for (const key of keys) {
        for (const value of ['ClientID', 'ClientID_64']) {
            const r = await run('reg', ['query', key, '/v', value]);
            if (!r.ok) continue;
            const m = r.stdout.match(new RegExp(value + '\\s+REG_DWORD\\s+0x([0-9a-fA-F]+)'));
            if (m) {
                const id = cleanId(parseInt(m[1], 16));
                if (id) return id;
            }
            const d = r.stdout.match(new RegExp(value + '\\s+REG_SZ\\s+(\\d+)'));
            if (d) { const id = cleanId(d[1]); if (id) return id; }
        }
    }
    return '';
}

async function readTeamViewerIdMac() {
    const plists = [
        '/Library/Preferences/com.teamviewer.teamviewer.preferences.plist',
        path.join(os.homedir(), 'Library', 'Preferences', 'com.teamviewer.teamviewer.preferences.plist'),
        '/Library/Preferences/com.teamviewer.teamviewerQS.plist',
        path.join(os.homedir(), 'Library', 'Preferences', 'com.teamviewer.teamviewerQS.plist')
    ];
    for (const p of plists) {
        if (!existsFile(p)) continue;
        for (const key of ['ClientID', 'ClientID_64']) {
            const r = await run('/usr/bin/defaults', ['read', p, key]);
            if (r.ok) { const id = cleanId(r.stdout); if (id) return id; }
        }
    }
    return '';
}

function readAnyDeskIdFromFiles(files) {
    for (const f of files) {
        try {
            if (!existsFile(f)) continue;
            const m = fs.readFileSync(f, 'utf8').match(/^ad\.anynet\.id\s*=\s*(\d+)\s*$/m);
            if (m) { const id = cleanId(m[1]); if (id) return id; }
        } catch { /* unreadable */ }
    }
    return '';
}

function anydeskConfigFiles(platform, env) {
    const files = [];
    if (platform === 'win32') {
        if (env.APPDATA) files.push(path.win32.join(env.APPDATA, 'AnyDesk', 'system.conf'), path.win32.join(env.APPDATA, 'AnyDesk', 'service.conf'));
        const pd = env.ProgramData || 'C:\\ProgramData';
        files.push(path.win32.join(pd, 'AnyDesk', 'system.conf'), path.win32.join(pd, 'AnyDesk', 'service.conf'));
        try {
            const root = path.win32.join(pd, 'AnyDesk');
            if (existsDir(root)) for (const n of fs.readdirSync(root)) if (/^ad_/i.test(n)) files.push(path.win32.join(root, n, 'system.conf'), path.win32.join(root, n, 'service.conf'));
        } catch { /* ignore */ }
    } else if (platform === 'darwin') {
        const home = env.HOME || os.homedir();
        for (const base of [path.posix.join(home, '.anydesk'), '/etc/anydesk']) {
            files.push(path.posix.join(base, 'system.conf'), path.posix.join(base, 'service.conf'));
        }
        try {
            const parent = path.posix.join(home);
            for (const n of fs.readdirSync(parent)) if (/^\.anydesk_ad_/i.test(n)) files.push(path.posix.join(parent, n, 'system.conf'), path.posix.join(parent, n, 'service.conf'));
        } catch { /* ignore */ }
    }
    return files;
}

async function readProviderId(provider, platform = process.platform, env = process.env) {
    if (provider === 'teamviewer') return platform === 'darwin' ? readTeamViewerIdMac() : readTeamViewerIdWindows();
    if (provider === 'anydesk') return readAnyDeskIdFromFiles(anydeskConfigFiles(platform, env));
    return '';
}

// ---------------------------------------------------------------- customer side

// Makes sure the chosen app is present and running on the customer's computer and
// returns { provider, id, ready, source, appPath, message }.
// state remembers a download already tried, so a failure is not retried every minute.
async function prepareHostApp(option, { cacheDir, platform = process.platform, env = process.env, state = {}, log = () => {}, allowDownload = true } = {}) {
    const provider = option && option.provider;
    if (provider !== 'teamviewer' && provider !== 'anydesk') {
        return { provider, id: '', ready: false, source: 'none', message: '' };
    }
    const find = () => provider === 'teamviewer' ? findTeamViewer(platform, env, cacheDir) : findAnyDesk(platform, env, cacheDir);
    let appPath = find();
    let source = appPath ? 'installed' : '';
    if (!appPath && allowDownload) {
        const lastFail = state[provider + 'DownloadFailedAt'] || 0;
        if (Date.now() - lastFail < 30 * 60 * 1000) {
            return { provider, id: '', ready: false, source: 'download-failed', message: label(provider) + ' could not be downloaded earlier; will try again later.' };
        }
        try {
            log('Downloading the latest official ' + label(provider) + (provider === 'teamviewer' ? ' QuickSupport' : '') + '.');
            appPath = await downloadHostApp(provider, platform, cacheDir);
            source = 'downloaded';
            state[provider + 'DownloadFailedAt'] = 0;
        } catch (error) {
            state[provider + 'DownloadFailedAt'] = Date.now();
            return { provider, id: '', ready: false, source: 'download-failed', message: 'Could not download ' + label(provider) + ': ' + (error && error.message) };
        }
    }
    if (!appPath) return { provider, id: '', ready: false, source: 'missing', message: label(provider) + ' is not available on this computer.' };

    let running = await isRunning(provider, platform);
    if (!running) {
        try {
            await startApp(appPath, platform);
            log('Started ' + label(provider) + ' (' + source + ').');
        } catch (error) {
            return { provider, id: '', ready: false, source, appPath, message: 'Could not start ' + label(provider) + ': ' + (error && error.message) };
        }
    }
    let id = '';
    for (let i = 0; i < 10 && !id; i++) {
        id = await readProviderId(provider, platform, env);
        if (!id) await new Promise(r => setTimeout(r, 3000));
    }
    running = await isRunning(provider, platform);
    return { provider, id, ready: running || !!id, source, appPath, message: id ? '' : label(provider) + ' started but its ID could not be read yet.' };
}

// ---------------------------------------------------------------- visible window

// TeamViewer remembers its last window position. If that was on a monitor that is
// no longer attached, the window opens off-screen and only flashes on the taskbar.
// After the chosen app is started (or found running), move its window back onto a
// visible screen. Windows only; does nothing when the window is already visible.
async function ensureWindowOnScreen(provider, platform = process.platform) {
    if (platform !== 'win32' || (provider !== 'teamviewer' && provider !== 'anydesk')) return;
    // PowerShell cannot read files inside an asar archive, so run a copy from the temp folder.
    const source = path.join(__dirname, 'remote-window-onscreen.ps1');
    if (!existsFile(source)) return;
    const script = path.join(os.tmpdir(), 'dbs-remote-window-onscreen.ps1');
    try { fs.writeFileSync(script, fs.readFileSync(source)); } catch { return; }
    for (let i = 0; i < 4; i++) {
        await new Promise(r => setTimeout(r, i === 0 ? 1500 : 2500));
        await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Provider', provider], { timeout: 15000 });
    }
}

// ---------------------------------------------------------------- technician side

// Arguments that make the viewer connect to the given ID.
function viewerArgs(provider, id) {
    const clean = cleanId(id);
    if (!clean) return [];
    if (provider === 'teamviewer') return ['--id', clean];
    if (provider === 'anydesk') return [clean];
    return [];
}

module.exports = {
    PROVIDERS, LABELS, DOWNLOADS,
    label,
    findTeamViewer, findAnyDesk,
    downloadFile, downloadHostApp,
    startApp, isRunning,
    readProviderId, cleanId,
    prepareHostApp,
    ensureWindowOnScreen,
    viewerArgs,
    macBinary
};
