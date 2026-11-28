import asyncio

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from bot.health import add_health_routes, db_check, jobs_check, queue_check


async def client(app):
    c = TestClient(TestServer(app))
    await c.start_server()
    return c


async def test_ok_with_real_db(db):
    app = web.Application()
    add_health_routes(app)["db"] = lambda: db_check(db)
    c = await client(app)
    r = await c.get("/healthz")
    body = await r.json()
    assert r.status == 200 and body["status"] == "ok" and body["checks"][0]["name"] == "db"
    await c.close()


async def test_failing_and_raising_checks_give_503():
    app = web.Application()
    checks = add_health_routes(app)
    checks["bad"] = lambda: (False, "нет связи")
    def boom(): raise RuntimeError("секрет")
    checks["boom"] = boom
    c = await client(app)
    r = await c.get("/healthz")
    body = await r.json()
    assert r.status == 503 and body["status"] == "fail"
    assert {x["name"]: x["ok"] for x in body["checks"]} == {"bad": False, "boom": False}
    assert "секрет" not in str(body)                       # текст исключения наружу не уходит
    await c.close()


async def test_hanging_check_times_out(monkeypatch):
    import bot.health as h
    monkeypatch.setattr(h, "CHECK_TIMEOUT", 0.05)
    app = web.Application()
    async def hang():
        await asyncio.sleep(5)
    h.add_health_routes(app)["db"] = hang
    c = await client(app)
    r = await asyncio.wait_for(c.get("/healthz"), 2)
    assert r.status == 503
    await c.close()


async def test_jobs_and_queue_checks():
    async def forever(): await asyncio.sleep(60)
    async def quick(): return None
    t_ok, t_dead = asyncio.create_task(forever(), name="ok"), asyncio.create_task(quick(), name="dead")
    await asyncio.sleep(0.01)
    assert jobs_check([t_ok])()[0] is True
    ok, detail = jobs_check([t_ok, t_dead])()
    assert ok is False and "dead" in detail
    t_ok.cancel()

    class Q:
        def __init__(self, n): self._q = asyncio.Queue(maxsize=10); [self._q.put_nowait(0) for _ in range(n)]; self.busy, self.workers = 1, 4
    assert queue_check(Q(2))()[0] is True
    assert queue_check(Q(10))()[0] is False
