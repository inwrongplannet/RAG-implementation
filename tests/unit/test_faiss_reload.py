"""FaissStore must see (and not clobber) changes made by another process."""
import pytest
from langchain_core.embeddings import Embeddings

from ragframework.vectorstores.faiss_store import FaissStore


class FakeEmbeddings(Embeddings):
    def embed_documents(self, texts):
        return [[float(len(t)), 1.0, 0.0] for t in texts]

    def embed_query(self, text):
        return [float(len(text)), 1.0, 0.0]


def _store(path):
    return FaissStore.from_config({"index_path": path, "embedding_model": FakeEmbeddings()})


def _add(store, text, source):
    store.add_embedded_documents(
        [(text, [float(len(text)), 1.0, 0.0])], [{"id": text, "source": source}]
    )


@pytest.fixture
def index_path(tmp_path):
    return str(tmp_path / "faiss_index")


def test_reader_sees_other_process_writes(index_path):
    api = _store(index_path)      # starts with no index (API at boot)
    worker = _store(index_path)   # separate instance == separate process
    _add(worker, "hello world", "a.pdf")
    assert api.list_documents() == {"a.pdf": 1}
    assert [d.page_content for d in api.similarity_search("hello", k=1)] == ["hello world"]


def test_delete_does_not_clobber_newer_worker_writes(index_path):
    api = _store(index_path)
    worker = _store(index_path)
    _add(worker, "first doc", "a.pdf")
    api.list_documents()  # api loads index containing a.pdf
    _add(worker, "second doc", "b.pdf")  # worker writes after api loaded
    api.delete(["a.pdf"])
    fresh = _store(index_path)
    assert fresh.list_documents() == {"b.pdf": 1}
