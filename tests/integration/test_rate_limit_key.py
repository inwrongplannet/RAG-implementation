import json

from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from ragframework.api.deps import _rate_limit_key
from ragframework.config import get_settings


def _enable_auth(monkeypatch):
    monkeypatch.setenv("AUTH_ENABLED", "true")
    monkeypatch.setenv("API_KEYS", json.dumps({"sk-good": ["query"]}))
    get_settings.cache_clear()


def test_rotating_invalid_tokens_share_one_bucket(monkeypatch):
    _enable_auth(monkeypatch)
    try:
        limiter = Limiter(key_func=_rate_limit_key)
        app = FastAPI()
        app.state.limiter = limiter
        app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

        @app.get("/x")
        @limiter.limit("3/minute")
        def x(request: Request):
            return {"ok": True}

        client = TestClient(app)
        codes = [
            client.get("/x", headers={"Authorization": f"Bearer fake-{i}"}).status_code
            for i in range(6)
        ]
        assert codes[:3] == [200, 200, 200]
        assert all(c == 429 for c in codes[3:])
    finally:
        get_settings.cache_clear()


def test_valid_key_gets_own_bucket(monkeypatch):
    _enable_auth(monkeypatch)
    try:
        req = type("R", (), {"headers": {"Authorization": "Bearer sk-good"},
                             "client": type("C", (), {"host": "1.2.3.4"})()})()
        fake = type("R", (), {"headers": {"Authorization": "Bearer nope"},
                              "client": type("C", (), {"host": "1.2.3.4"})()})()
        assert _rate_limit_key(req) == "key:sk-good"  # type: ignore[arg-type]
        assert _rate_limit_key(fake) == "1.2.3.4"  # type: ignore[arg-type]
    finally:
        get_settings.cache_clear()
