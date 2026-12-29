"""A one-time link for an admin who lost the password: python -m src.admin_link EMAIL"""
import asyncio
import sys

from src import models  # noqa: F401
from src.database import AsyncSessionLocal
from src.seeds import first_admin_link


async def main(email: str) -> None:
    async with AsyncSessionLocal() as db:
        await first_admin_link(db, email)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("python -m src.admin_link EMAIL")
    asyncio.run(main(sys.argv[1]))
