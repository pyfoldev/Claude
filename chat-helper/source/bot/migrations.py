"""Версионные миграции схемы БД (SQLite и PostgreSQL).

Каждая миграция имеет уникальный id и применяется один раз; применённые id лежат в ``schema_migrations``. Миграции
идемпотентны (проверяют, что колонка уже есть), поэтому безопасно накатываются и на старые базы, где колонки уже были
добавлены прежним ad-hoc кодом. Порядок — как в списке. Перед накаткой на непустую SQLite-базу делается копия
``<файл>.pre-migrate-<id>.bak`` (VACUUM INTO), чтобы можно было откатиться вручную.

Как добавить миграцию: допишите ``Migration("NNNN_что_делает", описание, функция)`` в КОНЕЦ списка MIGRATIONS в data.py.
Уже выпущенные миграции не меняйте и не переставляйте.
"""
from __future__ import annotations

import logging
import os
import re
import time
from dataclasses import dataclass
from typing import Awaitable, Callable

log = logging.getLogger("bot.migrations")

_IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


@dataclass(frozen=True)
class Migration:
    id: str
    description: str
    apply: Callable[["Ctx"], Awaitable[None]]


class Ctx:
    """Что видит миграция: соединение и бэкенд + безопасные помощники."""

    def __init__(self, conn, backend: str):
        self.conn, self.backend = conn, backend

    async def has_column(self, table: str, column: str) -> bool:
        if self.backend == "pg":
            cur = await self.conn.execute(
                "SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=? AND column_name=?",
                (table, column))
            return await cur.fetchone() is not None
        cur = await self.conn.execute(f"PRAGMA table_info({_ident(table)})")
        return any(r[1] == column for r in await cur.fetchall())

    async def add_column(self, table: str, column: str, decl: str, pg_decl: str | None = None) -> bool:
        """ALTER TABLE ADD COLUMN, если колонки ещё нет. pg_decl — иной тип для PostgreSQL (например BIGINT)."""
        _ident(table), _ident(column)
        if await self.has_column(table, column):
            return False
        await self.conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {pg_decl if self.backend == 'pg' and pg_decl else decl}")
        return True


def _ident(name: str) -> str:
    if not _IDENT.match(name):
        raise ValueError(f"Недопустимое имя в миграции: {name!r}")
    return name


def validate(migrations: list[Migration]) -> None:
    ids = [m.id for m in migrations]
    if len(set(ids)) != len(ids):
        raise ValueError("Повторяющиеся id миграций")
    if ids != sorted(ids):
        raise ValueError("Миграции должны идти по возрастанию id")


async def applied(conn) -> set[str]:
    cur = await conn.execute("SELECT name FROM schema_migrations")
    return {r[0] for r in await cur.fetchall()}


async def _is_fresh(conn, backend: str) -> bool:
    """Свежая база: в ней нет данных, бэкап перед миграцией не нужен."""
    if backend == "pg":
        return True                       # для PG бэкап — pg_dump, его делает backup_loop
    cur = await conn.execute("SELECT COUNT(*) FROM chats")
    return (await cur.fetchone())[0] == 0


async def _premigration_backup(conn, backend: str, path: str, first_id: str) -> str | None:
    if backend != "sqlite" or not path or path == ":memory:" or path.startswith("file:") or await _is_fresh(conn, backend):
        return None
    target = f"{path}.pre-migrate-{first_id}.bak"
    if os.path.exists(target):
        return target
    await conn.commit()
    await conn.execute("VACUUM INTO ?", (target,))
    try:
        os.chmod(target, 0o600)
    except OSError:
        pass
    return target


async def run(conn, backend: str, migrations: list[Migration], path: str = "") -> list[str]:
    """Накатывает ещё не применённые миграции; возвращает их id. Сбой миграции — исключение (бот не стартует с битой схемой)."""
    validate(migrations)
    done = await applied(conn)
    pending = [m for m in migrations if m.id not in done]
    if not pending:
        return []
    backup = await _premigration_backup(conn, backend, path, pending[0].id)
    if backup:
        log.info("копия перед миграциями: %s", backup)
    ctx = Ctx(conn, backend)
    ran: list[str] = []
    for m in pending:
        started = time.monotonic()
        try:
            await m.apply(ctx)
            await conn.execute("INSERT OR IGNORE INTO schema_migrations(name) VALUES(?)", (m.id,))
            await conn.commit()
        except BaseException:
            try:
                await conn.rollback()
            except Exception:
                log.exception("rollback после сбоя миграции %s", m.id)
            log.error("миграция %s (%s) не применена", m.id, m.description)
            raise
        log.info("миграция %s: %s (%.2f с)", m.id, m.description, time.monotonic() - started)
        ran.append(m.id)
    return ran
