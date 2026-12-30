"""«Аналітика»: every number against an independent count over what the API itself has recorded."""
import random
import uuid
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import pytest
from sqlalchemy import select

from src.dependencies import get_db
from src.main import app
from src.models.chat import ChatIdentities, ChatMessages, Chats
from src.models.constructor import ConstructorProducts
from src.models.money import PaymentRefunds, Receipts
from src.models.order import OrderItems, OrderPayments, Orders
from src.models.staff import Branches, OwnCompanies
from src.services.access import aware
from src.services.staff import KYIV, today
from tests.conftest import PASSWORD, bearer, branch, person
from tests.test_orders import calculator, line, shop  # noqa: F401

DAY = "from=2026-03-10&to=2026-03-10"
MARCH = "from=2026-03-01&to=2026-03-31"
FEBRUARY = "compare_from=2026-02-01&compare_to=2026-02-28"


async def session():
    return await anext(app.dependency_overrides[get_db]())


def at(text: str) -> datetime:
    """In UTC, as the program writes it: SQLite keeps no zone."""
    return datetime.fromisoformat(text).replace(tzinfo=KYIV).astimezone(timezone.utc)


def product(name: str, category: str) -> ConstructorProducts:
    return ConstructorProducts(
        id=uuid.uuid4(), name=name, name_key=name.lower(), category_id=category, template_key="sheet", status="enabled",
        params=[], calculation={}, tech={}, view={}, updated_by="",
    )


class Books:
    """Writes orders and money of any day straight into the base."""

    def __init__(self, db, shop, home):  # noqa: F811
        self.db, self.shop, self.home, self.n = db, shop, home, 0
        self.company = uuid.UUID(shop.company)

    async def order(self, lines, status="successful", channel="telegram", **x) -> Orders:
        """lines: (product id or None, name, qty, price[, discount])"""
        self.n += 1
        discount = Decimal(str(x.pop("discount", 0)))
        items = [
            OrderItems(id=uuid.uuid4(), position=k, product_id=p and str(p), name=name, qty=qty, unit="шт", price=Decimal(str(price)),
                       discount=Decimal(str(rest[0] if rest else 0)))
            for k, (p, name, qty, price, *rest) in enumerate(lines)
        ]
        values = {
            "contact_id": uuid.UUID(self.shop.contact), "contact_name": "Клієнт", "company_id": self.company, "branch_id": self.home,
            "production_branch_id": self.home, "payment_status": "paid", "manager_id": None, "created_at": at("2026-03-01T10:00"), **x,
        }
        o = Orders(
            id=uuid.uuid4(), source="O", number_id=9000 + self.n, number=f"O-{9000 + self.n}", status=status, channel=channel,
            total=sum(i.price - i.discount for i in items) - discount, discount=discount, delivery={"type": "pickup"}, items=items, **values,
        )
        self.db.add(o)
        await self.db.flush()
        return o

    async def pay(self, o, when, amount=None, **x) -> OrderPayments:
        self.n += 1
        p = OrderPayments(
            id=uuid.uuid4(), number=f"НР-T{self.n}", order_id=o.id, company_id=o.company_id, method="bank", at=when,
            amount=o.total if amount is None else Decimal(str(amount)), posting={"author": "", "manual": False}, **x,
        )
        self.db.add(p)
        await self.db.flush()
        return p

    async def back(self, p, when, amount, lines=None):
        self.n += 1
        self.db.add(PaymentRefunds(id=uuid.uuid4(), number=f"ПП-T{self.n}", payment_id=p.id, amount=Decimal(str(amount)), at=when, posting={}))
        if lines:
            self.db.add(Receipts(
                id=uuid.uuid4(), tag=f"t{self.n}", kind="return", state="done", company_id=p.company_id, branch_id=self.home,
                order_id=p.order_id, method="bank", amount=Decimal(str(amount)), at=when, posting={}, manual=False,
                returned=[{"itemId": str(i), "name": "", "quantity": 1, "sum": float(s)} for i, s in lines],
            ))
        await self.db.flush()


@pytest.fixture
async def books(shop):  # noqa: F811
    db = await session()
    home = (await db.execute(select(Branches.id))).scalar_one()
    b = Books(db, shop, home)
    b.card, b.cup = product("Візитки", "cat-sheet"), product("Чашка", "cat-souvenir")
    db.add_all([b.card, b.cup])
    await db.flush()
    yield b
    await db.close()


async def test_definitions_by_hand(shop, books):  # noqa: F811
    b = books
    one = await b.order([(b.card.id, "Візитки", 100, 600), (b.cup.id, "Чашка", 2, 400)], channel="site")
    # 200 in the evening, which in UTC is the day before midnight of Kyiv; the rest next day
    await b.pay(one, at("2026-03-10T00:30"), 200)
    rest = await b.pay(one, at("2026-03-11T11:00"), 800)
    await b.pay(one, at("2026-03-10T12:00"), 999, canceled={"reason": "помилка"})
    # the cup is returned
    await b.back(rest, at("2026-03-12T10:00"), 400, [(one.items[1].id, 400)])
    dead = await b.order([(b.card.id, "Візитки", 1, 100)], status="canceled")
    kept = await b.pay(dead, at("2026-03-10T15:00"), 100)
    await b.back(kept, at("2026-03-10T16:00"), 70)
    await b.order([(None, "Стара робота", 5, 300)], status="pending", payment_status="pending")
    await b.order([(b.card.id, "Візитки", 1, 50)], status="calculation", payment_status="pending")
    await b.order([(b.card.id, "Візитки", 1, 50)], status="canceled", canceled_from="remind", payment_status="pending")
    await b.db.commit()

    day = await shop("GET", f"/analytics/finance?{DAY}&{FEBRUARY}")
    assert day["total"] == {"revenue": 230, "orders": 1, "avg_check": 230, "quote_requests": 0}
    month = await shop("GET", f"/analytics/finance?{MARCH}&{FEBRUARY}")
    assert month["total"] == {"revenue": 630, "orders": 1, "avg_check": 630, "quote_requests": 2}
    assert month["prev"]["revenue"] == 0 and month["by_company"][0]["name"] == "ФОП Тестовий Т. Т."

    points = await shop("GET", f"/analytics/revenue/daily?{MARCH}&group=day")
    assert len(points) == 31 and [(p["revenue"], p["orders"]) for p in points[9:12]] == [(230, 1), (800, 0), (-400, 0)]
    hours = await shop("GET", f"/analytics/revenue/daily?{DAY}&group=hour")
    assert hours[0] == {"date": "2026-03-10T00:00", "revenue": 200, "orders": 1, "plan": None} and len(hours) == 19
    assert sum(p["revenue"] for p in hours) == 230

    top = {r["id"]: r for r in await shop("GET", f"/analytics/categories/top?{MARCH}")}
    assert (top["cat-sheet"]["revenue"], top["cat-souvenir"]["revenue"]) == (630, 0)
    assert (top["cat-sheet"]["qty"], top["cat-sheet"]["pieces"]) == (1, 100)

    # the pending order is a debt of 300 since it was made, the first one had not been paid in full on the 10th
    assert (await shop("GET", "/analytics/finance/monthly?year=2026&to=2026-03-31"))["unpaid"] == {shop.company: 300}
    assert (await shop("GET", "/analytics/finance/monthly?year=2026&to=2026-03-10"))["unpaid"] == {shop.company: 1100}
    # the journal opens the orders that were counted
    async def numbers(q):
        return [o["number"] for o in (await shop("GET", f"/orders/?{q}"))["items"]]
    assert await numbers("paid_from=2026-03-10&paid_to=2026-03-10") == []
    one.manager_id = dead.manager_id = uuid.UUID((await shop("GET", "/users/me"))["id"])
    await b.db.commit()
    assert await numbers("paid_from=2026-03-10&paid_to=2026-03-10") == [one.number]
    assert await numbers("paid_from=2026-03-11&paid_to=2026-03-11") == []
    assert await numbers(f"seller={uuid.uuid4()}") == []


async def test_all_reports_agree_on_a_full_base(shop, books):  # noqa: F811
    """A thousand payments: the API against a plain count over the rows, and the reports against each other."""
    b, rnd = books, random.Random(7)
    other = OwnCompanies(id=uuid.uuid4(), form="tov", name="Друга", tax="general", other_income={"year": 2026, "amount": 0})
    await shop("PUT", "/branches/new", branch())
    far = uuid.UUID(next(x["id"] for x in await shop("GET", "/branches") if x["name"] == "Друга"))
    b.db.add(other)
    await b.db.flush()
    names = [(b.card.id, "Візитки"), (b.cup.id, "Чашка"), (None, "Стара робота")]
    for _ in range(400):
        lines = [(*rnd.choice(names), rnd.randint(1, 500), rnd.randint(1, 300000) / 100) for _ in range(rnd.randint(1, 4))]
        o = await b.order(
            lines, status=rnd.choice(["successful", "execution", "canceled", "pending"]), channel=rnd.choice(["site", "telegram", "email", "offline"]),
            company_id=rnd.choice([b.company, other.id]), branch_id=rnd.choice([b.home, far]), production_branch_id=rnd.choice([b.home, far]),
            created_at=at("2026-01-01T10:00") + timedelta(hours=rnd.randint(0, 24 * 100)),
        )
        for part in rnd.choice([(), (1,), (0.3, 0.7)]):
            when = o.created_at + timedelta(minutes=rnd.randint(0, 60 * 24 * 20))
            p = await b.pay(o, when, (o.total * Decimal(str(part))).quantize(Decimal("0.01")), canceled=rnd.choice([None] * 5 + [{"reason": "x"}]))
            if rnd.random() < 0.2:
                await b.back(p, when + timedelta(days=rnd.randint(0, 20)), (p.amount / 3).quantize(Decimal("0.01")))
    await b.db.commit()

    # the plain count: rows as they are, one by one
    orders = {o.id: o for o in (await b.db.execute(select(Orders))).scalars()}
    payments = {p.id: p for p in (await b.db.execute(select(OrderPayments))).scalars() if p.canceled is None}
    refunds = [r for r in (await b.db.execute(select(PaymentRefunds))).scalars() if r.payment_id in payments]
    kyiv = lambda x: aware(x).astimezone(KYIV).date()  # noqa: E731
    first: dict = {}
    for p in sorted(payments.values(), key=lambda p: aware(p.at)):
        first.setdefault(p.order_id, kyiv(p.at))

    def expected(start: date, end: date, where=lambda o: True):
        money, count = Decimal(0), 0
        for p in payments.values():
            if start <= kyiv(p.at) <= end and where(orders[p.order_id]):
                money += p.amount
        for r in refunds:
            if start <= kyiv(r.at) <= end and where(orders[payments[r.payment_id].order_id]):
                money -= r.amount
        for i, day in first.items():
            count += start <= day <= end and orders[i].status != "canceled" and where(orders[i])
        return float(money), count

    start, end = date(2026, 2, 3), date(2026, 3, 29)
    q = f"from={start}&to={end}"
    for ids, header in ((None, {}), (b.home, {"X-Branch-Id": str(b.home)}), (far, {"X-Branch-Id": str(far)})):
        mine = lambda o: ids is None or o.branch_id == ids  # noqa: B023, E731
        shop.headers = {k: v for k, v in shop.headers.items() if k != "X-Branch-Id"} | header
        money, count = expected(start, end, mine)
        assert count > 20
        f = await shop("GET", f"/analytics/finance?{q}&compare_from=2026-01-01&compare_to=2026-02-02")
        assert (f["total"]["revenue"], f["total"]["orders"]) == (pytest.approx(money), count)
        was = expected(date(2026, 1, 1), date(2026, 2, 2), mine)
        assert (f["prev"]["revenue"], f["prev"]["orders"]) == (pytest.approx(was[0]), was[1])
        for c in f["by_company"]:
            by = expected(start, end, lambda o: mine(o) and str(o.company_id) == c["company_id"])  # noqa: B023
            assert (c["revenue"], c["orders"]) == (pytest.approx(by[0]), by[1])
        days = await shop("GET", f"/analytics/revenue/daily?{q}&group=day")
        for d in days:
            by = expected(date.fromisoformat(d["date"]), date.fromisoformat(d["date"]), mine)
            assert (d["revenue"], d["orders"]) == (pytest.approx(by[0]), by[1])
        channels = await shop("GET", f"/analytics/channels?{q}")
        for c in channels:
            by = expected(start, end, lambda o: mine(o) and o.channel == c["channel"])  # noqa: B023
            assert (c["revenue"], c["orders"]) == (pytest.approx(by[0]), by[1])
        top = await shop("GET", f"/analytics/categories/top?{q}&limit=10&rest=true")
        products = [r for c in top for r in await shop("GET", f"/analytics/categories/{c['id']}/products/top?{q}&limit=100")]
        for rows in (days, channels, top, products):
            assert sum(Decimal(str(r["revenue"])) for r in rows) == Decimal(str(round(money, 2)))
        assert all(c["qty"] <= count for c in top)
        year = await shop("GET", "/analytics/finance/monthly?year=2026&to=2026-12-31")
        months = await shop("GET", "/analytics/revenue/daily?from=2026-01-01&to=2026-12-30&group=month")
        assert len(months) == 12
        for m, point in zip(year["months"], months):
            assert m["month"] == point["date"][:7] and sum(c["revenue"] for c in m["by_company"]) == pytest.approx(point["revenue"])
        two = await shop("GET", f"/analytics/categories/top?{q}&limit=2&rest=true")
        assert len(two) == 2 and two[1]["name"] == "Інше" and sum(r["revenue"] for r in two) == pytest.approx(money)
        # what a client still owes, order by order
        debt = defaultdict(Decimal)
        for o in orders.values():
            if mine(o) and o.status != "canceled":
                debt[str(o.company_id)] += max(Decimal(0), o.total - sum((p.amount for p in payments.values() if p.order_id == o.id), Decimal(0)))
        assert year["unpaid"] == {k: pytest.approx(float(v)) for k, v in debt.items()}


async def test_plan_of_the_month(shop):  # noqa: F811
    assert await shop("GET", "/analytics/plan?month=2026-03") == {"month": "2026-03", "amount": None, "distribution": "even", "history": []}
    plan = await shop("PUT", "/analytics/plan", {"month": "2026-03", "amount": 310000, "distribution": "even"})
    assert (plan["amount"], plan["history"][0]["amount"], len(plan["history"])) == (310000, 310000, 1)
    points = await shop("GET", f"/analytics/revenue/daily?{MARCH}")
    assert {p["plan"] for p in points} == {10000}
    # 22 working days in March 2026, the branch is closed at the weekend
    plan = await shop("PUT", "/analytics/plan", {"month": "2026-03", "amount": 220000, "distribution": "workdays"})
    assert len(plan["history"]) == 2
    points = await shop("GET", f"/analytics/revenue/daily?{MARCH}")
    assert [p["plan"] for p in points[:2]] == [0, 10000] and sum(p["plan"] for p in points) == 220000
    hours = await shop("GET", f"/analytics/revenue/daily?{DAY}&group=hour")
    assert [h["date"][11:13] for h in hours] == [str(h) for h in range(10, 19)] and sum(h["plan"] for h in hours) == pytest.approx(10000, abs=0.1)
    # a month without a plan has none, the year shows the plans of its months
    year = await shop("GET", "/analytics/revenue/daily?from=2026-01-01&to=2026-12-30&group=month")
    assert [p["plan"] for p in year[:4]] == [None, None, 220000, None]
    # the same twice is one change; without a sum the plan is taken away
    assert len((await shop("PUT", "/analytics/plan", {"month": "2026-03", "amount": 220000, "distribution": "workdays"}))["history"]) == 2
    gone = await shop("PUT", "/analytics/plan", {"month": "2026-03", "amount": None, "distribution": "even"})
    assert (gone["amount"], len(gone["history"])) == (None, 3)
    assert {p["plan"] for p in await shop("GET", f"/analytics/revenue/daily?{MARCH}")} == {None}
    for wrong in ({"amount": -5}, {"amount": 0}, {"month": "2026-13"}, {"distribution": "odd"}):
        assert (await shop.no("PUT", "/analytics/plan", {"month": "2026-03", "amount": 5, "distribution": "even", **wrong}))[0] == 422
    # a branch has its own plan
    await shop("PUT", "/branches/new", branch())
    second = next(x["id"] for x in await shop("GET", "/branches") if x["name"] == "Друга")
    await shop("PUT", "/analytics/plan", {"month": "2026-04", "amount": 1000, "distribution": "even"})
    shop.headers = {**shop.headers, "X-Branch-Id": second}
    assert (await shop("GET", "/analytics/plan?month=2026-04"))["amount"] is None


async def test_channels_clients_and_talks(shop, books):  # noqa: F811
    b, now = books, datetime.now(timezone.utc)
    old = await b.order([(None, "А", 1, 100)], channel="site")
    await b.pay(old, now - timedelta(days=60))
    again = await b.order([(None, "А", 1, 150)], channel="telegram", created_at=now)
    await b.pay(again, now)
    fresh = await b.order([(None, "Б", 1, 300)], channel="telegram", contact_id=None, payer_id=uuid.UUID(shop.payer), created_at=now)
    await b.pay(fresh, now)
    before = await b.order([(None, "Б", 1, 300)], channel="telegram")
    await b.pay(before, now - timedelta(days=1))
    for contact in (uuid.UUID(shop.contact), None):
        chat = Chats(id=uuid.uuid4(), contact_id=contact)
        who = ChatIdentities(id=uuid.uuid4(), chat_id=chat.id, channel="telegram", external_id=str(chat.id), address="@x")
        b.db.add(chat)
        await b.db.flush()
        b.db.add(who)
        await b.db.flush()
        b.db.add_all([ChatMessages(chat_id=chat.id, identity_id=who.id, channel="telegram", direction="in", text="?", at=now) for _ in range(2)])
    await b.db.commit()
    day, was = f"from={today()}&to={today()}", today() - timedelta(days=1)
    r = await shop("GET", f"/analytics/channels/weekly?{day}&compare_from={was}&compare_to={was}")
    assert len(r["weeks"]) == 8 and r["weeks"][-1]["telegram"] + r["weeks"][-2]["telegram"] == 3
    # two wrote, one of them has ordered; 450 against 300; the contact had bought before
    assert r["extra"]["telegram"] == {"new_clients": 1, "conversion": 50, "delta": 50.0}
    assert r["extra"]["viber"] == {"new_clients": 0, "conversion": None, "delta": None}


async def test_only_the_admin_sees_money(api, boss, shop):  # noqa: F811
    paths = (
        f"/analytics/finance?{MARCH}&{FEBRUARY}", "/analytics/finance/monthly?year=2026&to=2026-03-31", f"/analytics/revenue/daily?{MARCH}",
        "/analytics/plan?month=2026-03", f"/analytics/categories/top?{MARCH}", f"/analytics/categories/none/products/top?{MARCH}",
        f"/analytics/channels?{MARCH}", f"/analytics/channels/weekly?{MARCH}&{FEBRUARY}",
    )
    for path in paths:
        assert (await api.get(path)).status_code in (401, 403)
        assert (await api.get(path, headers=boss)).status_code == 200
    home = (await shop("GET", "/branches"))[0]["id"]
    for role in ("manager", "prepress", "postpress"):
        e = (await api.put("/employees/new", json=person(role=role, email=f"{role}@test.example", branchId=home), headers=boss)).json()
        token = (await api.post(f"/employees/{e['id']}/link", headers=boss)).json()["token"]
        h = bearer(await api.post("/auth/link/accept", json={"token": token, "password": PASSWORD}))
        for path in paths:
            assert (await api.get(path, headers=h)).status_code == 403
        assert (await api.put("/analytics/plan", json={"month": "2026-03", "amount": 1, "distribution": "even"}, headers=h)).status_code == 403
        ids = [w["id"] for w in (await api.get("/users/me/dashboard", headers=h)).json()["widgets"]]
        assert not {"finance", "revenue", "top", "channels"} & set(ids)
    for wrong in ("from=2026-03-31&to=2026-03-01", "from=x&to=2026-03-01", "to=2026-03-01"):
        assert (await api.get(f"/analytics/channels?{wrong}", headers=boss)).status_code == 422


async def test_dashboard_of_a_person(shop):  # noqa: F811
    start = await shop("GET", "/users/me/dashboard")
    assert [w["id"] for w in start["widgets"]] == ["finance", "revenue", "top", "channels", "schedule", "attention", "orders"]
    mine = {"widgets": [{"id": "orders", "w": 3, "order": 0, "hidden": False, "settings": {}}]}
    assert await shop("PUT", "/users/me/dashboard", mine) == mine == await shop("GET", "/users/me/dashboard")
    assert (await shop.no("PUT", "/users/me/dashboard", {"widgets": mine["widgets"] * 2}))[0] == 422
    assert await shop("DELETE", "/users/me/dashboard") == start == await shop("GET", "/users/me/dashboard")
