import sqlite3

import aiosqlite
import pytest

from bot import migrations as mg
from bot.data import MIGRATIONS, Database


async def cols(db, table):
    cur = await db.conn.execute(f"PRAGMA table_info({table})")
    return {r[1] for r in await cur.fetchall()}


async def test_fresh_db_applies_everything(db):
    cur = await db.conn.execute("SELECT name FROM schema_migrations")
    done = {r[0] for r in await cur.fetchall()}
    assert {m.id for m in MIGRATIONS} <= done
    assert {"kind", "level", "attempts"} <= await cols(db, "captchas")
    assert "duration" in await cols(db, "mod_log")
    assert "role" in await cols(db, "panel_staff")


async def test_reconnect_is_noop(tmp_path):
    p = str(tmp_path / "x.db")
    d = await Database.connect(p)
    await d.close()
    raw = await aiosqlite.connect(p)
    assert await mg.run(raw, "sqlite", MIGRATIONS, p) == []
    await raw.close()


async def test_legacy_db_is_upgraded_and_backed_up(tmp_path):
    """Старая база без колонок и без журнала миграций: колонки добавляются, данные целы, рядом лежит копия."""
    p = str(tmp_path / "old.db")
    d = await Database.connect(p)
    await d.close()
    con = sqlite3.connect(p)
    con.executescript("""
        DROP TABLE captchas;
        CREATE TABLE captchas(chat_id INTEGER, user_id INTEGER, code TEXT);
        INSERT INTO captchas VALUES(1,2,'abc');
        DROP TABLE panel_staff;
        DELETE FROM schema_migrations WHERE name LIKE '0%';
        INSERT INTO chats(chat_id,title,type,added_at,last_seen,active) VALUES(1,'t','supergroup',0,0,1);
    """)
    con.commit(); con.close()
    d = await Database.connect(p)
    assert {"kind", "level", "attempts"} <= await cols(d, "captchas")
    cur = await d.conn.execute("SELECT code FROM captchas")
    assert (await cur.fetchone())[0] == "abc"
    await d.close()
    backups = list(tmp_path.glob("old.db.pre-migrate-*.bak"))
    assert len(backups) == 1
    bk = sqlite3.connect(backups[0])
    assert "kind" not in {r[1] for r in bk.execute("PRAGMA table_info(captchas)")}   # копия — состояние ДО миграций
    bk.close()


async def test_failed_migration_rolls_back_and_is_not_recorded(tmp_path):
    p = str(tmp_path / "f.db")
    d = await Database.connect(p)
    await d.close()

    async def good(c):
        await c.conn.execute("CREATE TABLE t_ok(x INTEGER)")

    async def bad(c):
        await c.conn.execute("CREATE TABLE t_half(x INTEGER)")
        await c.conn.execute("THIS IS NOT SQL")

    steps = [mg.Migration("9001_good", "ok", good), mg.Migration("9002_bad", "boom", bad)]
    raw = await aiosqlite.connect(p)
    with pytest.raises(Exception):
        await mg.run(raw, "sqlite", steps, p)
    assert "9001_good" in await mg.applied(raw)          # успешная осталась
    assert "9002_bad" not in await mg.applied(raw)       # упавшая — не записана, повторится при следующем старте
    await raw.close()


def test_validation_rejects_duplicates_and_disorder():
    async def f(c): ...
    with pytest.raises(ValueError):
        mg.validate([mg.Migration("0001_a", "", f), mg.Migration("0001_a", "", f)])
    with pytest.raises(ValueError):
        mg.validate([mg.Migration("0002_a", "", f), mg.Migration("0001_b", "", f)])


def test_real_registry_is_valid():
    mg.validate(MIGRATIONS)


async def test_add_column_rejects_bad_identifiers(db):
    ctx = mg.Ctx(db._raw, "sqlite")
    with pytest.raises(ValueError):
        await ctx.add_column("captchas; DROP TABLE chats", "x", "INTEGER")
    assert await ctx.add_column("captchas", "newcol", "INTEGER DEFAULT 0") is True
    assert await ctx.add_column("captchas", "newcol", "INTEGER DEFAULT 0") is False
