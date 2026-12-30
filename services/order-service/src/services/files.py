"""Uploaded pictures, photos and training files: the bytes are on the disk, in FILES_DIR.

A file is opened by its address alone (a picture cannot send a token): the random id is the secret.
"""
import shutil
import uuid
from pathlib import Path
from typing import Iterable, Optional

from fastapi import HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from src.config import settings
from src.models.equipment import StoredFiles

# the browser shows only these, anything else is downloaded: a page or an svg could run a script on our address
SHOWN = {"image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf"}
MB = 1024 * 1024


def path_of(file_id: uuid.UUID) -> Path:
    return Path(settings.FILES_DIR) / str(file_id)


def file_url(file_id: Optional[uuid.UUID | str]) -> Optional[str]:
    return f"/api/v1/files/{file_id}" if file_id else None


def file_out(f: StoredFiles) -> dict:
    """A file of a message."""
    out = {"name": f.name, "size": f.size, "id": str(f.id), "url": file_url(f.id)}
    return {**out, "preview": out["url"]} if f.type.startswith("image/") and f.type in SHOWN else out


async def stored_file(db: AsyncSession, file_id: Optional[uuid.UUID]) -> StoredFiles:
    row = await db.get(StoredFiles, file_id) if file_id else None
    if not row:
        raise HTTPException(422, "Файл не завантажено")
    return row


async def save_file(db: AsyncSession, file: UploadFile, user_id: uuid.UUID, limit_mb: int) -> StoredFiles:
    if (file.size or 0) > limit_mb * MB:
        raise HTTPException(413, f"Файл більший за {limit_mb} МБ")
    row = StoredFiles(
        id=uuid.uuid4(),
        name=(file.filename or "file").replace("\\", "/").rsplit("/", 1)[-1][:200],
        type=(file.content_type or "")[:128],
        size=file.size or 0,
        user_id=user_id,
    )

    def write() -> None:
        to = path_of(row.id)
        to.parent.mkdir(parents=True, exist_ok=True)
        try:
            with to.open("wb") as f:
                shutil.copyfileobj(file.file, f, MB)
        except OSError:
            to.unlink(missing_ok=True)
            raise

    await run_in_threadpool(write)
    db.add(row)
    await db.commit()
    return row


async def keep_bytes(db: AsyncSession, name: str, type_: str, data: bytes) -> StoredFiles:
    """A file a client has sent. Without commit."""
    clean = name.replace("\\", "/").rsplit("/", 1)[-1].strip()[:200]
    row = StoredFiles(id=uuid.uuid4(), name=clean or "file", type=type_[:128], size=len(data), user_id=None)

    def write() -> None:
        to = path_of(row.id)
        to.parent.mkdir(parents=True, exist_ok=True)
        to.write_bytes(data)

    await run_in_threadpool(write)
    db.add(row)
    return row


async def drop_file(db: AsyncSession, row: StoredFiles) -> None:
    """A file nobody uses yet. Without commit."""
    path_of(row.id).unlink(missing_ok=True)
    await db.delete(row)


async def files_by_id(db: AsyncSession, ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, StoredFiles]:
    found = await db.execute(select(StoredFiles).where(StoredFiles.id.in_(set(ids))))
    return {f.id: f for f in found.scalars()}
