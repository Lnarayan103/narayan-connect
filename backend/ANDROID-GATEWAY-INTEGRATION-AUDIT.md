# Narayan Connect Android Gateway — Backend Integration Audit

Audit target: existing `narayan-connect-backend` v1.0.0
Audit date: 2026-12-13
Purpose: prepare Android Gateway integration without changing the running backend.

## 1. Verified pairing contract

### Create pairing token
- Route: `POST /api/v1/pairing/token`
- Requires authenticated owner device and owner role.
- Request: `{"role":"master"}`
- Response: `{ token, role, expiresAt }`
- Token is random base64url, stored server-side as SHA-256 hash, one-time use, expiry controlled by `PAIRING_TOKEN_TTL_SECONDS`.

### Complete pairing
- Route: `POST /api/v1/pairing/complete`
- No bearer auth required; the one-time pairing token is the credential.
- Required fields: `token`, `name`, `deviceType`.
- `deviceType` accepts `master_android` or `client_android`.
- Optional: `platform`, `model`, `appVersion`, `publicKey`.
- Master role must pair as `master_android`.
- Response includes `device` plus token-service response.
- Exact token fields from `issueDeviceToken()`: `accessToken`, `tokenType` (Bearer), `expiresAt`.
- Token JWT subject is device UUID; claims include role and ownerId; jti is persisted for revocation.

Master pairing default permissions:
- `gateway.report`
- `gateway.call_events`
- `network.report`

## 2. Verified Android gateway endpoints

| Purpose | Method and path | Auth / permission |
|---|---|---|
| Pair device | POST /pairing/complete | One-time pairing token |
| Refresh access token | POST /auth/refresh | Device bearer |
| Logout | POST /auth/logout | Device bearer |
| Heartbeat | POST /devices/:id/heartbeat | Device bearer; path ID must equal token device ID |
| Network status | GET /network/status | Device bearer |
| Network report | POST /network/report | Device bearer + network.report |
| Call capability status | GET /calling/status | Device bearer |
| Report call events | POST /calling/gateway-events | Device bearer + gateway.call_events |
| Socket.IO | Same origin | handshake auth.token |

### Heartbeat request
```json
{
  "appVersion": "1.0.0",
  "batteryPercent": 85,
  "connection": "wifi"
}
```
Allowed connection values: `wifi`, `usb`, `ethernet`, `unknown`.

### Network report request
```json
{
  "interfaces": [
    {
      "name": "USB Tethering",
      "kind": "usb",
      "address": "10.0.0.2",
      "state": "up",
      "isDefault": false
    }
  ],
  "internet": "online",
  "hotspot": "unknown"
}
```
Do not send fabricated interface values. Allowed kinds: usb, wifi, ethernet, virtual, other. State: up, down, unknown. Internet: online, offline, unknown. Hotspot: on, off, unsupported, unknown.

### Call event request
```json
{
  "eventId": "unique-event-id",
  "event": "incoming",
  "gatewayCallId": "native-call-session-id",
  "number": "+911234567890"
}
```
Event enum: incoming, answered, ended, failed. Optional reason string. Event ID is deduplicated in the database. Backend hashes a supplied number before writing call request records. Android must still avoid logging the number.

## 3. Verified Socket.IO behavior

Client connection:
```javascript
io(serverOrigin, { auth: { token: accessToken } })
```

Server sends `server.ready` with deviceId, serverTime and protocolVersion.

Server-side events include:
- server.ready
- device.online
- device.offline
- device.heartbeat
- device.revoked
- device.permissions.updated
- network.status
- message.received
- call.incoming / call.answered / call.ended / call.failed (depending on permissions and call events)

Client heartbeat:
```javascript
socket.emit("client.heartbeat", { appVersion: "1.0.0" }, ack => {});
```

## 4. Critical existing limitations — do not fake these

1. `GET /calling/status` currently returns `available:false`, `cellularCallControl:false`, `twoWayAudio:false`.
2. `POST /calling/dial` records a blocked request and returns HTTP 501. It does not send a command to Android.
3. Answer, reject and hangup routes currently return HTTP 501.
4. No backend remote-command queue or Socket.IO command dispatch exists.
5. `POST /network/hotspot/start` and `/stop` return HTTP 501.
6. `GET /network/status` currently reports hotspot and internet as unknown and advertises hotspotControl false.
7. Android cannot connect to PC via 127.0.0.1. LAN access requires a configured LAN bind plus TLS certificate/key and trusted certificate on Android. Backend refuses non-loopback bind without TLS.

## 5. Issues to fix before multi-gateway production use

### A. Network report storage is global, not device-scoped
In `src/routes/network.ts`, `POST /network/report` deletes every row from `network_interfaces` and inserts the reporting device's interfaces. The table has no device_id column. If multiple devices report, each report overwrites the prior report and the owner sees a mixed/last-writer-only view. Fix with device-scoped storage/migration before relying on multiple Android clients.

### B. Android master is not the owner device
`GET /network/interfaces` is owner-only. A paired master Android should not call it expecting success. It can call `GET /network/status` and post `/network/report` with its granted permission. Owner PC can call the owner-only interface inventory.

### C. Remote call commands are not implemented
A future command protocol needs durable command IDs, target gateway IDs, typed payloads, expiration, acknowledgement, result, idempotency, authorization and audit logging. Do not make the Android app poll or listen for fictional events.

### D. Windows hotspot needs a Windows adapter/service
Android must not attempt to control Windows Mobile Hotspot. The Windows service/backend owns OS-level ICS/hotspot changes and administrator consent.

## 6. Recommended Android integration sequence

1. Configure PC HTTPS/LAN endpoint.
2. Owner creates a master pairing token.
3. Android posts pairing completion and securely stores returned accessToken.
4. Android opens Socket.IO using auth.token and verifies server.ready deviceId.
5. Android sends heartbeat to /devices/{deviceId}/heartbeat.
6. Android reports only real available phone/network facts to /network/report.
7. Android posts verified Telecom call state events to /calling/gateway-events.
8. Android treats calling status and HTTP 501 as explicit unsupported until backend adapter work is completed.
9. Android implements native local calling independently from unsupported remote PC-to-phone command control.
10. Audio bridge remains capability-gated and must be physically verified in both directions.

## 7. Files inspected

- src/routes/pairing.ts
- src/services/tokens.ts
- src/routes/auth.ts
- src/routes/devices.ts
- src/routes/network.ts
- src/routes/calling.ts
- src/services/events.ts
- src/config/env.ts
- src/db/database.ts
- src/server.ts
- openapi.yaml
- README.md

This document is an audit/specification only. No backend source code or live service configuration was modified.


## 8. Added gateway readiness handshake (backend 1.0.1)

The backend now requires the Android master gateway to explicitly report that it has registered its command listener before dial/control commands can be queued.

New endpoint:

`POST /api/v1/calling/gateway-status`

Permission: `gateway.report`; master Android device only.

Request:
```json
{
  "adapter": "android_telecom",
  "state": "ready",
  "capabilities": {
    "simPresent": true,
    "incomingCallEvents": true,
    "cellularCallControl": false,
    "twoWayAudio": false
  }
}
```

Allowed adapters: `android_telecom`, `oem`, `external_hardware`, `none`.
Allowed states: `connecting`, `ready`, `degraded`, `unavailable`.

The app must send state `ready` only after it has connected to Socket.IO and registered its `gateway.command` listener. This state means command transport readiness only; it does not prove that cellular call control or audio capture works.

`GET /api/v1/calling/status` now returns the latest master gateway and `remoteCommandDispatch`. The frontend only enables command submission when an online master reports command transport ready. `available`, `cellularCallControl` and `twoWayAudio` remain false until separately verified.
