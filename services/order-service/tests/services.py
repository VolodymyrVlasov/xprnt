"""Telegram, a mailbox and TurboSMS made up for the tests: nothing leaves the computer."""
import json
from email import message_from_bytes, policy
from email.message import EmailMessage
from types import SimpleNamespace

import httpx

from src.services import mail, telegram
from src.services.access import utcnow

BOT = "123456789:AAtest_test_test_test_test_test_test"
BOX = "shop@gmail.com"
PASS = "app password"


class Telegram:
    def __init__(self) -> None:
        self.queue: list[dict] = []
        self.sent: list[dict] = []
        self.files: dict[str, bytes] = {}
        # what the next answers are: "timeout", or (status, description)
        self.next: list = []
        self.webhook = ""
        self.n = 1000

    def _id(self) -> int:
        self.n += 1
        return self.n

    def write(self, text: str = "", chat: int = 77, name: str = "Олена", nick: str = "olena", number: str = "", kind: str = "", **x) -> dict:
        """A message of a client: to the bot, or to the number when `number` (the connection) is given."""
        m = {
            "message_id": self._id(), "date": int(utcnow().timestamp()), "from": {"id": chat, "first_name": name},
            "chat": {"id": chat, "type": "private", "first_name": name, **({"username": nick} if nick else {})}, "text": text, **x,
        }
        if number:
            m["business_connection_id"] = number
        self.queue.append({"update_id": self._id(), kind or ("business_message" if number else "message"): m})
        return m

    def answer(self, r: httpx.Request) -> httpx.Response:
        method = r.url.path.rsplit("/", 1)[-1]
        if r.url.path.startswith("/file/"):
            return httpx.Response(200, content=self.files[method])
        if BOT not in r.url.path:
            return httpx.Response(401, json={"ok": False, "description": "Unauthorized"})
        body = json.loads(r.content) if r.headers.get("content-type") == "application/json" else {"form": r.content}
        if method == "getMe":
            result: object = {"id": 123456789, "username": "shop_bot"}
        elif method == "getWebhookInfo":
            result = {"url": self.webhook}
        elif method == "getUpdates":
            self.queue = [u for u in self.queue if u["update_id"] >= body["offset"]]
            result = self.queue
        elif method == "getFile":
            result = {"file_path": body["file_id"]}
        else:
            plan = self.next.pop(0) if self.next else None
            if plan == "timeout":
                self.sent.append(body)
                raise httpx.ReadTimeout("", request=r)
            if plan:
                return httpx.Response(plan[0], json={"ok": False, "description": plan[1]})
            self.sent.append(body)
            result = {"message_id": self._id()}
        return httpx.Response(200, json={"ok": True, "result": result})


class Mailbox:
    """IMAP and SMTP of one box."""

    def __init__(self) -> None:
        self.validity, self.letters, self.sent = 1, [b"From: old@x.test\r\nSubject: old\r\n\r\nold"], []
        self.fail = None

    def write(self, text: str = "", sender: str = "Іван Петренко <ivan@client.test>", subject: str = "Візитки", files=(), page: str = "", **headers) -> str:
        m = EmailMessage()
        m["From"], m["To"], m["Subject"], m["Message-ID"] = sender, BOX, subject, f"<{len(self.letters)}@client.test>"
        for k, v in headers.items():
            m[k.replace("_", "-")] = v
        m.set_content(text)
        if page:
            m.set_content(page, subtype="html")
        for name, data in files:
            m.add_attachment(data, maintype="application", subtype="pdf", filename=name)
        self.letters.append(m.as_bytes(policy=policy.SMTP))
        return m["Message-ID"]

    def imap(box):  # noqa: N805
        class Fake:
            error, abort = mail.imaplib.IMAP4.error, mail.imaplib.IMAP4.abort

            def __init__(self, host, port, **_):
                assert (host, port) == ("imap.gmail.com", 993)

            def login(self, user, key):
                if key != PASS.replace(" ", ""):
                    raise mail.imaplib.IMAP4.error("wrong")

            def select(self, name, readonly=False):
                assert readonly
                return "OK", [b""]

            def response(self, name):
                return name, [str(box.validity if name == "UIDVALIDITY" else len(box.letters) + 1).encode()]

            def uid(self, what, *a):
                if what == "SEARCH":
                    return "OK", [" ".join(str(n + 1) for n in range(len(box.letters))).encode()]
                raw = box.letters[int(a[0]) - 1]
                if "SIZE" in a[1]:
                    return "OK", [f"{a[0]} (UID {a[0]} RFC822.SIZE {len(raw)})".encode()]
                assert "PEEK" in a[1]
                return "OK", [(b"x", raw), b")"]

            def logout(self):
                pass

            shutdown = logout

        return Fake

    def smtp(box):  # noqa: N805
        class Fake:
            def __init__(self, host, port, **_):
                assert (host, port) == ("smtp.gmail.com", 465)

            def login(self, user, key):
                if key != PASS.replace(" ", ""):
                    raise mail.smtplib.SMTPAuthenticationError(535, b"")

            def send_message(self, m):
                if box.fail:
                    raise box.fail
                box.sent.append(message_from_bytes(m.as_bytes(), policy=policy.default))

            def quit(self):
                pass

            close = quit

        return Fake


def made_up(monkeypatch) -> SimpleNamespace:
    tg, box = Telegram(), Mailbox()
    monkeypatch.setattr(telegram, "client", lambda timeout=30: httpx.AsyncClient(transport=httpx.MockTransport(tg.answer)))
    monkeypatch.setattr(mail.imaplib, "IMAP4_SSL", box.imap())
    monkeypatch.setattr(mail.smtplib, "SMTP_SSL", box.smtp())
    return SimpleNamespace(tg=tg, box=box)
