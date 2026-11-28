"""Подтверждение опасных действий в веб-панели одноразовым кодом (второй фактор).

Первый запрос без кода выпускает 6-значный код, бот присылает его человеку в личку Telegram; действие выполняется только
повторным запросом с этим кодом. Код привязан к человеку, действию и ТОЧНЫМ параметрам (подменить цель после выдачи нельзя),
живёт ``ttl`` секунд, одноразовый, после ``max_attempts`` неверных попыток сгорает. Выпуск кодов ограничен по частоте.
В памяти хранятся только хэши кодов.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import time
from dataclasses import dataclass


class ConfirmError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status, self.message = status, message


@dataclass
class _Entry:
    params: str
    digest: bytes
    expires: float
    attempts: int = 0


class ConfirmStore:
    def __init__(self, ttl: float = 300.0, max_attempts: int = 5, min_interval: float = 20.0,
                 max_entries: int = 1000, clock=time.monotonic):
        self.ttl, self.max_attempts, self.min_interval, self.max_entries = ttl, max_attempts, min_interval, max_entries
        self._clock = clock
        self._key = secrets.token_bytes(32)
        self._entries: dict[tuple[int, str], _Entry] = {}
        self._issued_at: dict[int, float] = {}

    @staticmethod
    def canon(params: dict | None) -> str:
        return json.dumps(params or {}, sort_keys=True, ensure_ascii=False, separators=(",", ":"))

    def _digest(self, uid: int, action: str, code: str) -> bytes:
        return hmac.new(self._key, f"{uid}|{action}|{code}".encode(), hashlib.sha256).digest()

    def _gc(self, now: float) -> None:
        if len(self._entries) >= self.max_entries:
            for k in [k for k, e in self._entries.items() if e.expires <= now]:
                self._entries.pop(k, None)
            while len(self._entries) >= self.max_entries:
                self._entries.pop(next(iter(self._entries)))
        for u in [u for u, t in self._issued_at.items() if now - t > self.min_interval]:
            self._issued_at.pop(u, None)

    def issue(self, uid: int, action: str, params: dict | None = None) -> str:
        now = self._clock()
        self._gc(now)
        last = self._issued_at.get(uid)
        if last is not None and now - last < self.min_interval:
            raise ConfirmError(429, f"Код уже отправлен. Повторить можно через {int(self.min_interval - (now - last)) + 1} с.")
        code = f"{secrets.randbelow(10**6):06d}"
        self._entries[(uid, action)] = _Entry(self.canon(params), self._digest(uid, action, code), now + self.ttl)
        self._issued_at[uid] = now
        return code

    def revoke(self, uid: int, action: str) -> None:
        self._entries.pop((uid, action), None)
        self._issued_at.pop(uid, None)

    def verify(self, uid: int, action: str, params: dict | None, code) -> None:
        """Успех — тихо и код сгорает; иначе ConfirmError."""
        key = (uid, action)
        e = self._entries.get(key)
        now = self._clock()
        if e is None or e.expires <= now:
            self._entries.pop(key, None)
            raise ConfirmError(403, "Код не запрашивали или он истёк — запросите новый.")
        e.attempts += 1
        if e.attempts > self.max_attempts:
            self._entries.pop(key, None)
            raise ConfirmError(403, "Слишком много неверных попыток — запросите новый код.")
        ok_code = isinstance(code, str) and code.strip().isdigit() and hmac.compare_digest(e.digest, self._digest(uid, action, code.strip()))
        if not ok_code:
            if e.attempts >= self.max_attempts:
                self._entries.pop(key, None)
            raise ConfirmError(403, "Неверный код.")
        if not hmac.compare_digest(e.params.encode(), self.canon(params).encode()):
            self._entries.pop(key, None)
            raise ConfirmError(403, "Код выдан для другого действия — запросите новый.")
        self._entries.pop(key, None)
