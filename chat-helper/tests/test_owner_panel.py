import csv
import io
import time

import pytest
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from bot import errlog
from bot.core import Runtime
from bot.web import PanelContext, add_panel_routes
from conftest import BOT_TOKEN, sign_init_data

OWNER, ASSISTANT, VIEWER, STRANGER = 1000, 2000, 3000, 4000


class FakeBot:
    def __init__(self):
        self.sent: list[tuple[int, str]] = []
        self.fail = False

    async def send_message(self, uid, text, **kw):
        if self.fail:
            raise RuntimeError("forbidden")
        self.sent.append((uid, text))

    def last_code(self, uid):
        text = [t for u, t in self.sent if u == uid][-1]
        return text.split("<code>")[1].split("</code>")[0]


@pytest.fixture
async def env(db):
    bot = FakeBot()
    ctx = PanelContext(bot=bot, db=db, bot_token=BOT_TOKEN, owner_ids=frozenset({OWNER}), rt=Runtime(), rate_limit=10_000)
    ctx.confirm.min_interval = 0
    app = web.Application()
    add_panel_routes(app, ctx)
    client = TestClient(TestServer(app))
    await client.start_server()
    now = int(time.time())
    await db.staff_set(ASSISTANT, "assistant", OWNER, now)
    await db.staff_set(VIEWER, "viewer", OWNER, now)
    yield client, ctx, bot, db
    await client.close()


def H(uid, **extra):
    return {"X-Init-Data": sign_init_data(uid), **extra}


async def post(client, uid, path, body, **hdr):
    return await client.post("/panel/api" + path, json=body, headers=H(uid, **hdr))


async def get(client, uid, path, **hdr):
    return await client.get("/panel/api" + path, headers=H(uid, **hdr))


# ---------- роли ----------
async def test_stranger_has_no_owner_access(env):
    c, *_ = env
    for p in ("/owner/status", "/owner/dashboard", "/owner/log", "/owner/log.csv", "/owner/staff", "/owner/errors"):
        assert (await get(c, STRANGER, p)).status == 403, p


async def test_unsigned_requests_rejected(env):
    c, *_ = env
    r = await c.get("/panel/api/owner/status", headers={"X-Init-Data": sign_init_data(OWNER, token="999:OTHER")})
    assert r.status == 401


async def test_me_reports_role(env):
    c, *_ = env
    assert (await (await get(c, OWNER, "/me")).json())["role"] == "owner"
    assert (await (await get(c, ASSISTANT, "/me")).json())["role"] == "assistant"
    assert (await (await get(c, STRANGER, "/me")).json())["role"] is None


async def test_viewer_reads_but_cannot_write(env):
    c, ctx, bot, db = env
    assert (await get(c, VIEWER, "/owner/status")).status == 200
    assert (await post(c, VIEWER, "/owner/ban", {"user_id": 77, "ban": True})).status == 403
    assert (await post(c, VIEWER, "/owner/flags", {"key": "ai", "value": 0})).status == 403
    assert (await get(c, VIEWER, "/owner/backup")).status == 403
    assert (await post(c, VIEWER, "/owner/staff", {"user_id": 5, "role": "viewer"})).status == 403


async def test_assistant_can_ban_but_not_admin_things(env):
    c, ctx, bot, db = env
    assert (await post(c, ASSISTANT, "/owner/flags", {"key": "ai", "value": 0})).status == 403
    assert (await post(c, ASSISTANT, "/owner/staff", {"user_id": 5, "role": "viewer"})).status == 403
    assert (await get(c, ASSISTANT, "/owner/backup")).status == 403
    r = await post(c, ASSISTANT, "/owner/ban", {"user_id": 77, "ban": True})
    assert r.status == 428                                   # дошли до второго фактора — права есть


async def test_role_revocation_is_effective_quickly(env):
    c, ctx, bot, db = env
    assert (await get(c, VIEWER, "/owner/status")).status == 200
    assert (await post(c, OWNER, "/owner/staff", {"user_id": VIEWER, "role": "none", "code": await _code(c, bot, "/owner/staff", {"user_id": VIEWER, "role": "none"})})).status == 200
    assert (await get(c, VIEWER, "/owner/status")).status == 403


async def _code(c, bot, path, body, uid=OWNER):
    r = await post(c, uid, path, body)
    assert r.status == 428, await r.text()
    return bot.last_code(uid)


# ---------- второй фактор ----------
async def test_ban_requires_code_and_binds_to_target(env):
    c, ctx, bot, db = env
    r = await post(c, OWNER, "/owner/ban", {"user_id": 77, "ban": True})
    j = await r.json()
    assert r.status == 428 and j["confirm_required"] is True
    assert 77 not in ctx.rt.banned_users                       # без кода ничего не произошло
    code = bot.last_code(OWNER)
    # код, выданный на 77, нельзя применить к 88
    assert (await post(c, OWNER, "/owner/ban", {"user_id": 88, "ban": True, "code": code})).status == 403
    assert 88 not in ctx.rt.banned_users
    code = await _code(c, bot, "/owner/ban", {"user_id": 77, "ban": True})
    assert (await post(c, OWNER, "/owner/ban", {"user_id": 77, "ban": True, "code": code})).status == 200
    assert 77 in ctx.rt.banned_users
    assert (await post(c, OWNER, "/owner/ban", {"user_id": 77, "ban": True, "code": code})).status == 403   # код одноразовый


async def test_wrong_code_rejected(env):
    c, ctx, bot, db = env
    await post(c, OWNER, "/owner/ban", {"user_id": 77, "ban": True})
    right = bot.last_code(OWNER)
    wrong = "000000" if right != "000000" else "999999"
    assert (await post(c, OWNER, "/owner/ban", {"user_id": 77, "ban": True, "code": wrong})).status == 403
    assert 77 not in ctx.rt.banned_users


async def test_unban_needs_no_code(env):
    c, ctx, bot, db = env
    await db.bot_ban("user", 77, "x", 1)
    ctx.rt.banned_users.add(77)
    assert (await post(c, OWNER, "/owner/ban", {"user_id": 77, "ban": False})).status == 200
    assert 77 not in ctx.rt.banned_users


async def test_cannot_ban_owner(env):
    c, *_ = env
    assert (await post(c, OWNER, "/owner/ban", {"user_id": OWNER, "ban": True})).status == 400


async def test_flags_and_backup_need_code(env):
    c, ctx, bot, db = env
    r = await post(c, OWNER, "/owner/flags", {"key": "ai", "value": 0})
    assert r.status == 428
    code = bot.last_code(OWNER)
    assert (await post(c, OWNER, "/owner/flags", {"key": "ai", "value": 0, "code": code})).status == 200
    assert ctx.rt.flag("ai") is False
    r = await get(c, OWNER, "/owner/backup")
    assert r.status == 428
    code = bot.last_code(OWNER)
    r = await get(c, OWNER, "/owner/backup", **{"X-Confirm-Code": code})
    assert r.status == 200 and len(await r.read()) > 1000


async def test_dm_failure_gives_clear_error_and_no_pending_code(env):
    c, ctx, bot, db = env
    bot.fail = True
    r = await post(c, OWNER, "/owner/ban", {"user_id": 77, "ban": True})
    assert r.status == 409 and "Start" in (await r.json())["error"]
    bot.fail = False
    assert (await post(c, OWNER, "/owner/ban", {"user_id": 77, "ban": True})).status == 428   # выпуск снова возможен


async def test_2fa_can_be_switched_off(env):
    c, ctx, bot, db = env
    ctx.confirm_mode = "off"
    assert (await post(c, OWNER, "/owner/ban", {"user_id": 77, "ban": True})).status == 200
    assert bot.sent == []


# ---------- помощники ----------
async def test_staff_lifecycle(env):
    c, ctx, bot, db = env
    body = {"user_id": 555, "role": "assistant"}
    body["code"] = await _code(c, bot, "/owner/staff", body)
    assert (await post(c, OWNER, "/owner/staff", body)).status == 200
    j = await (await get(c, OWNER, "/owner/staff")).json()
    assert {s["id"]: s["role"] for s in j["staff"]}[555] == "assistant"
    assert j["owners"][0]["id"] == OWNER
    assert (await get(c, 555, "/owner/status")).status == 200
    audit = await db.recent_owner_log(5)
    assert any(a["action"] == "помощник" for a in audit)


async def test_staff_validation(env):
    c, *_ = env
    assert (await post(c, OWNER, "/owner/staff", {"user_id": OWNER, "role": "viewer"})).status == 400
    assert (await post(c, OWNER, "/owner/staff", {"user_id": 5, "role": "root"})).status == 400
    assert (await post(c, OWNER, "/owner/staff", {"user_id": "5", "role": "viewer"})).status == 400
    assert (await post(c, OWNER, "/owner/staff", {"user_id": True, "role": "viewer"})).status == 400


# ---------- журнал, CSV, графики, ошибки ----------
async def seed_logs(db):
    now = int(time.time())
    await db.upsert_chat(-100, "Чат А", "supergroup", None, now)
    await db.upsert_chat(-200, "Чат Б", "supergroup", None, now)
    await db.log_action(-100, 11, 22, "бан", "спам", now - 300, 3600)
    await db.log_action(-100, 11, 23, "мут", "флуд", now - 200, None)
    await db.log_action(-200, 12, 24, "бан", "=HYPERLINK(\"http://evil\")", now - 100, None)
    await db.log_owner(OWNER, "бэкап", "скачан", now - 50)


async def test_log_search_and_filters(env):
    c, ctx, bot, db = env
    await seed_logs(db)
    j = await (await get(c, VIEWER, "/owner/log")).json()
    assert j["total"] == 4 and j["items"][0]["source"] == "owner"          # новые сверху
    j = await (await get(c, VIEWER, "/owner/log?source=mod&q=бан")).json()
    assert j["total"] == 2
    j = await (await get(c, VIEWER, "/owner/log?chat=-100")).json()
    assert j["total"] == 2 and all(i["chat"] == "Чат А" for i in j["items"])
    j = await (await get(c, VIEWER, "/owner/log?q=23")).json()              # по id цели
    assert j["total"] == 1 and j["items"][0]["action"] == "мут"
    j = await (await get(c, VIEWER, "/owner/log?q=%25")).json()             # % — не шаблон
    assert j["total"] == 0


async def test_log_bad_params(env):
    c, *_ = env
    for q in ("source=zzz", "chat=abc", "page=-1", "page=x", "from=1e3"):
        assert (await get(c, VIEWER, "/owner/log?" + q)).status == 400, q


async def test_csv_export_and_formula_injection(env):
    c, ctx, bot, db = env
    await seed_logs(db)
    r = await get(c, VIEWER, "/owner/log.csv?source=mod")
    assert r.status == 200 and r.headers["Content-Type"].startswith("text/csv")
    assert "attachment" in r.headers["Content-Disposition"]
    text = (await r.read()).decode("utf-8-sig")
    rows = list(csv.DictReader(io.StringIO(text)))
    assert len(rows) == 3
    evil = [x for x in rows if x["chat_id"] == "-200"][0]
    assert evil["detail"].startswith("'=")                                  # формула обезврежена
    assert evil["chat_id"] == "-200"                                        # числа не портим
    assert any(a["action"] == "экспорт журнала" for a in await db.recent_owner_log(5))


async def test_dashboard(env):
    c, ctx, bot, db = env
    await seed_logs(db)
    now = int(time.time())
    await db.conn.execute("INSERT INTO msg_hourly(chat_id,user_id,hour_ts,n) VALUES(-100,1,?,5),(-200,2,?,7)", (now // 3600 * 3600, now // 3600 * 3600))
    await db.conn.commit()
    j = await (await get(c, VIEWER, "/owner/dashboard?days=7")).json()
    assert j["totals"] == {"messages": 12, "mod": 3}
    assert [t["title"] for t in j["top_chats"]] == ["Чат Б", "Чат А"]
    assert j["mod_kinds"][0] == {"action": "бан", "n": 2}
    assert j["bucket"] == "day"
    assert (await (await get(c, VIEWER, "/owner/dashboard?days=1")).json())["bucket"] == "hour"
    for bad in ("days=0", "days=91", "days=x"):
        assert (await get(c, VIEWER, "/owner/dashboard?" + bad)).status == 400


async def test_errors_endpoint_exposes_suppressed(env):
    c, *_ = env
    try:
        raise KeyError("k")
    except Exception:
        errlog.swallowed("demo.site")
    j = await (await get(c, VIEWER, "/owner/errors")).json()
    assert j["total"] == 1 and j["items"][0]["where"] == "demo.site"
    st = await (await get(c, VIEWER, "/owner/status")).json()
    assert st["suppressed_errors"] == 1 and st["role"] == "viewer"


async def test_purge_and_bulk_ban_need_code_in_all_mode(env):
    from bot.moderation import CONFIRM_PHRASE
    c, ctx, bot, db = env
    await db.upsert_chat(-100, "Чат А", "supergroup", None, int(time.time()))
    ctx.confirm_mode = "all"
    r = await post(c, OWNER, "/chats/-100/purge", {"confirm": CONFIRM_PHRASE})
    assert r.status == 428
    r = await post(c, OWNER, "/chats/-100/bulk-ban", {"targets": "123456789 987654321", "reason": "тест"})
    assert r.status == 428
    ctx.confirm_mode = "owner"                                  # в режиме owner чатовые действия кодом не закрыты
    assert (await post(c, OWNER, "/chats/-100/purge", {"confirm": "нет"})).status == 400
