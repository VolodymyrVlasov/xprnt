"""A preview or an import of BAF that goes on by itself: the panel asks how far it is and may be closed meanwhile.

The list of jobs lives in the memory of the only process of the service, not in the base. An import is one transaction,
so a restart in the middle writes nothing, and the same rows sent again are written once (the key of the wizard).
"""
import asyncio
import logging
import uuid
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import HTTPException, Request

from src.dependencies import get_db
from src.models.user import Users
from src.schemas.baf import ImportBody, ImportResult, JobView
from src.services import baf_import
from src.services.staff import conflict, missing

logger = logging.getLogger(__name__)
BUSY = "Зачекайте: інший імпорт ще виконується"


class Job(baf_import.Progress):
    def __init__(self, user_id: uuid.UUID, body: ImportBody, write: bool) -> None:
        self.id, self.user_id, self.write = uuid.uuid4(), user_id, write
        self.key, self.files = body.key, body.files
        self.state = "running"
        self.result: Optional[ImportResult] = None
        self.error: Optional[str] = None
        self.task: Optional[asyncio.Task] = None

    def view(self) -> JobView:
        return JobView(
            id=self.id, write=self.write, files=self.files, state=self.state, done=self.done, total=self.total,
            result=self.result, error=self.error,
        )


# the last job of every person, till it is dismissed
JOBS: dict[uuid.UUID, Job] = {}


def _running() -> Optional[Job]:
    return next((j for j in JOBS.values() if j.state == "running"), None)


def free() -> None:
    """An import and its cancelling must not wait for each other inside the base."""
    if _running():
        raise conflict(BUSY)


def start(request: Request, user: Users, body: ImportBody, write: bool) -> Job:
    if busy := _running():
        # the same request sent twice
        if busy.user_id == user.id and busy.key == body.key and busy.write == write:
            return busy
        raise conflict(BUSY)
    job = JOBS[user.id] = Job(user.id, body, write)
    job.task = asyncio.create_task(_work(job, request, user, body))
    return job


async def _work(job: Job, request: Request, user: Users, body: ImportBody) -> None:
    # its own session: the one of the request is closed with the answer
    sessions = asynccontextmanager(request.app.dependency_overrides.get(get_db, get_db))
    try:
        async with sessions() as db:
            job.result = await baf_import.run(db, user, request, body, job.write, job)
        job.state = "done"
    except HTTPException as e:
        job.state, job.error = "failed", str(e.detail)
    except Exception:
        logger.exception("BAF import failed")
        job.state, job.error = "failed", "Помилка сервера, нічого не записано"


def current(user_id: uuid.UUID) -> Optional[Job]:
    return JOBS.get(user_id)


def find(user_id: uuid.UUID, job_id: uuid.UUID) -> Job:
    job = JOBS.get(user_id)
    if not job or job.id != job_id:
        raise missing("Завдання не знайдено")
    return job


def forget(user_id: uuid.UUID, job_id: uuid.UUID) -> None:
    job = JOBS.get(user_id)
    if job and job.id == job_id and job.state != "running":
        del JOBS[user_id]
