'use strict';

// Customer-side remote support flow for the DBS Support Desk widget (Windows and macOS).
//
// The widget learns the remote support app chosen for its organisation from the
// deviceHeartbeat / devicePoll responses (field "remoteSupport"). Then:
//   rustdesk  - unchanged behaviour (bundled DBS Remote Support client). If the
//               organisation saved RustDesk free or paid/self-hosted server details,
//               they are written into the bundled client's server settings.
//   teamviewer / anydesk - use the installed app, otherwise download the latest official
//               copy (TeamViewer QuickSupport / AnyDesk) into the widget's own folder,
//               start it, read its ID and report provider + ID on the next heartbeat.
//   custom    - nothing is downloaded or started automatically.

const fs = require('fs');
const path = require('path');
const apps = require('./remote-support-apps');

function createRemoteSupportFlow(opts) {
    const { app, log = console } = opts;
    const platform = process.platform;
    const cacheDir = () => path.join(app.getPath('userData'), 'remote-support-apps');
    const stateFile = () => path.join(app.getPath('userData'), 'remote-support-flow.json');
    const state = {};
    // Support mode (ready / on-demand / paused) lives in the enrolment file written by
    // live-agent. In on-demand or paused the customer has NOT agreed to a support app
    // sitting open on their machine, so TeamViewer / AnyDesk must not be auto-started
    // in the background — they launch when the customer presses remote support or a
    // technician wakes the device. Always Ready keeps them running and healed.
    const getSupportMode = opts.getSupportMode || (() => {
        try {
            const dev = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'edudesk-device.json'), 'utf8'));
            return (dev && dev.supportMode) || 'on-demand';
        } catch { return 'on-demand'; }
    });
    let option = null;          // last option received from DBS360
    let report = null;          // last prepared report
    let preparing = null;
    let lastPreparedAt = 0;
    let heartbeatSoon = () => {};
    let preparedOnce = false;   // a prepare has finished since this widget started

    function info(...a) { try { (log.info || log.log).call(log, '[remote-flow]', ...a); } catch { /* ignore */ } }
    function warn(...a) { try { (log.warn || log.log).call(log, '[remote-flow]', ...a); } catch { /* ignore */ } }

    function loadState() {
        try { Object.assign(state, JSON.parse(fs.readFileSync(stateFile(), 'utf8')) || {}); } catch { /* none */ }
    }
    function saveState() {
        try { fs.writeFileSync(stateFile(), JSON.stringify(state, null, 2)); } catch { /* ignore */ }
    }

    // ---- RustDesk server (free vs paid/self-hosted) ----
    function rustdeskConfigPath(exeName) {
        if (platform === 'darwin') return path.join(app.getPath('home'), 'Library', 'Preferences', 'com.carriez.' + exeName, exeName + '2.toml');
        const appData = process.env.APPDATA || path.join(app.getPath('home'), 'AppData', 'Roaming');
        return path.join(appData, exeName, 'config', exeName + '2.toml');
    }

    function setTomlValue(content, key, value) {
        const re = new RegExp('^' + key.replace(/[-]/g, '\\-') + "\\s*=\\s*'[^']*'\\s*$", 'm');
        if (value === null) return content.replace(new RegExp(re.source + '\\r?\\n?', 'm'), '');
        if (re.test(content)) return content.replace(re, key + " = '" + value + "'");
        // top-level keys must come before the first [section]
        const idx = content.search(/^\[/m);
        const line = key + " = '" + value + "'\n";
        return idx < 0 ? content + (content.endsWith('\n') || !content ? '' : '\n') + line : content.slice(0, idx) + line + content.slice(idx);
    }

    function safeServerValue(v) {
        const s = String(v || '').trim();
        return /^[A-Za-z0-9.\-:_\[\]]{1,255}$/.test(s) ? s : '';
    }

    // Only acts when the organisation explicitly saved an edition, so existing
    // RustDesk behaviour is untouched otherwise.
    function applyRustdeskServer(o, exeNameOverride) {
        if (!o || (o.provider !== 'rustdesk' && o.provider !== 'dbsconnect') || (o.rustdeskEdition !== 'free' && o.rustdeskEdition !== 'paid')) return;
        const exeName = exeNameOverride || (opts.rustdeskConfigName && opts.rustdeskConfigName());
        if (!exeName) return;
        const file = rustdeskConfigPath(exeName);
        let content = '';
        try { content = fs.readFileSync(file, 'utf8'); } catch { /* first run */ }
        const before = content;
        if (o.rustdeskEdition === 'free') {
            content = setTomlValue(content, 'rendezvous_server', null);
            content = setTomlValue(content, 'custom-rendezvous-server', null);
            content = setTomlValue(content, 'relay-server', null);
            content = setTomlValue(content, 'key', null);
        } else {
            const server = safeServerValue(o.rustdeskServer);
            if (!server) return;
            content = setTomlValue(content, 'custom-rendezvous-server', server);
            const relay = safeServerValue(o.rustdeskRelay);
            content = setTomlValue(content, 'relay-server', relay || null);
            const key = String(o.rustdeskKey || '').trim();
            if (/^[A-Za-z0-9+/=]{10,200}$/.test(key)) content = setTomlValue(content, 'key', key);
        }
        if (content !== before) {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, content);
            info('Applied RustDesk', o.rustdeskEdition, 'server settings.');
        }
    }

    function cacheId(provider, id) {
        if (!id) return;
        state.ids = state.ids || {};
        if (state.ids[provider] !== id) {
            state.ids[provider] = id;
            saveState();
        }
    }

    // On-demand / paused: report the last known ID without launching anything.
    function standbyReport(provider) {
        const cached = (state.ids || {})[provider] || (report && report.provider === provider ? report.id : '') || '';
        report = { provider, id: cached, ready: false, source: 'standby' };
        return report;
    }

    async function prepare(force = false) {
        if (!option) return report;
        if (preparing) return preparing;
        if (!force && Date.now() - lastPreparedAt < 5 * 60 * 1000) return report;
        preparing = (async () => {
            lastPreparedAt = Date.now();
            const provider = option.provider;
            try {
                if ((provider === 'teamviewer' || provider === 'anydesk') && getSupportMode() !== 'ready') {
                    standbyReport(provider);
                    preparedOnce = true;
                    return report;
                }
                if (provider === 'teamviewer' || provider === 'anydesk') {
                    const previousId = report && report.provider === provider ? report.id : '';
                    const result = await apps.prepareHostApp(option, { cacheDir: cacheDir(), platform, state, log: info });
                    report = {
                        provider,
                        id: result.id || previousId || '',
                        ready: !!result.ready,
                        source: result.source || ''
                    };
                    cacheId(provider, report.id);
                    if (result.message) info(result.message);
                    info(apps.label(provider), 'prepared:', result.source || 'n/a', 'ID read:', !!report.id);
                    if (result.appPath) apps.ensureWindowOnScreen(provider, platform).catch(() => {});
                } else if (provider === 'custom') {
                    report = { provider, id: '', ready: false, source: 'custom' };
                } else if (provider === 'dbsconnect') {
                    // DBS Connect is the customised open-source RustDesk client bundled as
                    // DBSConnect.exe. Server defaults are compiled in (DBS infrastructure);
                    // a saved per-organisation server override lands in its config the same
                    // way as RustDesk's. Click-to-accept: no password machinery here.
                    applyRustdeskServer(option, 'DBSConnect');
                    const rid = opts.getDbsConnectId ? await Promise.resolve(opts.getDbsConnectId()).catch(() => null) : null;
                    report = { provider: 'dbsconnect', id: rid ? String(rid) : '', ready: false, source: 'bundled' };
                } else {
                    applyRustdeskServer(option);
                    const rid = opts.getRustdeskId ? await Promise.resolve(opts.getRustdeskId()).catch(() => null) : null;
                    report = { provider: 'rustdesk', id: rid ? String(rid) : '', ready: false, source: 'bundled' };
                }
                preparedOnce = true;
                saveState();
            } catch (error) {
                warn('prepare failed:', error && error.message);
            }
            return report;
        })();
        try { return await preparing; } finally { preparing = null; }
    }

    function onResponse(fnName, res) {
        if (!res || typeof res !== 'object' || !res.remoteSupport || typeof res.remoteSupport !== 'object') return;
        const next = res.remoteSupport;
        if (!apps.PROVIDERS.has(next.provider)) return;
        const changed = !option || option.provider !== next.provider || option.rustdeskEdition !== next.rustdeskEdition || option.rustdeskServer !== next.rustdeskServer;
        option = next;
        state.option = next;
        // After a restart the saved option is loaded before the first response, so an
        // unchanged option must still be prepared once; otherwise the chosen app's ID
        // is not reported until the 10 minute timer.
        if (changed || !preparedOnce) {
            info('Organisation remote support option:', next.provider, next.from ? '(' + next.from + ')' : '');
            lastPreparedAt = 0;
            setTimeout(() => { prepare(true).then(() => heartbeatSoon()).catch(() => {}); }, 0);
        }
    }

    function heartbeatFields() {
        if (!report || !option) return {};
        // Never report an ID that belongs to a different app than the current choice.
        if (report.provider !== option.provider) return {};
        return {
            remoteSupportProvider: report.provider,
            remoteSupportId: report.id || '',
            remoteSupportReady: report.ready === true,
            remoteSupportSource: report.source || '',
            remoteSupportPlatform: platform
        };
    }

    // The customer pressed Remote Support, or the technician asked to wake it.
    // Returns null for RustDesk so the existing launch path runs unchanged.
    async function launchChosen() {
        if (!option || (option.provider !== 'teamviewer' && option.provider !== 'anydesk' && option.provider !== 'custom')) return null;
        if (option.provider === 'custom') {
            const name = apps.label('custom', option.customName);
            return { success: false, provider: 'custom', appName: name, remoteId: null, password: null,
                error: 'This organisation uses ' + name + '. Please open it yourself if your support team asked you to.' };
        }
        const provider = option.provider;
        const result = await apps.prepareHostApp(option, { cacheDir: cacheDir(), platform, state, log: info });
        // Use the ID read now, or the last ID read for this same app. Never the bundled RustDesk ID.
        const previousId = report && report.provider === provider ? report.id : '';
        const id = result.id || previousId || '';
        report = { provider, id, ready: !!result.ready, source: result.source || '' };
        cacheId(provider, id);
        preparedOnce = true;
        setTimeout(() => heartbeatSoon(), 1000);
        if (result.appPath) apps.ensureWindowOnScreen(provider, platform).catch(() => {});
        const appName = apps.label(provider);
        if (!result.appPath) return { success: false, provider, appName, remoteId: id || null, password: null, error: result.message || (appName + ' is not available.') };
        return { success: true, remoteId: id || null, provider, appName, password: null,
            passwordNote: appName + ' shows its own password in its window. Read it from ' + appName + ' and give it to your support team if they ask for it.',
            warning: id ? undefined : result.message };
    }

    function currentProvider() { return option ? option.provider : 'rustdesk'; }

    function start(hooks = {}) {
        loadState();
        if (hooks.heartbeatSoon) heartbeatSoon = hooks.heartbeatSoon;
        if (state.option && apps.PROVIDERS.has(state.option.provider)) option = state.option;
        // Prepare the saved choice straight away so the chosen app's ID is reported on
        // the first heartbeat after a restart.
        if (option) setTimeout(() => { prepare(true).then(() => heartbeatSoon()).catch(() => {}); }, 3000);
        // Re-check periodically so a closed TeamViewer / AnyDesk is reopened and a changed ID is reported.
        setInterval(() => { prepare(true).then(() => heartbeatSoon()).catch(() => {}); }, 10 * 60 * 1000).unref?.();
    }

    function currentAppName() {
        if (!option) return 'RustDesk';
        return apps.label(option.provider, option.customName);
    }

    return { onResponse, heartbeatFields, prepare, launchChosen, currentProvider, currentAppName, start, getOption: () => option };
}

module.exports = { createRemoteSupportFlow };
