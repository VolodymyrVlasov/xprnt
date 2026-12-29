"""Keys of the services are stored encrypted, so a copy of the database does not give them away."""
import base64
from functools import lru_cache
from typing import Optional

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from cryptography.hazmat.primitives.hashes import SHA256
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from src.config import settings


@lru_cache
def _fernet(secret: str) -> Fernet:
    key = HKDF(algorithm=SHA256(), length=32, salt=None, info=b"xprnt module keys").derive(secret.encode())
    return Fernet(base64.urlsafe_b64encode(key))


def _box() -> MultiFernet:
    """MODULE_KEYS_SECRET, when it is set; what was sealed before that with JWT_SECRET still opens."""
    return MultiFernet([_fernet(s) for s in (settings.MODULE_KEYS_SECRET, settings.JWT_SECRET) if s])


def seal(value: str) -> str:
    return _box().encrypt(value.encode()).decode()


def unseal(token: str) -> Optional[str]:
    """None — it was sealed with a secret the server no longer has: the key must be entered again."""
    try:
        return _box().decrypt(token.encode()).decode()
    except InvalidToken:
        return None
