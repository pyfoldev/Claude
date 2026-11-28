"""Учёт подавленных исключений.

Раньше десятки блоков ``except Exception: pass`` молча глотали ошибки — сбой становился невидимым. ``swallowed(where)``
вызывается внутри такого блока и ничего не меняет в логике (исключение по-прежнему подавлено), но:
  * первое исключение из каждого места пишется в лог уровня WARNING с traceback;
  * дальше — DEBUG, а на 10-м, 100-м, 1000-м… повторе снова WARNING с числом повторов (вспышка ошибок видна в логе);
  * счётчики доступны через ``snapshot()`` — их показывает панель владельца (/panel/api/owner/errors).
"""
from __future__ import annotations

import logging
import sys
import threading
import time

log = logging.getLogger("bot.suppressed")

_lock = threading.Lock()
_counts: dict[str, int] = {}
_last: dict[str, tuple[float, str]] = {}
MAX_SITES = 500          # не растём без границ, если места генерируются динамически


def _is_milestone(n: int) -> bool:
    return n >= 10 and n == 10 ** (len(str(n)) - 1)


def swallowed(where: str) -> None:
    """Вызывать первой строкой внутри ``except Exception:``, который подавляет ошибку."""
    exc = sys.exc_info()[1]
    with _lock:
        if where not in _counts and len(_counts) >= MAX_SITES:
            where = "other"
        n = _counts[where] = _counts.get(where, 0) + 1
        _last[where] = (time.time(), f"{type(exc).__name__}: {exc}"[:300] if exc else "")
    if n == 1:
        log.warning("подавлено исключение в %s", where, exc_info=True)
    elif _is_milestone(n):
        log.warning("исключение в %s повторилось %d раз", where, n, exc_info=True)
    else:
        log.debug("подавлено исключение в %s (#%d)", where, n, exc_info=True)


def snapshot(limit: int = 50) -> list[dict]:
    """Места с подавленными ошибками, самые частые первыми."""
    with _lock:
        rows = [{"where": w, "count": c, "last_ts": int(_last[w][0]), "last_error": _last[w][1]}
                for w, c in _counts.items()]
    rows.sort(key=lambda r: (-r["count"], r["where"]))
    return rows[:limit]


def total() -> int:
    with _lock:
        return sum(_counts.values())


def reset() -> None:
    with _lock:
        _counts.clear()
        _last.clear()
