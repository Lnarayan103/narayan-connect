const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const { randomUUID } = require('node:crypto');
const root = __dirname;
const target = path.join(root, 'data', 'narayan-connect-route-test.sqlite');
for (const suffix of ['', '-wal', '-shm']) { const f = target + suffix; if (fs.existsSync(f)) fs.rmSync(f, { force: true }); }
process.env.DATABASE_PATH = target;
process.env.JWT_SECRET = 'test-secret-that-is-at-least-forty-eight-characters-long';
process.env.BOOTSTRAP_SECRET = 'test-bootstrap-secret-that-is-long-enough';
process.env.HOST = '127.0.0.1';
process.env.PORT = '18766';

async function main() {
  const { db } = require('./dist/db/database.js');
  const { issueDeviceToken } = require('./dist/services/tokens.js');
  const { networkRouter } = require('./dist/routes/network.js');
  const { callingRouter } = require('./dist/routes/calling.js');
  const { authRouter } = require('./dist/routes/auth.js');
  const { devicesRouter } = require('./dist/routes/devices.js');

  const ownerId = randomUUID(), ownerDeviceId = randomUUID(), masterId = randomUUID(), clientId = randomUUID();
  db.prepare('INSERT INTO owners (id,display_name) VALUES (?,?)').run(ownerId, 'Integration Test Owner');
  const insertDevice = db.prepare("INSERT INTO devices (id,owner_id,name,device_type,role,status) VALUES (?,?,?,?,?,'online')");
  insertDevice.run(ownerDeviceId, ownerId, 'Test PC', 'windows_host', 'owner');
  insertDevice.run(masterId, ownerId, 'Test Master', 'master_android', 'master');
  insertDevice.run(clientId, ownerId, 'Test Client', 'client_android', 'client');

  const permission = db.prepare('INSERT INTO device_permissions (device_id,permission,allowed) VALUES (?,?,1)');
  for (const key of ['gateway.call_events','gateway.report','network.report']) permission.run(masterId, key);
  for (const key of ['network.report','call.outgoing','call.incoming','call.answer','call.reject']) permission.run(clientId, key);

  const ownerToken = issueDeviceToken(ownerDeviceId, ownerId, 'owner').accessToken;
  const masterToken = issueDeviceToken(masterId, ownerId, 'master').accessToken;
  const clientToken = issueDeviceToken(clientId, ownerId, 'client').accessToken;
  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/devices', devicesRouter);
  app.use('/api/v1/network', networkRouter);
  app.use('/api/v1/calling', callingRouter);
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/v1';
  const request = async (path, token, body, method='POST') => {
    const response = await fetch(base + path, {
      method, headers: { Authorization: 'Bearer ' + token, ...(body ? {'Content-Type':'application/json'} : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    return { status: response.status, body: await response.json() };
  };

  try {
    const enrolledSession = await request('/auth/session/enroll', ownerToken, {});
    assert.equal(enrolledSession.status, 201, 'Owner may enroll a persistent dashboard session');
    assert.ok(enrolledSession.body.refreshToken, 'enrollment returns a one-time refresh secret');
    const rotatedSession = await request('/auth/session/refresh', null, { refreshToken: enrolledSession.body.refreshToken });
    assert.equal(rotatedSession.status, 200, 'Owner refresh secret must renew the dashboard access token');
    assert.ok(rotatedSession.body.accessToken && rotatedSession.body.refreshToken, 'refresh rotates both credentials');
    const reusedRefresh = await request('/auth/session/refresh', null, { refreshToken: enrolledSession.body.refreshToken });
    assert.equal(reusedRefresh.status, 401, 'previous refresh secret must be unusable after rotation');
    const refreshedOwnerInventory = await request('/devices', rotatedSession.body.accessToken, null, 'GET');
    assert.equal(refreshedOwnerInventory.status, 200, 'renewed Owner access token must authorize dashboard APIs');
    const revokeSession = await request('/auth/session/revoke', null, { refreshToken: rotatedSession.body.refreshToken });
    assert.equal(revokeSession.status, 200, 'Owner may revoke the persistent dashboard session');
    const revokedRefresh = await request('/auth/session/refresh', null, { refreshToken: rotatedSession.body.refreshToken });
    assert.equal(revokedRefresh.status, 401, 'revoked refresh secret must not be reusable');

    const heartbeat = await request('/devices/' + masterId + '/heartbeat', masterToken, {
      appVersion: '1.0.2', batteryPercent: 87, connection: 'usb'
    });
    assert.equal(heartbeat.status, 200, 'gateway heartbeat should be accepted');
    const deviceInventory = await request('/devices', ownerToken, null, 'GET');
    const persistedMaster = deviceInventory.body.devices.find(device => device.id === masterId);
    assert.equal(persistedMaster.batteryPercent, 87, 'latest battery telemetry must persist per device');
    assert.equal(persistedMaster.connection, 'usb', 'latest connection telemetry must persist per device');

    const createMasterAccount = await request('/auth/accounts', ownerToken, {
      username: 'mastertest', displayName: 'Test Master Login', role: 'master', password: 'TestMasterPass!2026'
    });
    assert.equal(createMasterAccount.status, 201, 'Owner must be able to create a Master login');
    const createClientAccount = await request('/auth/accounts', ownerToken, {
      username: 'clienttest', displayName: 'Test Client Login', role: 'client', password: 'TestClientPass!2026'
    });
    assert.equal(createClientAccount.status, 201, 'Owner must be able to create a Client login');
    const masterLogin = await request('/auth/login', null, {
      username: 'mastertest', password: 'TestMasterPass!2026', deviceName: 'Login Test Master',
      deviceType: 'master_android', platform: 'Android', model: 'Test', appVersion: 'test'
    });
    assert.equal(masterLogin.status, 200, 'Master credentials must authenticate the Master app');
    assert.equal(masterLogin.body.device.role, 'master');
    const wrongRoleLogin = await request('/auth/login', null, {
      username: 'mastertest', password: 'TestMasterPass!2026', deviceName: 'Wrong Role Client',
      deviceType: 'client_android', platform: 'Android', model: 'Test', appVersion: 'test'
    });
    assert.equal(wrongRoleLogin.status, 401, 'Master credentials must not authenticate the Client app');
    const clientLogin = await request('/auth/login', null, {
      username: 'clienttest', password: 'TestClientPass!2026', deviceName: 'Login Test Client',
      deviceType: 'client_android', platform: 'Android', model: 'Test', appVersion: 'test'
    });
    assert.equal(clientLogin.status, 200, 'Client credentials must authenticate the Client app');
    assert.equal(clientLogin.body.device.role, 'client');
    const clientNetworkPermission = db.prepare('SELECT allowed FROM device_permissions WHERE device_id=? AND permission=?')
      .get(clientLogin.body.device.id, 'network.report');
    assert.equal(clientNetworkPermission.allowed, 0, 'Client network reporting must default to opt-in');
    const enableClientNetworkReport = await request('/devices/' + clientLogin.body.device.id + '/permissions', ownerToken, {
      permissions: [{ permission: 'network.report', allowed: true }]
    }, 'PATCH');
    assert.equal(enableClientNetworkReport.status, 200, 'Owner must be able to enable network reporting per Client device');
    const clientNetworkReport = await request('/network/report', clientLogin.body.accessToken, {
      interfaces: [{ name: 'Client WiFi', kind: 'wifi', address: '192.0.2.8', state: 'up', isDefault: true }],
      internet: 'online', hotspot: 'unknown'
    });
    assert.equal(clientNetworkReport.status, 200, 'Client may report network telemetry after explicit Owner approval');
    const disableMaster = await request('/auth/accounts/' + createMasterAccount.body.account.id, ownerToken, { enabled: false }, 'PATCH');
    assert.equal(disableMaster.status, 200);
    const disabledSession = await request('/calling/status', masterLogin.body.accessToken, null, 'GET');
    assert.equal(disabledSession.status, 401, 'Disabling a login must revoke its active device sessions');

    const gatewayConnecting = await request('/calling/gateway-status', masterToken, {
      adapter: 'android_telecom', state: 'connecting', capabilities: { cellularCallControl: false, twoWayAudio: false }
    });
    assert.equal(gatewayConnecting.status, 200);
    const statusBeforeReady = await request('/calling/status', masterToken, null, 'GET');
    assert.equal(statusBeforeReady.body.remoteCommandDispatch, false);
    const dialBeforeReady = await request('/calling/dial', clientToken, {
      number: '+911234567890', gatewayId: masterId, clientRequestId: 'test-dial-before-ready'
    });
    assert.equal(dialBeforeReady.status, 409, 'commands must not queue before gateway listener readiness');

    const gatewayReady = await request('/calling/gateway-status', masterToken, {
      adapter: 'android_telecom', state: 'ready',
      capabilities: { simPresent: true, incomingCallEvents: true, cellularCallControl: false, twoWayAudio: false }
    });
    assert.equal(gatewayReady.status, 200);
    assert.equal(gatewayReady.body.remoteCommandDispatch, true);
    const statusReady = await request('/calling/status', masterToken, null, 'GET');
    assert.equal(statusReady.body.remoteCommandDispatch, true);
    assert.equal(statusReady.body.available, false, 'reported readiness must not falsely certify cellular hardware');

    const report1 = await request('/network/report', masterToken, {
      interfaces: [{ name: 'Phone USB', kind: 'usb', address: '10.1.0.2', state: 'up', isDefault: true }],
      internet: 'online', hotspot: 'unknown'
    });
    assert.equal(report1.status, 200);
    const report2 = await request('/network/report', clientToken, {
      interfaces: [{ name: 'Client WiFi', kind: 'wifi', address: '10.2.0.2', state: 'up', isDefault: false }],
      internet: 'online', hotspot: 'off'
    });
    assert.equal(report2.status, 200);
    const stored = db.prepare('SELECT device_id,name FROM network_interfaces ORDER BY name').all();
    assert.equal(stored.length, 3, 'device-scoped reports from all three devices must persist');
    assert.deepEqual(new Set(stored.map(x => x.device_id)), new Set([masterId, clientId, clientLogin.body.device.id]));

    const dialBody = { number: '+911234567890', gatewayId: masterId, clientRequestId: 'test-dial-request-0001' };
    const dial = await request('/calling/dial', clientToken, dialBody);
    assert.equal(dial.status, 202);
    assert.equal(dial.body.status, 'queued');
    const duplicate = await request('/calling/dial', clientToken, dialBody);
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.body.duplicate, true);
    const pending = await request('/calling/commands/pending', masterToken, null, 'GET');
    assert.equal(pending.status, 200);
    assert.equal(pending.body.commands.length, 1);
    const commandId = pending.body.commands[0].commandId;
    const ack1 = await request('/calling/commands/' + commandId + '/ack', masterToken, { status: 'accepted' });
    assert.equal(ack1.status, 200);
    const ack2 = await request('/calling/commands/' + commandId + '/ack', masterToken, { status: 'executing', gatewayCallId: dial.body.callId });
    assert.equal(ack2.status, 200);
    const outgoingAnswered = await request('/calling/gateway-events', masterToken, {
      eventId: 'test-event-outgoing-answered-01', event: 'answered', gatewayCallId: dial.body.callId
    });
    assert.equal(outgoingAnswered.status, 200, 'outgoing answered event must match the Client call correlation ID');
    const ack3 = await request('/calling/commands/' + commandId + '/ack', masterToken, { status: 'succeeded', gatewayCallId: dial.body.callId });
    assert.equal(ack3.status, 200);
    const outgoingRow = db.prepare('SELECT status FROM call_requests WHERE id=?').get(dial.body.callId);
    assert.equal(outgoingRow.status, 'answered', 'late command success ack must not overwrite a real answered call event');
    const badTransition = await request('/calling/commands/' + commandId + '/ack', masterToken, { status: 'accepted' });
    assert.equal(badTransition.status, 409);

    const incoming = await request('/calling/gateway-events', masterToken, {
      eventId: 'test-event-incoming-01', event: 'incoming', gatewayCallId: 'native-incoming-456', number: '+919876543210'
    });
    assert.equal(incoming.status, 200);
    assert.equal(incoming.body.notifications, 1);
    const duplicateEvent = await request('/calling/gateway-events', masterToken, {
      eventId: 'test-event-incoming-01', event: 'incoming', gatewayCallId: 'native-incoming-456', number: '+919876543210'
    });
    assert.equal(duplicateEvent.body.duplicate, true);
    const incomingCall = db.prepare("SELECT id FROM call_requests WHERE gateway_call_id='native-incoming-456' AND direction='incoming'").get();
    assert.ok(incomingCall, 'incoming call row should be created');

    const answer = await request('/calling/' + incomingCall.id + '/answer', clientToken, {});
    assert.equal(answer.status, 202);
    const queuedAnswer = db.prepare("SELECT command_type,status FROM gateway_commands WHERE call_id=? ORDER BY created_at DESC LIMIT 1").get(incomingCall.id);
    assert.equal(queuedAnswer.command_type, 'answer');
    assert.equal(queuedAnswer.status, 'pending');

    console.log(JSON.stringify({
      integration: 'PASS',
      roleScopedLoginAndSessionRevocation: 'PASS',
      persistedPerDeviceHeartbeatTelemetry: 'PASS',
      clientNetworkReportingOptIn: 'PASS',
      deviceScopedNetworkReports: stored.length,
      dialQueueAndIdempotency: 'PASS',
      commandPollingAndAckTransitions: 'PASS',
      incomingCallEventAndDeduplication: 'PASS',
      answerCommandQueue: 'PASS'
    }));
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
    for (const suffix of ['', '-wal', '-shm']) { const f = target + suffix; if (fs.existsSync(f)) fs.rmSync(f, { force: true }); }
  }
}
main().catch(error => { console.error(error); process.exit(1); });
