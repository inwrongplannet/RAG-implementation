import logging
import os
import threading
from collections.abc import Iterator
from contextlib import contextmanager

from langchain_community.vectorstores import FAISS
from langchain_core.documents import Document
from langchain_huggingface import HuggingFaceEmbeddings

from ragframework.vectorstores.base import BaseVectorStore

logger = logging.getLogger(__name__)


class FaissStore(BaseVectorStore):
    """FAISS local-file vector store connector.

    .. caution::
       This connector loads serialised FAISS indexes with
       ``allow_dangerous_deserialization=True``.  This is an **accepted,
       documented constraint of the FAISS connector specifically**:
       FAISS uses pickle under the hood, and there is no safe-load path
       for indexes persisted by a prior session.

       Future networked connectors (pgvector, Qdrant, etc.) do not share
       this risk category — they query a remote index over a wire
       protocol and never deserialise user-supplied pickles.  The
       presence of this flag on the FAISS connector alone is not a
       reason to avoid it; it is a reason to prefer a networked vector
       store for deployments with stricter security requirements.
    """

    def __init__(self, index_path: str, embedding_model):
        self._index_path = index_path
        self._embedding = embedding_model
        self._store: FAISS | None = None
        self._loaded_sig: tuple | None = None
        self._lock = threading.RLock()

    def _signature(self) -> tuple | None:
        """Cheap fingerprint of the on-disk index (mtime+size of its files)."""
        sig = []
        for name in ("index.faiss", "index.pkl"):
            try:
                st = os.stat(os.path.join(self._index_path, name))
            except OSError:
                return None
            sig.append((st.st_mtime_ns, st.st_size))
        return tuple(sig)

    def _refresh(self) -> None:
        """Reload from disk if another process (e.g. the ingestion worker) changed it."""
        if self._signature() != self._loaded_sig:
            self._load_or_init()

    @contextmanager
    def _write_guard(self) -> Iterator[None]:
        """Serialise read-modify-write cycles across threads and processes."""
        with self._lock:
            lock_path = self._index_path.rstrip("/\\") + ".lock"
            os.makedirs(os.path.dirname(lock_path) or ".", exist_ok=True)
            with open(lock_path, "a+") as fh:
                try:
                    import fcntl
                except ImportError:  # non-POSIX: in-process lock only
                    fcntl = None
                if fcntl is not None:
                    fcntl.flock(fh, fcntl.LOCK_EX)
                try:
                    self._refresh()
                    yield
                finally:
                    if fcntl is not None:
                        fcntl.flock(fh, fcntl.LOCK_UN)

    @classmethod
    def from_config(cls, config: dict) -> "FaissStore":
        index_path = config.get("index_path", "index_store/faiss_index")
        embedding_model = config.get("embedding_model", None)
        if embedding_model is None:
            model_name = config.get("model_name", "sentence-transformers/all-MiniLM-L6-v2")
            embedding_model = HuggingFaceEmbeddings(model_name=model_name)
        store = cls(index_path, embedding_model=embedding_model)
        store._load_or_init()
        return store

    def add_documents(self, documents: list[Document]) -> list[str]:
        if not documents:
            return []

        with self._write_guard():
            if self._store is None:
                self._store = FAISS.from_documents(documents, self._embedding)
            else:
                self._store.add_documents(documents)
            self._persist()
        ids = [doc.metadata.get("id", "") for doc in documents]
        logger.info(
            "Added %d documents to FAISS index at %s",
            len(documents), self._index_path,
            extra={"doc_count": len(documents), "index_path": self._index_path},
        )
        return ids

    def add_embedded_documents(
        self,
        text_embeddings: list[tuple[str, list[float]]],
        metadatas: list[dict],
    ) -> list[str]:
        if not text_embeddings:
            return []

        texts = [t for t, _ in text_embeddings]
        vectors = [v for _, v in text_embeddings]

        with self._write_guard():
            if self._store is None:
                self._store = FAISS.from_embeddings(
                    list(zip(texts, vectors)),
                    self._embedding,
                    metadatas=metadatas,
                )
            else:
                self._store.add_embeddings(
                    list(zip(texts, vectors)),
                    metadatas=metadatas,
                )
            self._persist()
        ids = [m.get("id", "") for m in metadatas]
        logger.info(
            "Added %d embedded documents to FAISS index at %s",
            len(text_embeddings), self._index_path,
            extra={"doc_count": len(text_embeddings), "index_path": self._index_path},
        )
        return ids

    def replace_document(
        self,
        source: str,
        text_embeddings: list[tuple[str, list[float]]],
        metadatas: list[dict],
    ) -> list[str]:
        if not text_embeddings:
            return []
        # One guard around both steps, so concurrent uploads of the same file
        # cannot both append. Add before deleting: a failed add loses nothing.
        with self._write_guard():
            old = [] if self._store is None else [
                docstore_id
                for docstore_id, doc in self._store.docstore._dict.items()  # type: ignore[attr-defined]
                if doc.metadata.get("source") == source
            ]
            if self._store is None:
                self._store = FAISS.from_embeddings(
                    text_embeddings, self._embedding, metadatas=metadatas,
                )
            else:
                self._store.add_embeddings(text_embeddings, metadatas=metadatas)
            if old:
                self._store.delete(old)
            self._persist()
        logger.info(
            "Indexed %d chunks into FAISS, replacing %d", len(text_embeddings), len(old),
            extra={"doc_count": len(text_embeddings), "replaced_count": len(old)},
        )
        return [m.get("id", "") for m in metadatas]

    def version(self) -> str:
        return str(self._signature())

    def similarity_search(self, query: str, k: int = 5) -> list[Document]:
        with self._lock:
            self._refresh()
        if self._store is None:
            return []
        return self._store.similarity_search(query, k=k)

    def delete(self, ids: list[str]) -> None:
        if not ids:
            return
        with self._write_guard():
            self._delete_locked(ids)

    def _delete_locked(self, ids: list[str]) -> None:
        if self._store is None:
            return

        id_set = set(ids)
        # Collect docstore IDs for docs that match by metadata id or source
        docstore_ids_to_remove = []
        for docstore_id, doc in self._store.docstore._dict.items():  # type: ignore[attr-defined]
            meta = doc.metadata or {}
            if meta.get("id") in id_set or meta.get("source") in id_set:
                docstore_ids_to_remove.append(docstore_id)

        if not docstore_ids_to_remove:
            logger.warning("None of the provided IDs were found in the index")
            return

        # Use LangChain's native delete which properly handles index shifting
        self._store.delete(docstore_ids_to_remove)

        if self._store.index.ntotal == 0:
            self._store = None
            if os.path.exists(self._index_path):
                import shutil
                shutil.rmtree(self._index_path)
            self._loaded_sig = None
            logger.info("Deleted all documents — index cleared")
            return

        self._persist()
        logger.info(
            "Deleted %d documents using native delete, %d remain",
            len(docstore_ids_to_remove), self._store.index.ntotal,
            extra={
                "deleted_count": len(docstore_ids_to_remove),
                "remaining_count": self._store.index.ntotal
            },
        )

    def list_documents(self) -> dict[str, int]:
        with self._lock:
            self._refresh()
        if self._store is None:
            return {}
        counts: dict[str, int] = {}
        for doc in self._store.docstore._dict.values():  # type: ignore[attr-defined]
            source = doc.metadata.get("source", "unknown")
            counts[source] = counts.get(source, 0) + 1
        return counts

    def health_check(self) -> bool:
        if self._store is None:
            try:
                self._load_or_init()
            except Exception:
                pass
            if self._store is None:
                return True
        try:
            _ = self._store.index.ntotal
            return True
        except Exception:
            return False

    def _load_or_init(self) -> None:
        if os.path.exists(self._index_path):
            self._store = FAISS.load_local(
                self._index_path,
                self._embedding,
                allow_dangerous_deserialization=True,
            )
            self._loaded_sig = self._signature()
            logger.info("Loaded existing FAISS index from %s", self._index_path)
        else:
            self._store = None
            self._loaded_sig = None
            logger.info("No existing index at %s – will create on first add", self._index_path)

    def _persist(self) -> None:
        if self._store is not None:
            parent = os.path.dirname(self._index_path) or "."
            os.makedirs(parent, exist_ok=True)
            self._store.save_local(self._index_path)
            self._loaded_sig = self._signature()
