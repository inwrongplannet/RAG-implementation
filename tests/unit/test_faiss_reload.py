"""FaissStore must see (and not clobber) changes made by another process."""
from types import SimpleNamespace

import pytest
from langchain_core.documents import Document
from langchain_core.embeddings import Embeddings

from ragframework.cache import MemoryCache
from ragframework.core.ingestion import embed_and_index_chunks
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


def _index(store, text, source):
    """Run the real ingestion path (shared by API, worker and CLI)."""
    settings = SimpleNamespace(vector_store_config={"embedding_model": FakeEmbeddings()},
                               embedding_model="fake")
    embed_and_index_chunks(
        [Document(page_content=text, metadata={})], settings, MemoryCache(), store, source
    )


def test_reindexing_a_file_replaces_its_chunks(index_path):
    store = _store(index_path)
    _index(store, "old text", "a.pdf")
    _index(store, "other file", "b.pdf")
    _index(store, "new text!", "a.pdf")
    fresh = _store(index_path)
    assert fresh.list_documents() == {"a.pdf": 1, "b.pdf": 1}
    contents = {d.page_content for d in fresh.similarity_search("text", k=5)}
    assert contents == {"new text!", "other file"}


def test_version_changes_when_another_process_writes(index_path):
    api = _store(index_path)
    cli = _store(index_path)
    empty = api.version()
    _add(cli, "hello world", "a.pdf")
    added = api.version()
    cli.delete(["a.pdf"])
    assert added != empty
    assert api.version() != added
