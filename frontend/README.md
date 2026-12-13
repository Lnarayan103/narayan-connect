# Narayan Connect Frontend

Local-first desktop dashboard for **Narayan Connect** (Windows + Android Personal Telecom & Network OS).

## Stack
- React 19 + TypeScript
- Tailwind CSS v4 (restrained charcoal dark theme by default + light theme toggle)
- React Router
- TanStack Query
- Socket.IO client
- Lucide React icons & SVG QR pairing (`qrcode.react`)

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure environment variables (copy from `.env.example`):
   ```bash
   cp .env.example .env
   ```
   Default backend REST base URL:
   ```env
   VITE_API_BASE_URL=http://127.0.0.1:8765/api/v1
   ```

3. Start the development server:
   ```bash
   npm run dev
   ```

4. Type-check and build for production:
   ```bash
   npm run lint
   npm run build
   ```

## Architecture & Key Files
- `src/types/api.ts` — Strict TypeScript interfaces for all 15 REST endpoints, error classification (`401`, `403`, `409`, `501`, `not_configured`, network offline), and all 12 Socket.IO events.
- `src/lib/api.ts` — Centralized typed API client with `Authorization: Bearer <token>` stored strictly in memory (never browser `localStorage`).
- `src/context/RealtimeContext.tsx` — Socket.IO client connecting to the backend origin (`/`) with `auth: { token }`, invalidating TanStack Query caches on live events.
- `src/lib/demoStore.ts` — Simulated OS data strictly gated behind the explicit **Demo mode** toggle (OFF by default).
