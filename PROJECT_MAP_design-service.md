# PROJECT MAP — design-service
_Last updated: 2026-12-17 · scanned from develop (14c6d86); code unchanged since 10.05.2026_

## Service overview
| Item | Value |
|---|---|
| Location | services/design-service/ |
| Runtime | Python 3.12 (CI) / FastAPI 0.115.6 / SQLAlchemy 2.0.36 async |
| Database | PostgreSQL 16 — `design_db` (container postgres-design, host port 5433) |
| Object storage | MinIO, buckets `uploads`, `previews` (created on startup) |
| Cache / queue | Redis — list `sync:designs` (producer) |
| API prefix | /designs (no /api/v1) |
| Dev port | 8001 (host) → 8000 (container) |
| Health | GET /health → {"status": "ok", "service": "design-service"} |
| Status | Working: upload with validation + preview, guest claim, get with presigned URLs |

## File index
| File | Responsibility |
|---|---|
| app/config.py | Settings: DB, JWT, MinIO, Redis (env_file `.env`) |
| app/main.py | App, lifespan (MinIO buckets, Redis), CORS, router, /health |
| app/database.py | Async engine, session, Base, get_db |
| app/dependencies.py | get_current_user / get_current_user_optional (JWT decode only, no DB lookup), get_minio, get_redis |
| app/models/design.py | CustomerDesigns, FPDDesigns, Designs + DesignType |
| app/repository/design_repository.py | create_customer_design, create_design, update_customer_design, get_design_by_id, claim_by_session |
| app/routes/design.py | upload, claim, get |
| app/services/design_service.py | upload_customer_design (pipeline), get_design, claim_designs |
| app/schemas/design.py | DesignMetadata, CustomerDesignResponse, DesignResponse, ClaimDesignsRequest/Response |
| app/utils/file_storage.py | MinIOClient: ensure_buckets, upload_file, get_file_url (presigned 7 days), delete_file, generate_object_name |
| app/utils/preview_generator.py | JPEG preview ≤1200×1200 from raster or PDF page 1 |
| app/utils/technical_validation.py | DPI / size / colour model checks (PIL, pypdf, pdfplumber), never raises |
| app/utils/color_converter.py | CMYK → RGB |
| app/utils/pdf_utils.py | PDF page size (mm), colour model, render first page (pdf2image + poppler) |
| tests/ | test_health (1), test_upload (3), test_get_design (3) |

## Models
### CustomerDesigns
Table: `customer_designs`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| filename | String | NOT NULL |
| path | String | NOT NULL |
| previewPath | String | NULL |
| metadata | JSONB | NULL |
| guest_session_id | String(36) | INDEX · NULL |
| user_id | UUID | NULL |
| createdAt | DateTime(tz) | NOT NULL · server_default=now() |
| updatedAt | DateTime(tz) | NOT NULL · server_default=now() · onupdate=now() |

### FPDDesigns
Table: `fpd_designs`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| productId | UUID | NULL |
| designJson | JSONB | NOT NULL |
| previewPath | String | NULL |
| svgPath | String | NULL |
| createdAt | DateTime(tz) | NOT NULL · server_default=now() |
| updatedAt | DateTime(tz) | NOT NULL · server_default=now() · onupdate=now() |

### Designs
Table: `designs`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| designType | Enum(DesignType, name="designtype") | NOT NULL |
| customerDesignId | UUID | FK → customer_designs.id · ondelete="CASCADE · NULL |
| fpdDesignId | UUID | FK → fpd_designs.id · ondelete="CASCADE · NULL |
| createdAt | DateTime(tz) | NOT NULL · server_default=now() |
| updatedAt | DateTime(tz) | NOT NULL · server_default=now() · onupdate=now() |

Relationships: `customerDesign` → CustomerDesigns, `fpdDesign` → FPDDesigns


## Endpoints
| Method | Path | Description | Auth | Roles |
|---|---|---|---|---|
| POST | /designs/upload | Multipart `file` (jpg, jpeg, png, pdf; ≤200 MB) + form fields targetWidth, targetHeight (mm, optional), targetColor (default cmyk), targetDpi (default 300); header `X-Guest-Session-ID` for anonymous uploads | Optional | — |
| POST | /designs/claim | Assign user_id to all unclaimed designs of a guest session (called by order-service on cart claim) | Yes | any |
| GET | /designs/{design_id} | Design with presigned file and preview URLs (7 days) | Yes | any |
| GET | /health | Health check | No | — |

## Upload pipeline (`upload_customer_design`)
1. Validate extension; 2. read bytes, 200 MB limit; 3. upload original to `tmp/` in `uploads`; 4. generate JPEG preview; 5. upload preview to `previews`; 6. validate metadata (non-fatal); 7. write CustomerDesigns + Designs; 8. `lpush sync:designs` (non-fatal); 9. move original to `{design_id}/{filename}`; 10. delete tmp object; 11. return DesignResponse with presigned URLs.

## Config / Env vars
| Var | Default | Purpose |
|---|---|---|
| DESIGN_DB_URL | postgresql+asyncpg://postgres:postgres@postgres-design:5432/design_db | DB |
| JWT_SECRET / JWT_ALGORITHM | change_me_in_production / HS256 | Must match order-service |
| MINIO_ENDPOINT | minio:9000 | |
| MINIO_ACCESS_KEY / MINIO_SECRET_KEY | minioadmin / minioadmin | |
| MINIO_SECURE | false | |
| REDIS_URL | redis://redis:6379 | |

## External services
| Service | Used for | Status |
|---|---|---|
| MinIO | originals, previews, presigned URLs | Active |
| Redis `sync:designs` | event for sync-service | Producer active; no consumer |
| order-service | issues the JWTs this service decodes; calls /designs/claim | Active |

## Migrations
| Revision | Down | Description |
|---|---|---|
| 0001 | — | customer_designs, fpd_designs, designs + enum designtype |
| 0002 | 0001 | customer_designs.guest_session_id (String 36, index), user_id |

## Requirements (pinned)
fastapi 0.115.6 · uvicorn[standard] 0.32.1 · pydantic 2.10.3 · pydantic-settings 2.7.0 · sqlalchemy 2.0.36 · asyncpg 0.30.0 · alembic 1.14.0 · redis 5.2.1 · minio 7.2.12 · python-multipart 0.0.20 · python-jose[cryptography] 3.3.0 · Pillow 11.0.0 · pdf2image 1.17.0 · pypdf 5.1.0 · pdfplumber 0.11.4 · httpx 0.28.1 · pytest 8.3.4 · pytest-asyncio 0.24.0. System: poppler-utils.

## Known issues and TODOs
| Location | Note |
|---|---|
| app/dependencies.py | Token accepted without checking the user exists |
| app/routes/design.py | GET returns any design to any authenticated user (no ownership check) |
| app/services/design_service.py | If the move in step 9/10 fails, DB may keep the tmp/ path (orphan object) |
| app/models/design.py | No index on customer_designs.user_id |
| app/utils/technical_validation.py | Raster without EXIF DPI is treated as 72 DPI |
| app/utils/file_storage.py | asyncio.get_event_loop() (deprecated) |

## What is NOT implemented
| Feature | Status |
|---|---|
| FPD designs create/upload | table only |
| List / delete designs | no routes |
| Permanent URLs | presigned 7 days only |
| Preflight for admin-v2 calculator (`/calculator/preflight`) | mocked in admin-v2 only |
| Office ↔ VPS sync of originals | sync-service stub |
