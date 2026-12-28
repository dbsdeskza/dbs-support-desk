'use strict';

// DBS Toolbox catalogue. Each tool is tied to one platform, so a Windows
// machine only ever sees Windows tools and a Mac only ever sees Mac tools.
// The renderer only sends a tool id; the main process decides what runs.
// "group" is also the tab the tool appears under.

const WINDOWS_TOOLS = [
  // Status
  { id: 'system-summary', name: 'Copy System Summary', description: 'Collect the computer, Windows, hardware and user details, and copy them to the clipboard.', group: 'Status', kind: 'report', report: 'summary', copy: true },
  { id: 'uptime', name: 'Uptime & Last Boot', description: 'Show how long this computer has been running and when it last started.', group: 'Status', kind: 'report', report: 'uptime' },
  { id: 'logged-on-user', name: 'Logged-on User', description: 'Show which user is signed in on this computer right now.', group: 'Status', kind: 'report', report: 'user' },
  { id: 'disk-space', name: 'Disk Space', description: 'Show the size, used space and free space of each drive.', group: 'Status', kind: 'report', report: 'disk' },
  { id: 'battery-report', name: 'Battery Report', description: 'Show battery charge and health. Laptops only.', group: 'Status', kind: 'report', report: 'battery' },
  { id: 'activation-status', name: 'Windows Activation', description: 'Show whether Windows is activated.', group: 'Status', kind: 'report', report: 'activation' },
  { id: 'pending-reboot', name: 'Pending Reboot', description: 'Check whether Windows is waiting for a restart to finish updates.', group: 'Status', kind: 'report', report: 'reboot' },
  { id: 'installed-updates', name: 'Installed Updates', description: 'List the Windows updates installed most recently.', group: 'Status', kind: 'report', report: 'updates' },
  { id: 'printers', name: 'Printers', description: 'List the installed printers and whether each one is ready.', group: 'Status', kind: 'report', report: 'printers' },
  { id: 'default-printer', name: 'Default Printer', description: 'Show which printer is set as the default.', group: 'Status', kind: 'report', report: 'default-printer' },
  { id: 'security-status', name: 'Security Status', description: 'Show antivirus, firewall and protection status.', group: 'Status', kind: 'report', report: 'security' },
  { id: 'backup-status', name: 'Backup Status', description: 'Show OneDrive, File History and Windows Backup status.', group: 'Status', kind: 'report', report: 'backup' },
  { id: 'recent-errors', name: 'Recent Errors', description: 'Show the most recent errors recorded on this computer.', group: 'Status', kind: 'report', report: 'errors' },

  // Network
  { id: 'network-details', name: 'Network Details', description: 'Show network adapters, IP addresses, gateway and DNS servers.', group: 'Network', kind: 'report', report: 'network' },
  { id: 'connectivity-check', name: 'Connectivity Check', description: 'Ping the internet and show this computer\'s public IP address.', group: 'Network', kind: 'report', report: 'connectivity' },
  { id: 'traceroute', name: 'Traceroute', description: 'Trace the network route to the internet and show each hop.', group: 'Network', kind: 'report', report: 'traceroute' },
  { id: 'speed-test', name: 'Internet Speed Test', description: 'Measure download and upload speed. Can take up to a minute.', group: 'Network', kind: 'report', report: 'speed' },
  { id: 'wifi-details', name: 'Wi-Fi Details', description: 'Show the connected Wi-Fi network, signal strength and adapter.', group: 'Network', kind: 'report', report: 'wifi' },
  { id: 'wifi-password', name: 'View Wi-Fi Password', description: 'Show the saved password for a Wi-Fi network on this computer.', group: 'Network', kind: 'wifi-password' },
  { id: 'dns-flush', name: 'Flush DNS Cache', description: 'Clear the saved DNS lookups, which can fix websites not loading.', group: 'Network', kind: 'action', action: 'dns-flush',
    confirm: 'Clear the DNS resolver cache on this computer?' },
  { id: 'network-connections', name: 'Network Connections', description: 'Open the Windows Network Connections window.', group: 'Network', kind: 'open', command: 'ncpa.cpl' },

  // Windows tools
  { id: 'event-viewer', name: 'Event Viewer', description: 'Open Windows Event Viewer to look through system logs.', group: 'Windows tools', kind: 'open', command: 'eventvwr.msc' },
  { id: 'services-console', name: 'Services', description: 'Open the Windows Services console.', group: 'Windows tools', kind: 'open', command: 'services.msc' },
  { id: 'device-manager', name: 'Device Manager', description: 'Open Device Manager to check hardware and drivers.', group: 'Windows tools', kind: 'open', command: 'devmgmt.msc' },
  { id: 'computer-management', name: 'Computer Management', description: 'Open Computer Management.', group: 'Windows tools', kind: 'open', command: 'compmgmt.msc' },
  { id: 'disk-management', name: 'Disk Management', description: 'Open Disk Management to see disks and partitions.', group: 'Windows tools', kind: 'open', command: 'diskmgmt.msc' },
  { id: 'task-manager', name: 'Task Manager', description: 'Open Task Manager to see running apps and resource use.', group: 'Windows tools', kind: 'open', command: 'taskmgr.exe' },
  { id: 'resource-monitor', name: 'Resource Monitor', description: 'Open Resource Monitor for detailed CPU, memory, disk and network use.', group: 'Windows tools', kind: 'open', command: 'resmon.exe' },
  { id: 'reliability-monitor', name: 'Reliability Monitor', description: 'Open the timeline of crashes, failures and updates.', group: 'Windows tools', kind: 'reliability' },
  { id: 'system-info', name: 'System Information', description: 'Open Windows System Information.', group: 'Windows tools', kind: 'open', command: 'msinfo32.exe' },
  { id: 'programs-features', name: 'Programs and Features', description: 'Open Programs and Features to see or remove installed programs.', group: 'Windows tools', kind: 'open', command: 'appwiz.cpl' },
  { id: 'windows-security', name: 'Windows Security', description: 'Open Windows Security.', group: 'Windows tools', kind: 'uri', uri: 'windowsdefender:' },
  { id: 'windows-update', name: 'Windows Update', description: 'Open Windows Update settings.', group: 'Windows tools', kind: 'uri', uri: 'ms-settings:windowsupdate' },
  { id: 'command-prompt', name: 'Command Prompt', description: 'Open a Command Prompt window.', group: 'Windows tools', kind: 'console', command: 'cmd.exe' },
  { id: 'powershell', name: 'PowerShell', description: 'Open a PowerShell window.', group: 'Windows tools', kind: 'console', command: 'powershell.exe' },
  { id: 'hosts-file', name: 'Hosts File', description: 'Open the hosts file, which can override website addresses.', group: 'Windows tools', kind: 'hosts' },
  { id: 'temp-folder', name: 'Temp Folder', description: 'Open the temporary files folder.', group: 'Windows tools', kind: 'temp' },
  { id: 'watched-services', name: 'Watched Services', description: 'List stopped automatic services, and restart one after confirmation.', group: 'Windows tools', kind: 'services' },

  // Utilities
  { id: 'disk-cleanup', name: 'Disk Cleanup', description: 'Open the Glary Disk Cleanup utility.', group: 'Utilities', kind: 'glary', file: 'DiskCleaner.exe' },
  { id: 'uninstall-manager', name: 'Uninstall Manager', description: 'Open the Glary Uninstall Manager.', group: 'Utilities', kind: 'glary', file: 'Uninstaler.exe' },
  { id: 'startup-manager', name: 'Startup Manager', description: 'Open the Glary Startup Manager.', group: 'Utilities', kind: 'glary', file: 'StartupManager.exe' },
  { id: 'memory-optimizer', name: 'Memory Optimizer', description: 'Open the Glary Memory Optimizer.', group: 'Utilities', kind: 'glary', file: 'memdefrag.exe' },
  { id: 'check-disk', name: 'Check Disk', description: 'Open the Glary Check Disk utility.', group: 'Utilities', kind: 'glary', file: 'CheckDisk.exe' },
  { id: 'software-update', name: 'Software Update', description: 'Open the Glary Software Update utility.', group: 'Utilities', kind: 'glary', file: 'SoftwareUpdate.exe' },
  { id: 'registry-repair', name: 'Registry Repair', description: 'Open the Glary Registry Repair utility.', group: 'Utilities', kind: 'glary', file: 'RegistryCleaner.exe' },
  { id: 'registry-defrag', name: 'Registry Defrag', description: 'Open the Glary Registry Defrag utility.', group: 'Utilities', kind: 'glary', file: 'regdefrag.exe' }
];

const MAC_TOOLS = [
  // Status
  { id: 'system-summary', name: 'Copy System Summary', description: 'Collect the computer, Windows, hardware and user details, and copy them to the clipboard.', group: 'Status', kind: 'report', report: 'summary', copy: true },
  { id: 'uptime', name: 'Uptime & Last Boot', description: 'Show how long this computer has been running and when it last started.', group: 'Status', kind: 'report', report: 'uptime' },
  { id: 'logged-on-user', name: 'Logged-on User', description: 'Show which user is signed in on this Mac right now.', group: 'Status', kind: 'report', report: 'user' },
  { id: 'disk-space', name: 'Disk Space', description: 'Show the size, used space and free space of each drive.', group: 'Status', kind: 'report', report: 'disk' },
  { id: 'battery-report', name: 'Battery Report', description: 'Show battery charge and health. Laptops only.', group: 'Status', kind: 'report', report: 'battery' },
  { id: 'installed-updates', name: 'Installed Updates', description: 'List the macOS updates installed most recently.', group: 'Status', kind: 'report', report: 'updates' },
  { id: 'pending-reboot', name: 'Pending Restart', description: 'Check whether macOS is waiting for a restart to finish updates.', group: 'Status', kind: 'report', report: 'reboot' },
  { id: 'printers', name: 'Printers', description: 'List the installed printers and whether each one is ready.', group: 'Status', kind: 'report', report: 'printers' },
  { id: 'default-printer', name: 'Default Printer', description: 'Show which printer is set as the default.', group: 'Status', kind: 'report', report: 'default-printer' },
  { id: 'security-status', name: 'Security Status', description: 'Show antivirus, firewall and protection status.', group: 'Status', kind: 'report', report: 'security' },
  { id: 'backup-status', name: 'Backup Status', description: 'Show Time Machine backup status.', group: 'Status', kind: 'report', report: 'backup' },
  { id: 'recent-errors', name: 'Recent Errors', description: 'Show the most recent errors recorded on this computer.', group: 'Status', kind: 'report', report: 'errors' },

  // Network
  { id: 'network-details', name: 'Network Details', description: 'Show network adapters, IP addresses, gateway and DNS servers.', group: 'Network', kind: 'report', report: 'network' },
  { id: 'connectivity-check', name: 'Connectivity Check', description: 'Ping the internet and show this computer\'s public IP address.', group: 'Network', kind: 'report', report: 'connectivity' },
  { id: 'traceroute', name: 'Traceroute', description: 'Trace the network route to the internet and show each hop.', group: 'Network', kind: 'report', report: 'traceroute' },
  { id: 'speed-test', name: 'Internet Speed Test', description: 'Measure download and upload speed. Can take up to a minute.', group: 'Network', kind: 'report', report: 'speed' },
  { id: 'wifi-details', name: 'Wi-Fi Details', description: 'Show the connected Wi-Fi network, signal strength and adapter.', group: 'Network', kind: 'report', report: 'wifi' },
  { id: 'wifi-password', name: 'View Wi-Fi Password', description: 'Show the saved password for a Wi-Fi network on this computer.', group: 'Network', kind: 'wifi-password' },
  { id: 'dns-flush', name: 'Flush DNS Cache', description: 'Clear the saved DNS lookups, which can fix websites not loading.', group: 'Network', kind: 'action', action: 'dns-flush',
    confirm: 'Clear the DNS cache on this Mac? macOS may ask for an administrator password.' },
  { id: 'mac-network-settings', name: 'Network Settings', description: 'Open the macOS Network settings.', group: 'Network', kind: 'uri', uri: 'x-apple.systempreferences:com.apple.Network-Settings.extension' },

  // Mac tools
  { id: 'mac-storage', name: 'Storage Settings', description: 'Open the macOS Storage settings.', group: 'Mac tools', kind: 'mac-storage' },
  { id: 'mac-applications', name: 'Applications Folder', description: 'Open the Applications folder.', group: 'Mac tools', kind: 'open-path', target: '/Applications' },
  { id: 'mac-login-items', name: 'Login Items', description: 'Open the macOS Login Items settings.', group: 'Mac tools', kind: 'mac-login-items' },
  { id: 'mac-activity-monitor', name: 'Activity Monitor', description: 'Open Activity Monitor to see running apps and resource use.', group: 'Mac tools', kind: 'open-app', target: 'Activity Monitor' },
  { id: 'mac-disk-utility', name: 'Disk Utility', description: 'Open Disk Utility.', group: 'Mac tools', kind: 'open-app', target: 'Disk Utility' },
  { id: 'mac-software-update', name: 'Software Update', description: 'Open macOS Software Update.', group: 'Mac tools', kind: 'mac-software-update' },
  { id: 'mac-clear-caches', name: 'Open User Caches', description: 'Open the user caches folder.', group: 'Mac tools', kind: 'open-path', target: '~/Library/Caches' },
  { id: 'mac-console', name: 'Console Logs', description: 'Open Console to look through system logs.', group: 'Mac tools', kind: 'open-app', target: 'Console' },
  { id: 'mac-system-information', name: 'System Information', description: 'Open macOS System Information.', group: 'Mac tools', kind: 'open-app', target: 'System Information' },
  { id: 'mac-terminal', name: 'Terminal', description: 'Open Terminal.', group: 'Mac tools', kind: 'open-app', target: 'Terminal' },
  { id: 'hosts-file', name: 'Hosts File', description: 'Open the hosts file, which can override website addresses.', group: 'Mac tools', kind: 'hosts' },
  { id: 'temp-folder', name: 'Temp Folder', description: 'Open the temporary files folder.', group: 'Mac tools', kind: 'temp' },
  { id: 'watched-services', name: 'Watched Services', description: 'List stopped automatic services, and restart one after confirmation.', group: 'Mac tools', kind: 'services' }
];

function platformKey(platform) {
  if (platform === 'win32') return 'win32';
  if (platform === 'darwin') return 'darwin';
  return 'other';
}

function toolsForPlatform(platform) {
  const key = platformKey(platform);
  const list = key === 'win32' ? WINDOWS_TOOLS : key === 'darwin' ? MAC_TOOLS : [];
  return list.map(tool => ({ ...tool }));
}

function publicTools(platform) {
  return toolsForPlatform(platform).map(tool => ({
    id: tool.id,
    name: tool.name,
    group: tool.group,
    kind: tool.kind,
    description: tool.description || '',
    confirm: tool.confirm || null,
    copy: tool.copy === true
  }));
}

function findTool(platform, id) {
  if (typeof id !== 'string') return null;
  return toolsForPlatform(platform).find(tool => tool.id === id) || null;
}

module.exports = { toolsForPlatform, publicTools, findTool, platformKey };
