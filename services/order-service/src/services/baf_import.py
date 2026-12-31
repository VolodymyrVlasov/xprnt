"""Writing the lists of BAF: clients, suppliers, nomenclature, old orders.

What a person has entered is never replaced. For every record the program remembers what BAF gave the last time: a value
that still equals it follows BAF, any other one was changed here and stays. A row that cannot be written is left out with
a reason, the rest goes on. The preview is the same code without the commit.
"""
import asyncio
import re
import uuid
from collections import Counter
from datetime import datetime, timezone
from typing import Any, AsyncIterator, Callable, Iterable, Optional

from fastapi import HTTPException, Request
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.baf import BafImports, BafLinks, BafOrders
from src.models.client import ClientCompanies, CompanyMembers, ContactPoints, Contacts
from src.models.nomenclature import NomItems
from src.models.office import DictionaryRows
from src.models.stock import StockLines
from src.models.user import Users
from src.schemas.baf import ClientRow, Count, ImportBody, ImportResult, ItemRow, Note, OrderRow, SupplierRow
from src.services import clients, nomenclature as nom, people, stock
from src.services.access import full_name
from src.services.baf_records import Records, Shelf, clear_shelf, dump, shelves
from src.services.office import current_fx, suppliers
from src.services.order_base import cents, money_text
from src.services.staff import KYIV, all_branches, conflict, scope_of, today
from src.services.stock_model import qty_text, round_qty

LISTS = ("clients", "suppliers", "items", "orders")
MAX_NOTES = 1000
# rows between two breathers: the other requests are answered while a large file is worked on
BREATH = 20
MAX_MONEY = 10**10 - 1
MAX_QTY = 10**8
SOURCE = "Імпорт з BAF"
FIELD = {"full_name": "Повна назва", "code": "ЄДРПОУ / ІПН", "iban": "IBAN", "address": "Юридична адреса"}


async def lock(db: AsyncSession) -> None:
    """One import or its cancelling at a time, till the commit."""
    if db.get_bind().dialect.name == "postgresql":
        await db.execute(text("SELECT pg_advisory_xact_lock(hashtext('baf'))"))


CODE = re.compile(r"N-(\d{1,12})")


def _last_number(codes: list) -> int:
    """The highest code the program has made."""
    return max((int(m[1]) for c in codes if c and (m := CODE.fullmatch(c))), default=0)


class _Same:
    """The position a row without a code speaks of."""

    def __init__(self, items: list[NomItems]) -> None:
        self.by_article: dict[str, list[NomItems]] = {}
        self.by_name: dict[str, list[NomItems]] = {}
        self.rows: set[tuple[str, str]] = set()
        for i in items:
            if i.article:
                self.by_article.setdefault(clients.fold(i.article), []).append(i)
            self.by_name.setdefault(clients.fold(i.name), []).append(i)

    def find(self, r: ItemRow, taken: set[int]) -> Optional[NomItems]:
        row = (clients.fold(r.article), clients.fold(r.name))
        if row in self.rows:
            raise Skip("Такий самий рядок уже є у файлі")
        self.rows.add(row)
        found = [i for i in self.by_article.get(row[0], []) if i.id not in taken] if row[0] else []
        if len(found) != 1:
            named = [i for i in found or self.by_name.get(row[1], []) if i.id not in taken and clients.fold(i.name) == row[1]]
            if len(named) > 1 or len(found) > 1 and not named:
                raise Skip("У номенклатурі є кілька таких позицій: впишіть код у рядок")
            found = named
        return found[0] if found else None


class Skip(Exception):
    """The row cannot be written; the text says why."""


def settle(ours: Any, base: Any, theirs: Any) -> tuple[Any, bool]:
    """Ours, the last value from BAF, the new one from BAF → what to keep and whether ours stood against a new one."""
    if theirs in (None, "") or ours == theirs:
        return ours, False
    if ours in (None, "") and base in (None, "") or base not in (None, "") and ours == base:
        return theirs, False
    return ours, theirs != base


def _valid(check: Callable[[str], Any], value: str) -> Any:
    """None — the value is wrong."""
    try:
        return check(value)
    except HTTPException:
        return None


def _shown(v: Any) -> str:
    return "—" if v in (None, "") else str(v)


def _total(lie: Shelf) -> float:
    return sum(v[3] if isinstance(v, list) else v for v in lie.values())


def _branch_of(lie: Shelf) -> Optional[uuid.UUID]:
    """The stock imported before stays in its branch."""
    for key, v in lie.items():
        return uuid.UUID(v[1] if isinstance(v, list) else key.rpartition("|")[2])
    return None


class Progress:
    """Rows taken and rows of the lists, for the one who waits (services/baf_jobs.py)."""

    done = 0
    total = 0


class Importer:
    def __init__(self, db: AsyncSession, user: Users, branch_id: uuid.UUID, progress: Optional[Progress] = None) -> None:
        self.db, self.user, self.branch_id = db, user, branch_id
        self.progress = progress or Progress()
        self.records = Records()
        self.counts = {k: Count() for k in LISTS}
        self.notes: list[Note] = []
        self.totals: Counter[str] = Counter()
        # row of the file → what it became
        self.done: dict[str, tuple[Optional[Contacts], Optional[ClientCompanies]]] = {}
        # clients: id → what to write into the history
        self.history: dict[uuid.UUID, list[str]] = {}
        # a row: whether it is a new client and what it became
        self.written: list[tuple[bool, list[tuple[str, Any]]]] = []

    async def each(self, rows: Iterable) -> AsyncIterator:
        for r in rows:
            yield r
            self.progress.done += 1
            if not self.progress.done % BREATH:
                await asyncio.sleep(0)

    # ---------------------------------------------------------------- the report

    def note(self, list_: str, code: str, title: str, kind: str, text_: str) -> None:
        self.totals[kind] += 1
        if len(self.notes) < MAX_NOTES:
            self.notes.append(Note(list=list_, code=code, title=title, kind=kind, text=text_))

    def skip(self, list_: str, code: str, title: str, why: str) -> None:
        self.counts[list_].skipped += 1
        self.note(list_, code, title, "skipped", why)

    # ---------------------------------------------------------------- what is here already

    async def _links(self) -> None:
        self.links = {(x.kind, x.code): x for x in (await self.db.execute(select(BafLinks))).scalars()}

    def _link(self, kind: str, code: str, ref: str, data: dict[str, Any]) -> None:
        link = self.links.get((kind, code))
        if link:
            self.records.touch("link", link)
            link.ref, link.data = ref, data
            return
        link = self.links[kind, code] = BafLinks(kind=kind, code=code, ref=ref, data=data)
        self.db.add(link)
        self.records.made("link", link)

    async def _load_clients(self) -> None:
        self.contacts = {c.id: c for c in (await self.db.execute(select(Contacts))).scalars()}
        self.companies = {c.id: c for c in (await self.db.execute(select(ClientCompanies))).scalars()}
        self.members = {(m.contact_id, m.company_id): m for m in (await self.db.execute(select(CompanyMembers))).scalars()}
        self.has_main = {m.contact_id for m in self.members.values() if m.is_main and not m.until}
        self.has_main_contact = {m.company_id for m in self.members.values() if m.is_main_contact and not m.until}
        self.by_point: dict[tuple[str, str], Contacts] = {}
        for c in self.contacts.values():
            self._remember(c)
        self.by_code: dict[str, ClientCompanies] = {}
        for c in self.companies.values():
            if c.code and not c.merged_into_id:
                self.by_code.setdefault(c.code, c)

    def _remember(self, c: Contacts) -> None:
        if not c.merged_into_id:
            for p in c.points:
                self.by_point.setdefault((p.kind, p.value), c)

    def _alive(self, kind: str, id_: Any) -> Any:
        """A record joined with another one gives the one that was kept."""
        rows = self.contacts if kind == "contact" else self.companies
        c = rows.get(uuid.UUID(str(id_))) if id_ else None
        return rows.get(c.merged_into_id) if c and c.merged_into_id else c

    def _known(self, kind: str, code: str) -> Any:
        link = self.links.get((kind, code))
        return self._alive(kind, link.ref) if link else None

    # ---------------------------------------------------------------- clients

    async def write_clients(self, rows: list[ClientRow]) -> None:
        await self._load_clients()
        # links of new contacts and companies, written after them: no relationship tells the order of the inserts
        self.joined: list[CompanyMembers] = []
        seen: set[str] = set()
        async for r in self.each(rows):
            person = f"{r.contact.first} {r.contact.last}".strip() if r.contact else ""
            title = (r.company and r.company.name) or person or r.baf_code
            try:
                if not r.baf_code or len(r.baf_code) > 64:
                    raise Skip("Немає коду BAF" if not r.baf_code else "Задовгий код BAF")
                if r.baf_code in seen:
                    raise Skip("Такий код уже є у файлі")
                seen.add(r.baf_code)
                # both or none: a row is checked whole before anything is written
                self._client(r, person, title)
            except Skip as e:
                self.skip("clients", r.baf_code, title, str(e))
        await self.db.flush()
        for m in self.joined:
            self.db.add(m)
            self.records.made("member", m)

    def _client(self, r: ClientRow, person: str, title: str) -> None:
        code = r.baf_code
        target: tuple[Optional[Contacts], Optional[ClientCompanies]] = (None, None)
        if r.merge and r.merge.row:
            if r.merge.row not in self.done:
                raise Skip("Запис, до якого його додають, не імпортовано")
            target = self.done[r.merge.row]
        elif r.merge and r.merge.id:
            target = (self._alive("contact", r.merge.id), None) if r.merge.by == "contact" else (None, self._alive("company", r.merge.id))
            if not any(target):
                raise Skip("Запис, до якого його додають, уже видалено")
        by = r.merge.by if r.merge else None
        contact = self._known("contact", code) or (target[0] if by == "contact" else None)
        company = self._known("company", code) or (target[1] if by == "company" else None)

        points: list[tuple[str, str]] = []
        for phone in r.contact.phones if r.contact else []:
            if not phone:
                continue
            if value := _valid(clients.clean_phone, phone):
                points.append(("phone", value))
            else:
                self.note("clients", code, title, "warning", f"Телефон «{phone}» не розпізнано, його не записано")
        if r.contact and r.contact.email:
            if value := _valid(clients.clean_email, r.contact.email):
                points.append(("email", value))
            else:
                self.note("clients", code, title, "warning", f"E-mail «{r.contact.email}» не розпізнано, його не записано")
        points = list(dict.fromkeys(points))

        new_contact = r.contact is not None and not contact and bool(person) and bool(points)
        new_company = r.company is not None and not company
        if new_company and not r.company.name:
            raise Skip("Немає назви компанії")
        if not (contact or company or new_contact or new_company):
            raise Skip("Немає телефону" if person else "Немає імені контакту")
        if r.contact and person and not contact and not new_contact:
            self.note("clients", code, title, "warning", "Немає телефону: контакт не створено, лише компанію")
        made = new_contact or new_company

        if new_contact:
            contact = self._new_contact(r, person, points, title)
        elif contact and r.contact:
            self._now_client("contact", contact)
            self._fill_contact(contact, code, points, title)
        if new_company:
            company = self._new_company(r, title)
        elif company and r.company:
            self._now_client("company", company)
            self._fill_company(company, r, title)

        if contact and company:
            self._join(contact, company)
        for kind, c in (("contact", contact), ("company", company)):
            if c:
                self._remember_link(kind, c, r, points)
        # whom the orders of this row belong to
        self.done[r.key] = (contact or (target[0] if r.merge else None), company or (target[1] if by == "company" else None))
        for c in (contact, company):
            if c:
                self._note_from_baf(c, "contact" if c is contact else "company", r)
        self.written.append((made and not r.merge, [("contact", contact), ("company", company)]))

    def _now_client(self, kind: str, c: Any) -> None:
        """An employee or a supplier that BAF has among its clients."""
        if not c.is_client:
            self.records.touch(kind, c)
            c.is_client = True

    def _new_contact(self, r: ClientRow, name: str, points: list[tuple[str, str]], title: str) -> Contacts:
        c = Contacts(id=uuid.uuid4(), name=name, points=[], addresses=[])
        c.points = [ContactPoints(kind=k, value=v, position=n) for n, (k, v) in enumerate(points)]
        like = self._alive("contact", r.duplicate_of) or next((self.by_point[p] for p in points if p in self.by_point), None)
        if like:
            c.duplicate_of_id = like.id
            self.note("clients", r.baf_code, title, "warning", f"Схожий на «{like.name}»: буде окремий контакт з позначкою «дубль»")
        clients.index(c)
        self._add("contact", c, self.contacts)
        self._remember(c)
        self.history[c.id] = ["Контакт створено · " + SOURCE]
        return c

    def _new_company(self, r: ClientRow, title: str) -> ClientCompanies:
        c = ClientCompanies(
            id=uuid.uuid4(), name=r.company.name, full_name=r.company.full_name, address=r.company.address, addresses=[], edo=False,
            source=None if r.contact else SOURCE, **{k: self._company_value(r, k, title) for k in ("code", "iban")},
        )
        if c.code and (like := self.by_code.get(c.code)):
            c.duplicate_of_id = like.id
            self.note("clients", r.baf_code, title, "warning", f"Такий ЄДРПОУ / ІПН уже має «{like.name}»: буде окрема компанія з позначкою «дубль»")
        elif c.code:
            self.by_code[c.code] = c
        clients.index(c)
        self._add("company", c, self.companies)
        self.history[c.id] = ["Компанію створено · " + SOURCE]
        return c

    def _add(self, kind: str, c: Any, rows: dict[uuid.UUID, Any]) -> None:
        rows[c.id] = c
        self.db.add(c)
        self.records.made(kind, c)

    def _company_value(self, r: ClientRow, key: str, title: str) -> Optional[str]:
        value = getattr(r.company, key)
        if key not in ("code", "iban") or not value:
            return value or None
        clean = _valid(lambda v: clients.clean_company({key: v})[key], value)
        if not clean:
            self.note("clients", r.baf_code, title, "warning", f"{FIELD[key]} «{value}» з помилкою, його не записано")
        return clean

    def _fill_contact(self, c: Contacts, code: str, points: list[tuple[str, str]], title: str) -> None:
        link = self.links.get(("contact", code))
        gave = {tuple(p) for p in link.data.get("points", [])} if link else set()
        have = {(p.kind, p.value) for p in c.points}
        # given before and not here any more: removed by a person
        new = [p for p in points if p not in have and p not in gave]
        if not new:
            return
        self.records.touch("contact", c)
        c.points = [*c.points, *(ContactPoints(kind=k, value=v, position=len(c.points) + n) for n, (k, v) in enumerate(new))]
        clients.index(c)
        self._remember(c)
        for kind, value in new:
            self._change("clients", code, title, c, clients.POINT_LABEL[kind], "—", value)

    def _change(self, list_: str, code: str, title: str, c: Any, field: str, was: Any, now: Any) -> None:
        line = f"{field}: {_shown(was)} → {_shown(now)}"
        self.note(list_, code, title, "change", line)
        if list_ == "clients":
            self.history.setdefault(c.id, [""]).append(line)

    def _kept(self, list_: str, code: str, title: str, field: str, ours: Any, theirs: Any) -> None:
        self.note(list_, code, title, "kept", f"{field}: лишиться {_shown(ours)}, у BAF {_shown(theirs)}")

    def _fill_company(self, c: ClientCompanies, r: ClientRow, title: str) -> None:
        link = self.links.get(("company", r.baf_code))
        base = link.data if link else {}
        for key, label in FIELD.items():
            theirs, ours = self._company_value(r, key, title), getattr(c, key)
            value, kept = settle(ours, base.get(key), theirs)
            if kept:
                self._kept("clients", r.baf_code, title, label, ours, theirs)
            elif value != ours:
                self.records.touch("company", c)
                setattr(c, key, value)
                self._change("clients", r.baf_code, title, c, label, ours, value)
        clients.index(c)

    def _join(self, contact: Contacts, company: ClientCompanies) -> None:
        if (contact.id, company.id) in self.members:
            # an ended link was ended by a person
            return
        m = CompanyMembers(
            contact_id=contact.id, company_id=company.id, role="контактна особа", since=today(),
            is_main=contact.id not in self.has_main, is_main_contact=company.id not in self.has_main_contact,
        )
        self.members[contact.id, company.id] = m
        self.has_main.add(contact.id)
        self.has_main_contact.add(company.id)
        self.joined.append(m)
        self.history.setdefault(contact.id, [""]).append(f"Привʼязано до компанії «{company.name}»")
        self.history.setdefault(company.id, [""]).append(f"Привʼязано контакт «{contact.name}»")

    def _remember_link(self, kind: str, c: Any, r: ClientRow, points: list[tuple[str, str]]) -> None:
        link = self.links.get((kind, r.baf_code))
        data = dict(link.data) if link else {}
        if kind == "contact":
            old = [tuple(p) for p in data.get("points", [])]
            data["points"] = [list(p) for p in dict.fromkeys([*old, *points])]
        elif r.company:
            for key in FIELD:
                value = getattr(r.company, key)
                if value and (clean := _valid(lambda v, k=key: clients.clean_company({k: v})[k], value) if key in ("code", "iban") else value):
                    data[key] = clean
        if not link or link.data != data or link.ref != str(c.id):
            self._link(kind, r.baf_code, str(c.id), data)

    def _note_from_baf(self, c: Any, kind: str, r: ClientRow) -> None:
        """A client has no field for a note: it goes to the history, once."""
        link = self.links[kind, r.baf_code]
        if r.note and link.data.get("note") != r.note:
            self._link(kind, r.baf_code, link.ref, {**link.data, "note": r.note})
            self.history.setdefault(c.id, [""]).append(f"Примітка в BAF: {r.note}")

    def _count_clients(self, changed: set[tuple[str, str]]) -> None:
        for made, parts in self.written:
            if made:
                self.counts["clients"].created += 1
            elif any(c and (kind, str(c.id)) in changed for kind, c in parts):
                self.counts["clients"].updated += 1
            else:
                self.counts["clients"].same += 1

    # ---------------------------------------------------------------- suppliers

    async def _load_suppliers(self) -> None:
        rows = await suppliers(self.db)
        self.suppliers = {s.name.casefold(): s for s in rows}
        self.supplier_names = {s.id: s.name for s in rows}
        self.position = max((s.position for s in rows), default=-1)

    async def _supplier(self, name: str) -> tuple[Optional[str], bool]:
        """Id and whether it was made now."""
        name = name[:200].strip()
        if not name:
            return None, False
        if known := self.suppliers.get(name.casefold()):
            return known.id, False
        self.position += 1
        s = DictionaryRows(id=f"sp-{uuid.uuid4().hex[:12]}", dictionary="suppliers", name=name, position=self.position)
        self.suppliers[name.casefold()], self.supplier_names[s.id] = s, name
        self.db.add(s)
        # before the position that names it
        await self.db.flush()
        # every supplier has a card, see services/people.py
        self.records.made("company", await people.supplier_card(self.db, s))
        self.records.made("supplier", s)
        return s.id, True

    async def write_suppliers(self, rows: list[SupplierRow]) -> None:
        async for r in self.each(rows):
            id_, made = await self._supplier(r.name)
            if not id_:
                self.skip("suppliers", r.key, r.name, "Немає назви")
            elif made:
                self.counts["suppliers"].created += 1
            else:
                self.counts["suppliers"].same += 1

    # ---------------------------------------------------------------- nomenclature

    async def write_items(self, rows: list[ItemRow]) -> None:
        if not rows:
            return
        await stock.lock(self.db)
        items = await nom.load_items(self.db)
        self.groups = await nom.load_groups(self.db)
        by_id = {str(i.id): i for i in items}
        by_code: dict[str, Optional[NomItems]] = {}
        by_name: dict[str, Optional[NomItems]] = {}
        for i in items:
            if i.baf_code:
                # one code on two positions: a person has to say which one it is
                by_code[i.baf_code] = None if i.baf_code in by_code else i
            else:
                key = clients.fold(i.name)
                by_name[key] = None if key in by_name else i
        lines = {i for i in (await self.db.execute(select(StockLines.item_id).distinct())).scalars()}
        self.shelf = await shelves(self.db, [i.id for i in items])
        seen: set[str] = set()
        touched: list[NomItems] = []
        # rows without a code: what is here is found by the article, then by the name
        here = _Same(items)
        number = _last_number([*(i.baf_code for i in items), *(c for k, c in self.links if k == "item"), *(r.baf_code for r in rows)])
        taken: set[int] = set()
        async for r in self.each(rows):
            try:
                if not r.baf_code:
                    found = here.find(r, taken)
                    if found and found.baf_code:
                        r.baf_code = found.baf_code
                    else:
                        number += 1
                        r.baf_code = f"N-{number:05d}"
                        if found:
                            by_code[r.baf_code] = found
                if len(r.baf_code) > 64:
                    raise Skip("Задовгий код BAF")
                if r.baf_code in seen:
                    raise Skip("Такий код уже є у файлі")
                seen.add(r.baf_code)
                if not 0 <= r.cost <= MAX_QTY or not 0 <= (r.stock or 0) <= MAX_QTY:
                    raise Skip("Перевірте собівартість і залишок")
                item = by_code.get(r.baf_code)
                if r.baf_code in by_code and not item:
                    raise Skip("Цей код BAF мають кілька позицій")
                # the code was changed in the card by a person: the position is still the same
                if not item and (link := self.links.get(("item", r.baf_code))):
                    item = by_id.get(link.ref)
                if item and item.id in taken:
                    raise Skip("Ця позиція вже є в іншому рядку")
                key = clients.fold(r.name)
                if not item and key in by_name:
                    item = by_name[key]
                    if not item:
                        raise Skip("У номенклатурі є кілька позицій з такою назвою: впишіть код BAF у потрібну")
                    self.note("items", r.baf_code, r.name, "warning", "Така назва вже є: код BAF додасться до наявної позиції")
                new = item is None
                if item:
                    by_name.pop(key, None)
                    taken.add(item.id)
                    if await self._fill_item(item, r, item.id in lines):
                        touched.append(item)
                        self.counts["items"].updated += 1
                    else:
                        self.counts["items"].same += 1
                else:
                    item = await self._new_item(r)
                    touched.append(item)
                    self.counts["items"].created += 1
                await self._stock(item, r, item.id in lines, new)
            except Skip as e:
                self.skip("items", r.baf_code, r.name, str(e))
        if touched:
            await nom.reprice(self.db, await current_fx(self.db), touched)

    async def _new_item(self, r: ItemRow) -> NomItems:
        try:
            g = self.groups.get(uuid.UUID(r.group_id))
        except ValueError:
            g = None
        if not g:
            raise Skip("Виберіть групу")
        if not r.name:
            raise Skip("Немає назви")
        if max(r.w, r.h, r.roll_width, r.roll_length_m) > 1_000_000 or min(r.w, r.h, r.roll_width, r.roll_length_m) < 0:
            raise Skip("Перевірте розміри")
        if r.carrier == "roll" and not (r.roll_width and r.roll_length_m):
            raise Skip("Вкажіть ширину й довжину рулону")
        if r.carrier == "sheet" and g.unit == "sheet" and not (r.w and r.h):
            raise Skip("Вкажіть розмір аркуша")
        # kept in the link too, so a value typed into the file later replaces the one made here
        r.article = r.article or r.baf_code
        r.short_name = r.short_name or re.sub(r" г/м².*$", "", r.name)
        i = NomItems(
            group_id=g.id, supplier_id=(await self._supplier(r.supplier))[0], article=r.article, name=r.name,
            short_name=r.short_name, description=r.description, carrier=r.carrier, cost=round(r.cost, 6), currency="UAH",
            # prices, machines and coatings come from the group
            sizes=[{"id": "s0", "w": r.w, "h": r.h}] if r.carrier == "sheet" else [],
            roll_widths=[{"id": f"w{r.roll_width:g}", "width": r.roll_width, "lengthM": r.roll_length_m}] if r.carrier == "roll" else [],
            under_order=False, attributes={}, customer_owned=False, baf_code=r.baf_code,
        )
        self.db.add(i)
        await self.db.flush()
        self.records.made("item", i)
        return i

    def _touch_item(self, i: NomItems) -> None:
        self.records.touch("item", i, self.shelf.get(i.id))

    async def _fill_item(self, i: NomItems, r: ItemRow, moved: bool) -> bool:
        """Cost, supplier, article, short name and description (the stock is in `_stock`); the name, group and sizes stay."""
        link = self.links.get(("item", r.baf_code))
        base = link.data if link else {}
        title, changed = i.name, False
        self._touch_item(i)
        if not i.baf_code:
            i.baf_code, changed = r.baf_code, True
        ours = i.cost if i.currency == "UAH" else f"{i.cost:g} {i.currency}"
        # a position of the client costs nothing
        theirs = None if i.customer_owned or r.cost <= 0 else round(r.cost, 6)
        value, kept = settle(ours or None, base.get("cost"), theirs)
        if kept:
            self._kept("items", r.baf_code, title, "Собівартість", money_text(ours) if i.currency == "UAH" else ours, money_text(theirs))
        elif theirs and value != ours:
            self.note("items", r.baf_code, title, "change", f"Собівартість: {money_text(ours) if ours else '—'} → {money_text(value)}")
            i.cost, i.currency, changed = value, "UAH", True
        value, kept = settle(i.article, base.get("article"), r.article)
        if kept:
            self._kept("items", r.baf_code, title, "Артикул", i.article, r.article)
        elif value != i.article:
            self.note("items", r.baf_code, title, "change", f"Артикул: {_shown(i.article)} → {value}")
            i.article, changed = value, True
        for field, key, label in (("short_name", "shortName", "Коротка назва"), ("description", "description", "Опис")):
            was, given = getattr(i, field), getattr(r, field)
            value, kept = settle(was, base.get(key), given)
            if kept:
                self._kept("items", r.baf_code, title, label, was, given)
            elif value != was:
                self.note("items", r.baf_code, title, "change", f"{label}: {_shown(was)} → {value}")
                setattr(i, field, value)
                changed = True
        mine = self.supplier_names.get(i.supplier_id or "", "")
        value, kept = settle(mine, base.get("supplier"), r.supplier)
        if value.casefold() == mine.casefold():
            pass
        elif kept:
            self._kept("items", r.baf_code, title, "Постачальник", mine, r.supplier)
        else:
            self.note("items", r.baf_code, title, "change", f"Постачальник: {_shown(mine)} → {value}")
            i.supplier_id, changed = (await self._supplier(value))[0], True
        return changed or self._stock_goes(i, r, moved) is not None

    def _size_for(self, i: NomItems, r: ItemRow) -> Optional[str]:
        rows = i.roll_widths if i.carrier == "roll" else i.sizes
        same = [s for s in rows if (s["width"] == r.roll_width if i.carrier == "roll" else {s["w"], s["h"]} == {r.w, r.h})]
        return (same or rows)[0]["id"] if len(rows) == 1 or len(same) == 1 else None

    def _quantity(self, i: NomItems, r: ItemRow) -> Optional[float]:
        g = self.groups[i.group_id]
        if r.stock is None or g.service or g.unit == "op":
            return None
        return round_qty(r.stock, "mp" if i.carrier == "roll" or g.unit == "mp" else "pcs")

    def _stock_goes(self, i: NomItems, r: ItemRow, moved: bool) -> Optional[float]:
        """The new stock, or None when nothing changes: what the documents of «Склад» have counted is not touched."""
        qty = self._quantity(i, r)
        if qty is None:
            return None
        base = (self.links[k].data if (k := ("item", r.baf_code)) in self.links else {}).get("shelf")
        now = self.shelf.get(i.id, {})
        if base is not None and base.get("qty") == qty and base.get("lie") == now:
            return None
        if not qty and not now:
            return None
        if moved or now != ((base or {}).get("lie") or {}) or not self._size_for(i, r):
            return None
        return qty

    async def _stock(self, i: NomItems, r: ItemRow, moved: bool, new: bool) -> None:
        link = self.links.get(("item", r.baf_code))
        data: dict[str, Any] = dict(link.data) if link else {}
        qty = self._quantity(i, r)
        if new:
            goes = qty or None
        else:
            goes = self._stock_goes(i, r, moved)
            if goes is None and qty is not None:
                if data.get("asked") != qty:
                    self._stock_kept(i, r, qty, moved, data.get("shelf"))
                data["asked"] = qty
        if goes is not None:
            lie = self.shelf.get(i.id, {})
            if lie:
                await clear_shelf(self.db, i.id)
            await stock.opening(self.db, i, _branch_of(lie) or self.branch_id, {self._size_for(i, r): goes})
            await self.db.flush()
            self.shelf[i.id] = (await shelves(self.db, [i.id])).get(i.id, {})
            if not new:
                self.note("items", r.baf_code, i.name, "change", f"Залишок: {qty_text(_total(lie))} → {qty_text(goes)}")
        if r.stock is not None and qty is not None and (new or goes is not None):
            data["shelf"] = {"qty": qty, "lie": self.shelf.get(i.id, {})}
        if r.cost > 0:
            data["cost"] = round(r.cost, 6)
        for field, key in (("article", "article"), ("supplier", "supplier"), ("short_name", "shortName"), ("description", "description")):
            if v := getattr(r, field):
                data[key] = v
        if not link or link.data != data or link.ref != str(i.id):
            self._link("item", r.baf_code, str(i.id), data)

    def _stock_kept(self, i: NomItems, r: ItemRow, qty: float, moved: bool, base: Optional[dict]) -> None:
        """Says why the stock of BAF is not written."""
        lie = self.shelf.get(i.id, {})
        total = _total(lie)
        if total == qty:
            return
        if not self._size_for(i, r):
            self.note("items", r.baf_code, i.name, "warning", f"Залишок {qty_text(qty)} не записано: у позиції кілька розмірів, внесіть його у «Складі»")
        elif moved or lie != ((base or {}).get("lie") or {}):
            self.note("items", r.baf_code, i.name, "kept", f"Залишок: лишиться {qty_text(total)}, у BAF {qty_text(qty)}. Його вже веде «Склад»")

    # ---------------------------------------------------------------- old orders

    async def write_orders(self, rows: list[OrderRow]) -> None:
        if not rows:
            return
        known = {(o.number, o.day): o for o in (await self.db.execute(select(BafOrders))).scalars()}
        seen: set[tuple] = set()
        async for r in self.each(rows):
            try:
                at, sums = self._order_values(r)
                # the day of BAF is the local one
                day = at.astimezone(KYIV).date()
                key = (r.number, day)
                if key in seen:
                    raise Skip("Такий номер і дата вже є у файлі")
                contact, company = self._client_of(r)
                old = known.get(key)
                if not (contact or company or (old and (old.contact_id or old.company_id))):
                    raise Skip("Клієнт не імпортується" if r.client.row else "Клієнта не знайдено")
                seen.add(key)
                values = {
                    **sums, "at": at, "state": r.state, "payment": r.payment, "method": r.method, "manager": r.manager,
                    "deadline": r.deadline and r.deadline[:32], "lines": [x.model_dump(by_alias=True) for x in r.lines],
                    "contact_id": contact and contact.id, "company_id": company and company.id,
                }
                if not old:
                    o = BafOrders(id=uuid.uuid4(), number=r.number, day=day, open=r.open, **values)
                    self._search(o)
                    self.db.add(o)
                    self.records.made("order", o)
                    self.counts["orders"].created += 1
                elif self._fill_order(old, r, values):
                    self.counts["orders"].updated += 1
                else:
                    self.counts["orders"].same += 1
            except Skip as e:
                self.skip("orders", r.number, r.date.replace("T", " "), str(e))

    @staticmethod
    def _order_values(r: OrderRow) -> tuple[datetime, dict[str, Any]]:
        if not r.number or len(r.number) > 64:
            raise Skip("Немає номера" if not r.number else "Задовгий номер")
        try:
            at = datetime.fromisoformat(r.date)
        except ValueError:
            raise Skip("Дату не розпізнано")
        if not 1990 <= at.year <= 2100:
            raise Skip("Дату не розпізнано")
        if not 0 <= r.total <= MAX_MONEY or not 0 <= r.paid <= MAX_MONEY:
            raise Skip("Перевірте суму й оплату")
        return at.replace(tzinfo=KYIV).astimezone(timezone.utc), {"total": cents(r.total), "paid": cents(r.paid)}

    def _client_of(self, r: OrderRow) -> tuple[Optional[Contacts], Optional[ClientCompanies]]:
        if r.client.row:
            return self.done.get(r.client.row, (None, None))
        return self._alive("contact", r.client.contact_id), self._alive("company", r.client.company_id)

    @staticmethod
    def _search(o: BafOrders) -> None:
        o.search = clients.fold(" ".join([o.number, o.manager, *(x["name"] for x in o.lines)]))[:20_000]

    def _fill_order(self, o: BafOrders, r: OrderRow, values: dict[str, Any]) -> bool:
        """An old order is only read here, so it follows BAF; what the file does not say stays."""
        self.records.touch("order", o)
        before = dict(self.records.before["order", str(o.id)] or {})
        for k, v in values.items():
            if v not in (None, "", []) and k != "at":
                setattr(o, k, v)
        # a list without the time of the day
        if r.date[11:16] not in ("", "00:00"):
            o.at = values["at"]
        o.open = r.open
        self._search(o)
        now = dump("order", o)
        if now == before:
            return False
        shown = {"total": "Сума", "paid": "Оплачено", "state": "Стан у BAF"}
        text_of = lambda k, v: v or "—" if k == "state" else money_text(v)  # noqa: E731
        lines = [f"{label}: {text_of(k, before[k])} → {text_of(k, now[k])}" for k, label in shown.items() if before[k] != now[k]]
        self.note("orders", o.number, r.date[:10], "change", "; ".join(lines) or "Уточнено дані")
        if o.order_id and before["paid"] != now["paid"]:
            self.note("orders", o.number, r.date[:10], "warning", "Замовлення вже перетворено: оплату в новому замовленні змініть там")
        return True

    # ---------------------------------------------------------------- all together

    async def run(self, b: ImportBody) -> dict[tuple[str, str], tuple[Optional[dict], dict]]:
        await self._links()
        await self.write_clients(b.clients)
        await self.db.flush()
        await self._load_suppliers()
        await self.write_suppliers(b.suppliers)
        await self.db.flush()
        await self.write_items(b.items)
        await self.write_orders(b.orders)
        changed = await self.records.changed(self.db)
        self._count_clients(set(changed))
        return changed

    def write_history(self) -> None:
        for client_id, (head, *lines) in self.history.items():
            clients.log(self.db, self.user, client_id, head or SOURCE, "; ".join(lines))


async def _branch(db: AsyncSession, user: Users, request: Request) -> tuple[uuid.UUID, Optional[str]]:
    id_ = uuid.UUID((await scope_of(db, user, request))[0])
    every = await all_branches(db)
    return id_, next(b.name for b in every if b.id == id_) if len(every) > 1 else None


async def run(
    db: AsyncSession, user: Users, request: Request, b: ImportBody, write: bool, progress: Optional[Progress] = None,
) -> ImportResult:
    """`write` False — a preview: the same work, nothing stays."""
    await lock(db)
    if write and (same := (await db.execute(select(BafImports).where(BafImports.key == b.key))).scalar_one_or_none()):
        if same.undone_at:
            raise conflict("Цей імпорт скасовано. Почніть новий")
        return ImportResult(**same.result)
    branch_id, branch = await _branch(db, user, request)
    if progress:
        progress.total = len(b.clients) + len(b.suppliers) + len(b.items) + len(b.orders)
    work = Importer(db, user, branch_id, progress)
    try:
        changed = await work.run(b)
        result = ImportResult(**work.counts, totals=work.totals, notes=work.notes, branch=branch if b.items else None)
        if not write:
            await db.rollback()
            return result
        result.id = uuid.uuid4()
        db.add(BafImports(
            id=result.id, key=b.key, author_id=user.id, author=full_name(user), files=b.files,
            result=result.model_dump(mode="json", by_alias=True),
        ))
        await db.flush()
        db.add_all(Records.rows(result.id, changed))
        work.write_history()
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise conflict("Дані щойно змінились. Повторіть імпорт")
    return result
