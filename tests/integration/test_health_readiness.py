import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(mock_connectors):
    from ragframework.api.main import create_app
    app = create_app()
    return TestClient(app)


class TestHealth:
    def test_health_returns_ok(self, client):
        response = client.get("/v1/health")
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "ok"


class TestReady:
    def test_ready_returns_ok_when_healthy(self, client):
        response = client.get("/v1/ready")
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "ok"

    def test_ready_returns_503_when_vector_store_unhealthy(self, mock_connectors):
        mock_vs, _ = mock_connectors
        mock_vs._healthy = False

        from ragframework.api.main import create_app
        app = create_app()
        client = TestClient(app)
        response = client.get("/v1/ready")
        assert response.status_code == 503
        data = response.json()
        assert "vector store" in data.get("detail", "").lower()

    def test_ready_returns_503_when_llm_fails(self, mock_connectors, monkeypatch):
        mock_vs, _ = mock_connectors

        import ragframework.api.routers.health
        monkeypatch.setattr(
            ragframework.api.routers.health, "get_llm",
            lambda s: (_ for _ in ()).throw(RuntimeError("LLM configuration failed")),
        )

        from ragframework.api.main import create_app
        app = create_app()
        client = TestClient(app)
        response = client.get("/v1/ready")
        assert response.status_code == 503
        data = response.json()
        assert "LLM" in data.get("detail", "")


class TestReadyLlmProbe:
    def _client_with_llm(self, mock_connectors, monkeypatch, llm):
        import ragframework.api.routers.health as health
        monkeypatch.setattr(health, "get_llm", lambda s: llm)
        monkeypatch.setattr(health, "_probe_state", {"at": 0.0, "ran": False})
        from ragframework.api.main import create_app
        return TestClient(create_app())

    def test_unprobed_llm_is_reported_honestly(self, mock_connectors, monkeypatch):
        client = self._client_with_llm(mock_connectors, monkeypatch, object())
        data = client.get("/v1/ready").json()
        assert "not probed" in data["llm"]["detail"]

    def test_probe_failure_gives_503(self, mock_connectors, monkeypatch):
        class Bad:
            def probe(self):
                raise RuntimeError("API key not valid")
        client = self._client_with_llm(mock_connectors, monkeypatch, Bad())
        r = client.get("/v1/ready")
        assert r.status_code == 503
        assert "API key" not in r.json()["detail"]  # exception text is not echoed

    def test_probe_success(self, mock_connectors, monkeypatch):
        class Good:
            def probe(self):
                return True
        client = self._client_with_llm(mock_connectors, monkeypatch, Good())
        r = client.get("/v1/ready")
        assert r.status_code == 200
        assert r.json()["llm"].get("detail") is None
