"""Query cache isolation and invalidation (real chain and session memory)."""
import json
import uuid

import pytest
from fastapi.testclient import TestClient
from langchain_core.documents import Document
from langchain_core.language_models.fake_chat_models import FakeListChatModel

from ragframework.config import get_settings
from ragframework.memory import get_memory


@pytest.fixture
def setup(mock_connectors, monkeypatch):
    import ragframework.api.routers.query as query_router
    from ragframework.core.generation import build_rag_chain

    store, _ = mock_connectors
    store.add_documents([Document(page_content="v1", metadata={"id": "1", "source": "a.pdf"})])
    llm = FakeListChatModel(responses=["first", "second", "third"])
    monkeypatch.setattr(query_router, "get_llm", lambda s: llm)
    # mock_connectors stubs the chain; these tests need it to write history.
    monkeypatch.setattr(query_router, "build_rag_chain", build_rag_chain)

    from ragframework.api.main import create_app
    return TestClient(create_app())


def _events(client, session_id, question):
    response = client.post("/v1/query", json={"query": question, "session_id": session_id})
    assert response.status_code == 200
    return [
        json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")
    ]


def _ask(client, session_id, question):
    events = _events(client, session_id, question)
    answer = "".join(e.get("content", "") for e in events)
    return answer, events[-1]["cached"]


def _history(session_id):
    return [m.content for m in get_memory(get_settings()).get_history(session_id).messages]


def test_cache_hit_is_recorded_in_session_history(setup):
    question, alice, bob = (uuid.uuid4().hex for _ in range(3))

    assert _ask(setup, alice, question) == ("first", False)
    assert _ask(setup, bob, question) == ("first", True)
    assert _history(bob) == [question, "first"]


def test_session_with_history_neither_reads_nor_writes_cache(setup):
    question, alice, bob, carol = (uuid.uuid4().hex for _ in range(4))

    _ask(setup, alice, "earlier turn " + alice)          # "first": alice now has history
    assert _ask(setup, alice, question) == ("second", False)
    # alice's history-dependent answer must not be served to anyone else
    assert _ask(setup, bob, question) == ("third", False)
    # and a session with history does not pick up bob's cached answer
    assert _ask(setup, alice, question)[1] is False
    assert _ask(setup, carol, question) == ("third", True)


def test_metadata_counts_the_earlier_turns_sent_to_the_model(setup):
    question, alice, bob = (uuid.uuid4().hex for _ in range(3))

    def turns(session_id, q):
        meta = _events(setup, session_id, q)[-1]
        return meta["cached"], meta["history_turns"]

    assert turns(alice, question) == (False, 0)
    assert turns(alice, "second") == (False, 1)
    assert turns(alice, "third") == (False, 2)
    # Nothing is sent for a cached answer, but it counts as a turn for the next one.
    assert turns(bob, question) == (True, 0)
    assert turns(bob, "second") == (False, 1)


def test_delete_invalidates_cache_with_redis_and_sync_ingestion(setup, monkeypatch):
    monkeypatch.setenv("REDIS_URL", "redis://localhost:6379/13")
    get_settings.cache_clear()
    question = uuid.uuid4().hex

    assert _ask(setup, uuid.uuid4().hex, question) == ("first", False)
    assert setup.delete("/v1/documents/a.pdf").status_code == 200
    assert _ask(setup, uuid.uuid4().hex, question) == ("second", False)
