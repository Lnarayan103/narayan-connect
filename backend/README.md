# Narayan Connect Backend

Version 1.0.1 — local-first Windows + Android backend foundation.

## What is implemented

- One-time owner bootstrap protected by a local bootstrap secret.
- One-time, expiring, hashed pairing tokens for Master / Client / Guest Android devices.
- JWT access tokens tracked in SQLite and revocable per device.
- Owner-scoped device inventory, heartbeat, revoke and permission management.
- SQLite persistence with foreign keys, WAL and indexes.
- REST API validation with Zod, request-size limits, CORS allowlist, Helmet and rate limiting on setup/pairing/calling routes.
- Authenticated Socket.IO connections, owner/device rooms and online/offline events.
- Device-scoped network interface reporting and data-usage validation; one gateway can no longer overwrite another gateway's interface snapshot.
- Durable, expiring gateway command queue for dial/answer/reject/hangup requests, Socket.IO `gateway.command` dispatch, polling fallback, state-checked acknowledgements and idempotent dial request IDs.
- Idempotent gateway call-event ingestion and permission-filtered incoming-call notifications.
- Calling history and explicit capability reporting. Command dispatch is implemented, but actual Android call execution still requires the native gateway app and physical-device verification.
- Encrypted-message envelope relay (the client must encrypt before sending; this server does not claim end-to-end encryption by itself).
- Local binary file upload/download with size limits, SHA-256 integrity metadata and owner-scoped access checks.
- Automation rule storage, settings and audit log APIs.
- OpenAPI contract in `openapi.yaml`.

## Not implemented / hardware adapters required

This is a substantial backend foundation, not a finished Windows network driver or Android telecom product. These capabilities remain disabled and return explicit capability/501 responses:

1. Windows Mobile Hotspot / ICS control. Requires a separately installed Windows service with explicit administrator consent and OS-level testing. Router configuration remains out of scope.
2. Android Master SIM gateway and actual cellular call execution. The backend now queues and dispatches commands, but the Android app must consume `gateway.command`, execute supported Telecom operations and acknowledge them.
3. Bidirectional cellular call audio bridge from the Master SIM phone to remote client phones. Android public APIs may not permit this; OEM/system privileges or external hardware may be required.
4. File storage is local to this PC and requires disk backup/retention management.
5. A production automation execution engine. Rules are stored, not arbitrarily executed.

No API should be described as performing these actions until the relevant adapter is installed and verified on real hardware.

## Requirements

- Node.js 20 or newer (Node 22 recommended)
- Windows 11 for intended deployment; backend development also works on macOS/Linux
- Build tools required by `better-sqlite3` if a prebuilt binary is unavailable

## Setup (PowerShell)

```powershell
Expand-Archive .\narayan-connect-backend.zip -DestinationPath .
cd .\narayan-connect-backend
npm install
Copy-Item .env.example .env
```

If you are upgrading from the earlier 0.1 starter, keep its old database as a backup and use the new `./data/narayan-connect-v1.sqlite` path; the old starter schema is not migrated automatically.

Edit `.env`. Generate two independent random secrets (48+ chars for JWT, 32+ chars for bootstrap). Do not commit `.env`.

Example secret generation in PowerShell:

```powershell
[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
```

Keep `HOST=127.0.0.1` for initial desktop-only development. Android devices on Wi-Fi cannot reach loopback. To enable LAN access, configure a certificate and private key (`TLS_CERT_PATH` and `TLS_KEY_PATH`) trusted by the Android clients, then set `HOST=0.0.0.0`. The server refuses a non-loopback bind without TLS. Restrict Windows Firewall to the Private network profile and your local subnet. Do not expose this service to the public internet.

```powershell
npm run dev
```

Health check: `http://127.0.0.1:8765/api/v1/health`

## First-time initialization

Use the `BOOTSTRAP_SECRET` from `.env` as `X-Bootstrap-Secret` header. Example:

```powershell
$body = @{ displayName = 'Narayan'; hostName = 'Narayan Connect PC' } | ConvertTo-Json
$secret = (Get-Content .env | Where-Object { $_ -match '^BOOTSTRAP_SECRET=' }) -replace '^BOOTSTRAP_SECRET=', ''
$owner = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8765/api/v1/bootstrap/initialize' -Headers @{ 'X-Bootstrap-Secret' = $secret } -ContentType 'application/json' -Body $body
$owner.accessToken
```

Save the returned access token securely. Initialization is one-time. `/api/v1/bootstrap/status` reports whether the database has been initialized.

## Pair an Android device

1. For Android pairing over LAN, first configure HTTPS as described above; use the PC LAN address and certificate trusted by the Android app.
2. Authenticate as the owner PC using `Authorization: Bearer <owner-token>`.
3. POST `/api/v1/pairing/token` with `{ "role": "master" }` or `{ "role": "client" }`.
4. Send the one-time token to the Android app through a QR code or secure local pairing flow.
5. Android POSTs `/api/v1/pairing/complete` with token, device name, deviceType, platform, model and appVersion.
6. Android securely stores the returned access token using Android Keystore-backed storage.

Pairing tokens expire, are stored hashed and can only be consumed once. Do not put pairing tokens in logs or analytics.

## Main endpoints

All routes below are prefixed with `/api/v1`.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/refresh`, `POST /auth/logout` |
| Health / bootstrap | `GET /health`, `GET /bootstrap/status`, `POST /bootstrap/initialize` |
| Pairing | `POST /pairing/token`, `POST /pairing/complete` |
| Devices | `GET /devices`, `GET /devices/:id`, `GET /devices/:id/permissions`, `PATCH /devices/:id/permissions`, `POST /devices/:id/revoke`, `POST /devices/:id/heartbeat` |
| Network | `GET /network/status`, `GET /network/interfaces`, `POST /network/report`, `POST /network/usage`, `GET /network/usage` |
| Calling | `GET /calling/status`, `POST /calling/gateway-status`, `POST /calling/dial`, `GET /calling/history`, `GET /calling/commands/pending`, `POST /calling/commands/:id/ack`, `POST /calling/:id/answer`, `/reject`, `/hangup`, `POST /calling/gateway-events` |
| Messaging | `POST /messages`, `GET /messages` |
| Files | `GET /files`, `POST /files/upload`, `GET /files/:id/download`, `DELETE /files/:id` |
| Automation | `GET /automation`, `POST /automation`, `PATCH /automation/:id`, `DELETE /automation/:id` |
| Settings | `GET /settings`, `PATCH /settings` |
| Audit | `GET /audit` |
| Capabilities | `GET /capabilities` |

See `openapi.yaml` for the initial OpenAPI contract. JSON validation errors return `400`, authentication errors `401`, permission errors `403`, missing resources `404`, conflicts `409`, and unavailable hardware adapters `501`.

## Realtime events

Connect to Socket.IO at the same origin with `auth: { token: accessToken }`.

Server events include `server.ready`, `device.online`, `device.offline`, `device.heartbeat`, `device.revoked`, `device.permissions.updated`, `network.status`, `message.received`, `call.incoming`, `call.answered`, `call.ended`, `call.failed`, `gateway.command` (master Android), and `call.command.updated`.

Client heartbeat event: `client.heartbeat` with `{ appVersion?: string }`. It accepts an optional acknowledgement callback.

The master Android gateway must register its `gateway.command` listener first, then call `POST /calling/gateway-status` with `adapter`, `state: "ready"` and boolean `capabilities`. This marks command transport readiness only; it does not certify SIM call control or two-way audio. The backend will queue call commands only for an online master whose gateway profile reports `ready`.

## Permission keys

`network.access`, `network.report`, `call.outgoing`, `call.incoming`, `call.answer`, `call.reject`, `call.history`, `gateway.report`, `gateway.call_events`, `files.read`, `files.write`, `messages.send`, `messages.read`, `admin.manage_devices`.

Permission defaults are conservative. The owner can change permissions through `PATCH /devices/:id/permissions`.

## Development checks

```powershell
npm run typecheck
npm run build
npm test
npm run test:integration
npm run test:migration
npm start
```

## Important security notes

- The server defaults to loopback (`127.0.0.1`).
- Keep `.env`, SQLite database files, access tokens and pairing tokens private.
- Do not expose the API directly to the public internet.
- A local owner token is powerful. Store it in OS-protected storage, not frontend localStorage.
- Message API stores opaque encrypted payloads; encryption/decryption and key exchange must be implemented and reviewed in the clients before claiming E2EE.
- Files are stored as local plaintext bytes in the configured file directory. Use Windows disk encryption and backups; do not use this release for highly sensitive files until at-rest encryption is added.
- Call numbers are currently stored in a field named `phone_number_enc`, but this release does not yet encrypt that field. Avoid production use with real call data until application-level encryption is implemented.
- Audit logs must not contain secrets, access tokens, raw pairing tokens or message contents.
- Production deployment needs backup/restore, database migrations, signed installers, security testing and a formal privacy/data-retention policy.
