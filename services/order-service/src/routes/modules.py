"""«Модулі»: only the admin; what is switched on is known to everyone, the login page asks it too."""
from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.schemas.module import AiSettings, CheckResult, KeyInput, Manifest, ProgramInput, ProgramValues, Switch
from src.services import modules, shipments
from src.services.order_messages import plural

router = APIRouter(prefix="/modules", tags=["modules"])
admin = [Depends(require_role("admin"))]


@router.get("/active")
async def get_active(db: AsyncSession = Depends(get_db)) -> list[str]:
    return await modules.active(db)


@router.get("", dependencies=admin)
async def list_modules(db: AsyncSession = Depends(get_db)):
    return await modules.all_modules(db)


@router.get("/keys", dependencies=admin)
async def get_keys(db: AsyncSession = Depends(get_db)):
    """A key itself never comes back, only its end."""
    return await modules.keys_view(db)


@router.get("/ai/settings", response_model=AiSettings, dependencies=admin)
async def get_ai(db: AsyncSession = Depends(get_db)):
    return await modules.ai_settings(db)


@router.put("/ai/settings", response_model=AiSettings, dependencies=admin)
async def put_ai(body: AiSettings, db: AsyncSession = Depends(get_db)):
    return await modules.save_ai(db, body)


@router.post("/programs/check", response_model=Manifest, dependencies=admin)
async def check_address(body: ProgramInput):
    return (await modules.ask_program(body))[1]


@router.post("/programs", status_code=status.HTTP_201_CREATED, dependencies=admin)
async def add_program(body: ProgramInput, db: AsyncSession = Depends(get_db)):
    return await modules.add_program(db, body)


@router.put("/programs/{program_id}", dependencies=admin)
async def save_program(program_id: str, body: ProgramValues, db: AsyncSession = Depends(get_db)):
    return await modules.save_values(db, program_id, body.values)


@router.delete("/programs/{program_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=admin)
async def remove_program(program_id: str, db: AsyncSession = Depends(get_db)):
    await modules.remove_program(db, program_id)


@router.get("/{module_id}/impact", dependencies=admin)
async def get_impact(module_id: str, db: AsyncSession = Depends(get_db)):
    out = await modules.impact(db, module_id)
    if module_id == "np" and (n := await shipments.waiting(db)):
        text = plural(n, "замовлення чекає ТТН", "замовлення чекають ТТН", "замовлень чекають ТТН")
        out["waiting"] = {"count": n, "text": text}
    return out


@router.put("/{module_id}/key", dependencies=admin)
async def put_key(module_id: str, body: KeyInput, db: AsyncSession = Depends(get_db)):
    await modules.save_key(db, module_id, body)
    return await modules.keys_view(db)


@router.delete("/{module_id}/key", dependencies=admin)
async def delete_key(module_id: str, companyId: str = "", db: AsyncSession = Depends(get_db)):
    await modules.drop_key(db, module_id, companyId)
    return await modules.keys_view(db)


@router.post("/{module_id}/check", response_model=CheckResult, dependencies=admin)
async def check_module(module_id: str, db: AsyncSession = Depends(get_db)):
    return await modules.check(db, module_id)


@router.put("/{module_id}", dependencies=admin)
async def switch_module(module_id: str, body: Switch, db: AsyncSession = Depends(get_db)):
    return await modules.switch(db, module_id, body.enabled)
