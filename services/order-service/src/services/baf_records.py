"""Records an import has touched, as they were and as it left them: what is needed to cancel it exactly."""
import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any, Iterable, Iterator, Optional

from sqlalchemy import delete, inspect, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.baf import BafImportRows, BafLinks, BafOrders
from src.models.client import ClientCompanies, CompanyMembers, ContactPoints, Contacts
from src.models.nomenclature import NomItems
from src.models.office import DictionaryRows
from src.models.stock import StockBalances, StockRolls
from src.services.access import aware

# in the order they may be deleted in: each one may refer to the next ones
MODEL: dict[str, Any] = {
    "order": BafOrders, "link": BafLinks, "member": CompanyMembers, "item": NomItems, "contact": Contacts, "company": ClientCompanies,
    "supplier": DictionaryRows,
}
# follows from the rest or is not a change made by a person
SKIP = {"created_at", "updated_at", "name_key", "search", "duplicate_of_id"}
CHUNK = 5000

Shelf = dict[str, Any]


def chunks(ids: Iterable[Any]) -> Iterator[list[Any]]:
    """PostgreSQL takes up to 32 767 values in a query."""
    ids = list(ids)
    for i in range(0, len(ids), CHUNK):
        yield ids[i : i + CHUNK]


def _plain(v: Any) -> Any:
    if isinstance(v, uuid.UUID):
        return str(v)
    if isinstance(v, datetime):
        return aware(v).astimezone(timezone.utc).isoformat()
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, Decimal):
        return f"{v:.2f}"
    return round(v, 6) if isinstance(v, float) else v


def _typed(type_: type, v: Any) -> Any:
    if v is None:
        return None
    if type_ in (datetime, date):
        return type_.fromisoformat(v)
    return type_(v) if type_ in (uuid.UUID, Decimal) else v


def _columns(model: Any) -> list[tuple[str, type]]:
    out = []
    for a in inspect(model).column_attrs:
        if a.key in SKIP:
            continue
        try:
            type_ = a.columns[0].type.python_type
        except NotImplementedError:
            type_ = object
        out.append((a.key, type_))
    return out


COLUMNS = {kind: _columns(model) for kind, model in MODEL.items()}


def ref_of(kind: str, x: Any) -> str:
    return "|".join(str(v) for v in inspect(MODEL[kind]).primary_key_from_instance(x))


def key_of(kind: str, ref: str) -> tuple:
    """The primary key back from its text: only the last part may have the separator in itself."""
    columns = inspect(MODEL[kind]).primary_key
    parts = ref.split("|", len(columns) - 1)
    return tuple(int(p) if c.type.python_type is int else _typed(c.type.python_type, p) for c, p in zip(columns, parts))


def dump(kind: str, x: Any, shelf: Optional[Shelf] = None) -> dict[str, Any]:
    out = {k: _plain(getattr(x, k)) for k, _ in COLUMNS[kind]}
    if kind == "contact":
        out["points"] = [[p.kind, p.value] for p in sorted(x.points, key=lambda p: p.position)]
    if kind == "item":
        out["shelf"] = shelf or {}
    return out


def restore(kind: str, x: Any, data: dict[str, Any]) -> None:
    """All but the shelf of a position, see `put_shelf`."""
    for k, type_ in COLUMNS[kind]:
        # a column added after that import keeps its value
        if k in data:
            setattr(x, k, _typed(type_, data[k]))
    if kind == "contact":
        old = {(p.kind, p.value): p for p in x.points}
        x.points = [old.get((k, v)) or ContactPoints(kind=k, value=v) for k, v in data["points"]]
        for n, p in enumerate(x.points):
            p.position = n


# ---------------------------------------------------------------- what lies on the shelves

async def shelves(db: AsyncSession, item_ids: Iterable[int]) -> dict[int, Shelf]:
    out: dict[int, Shelf] = {}
    for ids in chunks(item_ids):
        q = select(StockBalances).where(StockBalances.item_id.in_(ids), StockBalances.qty != 0)
        for b in (await db.execute(q.execution_options(populate_existing=True))).scalars():
            out.setdefault(b.item_id, {})[f"{b.size_id}|{b.branch_id}"] = float(b.qty)
        q = select(StockRolls).where(StockRolls.item_id.in_(ids))
        for r in (await db.execute(q.execution_options(populate_existing=True))).scalars():
            out.setdefault(r.item_id, {})[r.number] = [
                r.size_id, str(r.branch_id), float(r.length_m), float(r.rest_mp), r.status, _plain(r.opened_at), r.in_transit,
            ]
    return {i: dict(sorted(s.items())) for i, s in out.items()}


async def clear_shelf(db: AsyncSession, item_id: int) -> None:
    for model in (StockBalances, StockRolls):
        await db.execute(delete(model).where(model.item_id == item_id).execution_options(synchronize_session="fetch"))


async def put_shelf(db: AsyncSession, item_id: int, shelf: Shelf) -> None:
    await clear_shelf(db, item_id)
    for key, v in shelf.items():
        if isinstance(v, list):
            size_id, branch_id, length, rest, status, opened, transit = v
            db.add(StockRolls(
                number=key, item_id=item_id, size_id=size_id, branch_id=uuid.UUID(branch_id), length_m=length, rest_mp=rest,
                status=status, opened_at=_typed(date, opened), in_transit=transit,
            ))
        else:
            size_id, _, branch_id = key.rpartition("|")
            db.add(StockBalances(item_id=item_id, size_id=size_id, branch_id=uuid.UUID(branch_id), qty=v))


# ---------------------------------------------------------------- the journal of one import

class Records:
    """Tell it about every record before it is changed and after it is made."""

    def __init__(self) -> None:
        self.objects: dict[tuple[str, str], Any] = {}
        self.before: dict[tuple[str, str], Optional[dict]] = {}

    def made(self, kind: str, x: Any) -> None:
        self.objects[key := (kind, ref_of(kind, x))] = x
        self.before[key] = None

    def touch(self, kind: str, x: Any, shelf: Optional[Shelf] = None) -> None:
        key = (kind, ref_of(kind, x))
        if key not in self.objects:
            self.objects[key], self.before[key] = x, dump(kind, x, shelf)

    async def changed(self, db: AsyncSession) -> dict[tuple[str, str], tuple[Optional[dict], dict]]:
        """(kind, ref) → before and after, without what has stayed the same."""
        await db.flush()
        lie = await shelves(db, [x.id for (kind, _), x in self.objects.items() if kind == "item"])
        out = {}
        for key, x in self.objects.items():
            after = dump(key[0], x, lie.get(x.id) if key[0] == "item" else None)
            if self.before[key] != after:
                out[key] = (self.before[key], after)
        return out

    @staticmethod
    def rows(import_id: uuid.UUID, changed: dict[tuple[str, str], tuple[Optional[dict], dict]]) -> list[BafImportRows]:
        return [BafImportRows(import_id=import_id, kind=k, ref=ref, before=was, after=now) for (k, ref), (was, now) in changed.items()]
