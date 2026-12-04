# Hust Power VPS TLS Reverse Proxy

`compose.prod.yaml` runs `tls-proxy` (`nginx:1.30.8-alpine3.24`) as the single public ingress on ports `80` and `443`, stripping direct `0.0.0.0` port bindings from `db`, `backend`, `ai-service`, and `frontend`.

## Routing Architecture

- `/api/v1/ai/` proxies **directly** to `http://ai-service:8000` (using Docker DNS `resolver 127.0.0.11`, SSE `proxy_buffering off`, `proxy_cache off`, `X-Accel-Buffering: no`, and `proxy_read_timeout 300s`) before `/api/`.
- `/api/` and `/actuator/health` proxy **directly** to `http://backend:8080` so `X-Forwarded-Proto: https` and `X-Forwarded-For: $remote_addr` are preserved without double-proxying through `frontend`.
- `/` and static `/assets/` proxy to `http://frontend:80`.

## Certificate Setup

Place `fullchain.pem` and `privkey.pem` in `infra/nginx/certs/` (or set `HUST_POWER_TLS_CERT_DIR=/etc/letsencrypt/live/<your-domain>` in your VPS environment).
Never commit `*.pem` or `*.key` files to Git.

## Launch Command (VPS)

```bash
docker compose -f compose.yaml -f compose.prod.yaml up -d --build --wait
```
