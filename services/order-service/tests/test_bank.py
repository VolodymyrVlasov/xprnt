"""«Банк»: statements, allocation, refunds, payouts, connections of the banks. Both banks are played by `Banks`, which
follows their documentation; no request leaves the tests."""
import asyncio
import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import httpx
import pytest

from src.dependencies import get_db
from src.main import app
from src.models.bank import BankOperations
from src.models.money import MoneyConnections
from src.models.order import OrderPayments
from src.services import bank_feed, bank_rules, banks
from src.services.access import utcnow
from src.services.staff import KYIV, today
from tests.conftest import staff_of
from tests.test_cash import by_itself, stored
from tests.test_orders import IBAN, Shop, calculator, line, shop  # noqa: F401

P_KEY, M_KEY = "privat-token-1234", "mono-token-5678"
P_IBAN, M_IBAN = "UA943052990000026100050001037", "UA213223130000026007233566001"
P_SECOND, P_EURO = "UA943052990000026100050002044", "UA943052990000026100050003051"


class Banks:
    def __init__(self):
        self.privat: list[dict] = []
        self.mono: list[dict] = []
        self.asked: list[str] = []
        self.phase, self.fail, self.several = "WRK", None, False
        self.n = 0

    def income(self, amount, purpose, bank="privat", party="ТОВ «Платник»", at=None, doc=None, iban="UA1", **x) -> dict:
        self.n += 1
        at = (at or utcnow()).astimezone(KYIV)
        if bank == "mono":
            row = {"id": f"m{self.n}", "time": int(at.timestamp()), "description": purpose, "amount": round(amount * 100), "hold": False,
                   "balance": 777_00, "counterName": party, "counterIban": iban, "currencyCode": 980, **x}
            self.mono.insert(0, row)
        else:
            row = {"REF": f"REF{self.n}", "REFN": "1", "PR_PR": "r", "FL_REAL": "r", "CCY": "UAH", "TRANTYPE": "C" if amount > 0 else "D",
                   "SUM": f"{abs(amount):.2f}", "OSND": purpose, "AUT_CNTR_NAM": party, "AUT_CNTR_CRF": "12345678", "AUT_CNTR_ACC": iban,
                   "NUM_DOC": doc or str(self.n), "DATE_TIME_DAT_OD_TIM_P": at.strftime("%d.%m.%Y %H:%M:%S"), **x}
            self.privat.append(row)
        return row

    def answer(self, r: httpx.Request) -> httpx.Response:
        self.asked.append(r.url.path)
        if self.fail:
            return httpx.Response(self.fail, json={"errorDescription": "Too many requests"})
        if r.url.host == "acp.privatbank.ua":
            assert r.headers["User-Agent"] == "order-service"
            if r.headers["token"] != P_KEY:
                return httpx.Response(400, json={"status": "ERROR", "code": "VE014", "message": "Bad token format"})
            return httpx.Response(200, json={"status": "SUCCESS", **self._privat(r)})
        assert r.url.host == "api.monobank.ua"
        if r.headers["X-Token"] != M_KEY:
            return httpx.Response(403, json={"errorDescription": "Unknown 'X-Token'"})
        if r.url.path == "/personal/client-info":
            card = {"id": "card", "iban": "UA213223130000026007233569999", "currencyCode": 980, "type": "black", "balance": 5}
            return httpx.Response(200, json={"accounts": [card, {**card, "id": "fop", "iban": M_IBAN, "type": "fop", "balance": 123_45}]})
        _, account, since, till = re.fullmatch(r"/personal/(statement)/(\w+)/(\d+)/(\d+)", r.url.path).groups()
        assert account == "fop" and int(till) - int(since) <= 31 * 86400 + 3600
        return httpx.Response(200, json=[x for x in self.mono if int(since) <= x["time"] <= int(till)][:banks.MONO_ROWS])

    def _privat(self, r: httpx.Request) -> dict:
        path, q = r.url.path.removeprefix("/api/statements/"), r.url.params
        if path == "settings":
            return {"settings": {"phase": self.phase, "work_balance": "N"}}
        assert int(q["limit"]) <= 100
        if path == "balance/interim":
            # the last closed day and today: two rows for an account
            row = {"acc": P_IBAN, "currency": "UAH", "balanceOut": "5000.50", "dpd": "02.01.2026 00:00:00"}
            rows = [row, {**row, "balanceOut": "10", "dpd": "01.01.2026 00:00:00"}]
            if self.several:
                rows += [{**row, "acc": P_SECOND, "balanceOut": "30"}, {**row, "acc": P_EURO, "currency": "EUR", "balanceOut": "120"}]
            return {"exist_next_page": False, "balances": [x for x in rows if q.get("acc") in (None, x["acc"])]}
        assert path == "transactions" and q["acc"] in (P_IBAN, P_SECOND, P_EURO)
        day = lambda s: datetime.strptime(s, "%d-%m-%Y").date()  # noqa: E731
        rows = [x for x in self.privat if x.get("acc", P_IBAN) == q["acc"] and day(q["startDate"]) <= datetime.strptime(x["DATE_TIME_DAT_OD_TIM_P"][:10], "%d.%m.%Y").date() <= day(q["endDate"])]
        n = int(q.get("followId", 0))
        return {"exist_next_page": n + 2 < len(rows), "next_page_id": str(n + 2), "transactions": rows[n:n + 2]}


@pytest.fixture
def both(monkeypatch) -> Banks:
    b, real = Banks(), httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **x: real(**({"transport": httpx.MockTransport(b.answer)} | x)))
    monkeypatch.setattr(banks, "PAUSE", 0)
    monkeypatch.setattr(bank_feed, "MINUTE", timedelta(0))
    return b


@pytest.fixture
async def feed(shop, both):  # noqa: F811
    """The shop with both banks connected and an unpaid order of 1200."""
    shop.settings = f"/payment-settings/{shop.company}"
    day = (today() - timedelta(days=5)).isoformat()
    s = await shop("PUT", f"{shop.settings}/privat", {"key": P_KEY, "name": P_IBAN, "from": day})
    assert s["connections"][shop.company]["privat"] == {
        "state": "on", "keyEnd": "1234", "name": "1037", "test": False, "account": None, "from": day, "error": None,
        "accounts": [{"id": f"{P_IBAN}:UAH", "iban": P_IBAN, "currency": "UAH"}]}
    await shop("PUT", f"{shop.settings}/mono", {"key": M_KEY, "name": "6001", "from": day})

    async def sync():
        async for db in shop_db():
            for c in (await db.execute(bank_feed.select(MoneyConnections))).scalars():
                c.info = {k: v for k, v in c.info.items() if k != "askedAt"}
            await db.commit()
        r = await shop("POST", "/bank/sync")
        return r["added"], r["allocated"], r["confirmed"]

    async def rows(**q):
        return (await shop("GET", "/bank/operations?" + "&".join(f"{k}={v}" for k, v in q.items())))["items"]

    shop.sync, shop.rows = sync, rows
    await shop.order()
    return shop


def shop_db():
    return app.dependency_overrides[get_db]()


async def order_of(s, ref="O-0001"):
    return await s("GET", f"/orders/{ref}")


def test_reads_a_purpose():
    assert bank_rules.numbers_in("Оплата за W 2481, О-0941 та рах. РФ-00231") == ["W-2481", "O-0941", "РФ-00231"]
    assert bank_rules.numbers_in("ПДВ 20% 2481 грн, договір 1234, тел 0441234567") == []
    fees = [bank_rules.fee_in(x) for x in ("оплат: 3, сума 4860,00, комісія 1 072,90", "Комісія банку: 12.5 грн", "за друк")]
    assert fees == [Decimal("1072.90"), Decimal("12.50"), None]


@pytest.mark.parametrize("bank", ["privat", "mono"])
async def test_a_number_of_the_order(feed, both, bank):
    both.income(1200, "Оплата за О 0001", bank)
    assert await feed.sync() == (1, 1, 0)
    o = await order_of(feed)
    # accepted and paid: it went to work by itself
    assert (o["payment_status"], o["status"]) == ("paid", "execution")
    row = (await feed.rows())[0]
    assert (row["state"], row["left"], row["bank"], row["account"], row["companyName"]) == ("done", 0, bank, "1037" if bank == "privat" else "6001", "ФОП Тестовий Т. Т.")
    m = await feed("GET", "/orders/O-0001/money")
    p = m["payments"][0]
    assert (p["posting"]["author"], p["posting"]["manual"], p["operationId"], p["method"]) == ("Система", False, row["id"], "bank")
    # it is loaded once, and there is nothing to take a receipt for
    assert await feed.sync() == (0, 0, 0) and m["missing"] == 0
    assert (await feed.no("POST", f"/payments/{p['id']}/cancel", {"reason": "x"})) == (409, "Оплата є у виписці: скасуйте рознесення в «Банку»")
    view = await feed("GET", f"/bank/operations/{row['id']}")
    assert view["targets"][0] | {"allocation": 0} == {"allocation": 0, "contact": "Клієнт Перший", "status": "execution", "total": 1200}


async def test_waits_for_a_person(feed, both):
    other = await feed("PUT", "/own-companies/new", {
        "form": "fop", "name": "Інший Інший Інший", "code": "", "vatCode": "", "address": "", "director": "", "tax": "single2", "vat": False,
        "retail": True, "otherIncome": {"year": 2026, "amount": 0}, "isDefault": False, "accounts": [{"id": "a", "iban": IBAN, "isMain": True}]})
    await feed.order(items=[line(price=700)], organization_id=other["id"])
    both.income(700, "Оплата О-0002")
    both.income(500, "Оплата О-0001")
    both.income(1200, "за друк", party="Хтось")
    both.income(33, "за друк", party="Платник")
    both.income(44, "за друк", party="Невідомий")
    assert await feed.sync() == (5, 0, 0)
    why = {r["amount"]: r["hint"] and r["hint"]["why"] for r in await feed.rows(tab="new")}
    assert {k: v and v.replace("\xa0", " ") for k, v in why.items()} == {
        700: "інша компанія", 500: "менше за борг на 700,00 ₴", 1200: "сума збігається", 33: None, 44: None}
    assert (await feed("GET", "/bank/operations/new/count")) == {"count": 5}
    # a short transfer is allocated by a person, the rest is paid with the next one
    short = next(r for r in await feed.rows() if r["amount"] == 500)
    t = await feed("GET", f"/bank/targets?operationId={short['id']}")
    assert [(x["number"], x["due"], x["same"]) for x in t] == [("O-0001", 1200, False), ("O-0002", 700, False)]
    await feed("POST", f"/bank/operations/{short['id']}/allocate", {"items": [{"id": t[0]["id"], "amount": 500}]})
    m = await feed("GET", "/orders/O-0001/money")
    assert (m["due"], (await order_of(feed))["payment_status"]) == (700, "pending")
    both.income(700, "доплата О-0001")
    assert await feed.sync() == (1, 1, 0)
    assert (await order_of(feed))["payment_status"] == "paid"


async def test_income_by_hand_is_confirmed(feed, both):
    o = await order_of(feed)
    form = {"key": "k", "companyId": feed.company, "service": "privat", "targetId": o["id"], "amount": 1200, "at": utcnow().isoformat(), "documentNo": "55", "party": ""}
    op = await feed("POST", "/bank/operations", form, 201)
    assert (op["state"], op["manual"]["manual"], op["party"]) == ("done", True, "—")
    assert (await feed("POST", "/bank/operations", form, 201))["id"] == op["id"]
    assert "уже є в «Банку»" in (await feed.no("POST", "/bank/operations", {**form, "key": "z"}))[1]
    both.income(1200, "Оплата за О-0001", doc="55")
    assert await feed.sync() == (0, 0, 1)
    rows = await feed.rows()
    p = (await feed("GET", "/orders/O-0001/money"))["payments"]
    assert (len(rows), rows[0]["party"], rows[0]["id"], len(p), bool(p[0]["confirmedAt"])) == (1, "ТОВ «Платник»", op["id"], 1, True)
    assert await feed.sync() == (0, 0, 0)


async def test_mono_has_no_document_number(feed, both):
    ids = [(await feed.order())["id"], (await order_of(feed))["id"]]
    for n, i in enumerate(ids):
        form = {"companyId": feed.company, "service": "mono", "targetId": i, "amount": 1200, "at": utcnow().isoformat(), "documentNo": f"д{n}"}
        await feed("POST", "/bank/operations", form, 201)
    # two alike: only the number of the order tells which one it is
    both.income(1200, "О-0002", "mono")
    assert await feed.sync() == (0, 0, 1)
    row = next(r for r in await feed.rows() if r["purpose"] == "О-0002")
    assert row["allocations"][0]["number"] == "O-0002" and row["documentNo"] == "д0"
    both.income(1200, "за друк", "mono")
    assert await feed.sync() == (0, 0, 1) and len(await stored(BankOperations)) == 2


async def test_a_transfer_posted_in_the_order(feed, both):
    pay = {"method": "bank", "amount": 1200}
    await feed("POST", "/orders/O-0001/payments", pay, 201)
    both.income(1200, "Оплата О-0001")
    assert await feed.sync() == (1, 1, 0)
    await feed.order()
    await feed("POST", "/orders/O-0002/payments", pay, 201)
    both.income(1200, "за друк", party="Хтось")
    assert await feed.sync() == (1, 0, 0)
    row = (await feed.rows(tab="new"))[0]
    assert (row["hint"]["number"], row["hint"]["why"]) == ("O-0002", "внесено вручну")
    await feed("POST", f"/bank/operations/{row['id']}/allocate", {"items": [{"id": row["hint"]["id"], "amount": 1200}]})
    for ref in ("O-0001", "O-0002"):
        p = (await feed("GET", f"/orders/{ref}/money"))["payments"]
        assert len(p) == 1 and p[0]["operationId"] and p[0]["confirmedAt"] and p[0]["posting"]["manual"]


async def test_several_orders_the_rest_is_returned(feed, both):
    await feed.order(items=[line(price=700)])
    both.income(1970, "за друк", party="Хтось", iban="UA 77")
    await feed.sync()
    a, b = [(await order_of(feed, r))["id"] for r in ("O-0001", "O-0002")]
    url = f"/bank/operations/{(await feed.rows())[0]['id']}"
    no = lambda *items: feed.no("POST", f"{url}/allocate", {"items": [{"id": i, "amount": x} for i, x in items]})  # noqa: E731
    assert (await no((a, 1300)))[1].replace("\xa0", " ") == "O-0001: до сплати 1 200,00 ₴"
    assert (await no((a, 1200), (b, 700.5)))[0] == 422
    assert (await no((a, 1), ("O-0001", 1)))[1] == "O-0001 вибрано двічі"
    assert "Нерознесено лише" in (await no((a, 1971)))[1] and (await no())[1] == "Виберіть замовлення"
    assert (await feed("GET", "/orders/O-0001/money"))["payments"] == []
    view = await feed("POST", f"{url}/allocate", {"items": [{"id": a, "amount": 1200}, {"id": b, "amount": 700}]})
    assert (view["state"], view["left"], len(view["targets"])) == ("over", 70, 2)
    back = {"amount": 70, "iban": "UA77", "purpose": "Переплата", "reason": "Переплата"}
    assert "Повернути можна до" in (await feed.no("POST", f"{url}/refund", {**back, "amount": 71}))[1]
    assert (await feed("POST", f"{url}/refund", back))["state"] == "done"
    # the transfer signed in the bank is that refund, the next one is an expense
    both.income(-70, "Переплата", iban="UA77")
    both.income(-70, "Папір", iban="UA77")
    assert await feed.sync() == (2, 0, 0)
    assert sorted(r["kind"] for r in await feed.rows(tab="out")) == ["expense", "refund"]


async def test_a_canceled_allocation(feed, both):
    both.income(1200, "О-0001")
    await feed.sync()
    url = f"/bank/operations/{(await feed.rows())[0]['id']}"
    assert (await feed.no("POST", f"{url}/unallocate", {"reason": ""})) == (422, "Вкажіть причину")
    view = await feed("POST", f"{url}/unallocate", {"reason": "Не той клієнт"})
    assert (view["state"], view["allocations"], view["hint"]["why"]) == ("new", [], "номер у призначенні")
    assert ((await order_of(feed))["status"], (await feed("GET", "/orders/O-0001/money"))["payments"][0]["canceled"]["reason"]) == ("pending", "Не той клієнт")
    # the operation is not allocated once more by itself
    assert await feed.sync() == (0, 0, 0)


async def test_journal_and_accounts(feed, both, api, boss):
    both.income(1200, "О-0001")
    both.income(-300, "Оренда", party="Орендар")
    both.income(55, "за друк", "mono", party="Хтось")
    await feed.sync()
    n = lambda **q: feed.rows(**q)  # noqa: E731
    counts = [len(await n(**q)) for q in (
        {"tab": "in"}, {"tab": "out"}, {"tab": "new"}, {"accounts": f"{feed.company}:mono"}, {"states": "expense"}, {"by": "manual"},
        {"q": "o-0001"}, {"q": "Оренда"}, {"min": 100}, {"min": 100, "max": 500}, {"from": today().isoformat()}, {"to": "2020-01-01"}, {"accounts": "none"})]
    assert counts == [2, 1, 1, 1, 1, 0, 1, 1, 2, 1, 3, 0, 0]
    a = await feed("GET", "/bank/accounts")
    assert [(x["bank"], x["account"], x["sums"]) for x in a] == [
        ("privat", "1037", {"in": 1200, "out": -300, "balance": 5000.5}), ("mono", "6001", {"in": 55, "out": 0, "balance": 777})]
    _, manager = await staff_of(api, boss, "manager")
    m = Shop(api, manager)
    assert all("sums" not in x for x in await m("GET", "/bank/accounts")) and len(await m("GET", "/bank/targets")) == 0
    _, printer = await staff_of(api, boss, "postpress")
    assert (await Shop(api, printer).no("GET", "/bank/operations"))[0] == 403


async def test_privat_rows_of_two_days_are_one_account(both):
    for name in (P_IBAN, "UA94 305299 00000 26100050001037", "1037"):
        a = await banks.account_of("privat", P_KEY, name)
        assert (a.iban, a.balance) == (P_IBAN, Decimal("5000.50"))


async def test_several_accounts_and_a_currency(feed, both):
    both.several, url, day = True, f"{feed.settings}/privat", (today() - timedelta(days=5)).isoformat()
    listed = (await feed("POST", f"{url}/accounts", {}))["accounts"]
    assert [(a["currency"], a["iban"], a["balance"]) for a in listed] == [("UAH", P_IBAN, 5000.5), ("UAH", P_SECOND, 30), ("EUR", P_EURO, 120)]
    assert (await feed.no("PUT", url, {"accounts": ["UA1:UAH"], "from": day}))[0] == 422

    s = await feed("PUT", url, {"accounts": [a["id"] for a in listed], "from": day})
    mine = s["connections"][feed.company]["privat"]
    assert (mine["name"], [a["currency"] for a in mine["accounts"]]) == ("1037, 2044, 3051", ["UAH", "UAH", "EUR"])

    # a transfer between two own accounts has one id of the bank on both sides
    both.income(-700, "Між своїми", acc=P_IBAN, REF="OWN")
    both.income(700, "Між своїми", acc=P_SECOND, REF="OWN", REFN="1")
    both.privat[-2]["REFN"] = "1"
    both.income(100, "Оплата О-0001", acc=P_EURO, CCY="EUR", SUM_E="4500.00")
    await feed.sync()
    got = {(x["account"], x["currency"], x["amount"], x["foreignAmount"]) for x in await feed.rows()}
    assert got == {("1037", "UAH", -700, None), ("2044", "UAH", 700, None), ("3051", "EUR", 4500, 100)}
    euro = next(x for x in await feed.rows() if x["currency"] == "EUR")
    # the number of the order is in the purpose, but money in a currency waits for a person
    assert (euro["state"], euro["hint"], euro["allocations"]) == ("new", None, [])
    mine = next(x for x in await feed("GET", "/bank/accounts") if x["bank"] == "privat")
    assert mine["sums"] == {"in": 5200, "out": -700, "balance": 5030.5, "foreign": [{"currency": "EUR", "balance": 120}]}
    # asked again: nothing is loaded twice
    assert await feed.sync() == (0, 0, 0)


async def test_connections(feed, both):
    url, day = f"{feed.settings}/privat", today().isoformat()
    no = lambda path=url, **x: feed.no("PUT", path, {"name": "1037", "from": day, **x})  # noqa: E731
    assert await no(key="wrong-token") == (422, "ПриватБанк не приймає токен")
    assert await no(name="9999") == (422, "Гривневого рахунку з такими цифрами немає")
    assert await no(**{"from": None}) == (422, "Вкажіть, з якого дня завантажувати виписку")
    assert await no(f"{feed.settings}/mono", name="9999") == (422, "Це особиста картка, а не рахунок ФОП")
    both.fail = 429
    assert (await feed("POST", f"{url}/check", {"name": "1037", "from": day})) == {"ok": False, "text": "ПриватБанк просить зачекати хвилину"}
    # a bank that asks to wait is not a broken connection; one that does not answer is
    assert await feed.sync() == (0, 0, 0)
    assert {c["state"] for c in (await feed("GET", "/payment-settings"))["connections"][feed.company].values()} == {"on"}
    both.fail = 500
    await feed.sync()
    states = {m["id"]: m["state"] for m in await feed("GET", "/modules")}
    assert (states["privat"], states["mono"]) == ("silent", "silent")
    both.fail = None
    await feed("DELETE", url)
    assert list((await feed("GET", "/payment-settings"))["connections"][feed.company]) == ["mono"]


async def test_a_long_statement_by_parts(feed, both, monkeypatch):
    monkeypatch.setattr(banks, "MONO_ROWS", 3)
    old = today() - timedelta(days=70)
    await feed("PUT", f"{feed.settings}/mono", {"name": "6001", "from": old.isoformat()})
    for d in range(70, 0, -10):
        for k in range(4 if d == 70 else 1):
            both.income(1, "x", "mono", at=datetime.now(timezone.utc) - timedelta(days=d, minutes=-k))
    for _ in range(8):
        await feed.sync()
    ops = [o for o in await stored(BankOperations)]
    assert len(ops) == len({o.external_id for o in ops}) == 10
    # nothing is asked for before its time
    n = len(both.asked)
    monkeypatch.setattr(bank_feed, "MINUTE", timedelta(minutes=1))
    await by_itself(bank_feed.poll)
    assert len(both.asked) == n


async def test_payouts(feed, both):
    """The money of LiqPay is not a payment of a client."""
    async for db in shop_db():
        db.add(MoneyConnections(company_id=uuid.UUID(feed.company), service="liqpay", branch="", name="pub", account="privat", info={}))
        await db.commit()
    yesterday = datetime.now(timezone.utc) - timedelta(days=1)
    await feed("POST", "/orders/O-0001/payments", {"method": "liqpay", "amount": 1200, "externalId": "t", "at": yesterday.isoformat()}, 201)
    both.income(1182, f"Відшкодування за {yesterday.astimezone(KYIV):%d.%m.%Y}", party="LiqPay")
    both.income(500, "Відшкодування", "mono", party="LiqPay")
    assert await feed.sync() == (2, 0, 0)
    a, b = sorted(await feed.rows(), key=lambda r: -r["amount"])
    assert (a["kind"], b["kind"]) == ("payout", "income")
    assert a["payout"] == {"service": "liqpay", "day": yesterday.astimezone(KYIV).date().isoformat(), "count": 1, "gross": 1200, "fee": 18, "gap": 0}
    view = await feed("GET", f"/bank/operations/{a['id']}")
    assert (view["payout"]["payments"][0]["orderNumber"], view["payout"]["payments"][0]["fee"]) == ("O-0001", 18)
    assert (await feed.no("DELETE", f"{feed.settings}/privat")) == (409, "На рахунок ПриватБанк приходять виплати LiqPay")
    assert len(await stored(OrderPayments)) == 1


@pytest.mark.skipif(not os.getenv("TEST_DB_URL"), reason="locks of the rows need PostgreSQL")
async def test_everything_at_once(feed, both):
    """Two people press «Оновити», the worker does the same, somebody pays the order by hand."""
    both.income(1200, "О-0001")
    both.income(1200, "за друк", party="Хтось")
    pay = feed.api.post("/orders/O-0001/payments", json={"method": "cash", "amount": 1200}, headers=feed.headers)
    syncs = [feed.api.post("/bank/sync", headers=feed.headers) for _ in range(4)]
    answers = await asyncio.gather(*syncs, by_itself(bank_feed.poll), pay)
    assert {r.status_code for r in answers if r} <= {200, 201, 409}
    await feed.sync()
    assert len(await stored(BankOperations)) == 2 and (await feed("GET", "/orders/O-0001/money"))["received"] == 1200
    await feed.order()
    order = (await order_of(feed, "O-0002"))["id"]
    op = next(r for r in await feed.rows() if r["purpose"] == "за друк")
    body = {"items": [{"id": order, "amount": 1200}]}
    twice = await asyncio.gather(*(feed.api.post(f"/bank/operations/{op['id']}/allocate", json=body, headers=feed.headers) for _ in range(4)))
    assert sorted(r.status_code for r in twice) == [200, 422, 422, 422]
    assert len((await feed("GET", "/orders/O-0002/money"))["payments"]) == 1
