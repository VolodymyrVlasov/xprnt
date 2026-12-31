"""«Довідка» on the server: «Процеси», «Без відповіді» and «Запитати».

The topics of the program are written in admin-v2; help_topics.json is their copy (serverHelp.test.ts keeps them equal).
«Процеси» and the open questions are two rows of panel_settings.
"""
import json
import logging
import uuid
from pathlib import Path
from typing import Any

import anthropic
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.module import PanelSettings
from src.schemas.help import Answer, ProcessInput, Source
from src.services import help_bot, modules
from src.services.access import utcnow
from src.services.staff import bad, conflict, missing

logger = logging.getLogger(__name__)

_HERE = Path(__file__).parent.parent
TOPICS: dict[str, dict] = json.loads((_HERE / "help_topics.json").read_text(encoding="utf-8"))
# the first texts, until the admin changes something
SEED: list[dict] = json.loads((_HERE / "help_processes.json").read_text(encoding="utf-8"))
PROCESSES, QUESTIONS = "help.processes", "help.questions"
KEPT_QUESTIONS = 200
ROLES = {"admin": "Адміністратор", "manager": "Менеджер", "prepress": "Друкар", "postpress": "Постпрес"}


def _now() -> str:
    return utcnow().isoformat(timespec="milliseconds").replace("+00:00", "Z")


async def _read(db: AsyncSession, key: str, default: list, lock: bool = False) -> list[dict]:
    """`lock` — the row is going to be written: other requests wait for the commit."""
    row = await db.get(PanelSettings, key, with_for_update=lock, populate_existing=lock)
    return list(row.value["items"]) if row else list(default)


async def _write(db: AsyncSession, key: str, items: list[dict]) -> None:
    """Without commit."""
    row = await db.get(PanelSettings, key)
    if row:
        row.value = {"items": items}
    else:
        db.add(PanelSettings(key=key, value={"items": items}))


# ---------------------------------------------------------------- «Процеси»

async def processes(db: AsyncSession, drafts: bool) -> list[dict]:
    return [p for p in await _read(db, PROCESSES, SEED) if drafts or p["published"]]


def _checked(b: ProcessInput) -> dict[str, Any]:
    sections = [{"h": s.h, "items": [x.strip() for x in s.items if x.strip()]} for s in b.sections]
    sections = [s for s in sections if s["h"] or s["items"]]
    if not b.title:
        raise bad("Вкажіть назву")
    if not sections:
        raise bad("Додайте текст")
    if any(not s["h"] or not s["items"] for s in sections):
        raise bad("У кожній частині потрібні заголовок і текст")
    return {"title": b.title, "sections": sections, "published": b.published}


async def save_process(db: AsyncSession, process_id: str | None, b: ProcessInput) -> dict:
    values = _checked(b)
    items = await _read(db, PROCESSES, SEED, lock=True)
    saved = {**values, "id": process_id or uuid.uuid4().hex[:8], "updatedAt": _now()}
    if process_id:
        if not any(p["id"] == process_id for p in items):
            raise missing("Процес не знайдено")
        items = [saved if p["id"] == process_id else p for p in items]
    else:
        items.append(saved)
    await _write(db, PROCESSES, items)
    if b.question_id:
        await _drop_question(db, b.question_id)
    await db.commit()
    return saved


async def remove_process(db: AsyncSession, process_id: str) -> None:
    items = await _read(db, PROCESSES, SEED, lock=True)
    await _write(db, PROCESSES, [p for p in items if p["id"] != process_id])
    await db.commit()


# ---------------------------------------------------------------- «Без відповіді»

async def questions(db: AsyncSession) -> list[dict]:
    return await _read(db, QUESTIONS, [])


async def _drop_question(db: AsyncSession, question_id: str) -> None:
    items = await _read(db, QUESTIONS, [], lock=True)
    await _write(db, QUESTIONS, [q for q in items if q["id"] != question_id])


async def close_question(db: AsyncSession, question_id: str) -> None:
    await _drop_question(db, question_id)
    await db.commit()


def _same(text: str) -> str:
    return text.strip().lower().rstrip("?!. ")


async def _remember(db: AsyncSession, text: str, page: str, author: str) -> None:
    items = await _read(db, QUESTIONS, [], lock=True)
    was = next((q for q in items if _same(q["text"]) == _same(text)), None)
    q = {**was, "count": was["count"] + 1} if was else {"id": uuid.uuid4().hex, "text": text, "page": page, "author": author, "count": 1}
    q["at"] = _now()
    await _write(db, QUESTIONS, [q, *(x for x in items if x is not was)][:KEPT_QUESTIONS])
    await db.commit()


# ---------------------------------------------------------------- «Запитати»

def topics_with(published: list[dict]) -> dict[str, dict]:
    """The topics the bot reads: those of the program and the published processes of the shop."""
    return {**TOPICS, **{f"p-{p['id']}": {"title": p["title"], "sections": p["sections"]} for p in published}}


def corpus(topics: dict[str, dict]) -> str:
    out = []
    for key, t in topics.items():
        out.append(f"\n# [{key}] {t['title']}")
        out += [x for x in (t.get("intro"), t.get("note")) if x]
        for s in t["sections"]:
            out.append(f"## {s['h']}")
            out += [f"- {x}" for x in s["items"]]
    return "\n".join(out)


def _unavailable(detail: str) -> HTTPException:
    return HTTPException(status_code=502, detail=detail)


async def ask(db: AsyncSession, question: str, page: str, role: str) -> Answer:
    ai = await modules.ai_settings(db)
    on = await modules.is_on(db, "ai") and ai["features"]["help"] and ai["model"] in help_bot.MODELS
    key = await modules.secret_of(db, "ai") if on else None
    if not key:
        raise conflict("Відповіді ШІ вимкнено")
    topics = topics_with(await processes(db, drafts=False))
    title = topics.get(page, TOPICS["Layout"])["title"]
    author = ROLES.get(role, role)
    # the model may answer for a while: no transaction waits for it
    await db.commit()
    try:
        reply = await help_bot.ask(key, ai["model"], corpus(topics), question, title, author)
    except anthropic.AuthenticationError:
        raise _unavailable("Сервіс ШІ не приймає ключ. Перевірте його в «Модулях»")
    except anthropic.AnthropicError as e:
        # only the type: the text of an error may hold the question or the key
        logger.warning("A question of the help is not answered: %s", type(e).__name__)
        raise _unavailable("ШІ не відповідає. Спробуйте ще раз")
    if not reply:
        raise _unavailable("ШІ не відповів. Спробуйте спитати інакше")
    if reply.kind == "data":
        return Answer(kind="data")
    # only what stands in the help may be shown as its source; an answer without one is a guess
    sources = [
        Source(key=s.key, title=topics[s.key]["title"], h=s.h)
        for s in reply.sources
        if s.key in topics and any(x["h"] == s.h for x in topics[s.key]["sections"])
    ]
    lines = [x.strip() for x in reply.lines if x.strip()]
    if reply.kind == "none" or not lines or not sources:
        await _remember(db, question, title, author)
        return Answer(kind="none")
    return Answer(kind="answer", steps=reply.steps, lines=lines, sources=list({(s.key, s.h): s for s in sources}.values())[:3])
