import pytest

from bot.confirm import ConfirmError, ConfirmStore


class Clock:
    t = 1000.0
    def __call__(self):
        return self.t


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def store(clock):
    return ConfirmStore(ttl=300, max_attempts=3, min_interval=20, clock=clock)


def test_happy_path_and_single_use(store):
    code = store.issue(1, "ban", {"user_id": 5})
    assert len(code) == 6 and code.isdigit()
    store.verify(1, "ban", {"user_id": 5}, code)
    with pytest.raises(ConfirmError):                      # одноразовый
        store.verify(1, "ban", {"user_id": 5}, code)


def test_bound_to_params(store):
    code = store.issue(1, "ban", {"user_id": 5})
    with pytest.raises(ConfirmError, match="другого действия"):
        store.verify(1, "ban", {"user_id": 6}, code)
    with pytest.raises(ConfirmError):                      # и после подмены код сгорел
        store.verify(1, "ban", {"user_id": 5}, code)


def test_bound_to_user_and_action(store):
    code = store.issue(1, "ban", {})
    with pytest.raises(ConfirmError):
        store.verify(2, "ban", {}, code)
    with pytest.raises(ConfirmError):
        store.verify(1, "flags", {}, code)


def test_expiry(store, clock):
    code = store.issue(1, "ban", {})
    clock.t += 301
    with pytest.raises(ConfirmError, match="истёк"):
        store.verify(1, "ban", {}, code)


def test_attempt_limit_burns_code(store):
    code = store.issue(1, "ban", {})
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(3):
        with pytest.raises(ConfirmError):
            store.verify(1, "ban", {}, wrong)
    with pytest.raises(ConfirmError):                      # даже верный код уже не работает
        store.verify(1, "ban", {}, code)


@pytest.mark.parametrize("bad", [None, "", "abc", 123456, "12 34 56", "１２３４５６"])
def test_garbage_codes_rejected(store, bad):
    store.issue(1, "ban", {})
    with pytest.raises(ConfirmError):
        store.verify(1, "ban", {}, bad)


def test_issue_rate_limit(store, clock):
    store.issue(1, "ban", {})
    with pytest.raises(ConfirmError) as e:
        store.issue(1, "flags", {})
    assert e.value.status == 429
    clock.t += 21
    store.issue(1, "flags", {})


def test_revoke_allows_reissue(store):
    store.issue(1, "ban", {})
    store.revoke(1, "ban")
    store.issue(1, "ban", {})


def test_entries_bounded(clock):
    s = ConfirmStore(max_entries=10, min_interval=0, clock=clock)
    for uid in range(50):
        s.issue(uid, "ban", {})
    assert len(s._entries) <= 10
