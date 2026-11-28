"""Проверка живости: GET /healthz.

Отдаёт 200 {"status":"ok"}, если все зарегистрированные проверки прошли, иначе 503 с перечнем сбоев. Проверки — это
``app[HEALTH_CHECKS][имя] = функция() -> (ok, подробность)`` (обычная или async); сбой самой проверки считается провалом.
Каждая ограничена по времени, чтобы зависшая БД не повесила и сам healthcheck. Подробности — без секретов.
Caddy проксирует только перечисленные пути, /healthz наружу не публикуется: его опрашивает Docker изнутри контейнера.
"""
from __future__ import annotations

import asyncio
import inspect
import time

from aiohttp import web

HEALTH_CHECKS = web.AppKey("health_checks", dict)
CHECK_TIMEOUT = 3.0


async def _run(name: str, fn) -> dict:
    started = time.monotonic()
    try:
        res = fn()
        if inspect.isawaitable(res):
            res = await asyncio.wait_for(res, CHECK_TIMEOUT)
        ok, detail = res if isinstance(res, tuple) else (bool(res), "")
    except asyncio.TimeoutError:
        ok, detail = False, f"таймаут {CHECK_TIMEOUT:g} с"
    except Exception as e:                              # проверка не должна ронять обработчик
        ok, detail = False, f"{type(e).__name__}"
    return {"name": name, "ok": bool(ok), "detail": str(detail)[:200], "ms": int((time.monotonic() - started) * 1000)}


def add_health_routes(app: web.Application) -> dict:
    if HEALTH_CHECKS not in app:
        app[HEALTH_CHECKS] = {}

    async def healthz(request: web.Request) -> web.Response:
        results = await asyncio.gather(*(_run(n, f) for n, f in list(app[HEALTH_CHECKS].items())))
        ok = all(r["ok"] for r in results)
        return web.json_response({"status": "ok" if ok else "fail", "checks": results},
                                 status=200 if ok else 503, headers={"Cache-Control": "no-store"})

    app.router.add_get("/healthz", healthz)
    return app[HEALTH_CHECKS]


async def db_check(db) -> tuple[bool, str]:
    cur = await db.conn.execute("SELECT 1")
    await cur.fetchone()
    return True, db.backend


def queue_check(uq, limit: float = 0.9):
    def check() -> tuple[bool, str]:
        size, cap = uq._q.qsize(), uq._q.maxsize or 1
        return size < cap * limit, f"очередь {size}/{cap}, занято {uq.busy}/{uq.workers}"
    return check


def jobs_check(tasks: list):
    def check() -> tuple[bool, str]:
        dead = [t.get_name() for t in tasks if t.done()]
        return not dead, f"остановлены: {', '.join(dead)}" if dead else f"{len(tasks)} задач работают"
    return check
