import logging

from bot import errlog


def boom(where="t.site"):
    try:
        raise ValueError("плохо")
    except Exception:
        errlog.swallowed(where)


def test_counts_and_snapshot():
    for _ in range(3):
        boom("a.f")
    boom("b.g")
    snap = errlog.snapshot()
    assert [(r["where"], r["count"]) for r in snap] == [("a.f", 3), ("b.g", 1)]
    assert "ValueError" in snap[0]["last_error"]
    assert errlog.total() == 4


def test_first_and_milestones_warn_rest_debug(caplog):
    caplog.set_level(logging.DEBUG, logger="bot.suppressed")
    for _ in range(12):
        boom("a.f")
    levels = [r.levelno for r in caplog.records]
    assert levels[0] == logging.WARNING          # первое
    assert levels[9] == logging.WARNING          # 10-е
    assert levels[1] == logging.DEBUG and levels[10] == logging.DEBUG
    assert all(r.exc_info for r in caplog.records)   # traceback не теряется


def test_site_table_is_bounded():
    for i in range(errlog.MAX_SITES + 50):
        boom(f"s{i}")
    assert len(errlog.snapshot(10_000)) <= errlog.MAX_SITES + 1


def test_swallowed_outside_except_is_safe():
    errlog.swallowed("x.y")
    assert errlog.total() == 1
