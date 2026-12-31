"""«Довідка»: «Запитати», «Процеси» and «Без відповіді» (admin-v2 features/help/types.ts)."""
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from src.schemas.staff import Camel

Line = Annotated[str, StringConstraints(max_length=2000)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]


class AskInput(Camel):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)]
    # topic of the page it was asked on
    page: Annotated[str, StringConstraints(max_length=64)] = ""


class Source(Camel):
    key: str
    title: str
    h: str


class Answer(Camel):
    kind: Literal["answer", "none", "data"]
    steps: bool = False
    lines: list[str] = []
    sources: list[Source] = []


class Section(Camel):
    h: Title
    items: Annotated[list[Line], Field(max_length=100)]


class ProcessInput(Camel):
    title: Title
    sections: Annotated[list[Section], Field(max_length=50)]
    published: bool
    # the question without an answer this process was written for
    question_id: str | None = None


class Process(Camel):
    id: str
    title: str
    sections: list[Section]
    published: bool
    updated_at: str


class OpenQuestion(Camel):
    id: str
    text: str
    page: str
    author: str
    at: str
    count: int
