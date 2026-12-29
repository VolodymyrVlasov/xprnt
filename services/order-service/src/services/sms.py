import logging

import httpx

logger = logging.getLogger(__name__)

# the service answers 200 to every request, the result is in the body: accepted, sent
SENT = (0, 800, 801)


class TurboSMSService:
    BASE_URL = "https://api.turbosms.ua"

    def __init__(self, api_key: str, sender: str):
        self.api_key = api_key
        self.sender = sender

    async def _post(self, path: str, body: dict) -> dict:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(f"{self.BASE_URL}{path}", headers={"Authorization": f"Bearer {self.api_key}"}, json=body)
            resp.raise_for_status()
            return resp.json()

    async def send_otp(self, phone: str, code: str) -> bool:
        """
        Send OTP via TurboSMS.
        Phone must be in +380XXXXXXXXX format.
        Returns True on success, False on error (never raises).
        """
        message = f"xprnt код: {code}. Дійсний 5 хвилин."
        body = {"recipients": [phone.lstrip("+")], "sms": {"sender": self.sender, "text": message}}
        try:
            answer = await self._post("/message/send.json", body)
        except (httpx.HTTPError, ValueError) as exc:
            logger.error("TurboSMS send_otp failed: %s", type(exc).__name__)
            return False
        if answer.get("response_code") not in SENT:
            logger.error("TurboSMS send_otp failed: %s", answer.get("response_status"))
            return False
        return True

    async def balance(self) -> dict:
        """The answer as it is: response_code 0 — the key works."""
        return await self._post("/user/balance.json", {})
