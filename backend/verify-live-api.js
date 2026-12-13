const { db } = require('./dist/db/database.js');
const { issueDeviceToken } = require('./dist/services/tokens.js');
const owner = db.prepare("SELECT id,owner_id FROM devices WHERE role='owner' AND device_type='windows_host' AND status!='revoked' LIMIT 1").get();
if (!owner) throw new Error('OWNER_DEVICE_NOT_FOUND');
const token = issueDeviceToken(owner.id, owner.owner_id, 'owner').accessToken;
const headers = { Authorization: 'Bearer ' + token };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
(async () => {
  try {
    await sleep(12000);
    const health = await (await fetch('http://127.0.0.1:8765/api/v1/health')).json();
    const caps = await (await fetch('http://127.0.0.1:8765/api/v1/capabilities')).json();
    const callStatus = await (await fetch('http://127.0.0.1:8765/api/v1/calling/status', { headers })).json();
    const networkStatus = await (await fetch('http://127.0.0.1:8765/api/v1/network/status', { headers })).json();
    const interfaces = await (await fetch('http://127.0.0.1:8765/api/v1/network/interfaces', { headers })).json();
    console.log(JSON.stringify({
      healthVersion: health.version,
      capabilityVersion: caps.version,
      deviceScopedNetworkReports: caps.features.deviceScopedNetworkReports,
      gatewayCommandQueue: caps.features.gatewayCommandQueue,
      calling: { available: callStatus.available, remoteCommandDispatch: callStatus.remoteCommandDispatch, masterGateway: callStatus.masterGateway },
      usbTethering: networkStatus.usbTethering,
      hostAdapterCount: networkStatus.interfaces.length,
      interfacesApiCount: interfaces.interfaces.length,
      usbAdapter: networkStatus.interfaces.find(x => x.name === 'Ethernet 7') || null
    }));
    await fetch('http://127.0.0.1:8765/api/v1/auth/logout', { method: 'POST', headers });
  } finally {
    db.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
