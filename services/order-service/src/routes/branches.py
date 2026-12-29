"""«Філії» and the branch selector in the header."""
import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.staff import Branches
from src.models.user import Users
from src.schemas.staff import BranchInput, BranchResponse, BranchRow
from src.services import staff
from src.services.equipment import all_machines
from src.services.access import STAFF_ROLES
from src.services.rights import require_right

router = APIRouter(tags=["branches"])


@router.get("/branches/mine")
async def mine(db: AsyncSession = Depends(get_db), user: Users = Depends(require_role(*STAFF_ROLES))):
    own, home, sees_all = await staff.my_branches(db, user)
    return {
        "branches": [{"id": str(b.id), "name": b.name, "address": staff.full_address(b)} for b in own],
        "all": len(own) == len(await staff.all_branches(db)),
        "home": home,
        "initial": staff.ALL if sees_all else home,
    }


@router.get("/branches", response_model=list[BranchRow])
async def list_branches(db: AsyncSession = Depends(get_db), _: Users = Depends(require_right("branches"))):
    people = [e.branch_id for e in await staff.all_employees(db)]
    machines = [e.branch_id for e in await all_machines(db)]
    return [
        BranchRow(**BranchResponse.model_validate(b).model_dump(), employees=people.count(b.id), equipment=machines.count(b.id))
        for b in await staff.all_branches(db)
    ]


@router.put("/branches/{branch_id}", response_model=BranchResponse)
async def save_branch(
    branch_id: str, body: BranchInput, db: AsyncSession = Depends(get_db), _: Users = Depends(require_right("branches"))
):
    branches = await staff.all_branches(db)
    b = next((x for x in branches if str(x.id) == branch_id), None)
    if branch_id != "new" and not b:
        raise staff.missing("Філію не знайдено")
    staff.check_branch(body, [x for x in branches if x is not b])
    if b and b.workshop and not body.workshop:
        # unfinished orders join with their step
        machines = sum(e.branch_id == b.id for e in await all_machines(db))
        if machines:
            raise staff.conflict(f"Цех не можна вимкнути: обладнання — {machines}")
    if not b:
        b = Branches(id=uuid.uuid4())
        db.add(b)
    for key, value in body.model_dump(exclude={"hours"}).items():
        setattr(b, key, value)
    b.hours = body.hours.model_dump(by_alias=True)
    await db.commit()
    return b


@router.get("/references/branches")
async def reference(db: AsyncSession = Depends(get_db), _: Users = Depends(require_role(*STAFF_ROLES))):
    """The branches as an order needs them; the text of the hours is made by the admin panel."""
    return [
        {
            "id": str(b.id),
            "name": b.name,
            "address": staff.full_address(b),
            "hours": staff.hours_text(b.hours),
            "phone": b.phone,
            "shelf": b.shelf,
            "pickup": b.pickup,
            "workshop": b.workshop,
        }
        for b in await staff.all_branches(db)
    ]
