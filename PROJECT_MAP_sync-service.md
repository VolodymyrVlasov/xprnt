# PROJECT MAP — sync-service
_Last updated: 2026-12-17 · scanned from develop (14c6d86); code unchanged since 26.04.2026_

## Service overview
| Item | Value |
|---|---|
| Location | services/sync-service/ |
| Runtime | Python 3.12 (CI) / FastAPI 0.115.6 |
| Database / cache | none (Redis `sync:designs` is filled by design-service, not consumed) |
| Roles | `ROLE=vps` (sync-service-vps) and `ROLE=office` (sync-service-office) — same image |
| Dev ports | vps 8002 → 8000; office 8003 → 8002 (app listens on 8000 → mapping bug in dev) |
| Prod | only sync-service-office (port fixed to 8002:8000, bound to 127.0.0.1) |
| Health | GET /health → {"status": "ok", "service": "sync-service", "role": ROLE} |
| Status | **Stub** — only /health |

## File index
| File | Responsibility |
|---|---|
| src/main.py | App, ROLE from env, CORS `*`, sync router commented out, /health |
| tests/test_health.py | 1 test |

## Endpoints
| Method | Path | Description | Auth |
|---|---|---|---|
| GET | /health | Health check with role | No |

## Config / Env vars
| Var | Default | Purpose |
|---|---|---|
| ROLE | vps | vps / office instance |

## Requirements (pinned)
fastapi 0.115.6 · uvicorn[standard] 0.32.1 · pydantic 2.10.3 · pydantic-settings 2.7.0 · redis 5.2.1 · httpx 0.28.1 · pytest 8.3.4 · pytest-asyncio 0.24.0

## Known issues and TODOs
| Location | Note |
|---|---|
| src/main.py | Router import commented out |
| src/main.py | CORS allow_origins=["*"] |
| docker-compose.dev.yml | sync-service-office 8003:8002 while app listens on 8000 |

## What is NOT implemented
Redis `sync:designs` consumer; VPS ↔ office file sync (originals to office, previews back); `/sync/*` routes; auth.
