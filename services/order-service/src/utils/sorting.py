"""Order of names as people read them: «Konica 2» before «Konica 10», Latin before Cyrillic, «і» after «и»."""
import re

_ABC = {c: i for i, c in enumerate("абвгґдеєжзиіїйклмнопрстуфхцчшщьюя")}


def by_name(name: str) -> list[tuple[int, int, str]]:
    out: list[tuple[int, int, str]] = []
    for part in re.findall(r"\d+|\D", name.strip().lower()):
        if part.isdecimal():
            out.append((1, int(part), ""))
        elif part in _ABC:
            out.append((3, _ABC[part], ""))
        else:
            out.append((2 if part.isalpha() else 0, 0, part))
    return out


def page_of(rows: list, cursor: str, limit: int) -> tuple[list, str | None]:
    """A portion of a journal; the cursor is an opaque offset."""
    start = int(cursor) if cursor.isdecimal() else 0
    end = start + limit
    return rows[start:end], str(end) if end < len(rows) else None
