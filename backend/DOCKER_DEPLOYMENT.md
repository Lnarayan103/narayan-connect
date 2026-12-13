# Narayan Connect — Docker deployment on sntrades.in

## Current deployment

- Container: `narayan-connect-api`
- Image: `narayan-connect-api:1.0.2`
- Docker network: external `snt-net`
- Internal listener: `0.0.0.0:8765`
- Public host port: not published
- Persistent volume: `narayan-connect-data` mounted at `/app/data`
- Health endpoint: `/api/v1/health`
- Existing website routes on Cloudflare Tunnel remain unchanged.

## Start / update

From this directory:

```powershell
docker compose -f compose.production.yaml up -d --build
docker compose -f compose.production.yaml ps
docker logs --tail 100 narayan-connect-api
```

The Compose service reads the existing `.env` for JWT and bootstrap secrets. Compose overrides the development-only bind, storage paths, production mode and CORS origins. Do not copy `.env` into an image or commit it.

## Cloudflare Tunnel public hostname (one-time dashboard step)

The existing remotely managed tunnel currently routes only:

- `sntrades.in` -> `http://website:3000`
- `www.sntrades.in` -> `http://website:3000`

Add a third Public Hostname in the same Cloudflare Tunnel:

- Subdomain: `api`
- Domain: `sntrades.in`
- Service type: `HTTP`
- URL: `narayan-connect-api:8765`

Save it. Cloudflare should create/update the proxied DNS route for `api.sntrades.in`. Do not change or delete the existing apex/www routes. The API container is already attached to `snt-net`, the same private Docker network as `snt-tunnel`; its port is intentionally not published on the Windows host.

Then verify:

```powershell
Resolve-DnsName api.sntrades.in
Invoke-RestMethod https://api.sntrades.in/api/v1/health
```

Expected health response: `ok=true`, `service=narayan-connect`, `version=1.0.2`, `database=connected`.

## Security boundaries

`ALLOW_INSECURE_PROXY=true` is set only for the private Docker-network listener behind Cloudflare Tunnel. Never add a `ports:` mapping for 8765 and never expose the API directly to the LAN or internet. Keep the API container on `snt-net`; Cloudflare Tunnel terminates public HTTPS. The Docker named volume preserves SQLite and file uploads across container rebuilds.

## Data migration

The existing SQLite database was backed up with SQLite's online backup API to `data-docker-seed`, integrity-checked, then copied into `narayan-connect-data`. The container-side database integrity check passed and existing owner/device/token rows were preserved. Do not delete the original `data` folder or the seed backup until a separate backup is stored safely.

## Known feature limits

A healthy API and a reachable tunnel do not mean SIM calling or two-way audio are working. The backend explicitly reports `cellularCallControl=false`, `cellularCallAudioBridge=false`, `networkOsControl=false`, and `automationExecution=false` until those adapters are implemented and physically verified.
