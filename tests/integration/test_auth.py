import json
import uuid

import pytest
from fastapi.testclient import TestClient
from langchain_core.language_models.fake_chat_models import FakeListChatModel

from ragframework.config import get_settings


def _make_app(monkeypatch, tmp_path):
    monkeypatch.setenv("LLM_CONFIG__API_KEY", "sk-test-key")
    monkeypatch.setenv("ASYNC_INGESTION", "false")
    monkeypatch.setenv("AUTH_ENABLED", "true")
    monkeypatch.setenv("API_KEYS", json.dumps({
        "sk-query-key": ["query"],
        "sk-ingest-key": ["ingest"],
        "sk-admin-key": ["query", "ingest"],
    }))
    monkeypatch.setenv("CACHE_BACKEND", "memory")
    monkeypatch.setenv("MEMORY_BACKEND", "memory")

    import ragframework.api.routers.health
    import ragframework.api.routers.ingestion
    import ragframework.api.routers.query
    from tests.conftest import MockChain, MockChatModel, MockVectorStore

    mock_vs = MockVectorStore()
    mock_llm = MockChatModel()
    mock_chain = MockChain()

    monkeypatch.setattr(ragframework.api.routers.query, "get_vector_store", lambda s: mock_vs)
    monkeypatch.setattr(ragframework.api.routers.query, "get_llm", lambda s: mock_llm)
    monkeypatch.setattr(ragframework.api.routers.query, "build_rag_chain", lambda *a, **kw: mock_chain)  # noqa: E501
    monkeypatch.setattr(ragframework.api.routers.ingestion, "get_vector_store", lambda s: mock_vs)
    monkeypatch.setattr(ragframework.api.routers.health, "get_vector_store", lambda s: mock_vs)
    monkeypatch.setattr(ragframework.api.routers.health, "get_llm", lambda s: mock_llm)

    from ragframework.api.main import create_app
    return TestClient(create_app())


def _pdf_bytes():
    from fpdf import FPDF
    pdf = FPDF()
    pdf.add_page()
    try:
        pdf.add_font("Noto", "", "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf")
        pdf.set_font("Noto", size=12)
    except Exception:
        pdf.set_font("Helvetica", size=12)
    pdf.cell(text="test")
    r = pdf.output(dest="S")
    return bytes(r) if isinstance(r, bytearray) else r.encode("latin-1") if isinstance(r, str) else r  # noqa: E501


class TestAuthQuery:
    def test_without_auth_returns_401(self, monkeypatch, tmp_path):
        client = _make_app(monkeypatch, tmp_path)
        response = client.post("/v1/query", json={"query": "hello", "session_id": "s"})
        assert response.status_code == 401

    def test_with_correct_scope_returns_200(self, monkeypatch, tmp_path):
        client = _make_app(monkeypatch, tmp_path)
        response = client.post(
            "/v1/query",
            json={"query": "hello", "session_id": "s"},
            headers={"Authorization": "Bearer sk-query-key"},
        )
        assert response.status_code == 200

    def test_with_ingest_only_key_returns_403(self, monkeypatch, tmp_path):
        client = _make_app(monkeypatch, tmp_path)
        response = client.post(
            "/v1/query",
            json={"query": "hello", "session_id": "s"},
            headers={"Authorization": "Bearer sk-ingest-key"},
        )
        assert response.status_code == 403

    def test_with_invalid_key_returns_401(self, monkeypatch, tmp_path):
        client = _make_app(monkeypatch, tmp_path)
        response = client.post(
            "/v1/query",
            json={"query": "hello", "session_id": "s"},
            headers={"Authorization": "Bearer sk-nonexistent"},
        )
        assert response.status_code == 401


class TestAuthIngestion:
    def test_upload_without_auth_returns_401(self, monkeypatch, tmp_path):
        client = _make_app(monkeypatch, tmp_path)
        response = client.post("/v1/documents", files={"file": ("test.pdf", _pdf_bytes(), "application/pdf")})  # noqa: E501
        assert response.status_code == 401

    def test_upload_with_wrong_scope_returns_403(self, monkeypatch, tmp_path):
        client = _make_app(monkeypatch, tmp_path)
        response = client.post(
            "/v1/documents",
            files={"file": ("test.pdf", _pdf_bytes(), "application/pdf")},
            headers={"Authorization": "Bearer sk-query-key"},
        )
        assert response.status_code == 403

    def test_upload_with_correct_scope_returns_200(self, monkeypatch, tmp_path):
        client = _make_app(monkeypatch, tmp_path)
        response = client.post(
            "/v1/documents",
            files={"file": ("test.pdf", _pdf_bytes(), "application/pdf")},
            headers={"Authorization": "Bearer sk-ingest-key"},
        )
        assert response.status_code == 200

    def test_get_status_with_correct_scope(self, monkeypatch, tmp_path):
        client = _make_app(monkeypatch, tmp_path)
        response = client.get(
            "/v1/documents/some-job",
            headers={"Authorization": "Bearer sk-ingest-key"},
        )
        assert response.status_code == 200

    def test_delete_with_correct_scope(self, monkeypatch, tmp_path):
        client = _make_app(monkeypatch, tmp_path)
        response = client.delete(
            "/v1/documents/some-id",
            headers={"Authorization": "Bearer sk-ingest-key"},
        )
        assert response.status_code == 200

    def test_admin_key_can_access_both(self, monkeypatch, tmp_path):
        client = _make_app(monkeypatch, tmp_path)
        r1 = client.post(
            "/v1/query", json={"query": "hello", "session_id": "s"},
            headers={"Authorization": "Bearer sk-admin-key"},
        )
        r2 = client.post(
            "/v1/documents", files={"file": ("t.pdf", _pdf_bytes(), "application/pdf")},
            headers={"Authorization": "Bearer sk-admin-key"},
        )
        assert r1.status_code == 200
        assert r2.status_code == 200


def test_upload_filename_with_slash_does_not_500(monkeypatch, tmp_path):
    monkeypatch.setenv("OBJECT_STORAGE_PATH", str(tmp_path))
    from ragframework.config import get_settings
    get_settings.cache_clear()
    client = _make_app(monkeypatch, tmp_path)
    r = client.post(
        "/v1/documents",
        files={"file": ("a/b/evil.pdf", _pdf_bytes(), "application/pdf")},
        headers={"Authorization": "Bearer sk-ingest-key"},
    )
    assert r.status_code != 500, r.text
    get_settings.cache_clear()


def test_upload_oversize_rejected(monkeypatch, tmp_path):
    monkeypatch.setenv("OBJECT_STORAGE_PATH", str(tmp_path))
    monkeypatch.setenv("MAX_UPLOAD_SIZE_BYTES", "100")
    from ragframework.config import get_settings
    get_settings.cache_clear()
    client = _make_app(monkeypatch, tmp_path)
    r = client.post(
        "/v1/documents",
        files={"file": ("big.pdf", b"%PDF" + b"x" * 5000, "application/pdf")},
        headers={"Authorization": "Bearer sk-ingest-key"},
    )
    assert r.status_code == 413
    get_settings.cache_clear()


def test_auth_is_enabled_by_default(monkeypatch, tmp_path):
    from ragframework.config import Settings
    monkeypatch.chdir(tmp_path)  # no .env
    monkeypatch.delenv("AUTH_ENABLED", raising=False)
    assert Settings().auth_enabled is True


@pytest.mark.parametrize("api_keys", ["{}", '{"": ["query"]}'])
def test_startup_fails_without_usable_api_keys(monkeypatch, tmp_path, api_keys):
    client = _make_app(monkeypatch, tmp_path)
    monkeypatch.setenv("API_KEYS", api_keys)
    get_settings.cache_clear()
    with pytest.raises(ValueError, match="API_KEYS"), client:
        pass


def test_session_history_is_private_to_each_api_key(monkeypatch, tmp_path):
    import ragframework.api.routers.query as query_router
    from ragframework.core.generation import build_rag_chain

    client = _make_app(monkeypatch, tmp_path)
    monkeypatch.setattr(query_router, "build_rag_chain", build_rag_chain)
    llm = FakeListChatModel(responses=["answer"])
    monkeypatch.setattr(query_router, "get_llm", lambda s: llm)
    session_id = uuid.uuid4().hex
    histories = []
    real_get_memory = query_router.get_memory

    def recording_get_memory(settings):
        memory = real_get_memory(settings)

        class Recorder:
            def get_history(self, key):
                histories.append((key, len(memory.get_history(key).messages)))
                return memory.get_history(key)

        return Recorder()

    monkeypatch.setattr(query_router, "get_memory", recording_get_memory)
    for key in ("sk-query-key", "sk-admin-key"):
        response = client.post(
            "/v1/query",
            json={"query": "hello " + session_id, "session_id": session_id},
            headers={"Authorization": f"Bearer {key}"},
        )
        assert response.status_code == 200

    first_read = {}
    for history_key, length in histories:
        first_read.setdefault(history_key, length)
    assert len(first_read) == 2, "each API key must get its own history"
    assert set(first_read.values()) == {0}
    assert not any("sk-" in history_key for history_key in first_read)
