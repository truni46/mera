"""Applies the gateway's SQL migrations, in filename order, exactly once each.

Temporary: the plan gives the gateway a Drizzle migration setup, but until that
lands this is what creates the gateway-owned tables. It records what it applied
in a `_gatewayMigrations` table so re-running is a no-op.
"""

import asyncio
import os
from pathlib import Path

import asyncpg
from dotenv import load_dotenv

REPO_ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS_DIR = REPO_ROOT / "backend" / "drizzle"

load_dotenv(REPO_ROOT / ".env")


async def main() -> None:
    conn = await asyncpg.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", 5432)),
        database=os.getenv("DB_NAME", "mera"),
        user=os.getenv("DB_USER", "mera"),
        password=os.getenv("DB_PASSWORD", ""),
    )
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS "_gatewayMigrations" (
            name TEXT PRIMARY KEY,
            "appliedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )

    applied = {row["name"] for row in await conn.fetch('SELECT name FROM "_gatewayMigrations"')}
    for path in sorted(MIGRATIONS_DIR.glob("*.sql")):
        if path.name in applied:
            print(f"skip  {path.name}")
            continue
        await conn.execute(path.read_text(encoding="utf-8"))
        await conn.execute('INSERT INTO "_gatewayMigrations" (name) VALUES ($1)', path.name)
        print(f"apply {path.name}")

    tables = await conn.fetch(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name"
    )
    print("public tables:", ", ".join(r["table_name"] for r in tables))
    await conn.close()


asyncio.run(main())
