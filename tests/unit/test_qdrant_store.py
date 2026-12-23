"""QdrantStore behaviour the shared contract test does not cover (embedded mode)."""
import pytest
from langchain_core.embeddings import Embeddings

pytest.importorskip("qdrant_client")

from ragframework.vectorstores.qdrant_store import QdrantStore  # noqa: E402


class FakeEmbeddings(Embeddings):
    def embed_documents(self, texts):
        return [[float(len(t)), 1.0, 0.0] for t in texts]

    def embed_query(self, text):
        return [float(len(text)), 1.0, 0.0]


@pytest.fixture
def store(tmp_path):
    return QdrantStore.from_config(
        {"path": str(tmp_path / "qdrant"), "embedding_model": FakeEmbeddings()}
    )


def _replace(store, source, text):
    store.replace_document(
        source, [(text, [float(len(text)), 1.0, 0.0])], [{"id": text, "source": source}]
    )


def test_empty_store(store):
    assert store.list_documents() == {}
    assert store.similarity_search("anything") == []
    assert store.version() == ""
    assert store.health_check()
    store.delete(["missing"])


def test_replace_delete_and_version(store):
    _replace(store, "a.pdf", "old")
    _replace(store, "b.pdf", "other")
    before = store.version()
    _replace(store, "a.pdf", "newer")
    assert store.version() != before
    assert store.list_documents() == {"a.pdf": 1, "b.pdf": 1}
    assert {d.page_content for d in store.similarity_search("x", k=5)} == {"newer", "other"}

    before = store.version()
    store.delete(["a.pdf"])
    assert store.version() != before
    assert store.list_documents() == {"b.pdf": 1}


def test_pages_through_large_collections(store):
    texts = [f"chunk {i}" for i in range(600)]
    store.add_embedded_documents(
        [(t, [float(len(t)), 1.0, 0.0]) for t in texts],
        [{"id": t, "source": "big.pdf"} for t in texts],
    )
    assert store.list_documents() == {"big.pdf": 600}
    store.delete(["big.pdf"])
    assert store.list_documents() == {}


def _contents(store):
    return sorted(p.payload["page_content"] for p in store._scroll())


def test_overlapping_uploads_of_one_file_keep_one_copy(store, monkeypatch):
    # A second store on the same client has its own lock, like another process.
    other = QdrantStore(store._client, store._collection, FakeEmbeddings())
    _replace(store, "a.pdf", "seed")
    upsert = store._upsert

    def upsert_after_other_upload(*args, **kwargs):
        _replace(other, "a.pdf", "second")
        upsert(*args, **kwargs)

    monkeypatch.setattr(store, "_upsert", upsert_after_other_upload)
    _replace(store, "a.pdf", "first")
    assert _contents(store) == ["second"]


def test_upload_wins_over_one_stamped_by_a_faster_clock(store, monkeypatch):
    _replace(store, "a.pdf", "old")
    monkeypatch.setattr("time.time_ns", lambda: 1)
    _replace(store, "a.pdf", "new")
    assert _contents(store) == ["new"]


def test_unfinished_upload_does_not_remove_a_complete_one(store, monkeypatch):
    other = QdrantStore(store._client, store._collection, FakeEmbeddings())
    upsert = store._client.upsert
    texts = [f"big {i}" for i in range(300)]  # two pages
    pages = []

    def fail_on_second_page(collection, points):
        if collection == store._collection and len(points) > 1:
            pages.append(points)
        if len(pages) == 2:
            raise RuntimeError("connection lost")
        upsert(collection, points=points)

    _replace(store, "a.pdf", "old")
    monkeypatch.setattr(store._client, "upsert", fail_on_second_page)
    with pytest.raises(RuntimeError):
        store.replace_document(
            "a.pdf",
            [(t, [1.0, 1.0, 0.0]) for t in texts],
            [{"id": t, "source": "a.pdf"} for t in texts],
        )
    monkeypatch.undo()
    # Another process cleaning up must not treat the partial upload as the winner.
    other._drop_superseded("a.pdf")
    assert "old" in _contents(store)

    _replace(store, "a.pdf", "new")
    assert _contents(store) == ["new"]


@pytest.mark.parametrize("status,succeeds", [(500, True), (400, False)])
def test_retries_server_errors_only(store, monkeypatch, status, succeeds):
    from qdrant_client.http.exceptions import UnexpectedResponse

    _replace(store, "a.pdf", "old")
    upsert = store._client.upsert
    failures = [UnexpectedResponse(status, "error", b"", {})]

    def fail_once(collection, points):
        if failures:
            raise failures.pop()
        upsert(collection, points=points)

    monkeypatch.setattr(store._client, "upsert", fail_once)
    if succeeds:
        _replace(store, "a.pdf", "new")
        assert _contents(store) == ["new"]
    else:
        with pytest.raises(UnexpectedResponse):
            _replace(store, "a.pdf", "new")
        assert _contents(store) == ["old"]
