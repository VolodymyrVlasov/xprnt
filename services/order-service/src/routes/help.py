"""«Довідка»: everyone of the staff reads and asks, only the admin writes."""
from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.user import Users
from src.schemas.help import Answer, AskInput, OpenQuestion, Process, ProcessInput
from src.services import help as helps
from src.services.access import STAFF_ROLES

router = APIRouter(prefix="/help", tags=["help"])
staff_only = require_role(*STAFF_ROLES)
admin = [Depends(require_role("admin"))]


@router.post("/ask", response_model=Answer)
async def ask(body: AskInput, db: AsyncSession = Depends(get_db), user: Users = Depends(staff_only)):
    return await helps.ask(db, body.question, body.page, user.role.role)


@router.get("/processes", response_model=list[Process])
async def get_processes(db: AsyncSession = Depends(get_db), user: Users = Depends(staff_only)):
    return await helps.processes(db, drafts=user.role.role == "admin")


@router.post("/processes", response_model=Process, status_code=status.HTTP_201_CREATED, dependencies=admin)
async def add_process(body: ProcessInput, db: AsyncSession = Depends(get_db)):
    return await helps.save_process(db, None, body)


@router.put("/processes/{process_id}", response_model=Process, dependencies=admin)
async def save_process(process_id: str, body: ProcessInput, db: AsyncSession = Depends(get_db)):
    return await helps.save_process(db, process_id, body)


@router.delete("/processes/{process_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=admin)
async def remove_process(process_id: str, db: AsyncSession = Depends(get_db)):
    await helps.remove_process(db, process_id)


@router.get("/questions", response_model=list[OpenQuestion], dependencies=admin)
async def get_questions(db: AsyncSession = Depends(get_db)):
    return await helps.questions(db)


@router.delete("/questions/{question_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=admin)
async def close_question(question_id: str, db: AsyncSession = Depends(get_db)):
    await helps.close_question(db, question_id)
