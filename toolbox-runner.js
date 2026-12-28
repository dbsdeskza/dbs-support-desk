'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const { execFile, spawn } = require('node:child_process');
const { findTool, publicTools, platformKey } = require('./toolbox-catalog');

const SERVICE_NAME = /^[A-Za-z0-9 ._()\\-]{1,80}$/;
// Saved Wi-Fi network names: printable, no control characters, up to 64 chars.
const WIFI_NAME = /^[^\x00-\x1f\x7f]{1,64}$/;

function run(file, args, timeout = 20000) {
  return new Promise(resolve => {
    execFile(file, args, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      const out = String(stdout || '').trim();
      const err = String(stderr || '').trim();
      if (error && !out) resolve({ ok: false, text: err || error.message });
      else resolve({ ok: true, text: out || err });
    });
  });
}

function powershell(script) {
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], 45000);
}

function toolsDirectory(appRoot, resourcesPath, packaged) {
  if (packaged && resourcesPath) {
    const unpacked = path.join(resourcesPath, 'app.asar.unpacked', 'tools', 'dbs-utilities');
    if (fs.existsSync(unpacked)) return unpacked;
    const extra = path.join(resourcesPath, 'tools', 'dbs-utilities');
    if (fs.existsSync(extra)) return extra;
  }
  return path.join(appRoot, 'tools', 'dbs-utilities');
}

async function networkReport(platform) {
  if (platform === 'win32') return powershell('ipconfig /all');
  const [addrs, dns, route] = await Promise.all([
    run('/sbin/ifconfig', []),
    run('/usr/sbin/scutil', ['--dns']),
    run('/sbin/route', ['-n', 'get', 'default'])
  ]);
  return { ok: true, text: ['Interfaces', addrs.text, '', 'Default route', route.text, '', 'DNS', dns.text].join('\n') };
}

async function securityReport(platform) {
  if (platform === 'win32') {
    return powershell([
      "'Antivirus (Microsoft Defender)'",
      'try { Get-MpComputerStatus | Select-Object AMServiceEnabled,AntivirusEnabled,RealTimeProtectionEnabled,AntivirusSignatureLastUpdated | Format-List | Out-String } catch { "Defender status unavailable: $($_.Exception.Message)" }',
      "'Firewall profiles'",
      'try { Get-NetFirewallProfile | Select-Object Name,Enabled | Format-Table -AutoSize | Out-String } catch { "Firewall status unavailable" }',
      "'BitLocker'",
      'try { Get-BitLockerVolume | Select-Object MountPoint,ProtectionStatus,VolumeStatus | Format-Table -AutoSize | Out-String } catch { "BitLocker status unavailable (may need administrator rights)" }'
    ].join('; '));
  }
  const [fv, fw, gk] = await Promise.all([
    run('/usr/bin/fdesetup', ['status']),
    run('/usr/libexec/ApplicationFirewall/socketfilterfw', ['--getglobalstate']),
    run('/usr/sbin/spctl', ['--status'])
  ]);
  return { ok: true, text: ['FileVault', fv.text, '', 'Firewall', fw.text, '', 'Gatekeeper', gk.text].join('\n') };
}

async function backupReport(platform) {
  if (platform === 'win32') {
    return powershell([
      "'OneDrive'",
      '$od = @(@("$env:LOCALAPPDATA\\Microsoft\\OneDrive\\OneDrive.exe", "$env:ProgramFiles\\Microsoft OneDrive\\OneDrive.exe") | Where-Object { Test-Path $_ })',
      'if ($od) { "OneDrive installed: " + $od[0] } else { "OneDrive not found" }',
      'if (Get-Process OneDrive -ErrorAction SilentlyContinue) { "OneDrive is running" } else { "OneDrive is not running" }',
      "'Windows Backup'",
      "'File History service'",
      '$fh = Get-Service fhsvc -ErrorAction SilentlyContinue',
      'if ($fh) { "File History service: " + $fh.Status } else { "File History service: not installed" }',
      "'Windows Backup service'",
      '$wb = Get-Service wbengine -ErrorAction SilentlyContinue',
      'if ($wb) { "Windows Backup service: " + $wb.Status } else { "Windows Backup service: not installed" }',
      '"Backup history from Windows Server Backup needs the support app to be running as administrator, so it is not shown here."'
    ].join('; '));
  }
  const [dest, latest] = await Promise.all([
    run('/usr/bin/tmutil', ['destinationinfo']),
    run('/usr/bin/tmutil', ['latestbackup'])
  ]);
  return { ok: true, text: ['Time Machine destinations', dest.text, '', 'Latest backup', latest.text || '(none reported)'].join('\n') };
}

async function errorsReport(platform) {
  if (platform === 'win32') {
    return powershell("Get-WinEvent -FilterHashtable @{LogName='System'; Level=1,2; StartTime=(Get-Date).AddDays(-2)} -MaxEvents 25 -ErrorAction SilentlyContinue | Select-Object TimeCreated,ProviderName,Id,@{n='Message';e={ ($_.Message -split [char]10)[0] }} | Format-Table -Wrap | Out-String -Width 200");
  }
  return run('/usr/bin/log', ['show', '--last', '30m', '--style', 'compact', '--predicate', 'messageType == error'], 60000);
}

async function summaryReport(platform) {
  const lines = [
    'Hostname: ' + os.hostname(),
    'Platform: ' + platform + ' ' + os.release() + ' ' + os.arch(),
    'User: ' + os.userInfo().username,
    'CPU: ' + ((os.cpus()[0] || {}).model || 'unknown'),
    'Memory: ' + Math.round(os.totalmem() / 1024 / 1024 / 1024) + ' GB total, ' + Math.round(os.freemem() / 1024 / 1024 / 1024) + ' GB free',
    'Uptime: ' + Math.round(os.uptime() / 3600) + ' hours'
  ];
  if (platform === 'darwin') {
    const v = await run('/usr/bin/sw_vers', []);
    lines.push(v.text);
  } else if (platform === 'win32') {
    const v = await powershell('(Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,BuildNumber | Format-List | Out-String).Trim()');
    lines.push(v.text);
  }
  const nets = os.networkInterfaces();
  for (const [name, list] of Object.entries(nets)) {
    for (const item of list || []) {
      if (!item.internal && item.family === 'IPv4') lines.push('IPv4 ' + name + ': ' + item.address);
    }
  }
  return { ok: true, text: lines.join('\n') };
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(seconds));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const parts = [];
  if (days) parts.push(days + (days === 1 ? ' day' : ' days'));
  if (hours || days) parts.push(hours + (hours === 1 ? ' hour' : ' hours'));
  parts.push(minutes + (minutes === 1 ? ' minute' : ' minutes'));
  return parts.join(', ');
}

async function uptimeReport(platform) {
  const up = os.uptime();
  const lines = ['Uptime: ' + formatDuration(up), 'Last boot: ' + new Date(Date.now() - up * 1000).toLocaleString()];
  if (platform === 'win32') {
    const boot = await powershell('$os = Get-CimInstance Win32_OperatingSystem; "Windows last boot: " + $os.LastBootUpTime; try { $fast = (Get-ItemProperty "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power" -Name HiberbootEnabled -ErrorAction Stop).HiberbootEnabled; if ($fast -eq 1) { "Fast Startup: on (a Shut down may not reset the boot time)" } else { "Fast Startup: off" } } catch { "Fast Startup: unknown" }');
    if (boot.text) lines.push(boot.text);
  } else if (platform === 'darwin') {
    const boot = await run('/usr/sbin/sysctl', ['-n', 'kern.boottime']);
    if (boot.text) lines.push('Boot time: ' + boot.text);
  }
  return { ok: true, text: lines.join('\n') };
}

async function userReport(platform) {
  const lines = ['Current user: ' + os.userInfo().username];
  if (platform === 'win32') {
    const result = await powershell([
      '$cs = Get-CimInstance Win32_ComputerSystem',
      '"Signed-in user: " + $cs.UserName',
      '"Computer: " + $cs.Name + "  Domain/workgroup: " + $cs.Domain',
      '$id = [Security.Principal.WindowsIdentity]::GetCurrent()',
      '$admin = (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
      '"Support app running elevated: " + $(if ($admin) { "yes" } else { "no" })',
    ].join('; '));
    if (result.text) lines.push(result.text);
  } else if (platform === 'darwin') {
    const who = await run('/usr/bin/who', []);
    lines.push('Logged-on sessions:', who.text || '(none reported)');
    const admin = await run('/usr/bin/dsmemberutil', ['checkmembership', '-U', os.userInfo().username, '-G', 'admin']);
    if (admin.text) lines.push('Administrator: ' + admin.text);
  }
  return { ok: true, text: lines.join('\n') };
}

async function diskReport(platform) {
  if (platform === 'win32') {
    return powershell("Get-CimInstance Win32_LogicalDisk | Where-Object { $_.Size } | ForEach-Object { $inv = [Globalization.CultureInfo]::InvariantCulture; $free = ([math]::Round($_.FreeSpace/1GB,1)).ToString($inv); $size = ([math]::Round($_.Size/1GB,1)).ToString($inv); $pct = if ($_.Size) { [math]::Round(100*$_.FreeSpace/$_.Size) } else { 0 }; $label = if ($_.VolumeName) { ' ' + $_.VolumeName } else { '' }; '{0}{1} ({2}): {3} GB free of {4} GB ({5}% free)' -f $_.DeviceID, $label, $_.FileSystem, $free, $size, $pct }; $phys = Get-PhysicalDisk -ErrorAction SilentlyContinue; if ($phys) { ''; 'Physical disks'; $phys | ForEach-Object { '{0}: {1}, {2}, health {3}, {4} GB' -f $_.FriendlyName, $_.MediaType, $_.BusType, $_.HealthStatus, ([math]::Round($_.Size/1GB)).ToString([Globalization.CultureInfo]::InvariantCulture) } }");
  }
  const df = await run('/bin/df', ['-h']);
  return { ok: df.ok, text: df.text };
}

async function batteryReport(platform) {
  if (platform === 'win32') {
    const present = await powershell("$b = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue; if ($b) { 'present' } else { 'none' }");
    if (!/present/.test(present.text)) return { ok: true, text: 'No battery detected. This looks like a desktop computer.' };
    const file = path.join(os.tmpdir(), 'dbs-battery-report.html');
    const gen = await run('powercfg.exe', ['/batteryreport', '/output', file], 60000);
    if (!fs.existsSync(file)) {
      const basic = await powershell("Get-CimInstance Win32_Battery | Select-Object Name,EstimatedChargeRemaining,BatteryStatus | Format-List | Out-String");
      return { ok: true, text: 'The detailed battery report could not be created' + (gen.text ? ': ' + gen.text : '.') + '\n\n' + basic.text };
    }
    const html = fs.readFileSync(file, 'utf8');
    try { fs.unlinkSync(file); } catch {}
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<\/(tr|p|h1|h2|div|table)>/gi, '\n')
      .replace(/<\/t[dh]>/gi, '  ')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .split(/\r?\n/).map(line => line.replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n');
    // Keep the summary sections; the full usage history is very long.
    const cut = text.search(/Recent usage|Battery usage/i);
    return { ok: true, text: (cut > 200 ? text.slice(0, cut) : text).trim() };
  }
  const [sp, pm] = await Promise.all([
    run('/usr/sbin/system_profiler', ['SPPowerDataType'], 40000),
    run('/usr/bin/pmset', ['-g', 'batt'])
  ]);
  if (!/Cycle Count|Battery Information/i.test(sp.text)) return { ok: true, text: 'No battery detected. This looks like a desktop Mac.\n\n' + pm.text };
  return { ok: true, text: [pm.text, '', sp.text].join('\n') };
}

async function activationReport() {
  return powershell([
    "$p = Get-CimInstance SoftwareLicensingProduct -Filter \"PartialProductKey IS NOT NULL AND Name LIKE 'Windows%'\" -ErrorAction SilentlyContinue | Select-Object -First 1",
    "if (-not $p) { 'Windows activation status could not be read.' } else {",
    "  $states = @{0='Not activated';1='Activated';2='Out-of-tolerance grace';3='Out-of-tolerance grace';4='Non-genuine grace';5='Notification';6='Extended grace'}",
    "  'Product: ' + $p.Name",
    "  'Description: ' + $p.Description",
    "  'Status: ' + $(if ($states.ContainsKey([int]$p.LicenseStatus)) { $states[[int]$p.LicenseStatus] } else { 'Unknown (' + $p.LicenseStatus + ')' })",
    "  'Partial product key: ' + $p.PartialProductKey",
    "}"
  ].join('\n'));
}

async function rebootReport(platform) {
  if (platform === 'win32') {
    return powershell([
      "$reasons = @()",
      "if (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending') { $reasons += 'Windows servicing (component install or update)' }",
      "if (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired') { $reasons += 'Windows Update' }",
      "$pfro = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager' -Name PendingFileRenameOperations -ErrorAction SilentlyContinue).PendingFileRenameOperations",
      "if ($pfro) { $reasons += 'Pending file rename operations' }",
      "$rename = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\ComputerName\\ActiveComputerName' -ErrorAction SilentlyContinue).ComputerName",
      "$wanted = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\ComputerName\\ComputerName' -ErrorAction SilentlyContinue).ComputerName",
      "if ($rename -and $wanted -and $rename -ne $wanted) { $reasons += 'Computer rename pending' }",
      "if ($reasons.Count) { 'A restart is pending:'; $reasons | ForEach-Object { ' - ' + $_ } } else { 'No restart is pending.' }"
    ].join('\n'));
  }
  const marker = fs.existsSync('/Library/Updates') ? 'The /Library/Updates folder exists, which can mean updates are waiting for a restart.' : 'No staged updates folder found.';
  return { ok: true, text: marker + '\nmacOS does not expose a single pending-restart flag; check Software Update if unsure.' };
}

async function updatesReport(platform) {
  if (platform === 'win32') {
    return powershell([
      "'Most recent installed updates'",
      "$h = Get-HotFix -ErrorAction SilentlyContinue | Sort-Object { try { [datetime]$_.InstalledOn } catch { [datetime]0 } } -Descending | Select-Object -First 20",
      "if ($h) { $h | ForEach-Object { $d = if ($_.InstalledOn) { ([datetime]$_.InstalledOn).ToString('yyyy-MM-dd') } else { 'unknown date' }; '{0}  {1}  {2}' -f $d, $_.HotFixID, $_.Description } } else { 'No update history returned.' }",
      "''",
      "'Last update check / install'",
      "try { $au = New-Object -ComObject Microsoft.Update.AutoUpdate; $r = $au.Results; 'Last search: ' + $r.LastSearchSuccessDate; 'Last install: ' + $r.LastInstallationSuccessDate } catch { 'Automatic Updates history unavailable' }"
    ].join('\n'));
  }
  return run('/usr/sbin/softwareupdate', ['--history'], 40000);
}

async function printersReport(platform) {
  if (platform === 'win32') {
    return powershell([
      "$list = Get-Printer -ErrorAction SilentlyContinue",
      "if (-not $list) { $list = Get-CimInstance Win32_Printer -ErrorAction SilentlyContinue }",
      "if (-not $list) { 'No printers found.' } else {",
      "  $default = (Get-CimInstance Win32_Printer -Filter 'Default = TRUE' -ErrorAction SilentlyContinue).Name",
      "  foreach ($p in $list) {",
      "    $mark = if ($p.Name -eq $default) { ' (default)' } else { '' }",
      "    '{0}{1}' -f $p.Name, $mark",
      "    '  Status: ' + $p.PrinterStatus + '   Port: ' + $p.PortName",
      "    '  Driver: ' + $p.DriverName",
      "    try { $jobs = @(Get-PrintJob -PrinterName $p.Name -ErrorAction Stop); '  Queued jobs: ' + $jobs.Count } catch {}",
      "  }",
      "  $sp = Get-Service Spooler -ErrorAction SilentlyContinue",
      "  if ($sp) { ''; 'Print Spooler service: ' + $sp.Status }",
      "}"
    ].join('\n'));
  }
  const [p, d] = await Promise.all([run('/usr/bin/lpstat', ['-p']), run('/usr/bin/lpstat', ['-d'])]);
  return { ok: true, text: ['Printers', p.text || 'No printers found.', '', d.text].join('\n') };
}

async function defaultPrinterReport(platform) {
  if (platform === 'win32') {
    return powershell("$p = Get-CimInstance Win32_Printer -Filter 'Default = TRUE' -ErrorAction SilentlyContinue; if ($p) { 'Default printer: ' + $p.Name; $st = @{1='Other';2='Unknown';3='Idle';4='Printing';5='Warming up';6='Stopped printing';7='Offline'}; $label = if ($st.ContainsKey([int]$p.PrinterStatus)) { $st[[int]$p.PrinterStatus] } else { [string]$p.PrinterStatus }; 'Status: ' + $label; 'Port: ' + $p.PortName; 'Driver: ' + $p.DriverName } else { 'No default printer is set.' }");
  }
  const d = await run('/usr/bin/lpstat', ['-d']);
  return { ok: true, text: d.text || 'No default printer is set.' };
}

function httpsGetText(url, timeout = 10000) {
  return new Promise(resolve => {
    const req = https.get(url, { timeout, headers: { 'User-Agent': 'DBS360-Support-Toolbox' } }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; if (data.length > 65536) req.destroy(); });
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, text: data.trim() }));
    });
    req.on('timeout', () => req.destroy(new Error('Timed out')));
    req.on('error', error => resolve({ ok: false, text: error.message }));
  });
}

async function publicIp() {
  const trace = await httpsGetText('https://www.cloudflare.com/cdn-cgi/trace');
  if (trace.ok) {
    const ip = (trace.text.match(/^ip=(.+)$/m) || [])[1];
    const loc = (trace.text.match(/^loc=(.+)$/m) || [])[1];
    const colo = (trace.text.match(/^colo=(.+)$/m) || [])[1];
    if (ip) return 'Public IP: ' + ip + (loc ? '  Country: ' + loc : '') + (colo ? '  Cloudflare site: ' + colo : '');
  }
  const ipify = await httpsGetText('https://api.ipify.org');
  if (ipify.ok && ipify.text) return 'Public IP: ' + ipify.text;
  return 'Public IP: unavailable (' + (trace.text || 'no response') + ')';
}

async function connectivityReport(platform) {
  const lines = [];
  let gateway = '';
  if (platform === 'win32') {
    const gw = await powershell("(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric | Select-Object -First 1).NextHop");
    gateway = (gw.text || '').trim();
  } else {
    const gw = await run('/sbin/route', ['-n', 'get', 'default']);
    gateway = ((gw.text.match(/gateway:\s*(\S+)/) || [])[1]) || '';
  }
  const pingArgs = target => platform === 'win32' ? ['-n', '3', '-w', '2000', target] : ['-c', '3', '-W', '2000', target];
  const pingBin = platform === 'win32' ? 'ping.exe' : '/sbin/ping';
  const summarise = (label, result) => {
    const text = result.text || '';
    const loss = (text.match(/(\d+(?:\.\d+)?)%\s*(?:packet )?loss/i) || [])[1];
    const avg = platform === 'win32'
      ? (text.match(/Average = (\d+)ms/i) || [])[1]
      : (text.match(/=\s*[\d.]+\/([\d.]+)\//) || [])[1];
    if (loss !== undefined) return label + ': ' + loss + '% loss' + (avg ? ', average ' + Math.round(Number(avg)) + ' ms' : '');
    return label + ': no reply';
  };
  const jobs = [];
  if (gateway && gateway !== '0.0.0.0') jobs.push(run(pingBin, pingArgs(gateway), 15000).then(r => summarise('Gateway ' + gateway, r)));
  else lines.push('Gateway: none found (no default route)');
  jobs.push(run(pingBin, pingArgs('1.1.1.1'), 15000).then(r => summarise('Internet 1.1.1.1', r)));
  jobs.push(run(pingBin, pingArgs('www.google.com'), 15000).then(r => summarise('Name lookup + ping www.google.com', r)));
  const [results, ip] = await Promise.all([Promise.all(jobs), publicIp()]);
  lines.push(...results, ip);
  return { ok: true, text: lines.join('\n') };
}

async function tracerouteReport(platform) {
  const target = '1.1.1.1';
  const result = platform === 'win32'
    ? await run('tracert.exe', ['-d', '-h', '15', '-w', '800', target], 120000)
    : await run('/usr/sbin/traceroute', ['-n', '-m', '15', '-w', '1', '-q', '1', target], 120000);
  return { ok: result.ok, text: 'Traceroute to ' + target + ' (up to 15 hops)\n\n' + (result.text || 'No output.') };
}

// Speed test against Cloudflare's public speed test endpoints (speed.cloudflare.com).
function downloadSample(bytes, timeout = 30000) {
  return new Promise(resolve => {
    const started = process.hrtime.bigint();
    let received = 0;
    const req = https.get('https://speed.cloudflare.com/__down?bytes=' + bytes, { timeout, headers: { 'User-Agent': 'DBS360-Support-Toolbox' } }, res => {
      if (res.statusCode !== 200) { res.resume(); resolve({ ok: false, error: 'HTTP ' + res.statusCode }); return; }
      res.on('data', chunk => { received += chunk.length; });
      res.on('end', () => {
        const seconds = Number(process.hrtime.bigint() - started) / 1e9;
        resolve({ ok: received > 0, bytes: received, seconds });
      });
    });
    req.on('timeout', () => req.destroy(new Error('Timed out')));
    req.on('error', error => resolve({ ok: false, error: error.message }));
  });
}

function uploadSample(bytes, timeout = 30000) {
  return new Promise(resolve => {
    const body = Buffer.alloc(bytes, 1);
    const started = process.hrtime.bigint();
    const req = https.request('https://speed.cloudflare.com/__up', {
      method: 'POST', timeout,
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length, 'User-Agent': 'DBS360-Support-Toolbox' }
    }, res => {
      res.resume();
      res.on('end', () => {
        const seconds = Number(process.hrtime.bigint() - started) / 1e9;
        resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, bytes, seconds, error: 'HTTP ' + res.statusCode });
      });
    });
    req.on('timeout', () => req.destroy(new Error('Timed out')));
    req.on('error', error => resolve({ ok: false, error: error.message }));
    req.end(body);
  });
}

function mbps(sample) {
  if (!sample.ok || !sample.seconds) return null;
  return (sample.bytes * 8) / sample.seconds / 1e6;
}

async function speedReport(platform) {
  const lines = ['Internet speed test (Cloudflare speed test, speed.cloudflare.com)', ''];
  const pingBin = platform === 'win32' ? 'ping.exe' : '/sbin/ping';
  const pingArgs = platform === 'win32' ? ['-n', '4', '-w', '2000', 'speed.cloudflare.com'] : ['-c', '4', 'speed.cloudflare.com'];
  const ping = await run(pingBin, pingArgs, 15000);
  const avg = platform === 'win32' ? (ping.text.match(/Average = (\d+)ms/i) || [])[1] : (ping.text.match(/=\s*[\d.]+\/([\d.]+)\//) || [])[1];
  lines.push('Latency: ' + (avg ? Math.round(Number(avg)) + ' ms' : 'no reply'));
  // Warm-up, then a larger sample.
  await downloadSample(1000000, 20000);
  const down = await downloadSample(25000000, 40000);
  const d = mbps(down);
  lines.push('Download: ' + (d ? d.toFixed(1) + ' Mbps (' + (down.bytes / 1e6).toFixed(1) + ' MB in ' + down.seconds.toFixed(1) + ' s)' : 'failed (' + (down.error || 'no data') + ')'));
  const up = await uploadSample(8000000, 40000);
  const u = mbps(up);
  lines.push('Upload: ' + (u ? u.toFixed(1) + ' Mbps (' + (up.bytes / 1e6).toFixed(1) + ' MB in ' + up.seconds.toFixed(1) + ' s)' : 'failed (' + (up.error || 'no data') + ')'));
  lines.push('', 'This is a quick estimate. VPNs, other downloads and Wi-Fi signal affect the result.');
  return { ok: true, text: lines.join('\n') };
}

async function wifiReport(platform) {
  if (platform === 'win32') {
    const result = await run('netsh.exe', ['wlan', 'show', 'interfaces']);
    const text = result.text || '';
    if (/no wireless interface|not running|wlansvc/i.test(text) && !/SSID/i.test(text)) {
      return { ok: true, text: 'No Wi-Fi interface found, or the WLAN AutoConfig service is not running.\n\n' + text };
    }
    const profiles = await run('netsh.exe', ['wlan', 'show', 'profiles']);
    const saved = (profiles.text || '').split(/\r?\n/).map(l => (l.match(/All User Profile\s*:\s*(.+)$/) || [])[1]).filter(Boolean).map(s => s.trim());
    return { ok: true, text: [text || 'No Wi-Fi details returned.', '', 'Saved Wi-Fi networks: ' + (saved.length ? saved.join(', ') : 'none')].join('\n') };
  }
  const ports = await run('/usr/sbin/networksetup', ['-listallhardwareports']);
  const dev = ((ports.text.match(/Hardware Port: Wi-Fi\s*\nDevice: (\S+)/) || [])[1]) || 'en0';
  const [current, saved, airport] = await Promise.all([
    run('/usr/sbin/networksetup', ['-getairportnetwork', dev]),
    run('/usr/sbin/networksetup', ['-listpreferredwirelessnetworks', dev]),
    run('/usr/sbin/system_profiler', ['SPAirPortDataType'], 40000)
  ]);
  const detail = (airport.text || '').split(/Other Local Wi-Fi Networks:/)[0];
  return { ok: true, text: [current.text, '', 'Saved networks', saved.text, '', detail.trim()].join('\n') };
}

async function listWifiProfiles(platform) {
  if (platform === 'win32') {
    const profiles = await run('netsh.exe', ['wlan', 'show', 'profiles']);
    const names = (profiles.text || '').split(/\r?\n/).map(l => (l.match(/All User Profile\s*:\s*(.+)$/) || [])[1]).filter(Boolean).map(s => s.trim()).filter(n => WIFI_NAME.test(n));
    return { ok: true, wifiProfiles: names, sensitive: true };
  }
  const ports = await run('/usr/sbin/networksetup', ['-listallhardwareports']);
  const dev = ((ports.text.match(/Hardware Port: Wi-Fi\s*\nDevice: (\S+)/) || [])[1]) || 'en0';
  const saved = await run('/usr/sbin/networksetup', ['-listpreferredwirelessnetworks', dev]);
  const names = (saved.text || '').split(/\r?\n/).slice(1).map(s => s.trim()).filter(n => n && WIFI_NAME.test(n));
  return { ok: true, wifiProfiles: names, sensitive: true };
}

async function wifiPassword(platform, name) {
  if (typeof name !== 'string' || !WIFI_NAME.test(name)) return { ok: false, error: 'Choose a saved Wi-Fi network from the list.' };
  if (platform === 'win32') {
    const result = await run('netsh.exe', ['wlan', 'show', 'profile', 'name=' + name, 'key=clear']);
    const text = result.text || '';
    if (/elevation|access is denied|requires elevation|administrator/i.test(text) && !/Key Content/i.test(text)) {
      return { ok: true, sensitive: true, title: 'Wi-Fi password', text: 'Windows did not allow the saved password for "' + name + '" to be read without administrator rights.\n\nRun the support app as administrator, or view it from Wi-Fi properties in Windows, to see this password.' };
    }
    if (/not found|is not found/i.test(text) && !/Authentication/i.test(text)) {
      return { ok: false, sensitive: true, error: 'That saved Wi-Fi network was not found.' };
    }
    const auth = ((text.match(/Authentication\s*:\s*(.+)/) || [])[1] || '').trim();
    const key = ((text.match(/Key Content\s*:\s*(.+)/) || [])[1] || '').trim();
    const lines = ['Network: ' + name];
    if (auth) lines.push('Security: ' + auth);
    if (key) lines.push('Password: ' + key);
    else if (/open/i.test(auth)) lines.push('This is an open network, so it has no password.');
    else lines.push('No saved password was returned for this network.');
    return { ok: true, sensitive: true, title: 'Wi-Fi password', text: lines.join('\n') };
  }
  // macOS stores Wi-Fi passwords in the System keychain; reading one asks the user to allow access.
  const result = await run('/usr/bin/security', ['find-generic-password', '-D', 'AirPort network password', '-a', name, '-w'], 60000);
  if (!result.ok || !result.text) {
    return { ok: true, sensitive: true, title: 'Wi-Fi password', text: 'macOS did not return the saved password for "' + name + '". The keychain may have asked for permission and been denied, or this Mac may not have the password saved.' };
  }
  return { ok: true, sensitive: true, title: 'Wi-Fi password', text: 'Network: ' + name + '\nPassword: ' + result.text };
}

async function listServices(platform) {
  if (platform === 'win32') {
    const result = await powershell("Get-Service | Where-Object { $_.Status -ne 'Running' -and $_.StartType -eq 'Automatic' } | Select-Object -First 40 Name,DisplayName,Status | ConvertTo-Json -Compress");
    if (!result.ok) return { ok: false, error: result.text };
    let rows = [];
    try { rows = result.text ? JSON.parse(result.text) : []; } catch { rows = []; }
    if (!Array.isArray(rows)) rows = rows ? [rows] : [];
    return {
      ok: true,
      services: rows.map(row => ({ name: String(row.Name || ''), label: String(row.DisplayName || row.Name || ''), status: String(row.Status || '') }))
        .filter(row => SERVICE_NAME.test(row.name))
    };
  }
  const result = await run('/bin/launchctl', ['list']);
  if (!result.ok) return { ok: false, error: result.text };
  const services = result.text.split(/\r?\n/).slice(1).map(line => line.trim().split(/\s+/)).filter(parts => parts.length >= 3)
    .filter(parts => parts[0] === '-')
    .slice(0, 40)
    .map(parts => ({ name: parts[2], label: parts[2], status: 'not running' }))
    .filter(row => SERVICE_NAME.test(row.name));
  return { ok: true, services };
}

async function restartService(platform, name) {
  if (typeof name !== 'string' || !SERVICE_NAME.test(name)) return { ok: false, error: 'Choose a service from the list.' };
  if (platform === 'win32') {
    const safe = name.replace(/'/g, "''");
    const result = await powershell("Restart-Service -Name '" + safe + "' -ErrorAction Stop; 'Restarted " + safe + "'");
    return result.ok ? { ok: true, message: result.text || ('Restarted ' + name) } : { ok: false, error: result.text };
  }
  const result = await run('/bin/launchctl', ['kickstart', '-k', 'system/' + name]);
  return result.ok ? { ok: true, message: 'Restart requested for ' + name } : { ok: false, error: result.text };
}

async function flushDns(platform) {
  if (platform === 'win32') {
    const result = await run('ipconfig.exe', ['/flushdns']);
    return result.ok ? { ok: true, message: result.text || 'DNS cache flushed.' } : { ok: false, error: result.text };
  }
  const first = await run('/usr/bin/dscacheutil', ['-flushcache']);
  const second = await run('/usr/bin/killall', ['-HUP', 'mDNSResponder']);
  if (first.ok || second.ok) return { ok: true, message: 'DNS cache flush requested.' };
  return { ok: false, error: first.text || second.text || 'DNS flush failed.' };
}

async function openTarget(shell, target) {
  const result = await shell.openPath(target);
  if (result) return { ok: false, error: result };
  return { ok: true, message: 'Opened.' };
}

function system32(file) {
  return path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', file);
}

function launchDetached(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { detached: true, stdio: 'ignore', ...options });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

async function executeTool({ platform, id, confirmed, serviceName, appRoot, resourcesPath, packaged, shell, clipboard }) {
  const tool = findTool(platform, id);
  if (!tool) return { ok: false, error: 'That tool is not available on this computer.' };
  if (tool.confirm && confirmed !== true) {
    return { ok: false, needsConfirm: true, confirm: tool.confirm, error: tool.confirm };
  }

  if (tool.kind === 'glary') {
    if (platform !== 'win32') return { ok: false, error: 'Windows utilities are not available on this computer.' };
    const dir = toolsDirectory(appRoot, resourcesPath, packaged);
    const file = path.join(dir, tool.file);
    if (!fs.existsSync(file)) return { ok: false, error: tool.name + ' was not found.' };
    const result = await shell.openPath(file);
    if (result) return { ok: false, error: result };
    return { ok: true, message: tool.name + ' launched.' };
  }

  if (tool.kind === 'report') {
    let report;
    if (tool.report === 'network') report = await networkReport(platform);
    else if (tool.report === 'security') report = await securityReport(platform);
    else if (tool.report === 'backup') report = await backupReport(platform);
    else if (tool.report === 'errors') report = await errorsReport(platform);
    else if (tool.report === 'uptime') report = await uptimeReport(platform);
    else if (tool.report === 'user') report = await userReport(platform);
    else if (tool.report === 'disk') report = await diskReport(platform);
    else if (tool.report === 'battery') report = await batteryReport(platform);
    else if (tool.report === 'activation') report = await activationReport();
    else if (tool.report === 'reboot') report = await rebootReport(platform);
    else if (tool.report === 'updates') report = await updatesReport(platform);
    else if (tool.report === 'printers') report = await printersReport(platform);
    else if (tool.report === 'default-printer') report = await defaultPrinterReport(platform);
    else if (tool.report === 'connectivity') report = await connectivityReport(platform);
    else if (tool.report === 'traceroute') report = await tracerouteReport(platform);
    else if (tool.report === 'speed') report = await speedReport(platform);
    else if (tool.report === 'wifi') report = await wifiReport(platform);
    else report = await summaryReport(platform);
    const text = (report.text || '').slice(0, 20000) || 'No details returned.';
    if (tool.copy && clipboard) clipboard.writeText(text);
    return { ok: report.ok !== false, title: tool.name, text, copied: tool.copy === true, error: report.ok === false ? text : undefined };
  }

  if (tool.kind === 'action' && tool.action === 'dns-flush') return flushDns(platform);
  if (tool.kind === 'services') {
    if (serviceName) {
      if (confirmed !== true) return { ok: false, needsConfirm: true, confirm: 'Restart ' + serviceName + '?', error: 'Confirmation required.' };
      return restartService(platform, serviceName);
    }
    return listServices(platform);
  }
  if (tool.kind === 'wifi-password') {
    if (serviceName) return wifiPassword(platform, serviceName);
    return listWifiProfiles(platform);
  }

  if (tool.kind === 'reliability') {
    if (platform !== 'win32') return { ok: false, error: 'Reliability Monitor is only available on Windows.' };
    try {
      await launchDetached(system32('perfmon.exe'), ['/rel']);
      return { ok: true, message: 'Reliability Monitor opened.' };
    } catch {
      return { ok: false, error: 'Reliability Monitor could not be opened.' };
    }
  }

  if (tool.kind === 'console') {
    if (platform !== 'win32') return { ok: false, error: 'That console is only available on Windows.' };
    try {
      // A console program needs its own window, so start it through cmd's start.
      await launchDetached(system32('cmd.exe'), ['/c', 'start', '', tool.command], { windowsHide: true, cwd: os.homedir() });
      return { ok: true, message: tool.name + ' opened.' };
    } catch {
      return { ok: false, error: tool.name + ' could not be opened.' };
    }
  }

  if (tool.kind === 'hosts') {
    const file = platform === 'win32' ? system32(path.join('drivers', 'etc', 'hosts')) : '/etc/hosts';
    if (!fs.existsSync(file)) return { ok: false, error: 'The hosts file was not found.' };
    if (platform === 'win32') {
      try {
        await launchDetached(system32('notepad.exe'), [file]);
        return { ok: true, message: 'Hosts file opened in Notepad (read only unless Notepad is run as administrator).' };
      } catch {
        return { ok: false, error: 'The hosts file could not be opened.' };
      }
    }
    const opened = await run('/usr/bin/open', ['-e', file]);
    return opened.ok ? { ok: true, message: 'Hosts file opened in TextEdit.' } : { ok: false, error: opened.text };
  }

  if (tool.kind === 'temp') {
    const opened = await openTarget(shell, os.tmpdir());
    if (!opened.ok) return opened;
    return { ok: true, message: 'Temp folder opened: ' + os.tmpdir() };
  }

  if (tool.kind === 'open') {
    // .msc and .cpl files are not programs. Spawning them fails (spawn UNKNOWN / EFTYPE).
    // Open them through Windows so Management Console or Control Panel starts.
    if (platform === 'win32' && /\.(msc|cpl)$/i.test(tool.command || '')) {
      const target = system32(path.basename(tool.command));
      const opened = await openTarget(shell, target);
      if (!opened.ok) return opened;
      return { ok: true, message: tool.name + ' opened.' };
    }
    try {
      await launchDetached(tool.command, []);
      return { ok: true, message: tool.name + ' opened.' };
    } catch (error) {
      return { ok: false, error: tool.name + ' could not be opened.' };
    }
  }
  if (tool.kind === 'uri') {
    await shell.openExternal(tool.uri);
    return { ok: true, message: tool.name + ' opened.' };
  }
  if (tool.kind === 'open-path') {
    const target = tool.target.startsWith('~/') ? path.join(os.homedir(), tool.target.slice(2)) : tool.target;
    return openTarget(shell, target);
  }
  if (tool.kind === 'open-app') {
    const result = await run('/usr/bin/open', ['-a', tool.target]);
    return result.ok ? { ok: true, message: tool.name + ' opened.' } : { ok: false, error: result.text };
  }
  if (tool.kind === 'mac-storage') {
    await shell.openExternal('x-apple.systempreferences:com.apple.settings.Storage');
    return { ok: true, message: 'Storage settings opened.' };
  }
  if (tool.kind === 'mac-login-items') {
    await shell.openExternal('x-apple.systempreferences:com.apple.LoginItems-Settings.extension');
    return { ok: true, message: 'Login Items opened.' };
  }
  if (tool.kind === 'mac-software-update') {
    await shell.openExternal('x-apple.systempreferences:com.apple.Software-Update-Settings.extension');
    return { ok: true, message: 'Software Update opened.' };
  }
  return { ok: false, error: 'Unsupported tool.' };
}

module.exports = { executeTool, publicTools, toolsDirectory, platformKey, SERVICE_NAME };
