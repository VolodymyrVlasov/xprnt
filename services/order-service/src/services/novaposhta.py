"""Requests to Nova Poshta, API 2.0: https://developers.novaposhta.ua

Checked by Claude on 30.12.2026 with real requests, they work without a key: directories, price, day of arrival, tracking.
NOT checked, because they need a key of a real cabinet: the sender, a recipient, save / update / delete of a ТТН, the PDF.
"""
import asyncio
import logging
import re
import time
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Optional

import httpx
from fastapi import HTTPException

from src.utils.phone import normalize_phone

API_URL = "https://api.novaposhta.ua/v2.0/json/"
PRINT_URL = "https://my.novaposhta.ua/orders/printMarking100x100"
LOCKER_TYPE = "f9316480-5f2d-425d-bc2c-ac7cd29decf0"
SERVICE = {"branch": "WarehouseWarehouse", "locker": "WarehousePostomat", "address": "WarehouseDoors"}
PAYER = {"recipient": "Recipient", "sender": "Sender"}
WRONG_KEY = "Нова Пошта не приймає ключ"
# documents in one question about tracking
TRACK_BATCH = 100
KEEP_SECONDS = 6 * 3600

# the address of the PDF holds the key, and httpx writes addresses to the log at the level INFO
logging.getLogger("httpx").setLevel(logging.WARNING)


class NpError(HTTPException):
    """Nova Poshta has refused: its words go to the manager."""

    def __init__(self, detail: str, status: int = 422):
        super().__init__(status, detail)


class NpSilent(NpError):
    """No answer: nobody knows whether the request was carried out."""

    def __init__(self) -> None:
        super().__init__("Нова Пошта не відповідає. Спробуйте за хвилину", 502)


def client(timeout: float = 20) -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=timeout)


def _texts(value: Any) -> list[str]:
    """Errors come as a list of strings, a list of objects or an object."""
    if isinstance(value, str):
        return [value] if value.strip() else []
    if isinstance(value, dict):
        value = list(value.values())
    return [t for x in value or [] for t in _texts(x)] if isinstance(value, list) else []


async def ask(key: str, model: str, method: str, properties: dict) -> list[dict]:
    body = {"apiKey": key, "modelName": model, "calledMethod": method, "methodProperties": properties}
    try:
        async with client() as c:
            r = await c.post(API_URL, json=body)
        answer = r.json() if r.status_code == 200 else None
    except (httpx.HTTPError, ValueError):
        answer = None
    if not isinstance(answer, dict):
        raise NpSilent()
    if not answer.get("success"):
        errors = _texts(answer.get("errors"))
        if any("api key" in e.lower() or "User is undefined" in e for e in errors):
            raise NpError(WRONG_KEY)
        raise NpError(f"Нова Пошта: {'; '.join(_texts(answer.get('translatedErrors')) or errors) or 'невідома помилка'}")
    data = answer.get("data")
    return data if isinstance(data, list) else []


# ---------------------------------------------------------------- directories: they are open, a key is not needed

@dataclass(frozen=True)
class City:
    label: str
    name: str
    # «м.», «с.», «смт»
    type: str
    ref: str
    # the city streets, prices and documents are asked by
    delivery_ref: str


@dataclass(frozen=True)
class Point:
    label: str
    kind: str
    ref: str
    city_ref: str
    # of one seat, kg; 0 — any
    max_weight: float
    # of the parcel, ₴; 0 — any
    max_declared: float
    # cm: what it gives out and what it takes in
    receives: tuple[float, ...]
    sends: tuple[float, ...]
    takes_in: bool


@dataclass(frozen=True)
class Street:
    label: str
    ref: str


_kept: dict[tuple, tuple[float, list[dict]]] = {}


async def _directory(method: str, properties: dict) -> list[dict]:
    """The same question within a few hours is not asked again."""
    name = (method, *sorted(properties.items()))
    found = _kept.get(name)
    if found and time.monotonic() - found[0] < KEEP_SECONDS:
        return found[1]
    data = await ask("", "AddressGeneral", method, properties)
    if len(_kept) > 500:
        _kept.clear()
    _kept[name] = (time.monotonic(), data)
    return data


def _city(a: dict) -> City:
    present = a["Present"].removeprefix("м. ")
    # the capital does not belong to its region
    label = "Київ" if present == "Київ, Київська обл." else present
    return City(label, a["MainDescription"], a["SettlementTypeCode"], a["Ref"], a["DeliveryCity"])


async def cities(q: str, limit: int = 30) -> list[City]:
    if not q.strip():
        return []
    data = await _directory("searchSettlements", {"CityName": q.strip(), "Limit": str(limit), "Page": "1"})
    return [_city(a) for a in (data[0].get("Addresses") or [] if data else [])]


async def find_city(text: str) -> Optional[City]:
    """By the label of the directory or by a bare name: then it is the biggest town of that name."""
    name = re.sub(r"^(м|с|смт|с-ще)\.?\s+", "", text.strip().split(",")[0]).strip()
    found = await cities(name, 50)
    exact = next((c for c in found if c.label == text.strip()), None)
    return exact or next((c for c in found if c.type == "м." and c.name.lower() == name.lower() and "," not in text), None)


async def cities_in(text: str) -> list[City]:
    """Towns a pasted text speaks about: every capitalised word, or two of them, is looked up."""
    words = re.findall(r"[^\W\d_][\w’ʼ'-]*", text)
    big = lambda w: w[0].isupper() and len(w) > 2  # noqa: E731
    pairs = [f"{a} {b}" for a, b in zip(words, words[1:]) if big(a) and big(b)]
    out: dict[str, City] = {}
    asked = list(dict.fromkeys([*pairs, *filter(big, words)]))[:12]
    for word, found in zip(asked, await asyncio.gather(*(cities(w, 5) for w in asked))):
        c = next((c for c in found if c.type == "м." and c.name.lower() == word.lower()), None)
        if c:
            out[c.ref] = c
    return list(out.values())


def _sizes(value: Any) -> tuple[float, ...]:
    sizes = [float(value.get(k) or 0) for k in ("Length", "Width", "Height")] if isinstance(value, dict) else []
    return tuple(sorted(sizes, reverse=True)) if sizes and all(sizes) else ()


def _point(w: dict) -> Point:
    category = w.get("CategoryOfWarehouse")
    word = {"Postomat": "Поштомат", "Branch": "Відділення"}.get(category, "Пункт")
    address = w["Description"].partition(":")[2].strip() or w["ShortAddress"]
    return Point(
        label=f"{word} №{w['Number']} · {address}",
        kind="locker" if category == "Postomat" else "branch",
        ref=w["Ref"],
        city_ref=w["CityRef"],
        max_weight=float(w.get("PlaceMaxWeightAllowed") or 0) or float(w.get("TotalMaxWeightAllowed") or 0),
        max_declared=float(w.get("MaxDeclaredCost") or 0),
        receives=_sizes(w.get("ReceivingLimitationsOnDimensions")),
        sends=_sizes(w.get("SendingLimitationsOnDimensions")),
        takes_in=str(w.get("OnlyReceivingParcel")) != "1",
    )


def _open(w: dict) -> bool:
    return w.get("WarehouseStatus") == "Working" and str(w.get("DenyToSelect")) != "1" and w.get("CategoryOfWarehouse") != "Fulfillment"


async def points(city: City, kind: str, q: str = "", limit: int = 50) -> list[Point]:
    """The number goes first: «57» finds №57 and then №157."""
    ask_for = {"SettlementRef": city.ref, "Page": "1"}
    if kind == "locker":
        ask_for["TypeOfWarehouseRef"] = LOCKER_TYPE
    number = q.strip().lstrip("№").strip()
    text = {"FindByString": number} if number else {}
    questions = [{"WarehouseId": number, "Limit": "10"}] * number.isdigit() + [{**text, "Limit": "100"}]
    # Nova Poshta thinks for a second or two over each
    answers = await asyncio.gather(*(_directory("getWarehouses", {**ask_for, **q}) for q in questions))
    out = {w["Ref"]: _point(w) for found in answers for w in found if _open(w)}
    return [p for p in out.values() if p.kind == kind][:limit]


async def find_point(city: City, text: str) -> Optional[Point]:
    """«Відділення №57 · …», «відд. №57», «поштомат 26373»."""
    n = re.search(r"№\s*(\d+)|(\d+)", text)
    if not n:
        return None
    kind = "locker" if text.strip().lower().startswith("поштомат") else "branch"
    data = await _directory("getWarehouses", {"SettlementRef": city.ref, "WarehouseId": n[1] or n[2], "Limit": "10", "Page": "1"})
    found = [_point(w) for w in data if _open(w)]
    return next((p for p in found if p.label == text), None) or next((p for p in found if p.kind == kind), None)


async def streets(city: City, q: str) -> list[Street]:
    data = await _directory("getStreet", {"CityRef": city.delivery_ref, "FindByString": q.strip(), "Limit": "100", "Page": "1"})
    return [Street(f"{s['StreetsType']} {s['Description'].strip()}".strip(), s["Ref"]) for s in data]


async def find_street(city: City, text: str) -> Optional[Street]:
    name = text.strip().partition(" ")[2] or text.strip()
    return next((s for s in await streets(city, name) if s.label == text.strip()), None)


# ---------------------------------------------------------------- price and tracking

def _number(n: float) -> str:
    return f"{n:.2f}".rstrip("0").rstrip(".")


def cargo(seats: list[Any]) -> dict:
    """Weight and sizes of every seat; the biggest of the real and the volumetric weight is counted by Nova Poshta."""
    volume = lambda s: s.length * s.width * s.height / 1_000_000  # noqa: E731
    return {
        "CargoType": "Parcel",
        "SeatsAmount": str(len(seats)),
        "Weight": _number(max(0.1, sum(s.weight for s in seats))),
        "VolumeGeneral": f"{max(0.0004, sum(map(volume, seats))):.4f}",
        "OptionsSeat": [
            {
                "weight": _number(s.weight), "volumetricLength": _number(s.length), "volumetricWidth": _number(s.width),
                "volumetricHeight": _number(s.height), "volumetricVolume": f"{max(0.0001, volume(s)):.4f}",
            }
            for s in seats
        ],
    }


async def price(from_ref: str, to_ref: str, kind: str, seats: list[Any], declared: float, day: date) -> float:
    data = await ask("", "InternetDocumentGeneral", "getDocumentPrice", {
        "CitySender": from_ref, "CityRecipient": to_ref, "ServiceType": SERVICE[kind], "Cost": str(round(declared) or 1),
        "DateTime": day.strftime("%d.%m.%Y"), **cargo(seats),
    })
    if not data:
        raise NpSilent()
    return float(data[0]["Cost"])


async def arrival(from_ref: str, to_ref: str, kind: str, day: date) -> Optional[date]:
    data = await ask("", "InternetDocumentGeneral", "getDocumentDeliveryDate", {
        "CitySender": from_ref, "CityRecipient": to_ref, "ServiceType": SERVICE[kind], "DateTime": day.strftime("%d.%m.%Y"),
    })
    at = data[0].get("DeliveryDate") if data else None
    return day_of(at.get("date") if isinstance(at, dict) else at)


def day_of(text: Any) -> Optional[date]:
    """«2026-12-31 15:00:00.000000», «31.12.2026», «31-12-2026 15:00»"""
    for form, size in (("%Y-%m-%d", 10), ("%d.%m.%Y", 10), ("%d-%m-%Y", 10)):
        try:
            return datetime.strptime(str(text or "")[:size], form).date()
        except ValueError:
            continue
    return None


async def track(documents: list[tuple[str, str]]) -> list[dict]:
    """(number, phone of the recipient or of the sender): without the phone only the state is told."""
    return await ask("", "TrackingDocumentGeneral", "getStatusDocuments", {
        "Documents": [{"DocumentNumber": n, "Phone": p.lstrip("+")} for n, p in documents[:TRACK_BATCH]],
    })


# ---------------------------------------------------------------- with the key of a company

def _first(data: list[dict], what: str) -> dict:
    if not data or not data[0].get("Ref"):
        raise NpError(f"Нова Пошта не повернула {what}", 502)
    return data[0]


async def sender(key: str) -> str:
    data = await ask(key, "CounterpartyGeneral", "getCounterparties", {"CounterpartyProperty": "Sender", "Page": "1"})
    return _first(data, "відправника")["Ref"]


async def sender_contact(key: str, sender_ref: str, name: str, phone: str) -> str:
    """The contact person of the cabinet with this phone, or with this name."""
    data = await ask(key, "CounterpartyGeneral", "getCounterpartyContactPersons", {"Ref": sender_ref, "Page": "1"})

    def phones(c: dict) -> set[str]:
        out = set()
        for p in re.split(r"[,;]", str(c.get("Phones") or "")):
            try:
                out.add(normalize_phone(p))
            except ValueError:
                continue
        return out

    words = set(name.lower().split())
    found = next((c for c in data if phone in phones(c)), None) or next(
        (c for c in data if words and words <= set(str(c.get("Description") or "").lower().split())), None
    )
    if not found:
        raise NpError("У кабінеті Нової Пошти немає контактної особи з таким телефоном або іменем")
    return found["Ref"]


async def recipient(key: str, name: str, phone: str) -> tuple[str, str]:
    """Ref of the person and of the contact. The field is «ПІБ»: the surname goes first."""
    last, first, *middle = name.split()
    data = await ask(key, "CounterpartyGeneral", "save", {
        "LastName": last, "FirstName": first, "MiddleName": " ".join(middle), "Phone": phone.lstrip("+"), "Email": "",
        "CounterpartyType": "PrivatePerson", "CounterpartyProperty": "Recipient",
    })
    person = _first(data, "отримувача")
    contact = (person.get("ContactPerson") or {}).get("data") or []
    return person["Ref"], _first(contact, "контакт отримувача")["Ref"]


async def address(key: str, person_ref: str, street: Street, house: str, flat: str) -> str:
    data = await ask(key, "AddressGeneral", "save", {"CounterpartyRef": person_ref, "StreetRef": street.ref, "BuildingNumber": house, "Flat": flat})
    return _first(data, "адресу")["Ref"]


async def save(key: str, properties: dict, ref: str = "") -> dict:
    """A new ТТН, or a changed one when there is a ref: {Ref, IntDocNumber, CostOnSite, EstimatedDeliveryDate}."""
    data = await ask(key, "InternetDocumentGeneral", "update" if ref else "save", {**properties, **({"Ref": ref} if ref else {})})
    doc = _first(data, "накладну")
    if not str(doc.get("IntDocNumber") or "").isdigit():
        raise NpError("Нова Пошта не повернула номер накладної", 502)
    return doc


async def delete(key: str, ref: str) -> None:
    await ask(key, "InternetDocumentGeneral", "delete", {"DocumentRefs": ref})


async def marking(key: str, numbers: list[str]) -> bytes:
    """PDF 100 × 100 mm, a page for every seat. The address holds the key, so only the server opens it."""
    orders = "".join(f"/orders[]/{n}" for n in numbers)
    try:
        async with client(60) as c:
            r = await c.get(f"{PRINT_URL}{orders}/type/pdf/apiKey/{key}/zebra")
    except httpx.HTTPError:
        raise NpSilent()
    if r.status_code != 200 or not r.content.startswith(b"%PDF"):
        raise NpError("Нова Пошта не віддала маркування", 502)
    return r.content
