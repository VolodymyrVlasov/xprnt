"""What «Каса» and «Банк» do by themselves every minute: repeat receipts the register has not answered, close the shifts
of the day, ask LiqPay and monopay about the links and the banks for the statements.

Runs beside the server. Two servers at once would do no harm: every step takes the row of its receipt or register.
"""
import asyncio
import logging

from src.services import acquiring, bank_feed, receipts

logger = logging.getLogger(__name__)
STEPS = (acquiring.follow_links, acquiring.finish_refunds, receipts.repeat_failed, receipts.close_daily, bank_feed.poll)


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
