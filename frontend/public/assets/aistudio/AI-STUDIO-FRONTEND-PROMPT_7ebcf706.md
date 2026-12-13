# Prompt for Google AI Studio — Narayan Connect Frontend

Build a polished, production-oriented frontend for **Narayan Connect**, a local-first Windows + Android Personal Telecom & Network OS.

## Required stack
- React + TypeScript
- Tailwind CSS
- Lucide icons
- React Router
- TanStack Query for API state
- Socket.IO client for live events
- Reusable components and strict TypeScript types

## Product design
Create a premium desktop-first Windows dashboard with a responsive layout. Use a restrained dark theme by default, optional light theme, charcoal surfaces, subtle borders, and restrained blue/teal accent colors. Avoid excessive gradients, oversized cards, fake charts, and decorative clutter. Provide accessible contrast, keyboard navigation, loading, empty, offline, error, and success states.

## Navigation
1. Overview
2. SIM & Calling
3. Network Manager
4. Connected Devices
5. Data Usage
6. Private Cloud
7. Messaging
8. Automation
9. Security Center
10. Settings

## Pages and required UI

### Overview
- System status: backend connection, internet status, hotspot status, master gateway status
- Connected device count
- Network throughput and data usage (show unavailable state when API has no measurements)
- Recent device activity and security events
- Quick actions: pair device, open network manager, view calling status

### SIM & Calling
- Master gateway card and compatibility status
- Dial pad and number input
- Call history
- Incoming call panel
- Device-specific calling permission controls
- Explicitly show “Telephony adapter not configured” and disable call controls when `/calling/status` returns `available: false`
- Never pretend a call was placed if backend returns 501

### Network Manager
- USB tethering interface status
- Internet connectivity status
- PC hotspot controls
- External router mode
- Interface list, connection diagnostics, bandwidth usage
- If backend returns 501 or `not_configured`, show “Integration not implemented yet” rather than fake success

### Connected Devices
- Device list with name, role, platform, online/offline/revoked status, last seen
- Pair new device flow using one-time pairing token and QR representation
- Per-device permissions editor
- Revoke device confirmation dialog

### Data Usage
- Per-device upload/download totals, date filters, usage history
- Show a clear empty state until measurements are provided by backend

### Private Cloud and Messaging
- Build navigable UI shells and empty states only; do not fabricate working upload or message APIs

### Automation
- Rules list, enable/disable controls and create-rule UI shell; mark as planned until backend endpoints exist

### Security Center
- Audit log table
- Trusted devices
- Pairing and access security status
- Clearly distinguish implemented controls from planned controls

### Settings
- Backend URL and connection test
- Theme, startup preference UI, app version, diagnostics

## Backend integration
Base URL defaults to `http://127.0.0.1:8765/api/v1`.
Use a centralized typed API client. Attach `Authorization: Bearer <token>` to authenticated REST calls. Store development token in memory or secure desktop storage; do not use browser localStorage for production secrets.

Endpoints:
- GET `/health`
- POST `/pairing/token` body `{}`
- POST `/pairing/complete` body `{ token, name, deviceType, platform?, appVersion? }`
- GET `/devices`
- GET `/devices/:id/permissions`
- PATCH `/devices/:id/permissions` body `{ permissions: [{ permission, allowed }] }`
- POST `/devices/:id/revoke`
- GET `/network/status`
- GET `/network/interfaces`
- POST `/network/hotspot/start`
- POST `/network/hotspot/stop`
- GET `/calling/status`
- POST `/calling/dial` body `{ number, gatewayId }`
- GET `/calling/history`
- GET `/audit`

Socket.IO connects to backend origin `/` with `auth: { token }`. Listen for `server.ready`, `device.online`, `device.offline`, `network.connected`, `network.disconnected`, `call.incoming`, `call.outgoing`, `call.answered`, `call.ended`, `gateway.error`, `usage.updated`, and `security.alert`.

## Important implementation rules
- Do not invent API responses or fake connected/online/call success states.
- Handle HTTP 401, 403, 409, 501 and network errors explicitly.
- Backend currently implements health, pairing, device registry/permissions, audit, and limited status APIs. Network controls and actual cellular call/audio bridging are not implemented yet.
- Use mock data only behind an explicit “Demo mode” switch, visually labelled as demo.
- Keep API types in a separate `src/types/api.ts` file and API calls in `src/lib/api.ts`.
- Include `.env.example` with `VITE_API_BASE_URL=http://127.0.0.1:8765/api/v1`.
- Provide complete runnable source code, package.json, setup instructions and build commands. Do not return only screenshots or a design description.
