"""Оценка риска нового участника по открытым признакам профиля (без запросов к Telegram).

Чистые функции: их удобно тестировать и подключать к капче (усложнять проверку), карантину новичков и журналу.
Возраст аккаунта оцениваем по user_id: id в Telegram растут со временем, поэтому большой id — свежий аккаунт.
Ориентиры (id → месяц регистрации) грубые, шаг в ±1–2 месяца для оценки риска достаточен.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

# (user_id, unix-время): опорные точки известных диапазонов id; между ними — линейная интерполяция
_ID_ANCHORS = (
    (0, 1_376_000_000),             # 2013
    (100_000_000, 1_450_000_000),   # конец 2015
    (500_000_000, 1_540_000_000),   # 2018
    (1_000_000_000, 1_610_000_000), # начало 2021
    (2_000_000_000, 1_630_000_000), # 2021
    (5_000_000_000, 1_650_000_000), # 2022
    (6_000_000_000, 1_690_000_000), # 2023
    (7_000_000_000, 1_725_000_000), # 2024
    (8_000_000_000, 1_760_000_000), # 2025
)
_SUSPECT_NAME = re.compile(r"(https?://|t\.me/|@\w{4,}|\.(?:com|ru|io|xyz|top)\b|crypto|usdt|airdrop|bonus|casino|"
                           r"заработ|инвест|казино|ставк|18\+|интим|работа\s*онлайн)", re.IGNORECASE)


def estimate_account_ts(user_id: int) -> int:
    """Примерная дата регистрации аккаунта (unix-время) по его id."""
    if user_id <= 0:
        return 0
    for (i0, t0), (i1, t1) in zip(_ID_ANCHORS, _ID_ANCHORS[1:]):
        if user_id <= i1:
            return int(t0 + (t1 - t0) * (user_id - i0) / (i1 - i0))
    i0, t0 = _ID_ANCHORS[-1]
    prev_i, prev_t = _ID_ANCHORS[-2]
    rate = (t0 - prev_t) / (i0 - prev_i)
    return int(t0 + rate * (user_id - i0))


@dataclass
class Risk:
    score: int = 0
    reasons: list[str] = field(default_factory=list)

    @property
    def level(self) -> str:
        return "high" if self.score >= 60 else "medium" if self.score >= 30 else "low"


def join_risk(user_id: int, now: int, *, name: str = "", username: str | None = None, is_premium: bool = False,
              has_photo: bool | None = None, bio: str = "") -> Risk:
    """Сумма сигналов 0–100. has_photo=None — неизвестно (сигнал не учитывается)."""
    r = Risk()

    def add(points: int, why: str) -> None:
        r.score += points
        r.reasons.append(why)

    age_days = (now - estimate_account_ts(user_id)) / 86400
    if age_days < 30:
        add(30, "аккаунт младше месяца")
    elif age_days < 180:
        add(12, "аккаунт младше полугода")
    if not username:
        add(8, "нет @username")
    if has_photo is False:
        add(10, "нет аватара")
    if _SUSPECT_NAME.search(name or ""):
        add(30, "в имени ссылка/реклама")
    if _SUSPECT_NAME.search(bio or ""):
        add(20, "в «о себе» ссылка/реклама")
    if len(name or "") > 40:
        add(8, "очень длинное имя")
    if is_premium:
        r.score -= 15
        r.reasons.append("Premium (−15)")
    r.score = max(0, min(100, r.score))
    return r
