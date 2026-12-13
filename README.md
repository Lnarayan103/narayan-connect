# Narayan Connect

Android Master/Client gateway, backend API and web dashboard.

## Repository layout
- `android/` — Android Kotlin/Jetpack Compose project (Master + Client modules)
- `backend/` — Node.js/TypeScript API and deployment configuration
- `frontend/` — Vite/React dashboard

## Security
Runtime secrets, `.env`, signing keystores, generated build output, `node_modules`, and local data/backups are intentionally excluded. Copy each `.env.example` to `.env` locally and supply secrets through a secure channel. Never commit credentials or production database backups.

## Build
See each component README and package scripts for local build/test commands.
