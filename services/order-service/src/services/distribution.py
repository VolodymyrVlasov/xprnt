"""«Розподіл коштів»: who pays what, what is left for the partners and who sends how much to whom.

Plain functions over dicts of the API, without the database. The same rules are in admin-v2
features/distribution/calc.ts, which counts while the person types; both are checked by
tests/data/distribution_vectors.json. Inside everything is in whole kopiykas, so the sums always meet.
"""
from typing import Any, Optional

Json = dict[str, Any]
NBSP = "\u00a0"


def kop(x: Optional[float]) -> int:
    return round((x or 0) * 100)


def uah(k: int) -> float | int:
    return k // 100 if k % 100 == 0 else k / 100


def text(k: int) -> str:
    """570050 → «5 700,50 ₴»"""
    whole = f"{k // 100:,}".replace(",", NBSP)
    return f"{whole}{f',{k % 100:02d}' if k % 100 else ''}{NBSP}₴"


def payouts_of(d: Json, free: int) -> list[int]:
    """Automatic ones are rounded down; next to fixed ones they get no more than those leave."""
    step = kop(d["step"])
    share = {p["id"]: round(p["share"] * 100) for p in d["partners"]}
    fixed = sum(kop(p["amount"]) for p in d["payouts"] if p["mode"] == "fixed")
    autos = sum(share.get(p["partnerId"], 0) for p in d["payouts"] if p["mode"] == "auto")
    out = []
    for p in d["payouts"]:
        if p["mode"] == "fixed":
            out.append(kop(p["amount"]))
            continue
        s = share.get(p["partnerId"], 0)
        by_share = free * s // 10000
        by_rest = max(free - fixed, 0) * s // autos if autos else 0
        out.append(max(min(by_share, by_rest), 0) // step * step)
    return out


def calculate(d: Json) -> Json:
    errors: list[str] = []
    warnings: list[str] = []
    partners = [p["id"] for p in d["partners"]]
    name = {p["id"]: p["name"] for p in d["partners"]}
    accounts = {a["id"]: a for a in d["accounts"]}
    own = [a for a in d["accounts"] if a["inTotal"]]

    if not partners:
        errors.append("Додайте партнерів")
    elif sum(round(p["share"] * 100) for p in d["partners"]) != 10000:
        errors.append("Частки партнерів мають давати 100 %")
    empty = [a["name"] for a in own if a["balance"] is None]
    if empty:
        warnings.append(f"Не вказано баланс: {', '.join(empty)}. Пораховано як 0")

    # ---- what has to be paid
    fallback = d["defaultPayerId"] if d["defaultPayerId"] in name else partners[0] if partners else None
    rows: list[Json] = []
    unnamed = []
    for p in d["payments"]:
        payer = p["payerId"] if p["payerId"] in name else None
        if payer is None:
            payer = fallback
            if kop(p["amount"]):
                unnamed.append(p["title"])
        account = accounts.get(p["accountId"])
        if account and not (account["inTotal"] and account["partnerId"] == payer):
            errors.append(f"«{p['title']}»: рахунок «{account['name']}» не підходить платнику")
            account = None
        if p["paid"] and kop(p["amount"]) and not account:
            errors.append(f"«{p['title']}»: вкажіть, з якого рахунку оплачено")
        rows.append({"key": p["id"], "id": p["id"], "title": p["title"], "amount": kop(p["amount"]), "payer": payer, "account": account and account["id"],
                     "paid": p["paid"], "target": p["targetAccountId"] if p["category"] == "reserve_topup" else None, "sources": []})
        if p["category"] == "reserve_topup" and kop(p["amount"]) and p["targetAccountId"] not in accounts:
            warnings.append(f"«{p['title']}»: не вказано резервний рахунок")
    if unnamed:
        warnings.append(f"Не вказано платника: {', '.join(f'«{t}»' for t in unnamed)}. Платить {name.get(fallback, '—')}")

    total = sum(kop(a["balance"]) for a in own)
    fixed = sum(r["amount"] for r in rows)
    free = total - fixed
    pays = payouts_of(d, free) if free >= 0 else [0] * len(d["payouts"])
    rest = free - sum(pays)
    deficit = max(-rest, 0)
    rest = max(rest, 0)
    if not deficit and not sum(pays) and any(p["mode"] == "auto" for p in d["payouts"]):
        warnings.append("Вільних коштів менше за крок заокруглення: виплати партнерам 0")

    # ---- the rest may go to a loan, not more than is left to pay
    loans = {p["id"]: p["loan"] for p in d["payments"]}
    if rest and d["remainder"]["kind"] == "loan":
        row = next((r for r in rows if r["id"] == d["remainder"]["paymentId"] and not r["paid"]), None)
        if row:
            debt = (loans[row["id"]] or {}).get("remaining")
            extra = rest if debt is None else min(rest, max(kop(debt) - row["amount"], 0))
            row["amount"] += extra
            rest -= extra
        else:
            warnings.append("Не вибрано кредит, на який піде залишок")
    for r in rows:
        debt = (loans[r["id"]] or {}).get("remaining")
        if debt is not None and r["amount"] > kop(debt):
            warnings.append(f"«{r['title']}»: платіж більший за борг {text(kop(debt))}")

    # ---- what has already gone
    have = {a["id"]: kop(a["balance"]) for a in own}
    for r in rows:
        if r["paid"] and r["account"]:
            have[r["account"]] -= r["amount"]
            if r["amount"]:
                r["sources"].append({"accountId": r["account"], "amount": r["amount"], "toPartnerId": None})
    minus = [a["id"] for a in own if have[a["id"]] < 0]
    for i in minus:
        errors.append(f"«{accounts[i]['name']}»: оплачено на {text(-have[i])} більше, ніж було на рахунку")

    # ---- between the partners: as few transfers as possible, from bigger sums to smaller ones
    outs = [{"key": f"out:{p['partnerId']}", "id": p["partnerId"], "amount": a, "payer": p["partnerId"], "account": None, "sources": []} for p, a in zip(d["payouts"], pays)]
    due = [r for r in [*outs, *rows] if r["amount"] and not r.get("paid")]
    of = {p: [a["id"] for a in own if a["partnerId"] == p] for p in partners}
    delta = {p: sum(have[a] for a in of[p]) - sum(r["amount"] for r in due if r["payer"] == p) for p in partners}
    gives = sorted(([p, x] for p, x in delta.items() if x > 0), key=lambda x: -x[1])
    takes = sorted(([p, -x] for p, x in delta.items() if x < 0), key=lambda x: -x[1])
    transfers: list[Json] = []
    while gives and takes:
        n = min(gives[0][1], takes[0][1])
        transfers.append({"from": gives[0][0], "to": takes[0][0], "amount": n, "lines": []})
        for side in (gives, takes):
            side[0][1] -= n
            if not side[0][1]:
                side.pop(0)

    # ---- every partner spends their own accounts first
    left = {a: max(x, 0) for a, x in have.items()}
    lack = {r["key"]: r["amount"] for r in due}
    internal: list[Json] = []

    def take(r: Json, account: str, to: Optional[str] = None) -> int:
        n = min(left[account], lack[r["key"]])
        if n:
            left[account] -= n
            lack[r["key"]] -= n
            r["sources"].append({"accountId": account, "amount": n, "toPartnerId": to})
        return n

    for p in partners:
        mine = [r for r in due if r["payer"] == p]
        need = {a: sum(r["amount"] for r in mine if r["account"] == a) for a in of[p]}
        for a in of[p]:
            for b in sorted((x for x in of[p] if x != a), key=lambda x: -(left[x] - need[x])):
                n = min(need[a] - left[a], left[b] - need[b])
                if n > 0:
                    left[b] -= n
                    left[a] += n
                    internal.append({"partnerId": p, "from": b, "to": a, "amount": n})
        for r in mine:
            if r["account"]:
                take(r, r["account"])
        for r in mine:
            if not r["account"]:
                for a in of[p]:
                    take(r, a)

    # ---- and what is missing comes from the other partner
    for t in transfers:
        mine = [r for r in due if r["payer"] == t["to"]]
        budget = t["amount"]
        for r in [*(r for r in mine if r["account"]), *(r for r in mine if not r["account"])]:
            for a in of[t["from"]]:
                n = min(left[a], lack[r["key"]], budget)
                if not n:
                    continue
                left[a] -= n
                lack[r["key"]] -= n
                budget -= n
                r["sources"].append({"accountId": a, "amount": n, "toPartnerId": t["to"]})
                line = next((x for x in t["lines"] if x["accountId"] == a and x["toAccountId"] == r["account"]), None)
                if line:
                    line["amount"] += n
                else:
                    t["lines"].append({"accountId": a, "toAccountId": r["account"], "amount": n})

    # ---- the check: nothing is lost, nothing is below zero
    if deficit:
        errors.append(f"Не вистачає: {text(deficit)}")
    spent = sum(r["amount"] for r in [*outs, *rows])
    if not errors and (spent + rest != total or any(lack.values()) or sum(left.values()) != rest or min(left.values(), default=0) < 0):
        errors.append("Суми не сходяться: розрахунок не можна зберегти")
    after = {a["id"]: min(have[a["id"]], 0) + left[a["id"]] if a["inTotal"] else kop(a["balance"]) for a in d["accounts"]}
    remains = [{"accountId": a["id"], "amount": uah(after[a["id"]])} for a in own if after[a["id"]] > 0]
    for r in rows:
        if r["target"] in after:
            after[r["target"]] += r["amount"]
    reserve = sum(kop(a["balance"]) for a in d["accounts"] if a["isReserve"] and not a["inTotal"])

    def sources(r: Json) -> list[Json]:
        return [{**s, "amount": uah(s["amount"])} for s in r["sources"]]

    def paid_out(r: Json) -> Json:
        loan = loans[r["id"]]
        debt = (loan or {}).get("remaining")
        return {
            "id": r["id"], "amount": uah(r["amount"]), "payerId": r["payer"], "sources": sources(r), "missing": uah(lack.get(r["key"], 0)),
            "last": bool(loan and r["amount"] and loan["total"] is not None and loan["n"] >= loan["total"]),
            "remaining": None if debt is None else uah(max(kop(debt) - r["amount"], 0)),
        }

    return {
        "total": uah(total), "fixed": uah(fixed), "free": uah(free), "rest": uah(rest), "deficit": uah(deficit),
        "payouts": [{"partnerId": r["id"], "amount": uah(r["amount"]), "sources": sources(r), "missing": uah(lack.get(r["key"], 0))} for r in outs],
        "payments": [paid_out(r) for r in rows],
        "transfers": [{**t, "amount": uah(t["amount"]), "lines": [{**x, "amount": uah(x["amount"])} for x in t["lines"]]} for t in transfers],
        "internal": [{**x, "amount": uah(x["amount"])} for x in internal],
        "left": remains, "after": {k: uah(v) for k, v in after.items()}, "minus": minus,
        "reserve": {"amount": uah(reserve), "covers": reserve >= deficit} if deficit and reserve else None,
        "warnings": warnings, "errors": errors,
    }
