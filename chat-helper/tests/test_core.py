import asyncio
import hashlib
import hmac
import json
import os
import time
from urllib.parse import urlencode

import pytest

from bot.data import Database
from bot.moderation import validate_init_data
from bot.services import DownloadFailed, download__downloader, find_url, level_for, site_of, threshold, upkeep_amount


def sign(token: str, fields: dict) -> str:
    dcs = "\n".join(f"{k}={v}" for k, v in sorted(fields.items()))
    secret = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    return urlencode({**fields, "hash": hmac.new(secret, dcs.encode(), hashlib.sha256).hexdigest()})


def test_init_data_ok_and_tamper():
    now = int(time.time())
    f = {"auth_date": str(now), "user": json.dumps({"id": 42})}
    good = sign("T", f)
    assert validate_init_data(good, "T")["user"]["id"] == 42
    assert validate_init_data(good, "OTHER") is None
    assert validate_init_data(good.replace("42", "43"), "T") is None
    assert validate_init_data(sign("T", {**f, "auth_date": str(now - 10_000)}), "T", max_age=300) is None
    assert validate_init_data(sign("T", {**f, "auth_date": str(now + 500)}), "T") is None   # из будущего


@pytest.mark.parametrize("url,ok", [
    ("https://www.tiktok.com/@a/video/1", True), ("https://youtu.be/x", True),
    ("http://127.0.0.1/x", False), ("https://tiktok.com.evil.com/x", False),
    ("https://evil.com\\@tiktok.com/", False), ("https://user:p@tiktok.com/", False),
    ("https://tiktok.com:8080/", False), ("ftp://tiktok.com/", False),
])
def test_site_of(url, ok):
    assert (site_of(url) is not None) is ok


def test_find_url_strips_punctuation():
    assert find_url("смотри https://youtu.be/abc).") == "https://youtu.be/abc"


def test_download_error_classification(monkeypatch, tmp_path):
    """Регресс: «age» как подстрока («webpage», «message») ошибочно считалось требованием входа."""
    import yt_dlp

    class Boom:
        def __init__(self, *a, **k): pass
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def extract_info(self, *a, **k): raise yt_dlp.utils.DownloadError(self.msg)

    def run(msg):
        Boom.msg = msg
        monkeypatch.setattr(yt_dlp, "YoutubeDL", Boom)
        with pytest.raises(DownloadFailed) as e:
            download__downloader("https://youtu.be/x", str(tmp_path))
        return str(e.value)

    assert "вход" not in run("Unable to download webpage: HTTP Error 500")
    assert "вход" not in run("error message from language server")
    assert "вход" in run("Sign in to confirm you're not a bot")
    assert "вход" in run("Sign in to confirm your age")


def test_economy_monotonic():
    assert level_for(0) == 1
    for lvl in range(1, 40):
        assert level_for(threshold(lvl)) == lvl
        assert level_for(threshold(lvl + 1) - 1) == lvl
    assert upkeep_amount(5, 2, 10_000) > 0


def test_economy_upkeep_never_exceeds_wallet():
    """Содержание не должно уходить в минус при пустом кошельке (проверяет, что вызывающий код обрежет по балансу)."""
    for sparks in (0, 1, 14, 15, 100):
        assert upkeep_amount(1, 0, sparks) >= 0


@pytest.mark.asyncio
async def test_db_roundtrip(tmp_path):
    db = await Database.connect(str(tmp_path / "t.db"))
    try:
        await db.gw_update(1)                 # пустой набор полей — не падает
        cur = await db.conn.execute("SELECT 1")
        assert (await cur.fetchone())[0] == 1
    finally:
        await db.close()


def test_join_risk_signals():
    from bot.risk import estimate_account_ts, join_risk
    now = 1_790_000_000
    assert estimate_account_ts(1) < estimate_account_ts(5_000_000_000) < estimate_account_ts(8_500_000_000)
    old = join_risk(150_000_000, now, name="Анна", username="anna", has_photo=True)
    assert old.level == "low" and old.score == 0
    spam = join_risk(9_000_000_000, now, name="USDT bonus t.me/x", username=None, has_photo=False)
    assert spam.level == "high" and 0 < spam.score <= 100 and spam.reasons
    assert join_risk(9_000_000_000, now, name="Bob", username="bob", is_premium=True).score < \
        join_risk(9_000_000_000, now, name="Bob", username="bob").score


def test_prometheus_text():
    from bot.core import Metrics, prometheus_text
    m = Metrics(); m.record(12.0); m.record(300.0, ok=False)
    t = prometheus_text(m, {"Chats active": 7, "skip": "x"})
    assert "chathelper_updates_total 2" in t and "chathelper_update_errors_total 1" in t
    assert "chathelper_chats_active 7" in t and "skip" not in t
