"""A mailbox of the print shop: IMAP to read, SMTP to write, both only over TLS.

Letters are never deleted, moved or marked as read. Nothing here knows about conversations: that is chats.py.
All functions block: call them with run_in_threadpool.
"""
import email
import email.policy
import hashlib
import html
import imaplib
import re
import smtplib
import ssl
from dataclasses import dataclass, field
from datetime import datetime, timezone
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid, parseaddr, parsedate_to_datetime
from pathlib import Path
from typing import Any, Optional

from src.services.telegram import NotSent, Unknown, WrongKey

IMAP_PORT, SMTP_PORT = 993, 465
TIMEOUT = 30
# a letter with everything in it, with the attachments in base64
LETTER = 40 * 1024 * 1024
UPLOAD = 18 * 1024 * 1024
AT_ONCE = 20
_ICLOUD = ("imap.mail.me.com:993", "smtp.mail.me.com:587")
HOSTS = {
    "gmail.com": ("imap.gmail.com:993", "smtp.gmail.com:465"),
    "ukr.net": ("imap.ukr.net:993", "smtp.ukr.net:465"),
    "icloud.com": _ICLOUD, "me.com": _ICLOUD, "mac.com": _ICLOUD,
}


@dataclass
class Box:
    address: str
    key: str
    imap: str
    smtp: str


@dataclass
class Letter:
    address: str
    name: str
    message_id: str
    subject: str
    text: str
    at: datetime
    files: list[tuple[str, str, bytes]] = field(default_factory=list)
    # a newsletter, a delivery report, an answer of a robot
    automatic: bool = False


def hosts_of(address: str) -> tuple[str, str]:
    """Known servers of a mailbox; empty — the admin has to type them."""
    return HOSTS.get(address.rsplit("@", 1)[-1].lower(), ("", ""))


def _split(host: str, port: int) -> tuple[str, int]:
    name, _, number = host.partition(":")
    return name, int(number or port)


def _imap(box: Box) -> imaplib.IMAP4_SSL:
    host, port = _split(box.imap, IMAP_PORT)
    c = imaplib.IMAP4_SSL(host, port, ssl_context=ssl.create_default_context(), timeout=TIMEOUT)
    try:
        c.login(box.address, box.key)
    except imaplib.IMAP4.abort:
        raise
    except (imaplib.IMAP4.error, UnicodeError):
        c.shutdown()
        raise WrongKey
    return c


def _smtp(box: Box) -> smtplib.SMTP:
    host, port = _split(box.smtp, SMTP_PORT)
    tls = ssl.create_default_context()
    if port == 465:
        c: smtplib.SMTP = smtplib.SMTP_SSL(host, port, timeout=TIMEOUT, context=tls)
    else:
        c = smtplib.SMTP(host, port, timeout=TIMEOUT)
        c.starttls(context=tls)
    try:
        c.login(box.address, box.key)
    except (smtplib.SMTPAuthenticationError, UnicodeError):
        c.close()
        raise WrongKey
    return c


def _number(c: imaplib.IMAP4_SSL, name: str) -> int:
    return int(c.response(name)[1][0] or 0)


def _open(c: imaplib.IMAP4_SSL) -> tuple[int, int]:
    """INBOX, only for reading → UIDVALIDITY and UIDNEXT"""
    if c.select("INBOX", readonly=True)[0] != "OK":
        raise ValueError("No INBOX")
    return _number(c, "UIDVALIDITY"), _number(c, "UIDNEXT")


def check(box: Box) -> tuple[int, int]:
    """Signs in to both servers. Returns where the new letters start: the old ones are not read."""
    c = _imap(box)
    try:
        at = _open(c)
    finally:
        c.logout()
    _smtp(box).quit()
    return at


def fetch(box: Box, validity: int, start: int) -> tuple[int, int, list[tuple[int, Optional[Letter]]]]:
    """Letters from the number `start` on; None — one that cannot be read."""
    c = _imap(box)
    try:
        now, following = _open(c)
        if now != validity:
            # the server has numbered everything anew
            return now, following, []
        ok, found = c.uid("SEARCH", None, f"UID {start}:*")
        if ok != "OK":
            raise ValueError("SEARCH")
        # «n:*» gives the last letter even when there is nothing new
        uids = sorted(n for n in map(int, (found[0] or b"").split()) if n >= start)[:AT_ONCE]
        return now, start, [(uid, _read(c, uid)) for uid in uids]
    finally:
        c.logout()


def _read(c: imaplib.IMAP4_SSL, uid: int) -> Optional[Letter]:
    _, size = c.uid("FETCH", str(uid), "(RFC822.SIZE)")
    m = re.search(rb"RFC822\.SIZE (\d+)", b" ".join(x for x in size if isinstance(x, bytes)))
    big = bool(m) and int(m[1]) > LETTER
    ok, parts = c.uid("FETCH", str(uid), "(BODY.PEEK[HEADER])" if big else "(BODY.PEEK[])")
    raw = next((x[1] for x in parts if isinstance(x, tuple)), None)
    if ok != "OK" or raw is None:
        return None
    letter = parse(raw)
    if letter and big:
        letter.text = "Лист завеликий: відкрийте його у пошті"
    return letter


# ---------------------------------------------------------------- reading a letter

def _header(m: Any, name: str) -> str:
    try:
        return " ".join(str(m.get(name, "")).split())
    except Exception:  # a header written with mistakes
        return ""


def _is_automatic(m: Any) -> bool:
    auto = _header(m, "Auto-Submitted").lower()
    return (
        bool(auto and auto != "no") or _header(m, "Precedence").lower() in ("bulk", "list", "junk")
        or bool(_header(m, "List-Id") or _header(m, "List-Unsubscribe")) or _header(m, "Return-Path") == "<>"
        or bool(re.match(r"(mailer-daemon|no-?reply|postmaster)", _header_address(m)[1], re.I))
    )


def _header_address(m: Any) -> tuple[str, str]:
    name, address = parseaddr(_header(m, "From"))
    return name, address.lower()


def plain(page: str) -> str:
    """The text of an HTML letter."""
    page = re.sub(r"(?is)<(script|style|head|title)\b.*?</\1>", "", page)
    page = re.sub(r"(?is)<blockquote\b.*", "", page)
    page = re.sub(r"\s+", " ", page)
    page = re.sub(r"(?i)<br\s*/?>|</(p|div|tr|li|h\d)>", "\n", page)
    page = html.unescape(re.sub(r"<[^>]*>", "", page))
    return re.sub(r"\n{3,}", "\n\n", "\n".join(" ".join(x.split()) for x in page.split("\n"))).strip()


# «29 груд. 2026 р. о 12:00 Name <a@b> пише:», «On Tue, Name wrote:», «-----Original Message-----»
_QUOTE = re.compile(
    r"(?im)^(?:.{0,200}<[^<>\s]+@[^<>\s]+>.{0,40}:\s*$|on .{5,200}wrote:\s*$|.{5,200}(?:пише|написав|написала|пишет|wrote):\s*$"
    r"|-{2,}\s*(?:original message|пересланн?е|вихідне повідомлення|исходное сообщение).*)"
)


def fresh_text(text: str) -> str:
    """Only what is written now, without the letters quoted below. When nothing is left, the whole text stays."""
    text = text.replace("\r\n", "\n").strip()
    m = _QUOTE.search(text)
    cut = text[: m.start()] if m else text
    lines = cut.rstrip().split("\n")
    while lines and (lines[-1].startswith(">") or not lines[-1].strip()):
        lines.pop()
    return "\n".join(lines).strip() or text


def parse(raw: bytes) -> Optional[Letter]:
    m = email.message_from_bytes(raw, policy=email.policy.default)
    name, address = _header_address(m)
    if "@" not in address:
        return None
    body = page = ""
    files: list[tuple[str, str, bytes]] = []
    for part in m.walk():
        if part.is_multipart():
            continue
        kind, title = part.get_content_type(), part.get_filename()
        data = part.get_payload(decode=True) or b""
        inline = part.get_content_disposition() != "attachment"
        if inline and not title and kind in ("text/plain", "text/html"):
            try:
                said = data.decode(part.get_content_charset() or "utf-8", "replace")
            except LookupError:
                said = data.decode("utf-8", "replace")
            if kind == "text/plain":
                body += said
            else:
                page += said
        # a small picture inside the letter is a logo of the signature
        elif data and not (inline and part.get("Content-ID") and kind.startswith("image/") and len(data) < 30_000):
            files.append((title or f"file.{kind.rsplit('/', 1)[-1]}", kind, data))
    try:
        at = parsedate_to_datetime(_header(m, "Date"))
        at = at if at.tzinfo else at.replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        at = datetime.now(timezone.utc)
    return Letter(
        address=address[:320], name=name[:200], subject=_header(m, "Subject")[:300], files=files,
        message_id=(_header(m, "Message-ID") or hashlib.sha256(raw).hexdigest())[:500],
        text=fresh_text(body or plain(page)), at=min(at, datetime.now(timezone.utc)), automatic=_is_automatic(m),
    )


# ---------------------------------------------------------------- writing

def send(
    box: Box, sender: str, to: str, subject: str, text: str, answer_to: list[str], file: Optional[tuple[str, str, Path]], automatic: bool
) -> str:
    """Returns Message-ID."""
    m = EmailMessage()
    m["From"], m["To"], m["Subject"] = formataddr((sender, box.address)), to, " ".join(subject.split())
    m["Date"], m["Message-ID"] = formatdate(localtime=True), make_msgid(domain=box.address.rsplit("@", 1)[-1])
    if answer_to:
        m["In-Reply-To"], m["References"] = answer_to[-1], " ".join(answer_to)
    if automatic:
        m["Auto-Submitted"] = "auto-generated"
    m.set_content(text or " ")
    if file:
        name, kind, path = file
        major, _, minor = (kind if "/" in kind else "application/octet-stream").partition("/")
        m.add_attachment(path.read_bytes(), maintype=major, subtype=minor, filename=name)
    try:
        c = _smtp(box)
    except WrongKey:
        raise NotSent("Пошта не приймає пароль")
    except (OSError, smtplib.SMTPException):
        raise NotSent("Поштовий сервер не відповідає")
    try:
        c.send_message(m)
    except smtplib.SMTPRecipientsRefused:
        raise NotSent("Пошта не приймає адресу клієнта")
    except (smtplib.SMTPResponseException, smtplib.SMTPNotSupportedError):
        raise NotSent("Пошта не прийняла листа")
    except OSError:
        raise Unknown
    finally:
        try:
            c.quit()
        except (smtplib.SMTPException, OSError):
            pass
    return m["Message-ID"]
