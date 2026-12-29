"""What «Каса» does by itself every minute: repeats receipts the register has not answered, closes the shifts of the day.

Runs beside the server. Two servers at once would do no harm: every step takes the row of its receipt or register.
"""
import asyncio
import logging

from src.services import receipts

logger = logging.getLogger(__name__)
STEPS = (receipts.repeat_failed, receipts.close_daily)


async def run_once(sessions) -> None:
    for step in STEPS:
        try:
            async with sessions() as db:
                await step(db)
        except Exception as e:  # one service that is away must not stop the rest
            # only the type: the text of an error may hold an address or a key
            logger.warning("%s: %s", step.__name__, type(e).__name__)


async def follow_cash(sessions, every: float = 60) -> None:
    while True:
        await run_once(sessions)
        await asyncio.sleep(every)
