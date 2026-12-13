# Backend Integration Guide (`narayan-connect-backend` v1.0.0)

## 1. Centralized & Replaceable API Layer
All REST paths, Socket.IO event names, and DTO parsers are centralized in:
- `app/src/main/java/com/narayan/connect/gateway/backend/BackendApiContract.kt`
- `app/src/main/java/com/narayan/connect/gateway/backend/BackendModels.kt`
- `app/src/main/java/com/narayan/connect/gateway/backend/NarayanApiService.kt`

When the Windows backend TypeScript source code is supplied, inspect and align only those files without modifying UI, Telephony, Connectivity, or Foreground Service layers.

## 2. Implemented v1.0.0 Routes (Relative to `/api/v1`)
| Route | Method | Purpose | Notes |
| --- | --- | --- | --- |
| `/pairing/complete` | POST | Complete master Android pairing | Sends `deviceType = "master_android"`, `platform = "Android"`, model, appVersion, EC P-256 `publicKey` |
| `/auth/refresh` | POST | Token refresh | Invoked only if backend actually issued a `refreshToken` |
| `/auth/logout` | POST | Session logout | Clears Keystore vault locally even if offline |
| `/devices` | GET | Device inventory | Parses paired device list |
| `/devices/:id` | GET | Device detail & reachability | Uses UUID returned by pairing |
| `/devices/:id/permissions` | GET | Device permissions | Authenticated with Bearer token |
| `/devices/:id/heartbeat` | POST | Gateway heartbeat | `{ appVersion, batteryPercent, connection }` |
| `/network/status` | GET | PC internet & hotspot status | Displayed truthfully without faking hotspot control |
| `/network/interfaces` | GET | Backend network interfaces | Authenticated |
| `/network/report` | POST | Phone interface report | Reports only genuine local interfaces; `hotspot = "unknown"` |
| `/network/usage` | POST | Optional usage report | Schema marked unverified pending backend source |
| `/calling/status` | GET | Telephony adapter status | Surfaces unavailable status honestly |
| `/calling/dial` | POST | Remote dial probe | Detects HTTP 501 and renders `NotImplemented` |
| `/calling/history` | GET | Synced call history | Masked/hashed numbers |
| `/calling/:id/answer`, `/reject`, `/hangup` | POST | Remote call controls | Detects HTTP 501 truthfully |
| `/calling/gateway-events` | POST | Gateway call state sync | Idempotent `eventId`, encrypted local Room retry queue |

## 3. Unverified API Assumptions (Pending Backend Source Code)
1. `POST /pairing/complete` response token/device field nesting (`accessToken` vs `token` vs `tokens.accessToken`, `device.id` vs `deviceId`) is parsed defensively in `PairingResponseParser`.
2. `POST /auth/refresh` request/response format and whether v1.0.0 issues refresh tokens must be verified.
3. `POST /network/usage` body fields (`rxBytes`, `txBytes`, `transport`, `timestamp`) must be verified.
4. Envelope structure (`data` wrapper vs top-level keys) for `GET /devices`, `GET /network/status`, `GET /calling/status`, and `GET /calling/history` must be verified.
5. QR code payload format from the Windows React frontend is parsed as JSON, `narayanconnect://` URI, or raw token.

## 4. Production HTTPS & TLS Setup (Windows 11 PC)
- Android cannot reach `127.0.0.1` on the Windows PC over LAN.
- Bind `narayan-connect-backend` on the PC LAN / USB-tether interface with TLS (e.g., mkcert or internal CA certificate containing the PC LAN IP SAN).
- Install the local CA root certificate in Android **Settings â†’ Security â†’ Encryption & credentials â†’ Install a certificate â†’ CA certificate**.
- `app/src/main/res/xml/network_security_config.xml` trusts `system` and `user` CA anchors while blocking plaintext HTTP on LAN. Never disable certificate validation.
- Temporary ADB reverse testing (`adb reverse tcp:8765 tcp:8765`) is supported only by toggling **Allow Dev Loopback HTTP (127.0.0.1)** in Settings.

## 5. Proposed Backend v2.0 Remote Command Contract (NOT Implemented in v1.0.0)
Android includes forward-compatible interfaces in `RemoteCommandContract.kt`. To enable real PC-to-Android remote calling and Windows hotspot control in backend v2.0, implement:

### Socket.IO Event (`gateway.command.v2`) or REST Queue (`GET /api/v1/gateway/:id/commands`)
```json
{
  "protocolVersion": "2.0",
  "commandId": "cmd-uuid-v4",
  "targetGatewayId": "<master-gateway-uuid>",
  "commandType": "DIAL_CALL | ANSWER_CALL | REJECT_CALL | HANGUP_CALL | MUTE_CALL | SET_SPEAKER",
  "payload": {
    "number": "+911234567890",
    "simSlot": "0"
  },
  "createdAt": "2026-12-13T12:00:00Z",
  "expiresAt": "2026-12-13T12:00:30Z"
}
```

### Acknowledgement (`gateway.command.ack.v2` or `POST /api/v1/gateway/:id/commands/:commandId/ack`)
```json
{
  "commandId": "cmd-uuid-v4",
  "targetGatewayId": "<master-gateway-uuid>",
  "status": "ACKNOWLEDGED | SUCCEEDED | REJECTED_BY_POLICY | UNSUPPORTED_BY_OS | EXPIRED | FAILED",
  "executedAt": "2026-12-13T12:00:02Z",
  "result": {
    "gatewayCallId": "call-uuid"
  },
  "failureReason": null
}
```

