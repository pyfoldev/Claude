import hashlib
import hmac
import json
import sys
import time
from pathlib import Path
from urllib.parse import urlencode

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "source"))

BOT_TOKEN = "123456:TEST-TOKEN"


def sign_init_data(uid: int, token: str = BOT_TOKEN, auth_date: int | None = None, **user) -> str:
    """Подписанный Telegram initData, как его присылает мини-приложение."""
    fields = {"auth_date": str(auth_date or int(time.time())), "query_id": "AAA",
              "user": json.dumps({"id": uid, "first_name": f"u{uid}", **user})}
    dcs = "\n".join(f"{k}={v}" for k, v in sorted(fields.items()))
    secret = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    fields["hash"] = hmac.new(secret, dcs.encode(), hashlib.sha256).hexdigest()
    return urlencode(fields)


@pytest.fixture
async def db(tmp_path):
    from bot.data import Database
    d = await Database.connect(str(tmp_path / "t.db"))
    yield d
    await d.close()


@pytest.fixture(autouse=True)
def _reset_errlog():
    from bot import errlog
    errlog.reset()
    yield
    errlog.reset()
