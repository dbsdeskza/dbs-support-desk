'use strict';

const HOSTNAME = 'BETA-SERVER';
const USERNAME = 'Demo User';

function snapshot(appVersion) {
  return {
    serialNumber: 'BETA-SERIAL-002',
    biosSerial: 'BETA-BIOS-002',
    chassisSerial: 'BETA-CHASSIS-002',
    firmwareAssetTag: 'BETA-ASSET-002',
    hostname: HOSTNAME,
    platform: 'demo',
    osVersion: 'Fictional Demo OS',
    localIp: null,
    currentUser: USERNAME,
    appVersion,
    rustdeskId: '',
    rustdeskUp: false,
    disks: [{ mount: 'Demo disk', free: 210, total: 500 }],
    metrics: {
      cpuTemp: 42, cpuLoad: 18, memUsed: 7, memTotal: 16,
      uptime: 12, battery: null, diskFree: 210, diskTotal: 500
    }
  };
}

module.exports = { HOSTNAME, USERNAME, snapshot };
