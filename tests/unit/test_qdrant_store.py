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
