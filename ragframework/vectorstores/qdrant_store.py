"""Qdrant vector store connector (server or embedded).

``qdrant-client`` is an optional dependency (``pip install ragframework[qdrant]``),
so it is only imported once this connector is actually used.
"""
import logging
import threading
import time
import uuid
from collections import Counter

from langchain_core.documents import Document
from langchain_huggingface import HuggingFaceEmbeddings

from ragframework.vectorstores.base import BaseVectorStore

logger = logging.getLogger(__name__)

DEFAULT_PATH = "index_store/qdrant"
DEFAULT_COLLECTION = "ragframework"
_PAGE_SIZE = 256
_VERSION_POINT_ID = 1
_WRITE_ATTEMPTS = 5


def _stamp(point) -> tuple[int, str]:
    """Order of the upload that wrote ``point``; ``(0, "")`` if it had none."""
    upload = point.payload.get("upload", {})
    return (upload.get("stamp", 0), upload.get("id", ""))


class QdrantStore(BaseVectorStore):
    """Qdrant connector.

    With ``url`` it talks to a Qdrant server, which any number of API and worker
    processes can share. With ``path`` it runs Qdrant embedded in this process;
    the directory is locked, so only one process can use it at a time.
    """

    def __init__(self, client, collection: str, embedding_model):
        self._client = client
        self._collection = collection
        self._meta = f"{collection}__meta"
        self._embedding = embedding_model
        # The embedded client is not thread-safe.
        self._lock = threading.RLock()

    @classmethod
    def from_config(cls, config: dict) -> "QdrantStore":
        try:
            from qdrant_client import QdrantClient
        except ImportError as exc:
            raise ValueError(
                "VECTOR_STORE=qdrant needs the qdrant extra: pip install 'ragframework[qdrant]'"
            ) from exc

        embedding_model = config.get("embedding_model")
        if embedding_model is None:
            model_name = config.get("model_name", "sentence-transformers/all-MiniLM-L6-v2")
            embedding_model = HuggingFaceEmbeddings(model_name=model_name)

        if config.get("url"):
            timeout = config.get("timeout")
            client = QdrantClient(
                url=config["url"],
                api_key=config.get("api_key"),
                timeout=None if timeout is None else int(float(timeout)),
            )
        else:
            client = QdrantClient(path=config.get("path", DEFAULT_PATH))
        return cls(client, config.get("collection", DEFAULT_COLLECTION), embedding_model)

    # -- writes ----------------------------------------------------------

    def add_documents(self, documents: list[Document]) -> list[str]:
        if not documents:
            return []
        texts = [d.page_content for d in documents]
        for doc in documents:
            doc.metadata.setdefault("id", str(uuid.uuid4()))
        vectors = self._embedding.embed_documents(texts)
        return self.add_embedded_documents(
            list(zip(texts, vectors)), [dict(d.metadata) for d in documents]
        )

    def add_embedded_documents(
        self,
        text_embeddings: list[tuple[str, list[float]]],
        metadatas: list[dict],
    ) -> list[str]:
        if not text_embeddings:
            return []
        with self._lock:
            self._upsert(text_embeddings, metadatas)
            self._bump_version()
        return [m.get("id", "") for m in metadatas]

    def replace_document(
        self,
        source: str,
        text_embeddings: list[tuple[str, list[float]]],
        metadatas: list[dict],
    ) -> list[str]:
        if not text_embeddings:
            return []
        with self._lock:
            # Stamp later than everything already stored for this source, so a
            # slow clock on this machine cannot make a new upload look old.
            latest = max((_stamp(p)[0] for p in self._source_points(source)), default=0)
            upload = {
                "stamp": max(time.time_ns(), latest + 1),
                "id": uuid.uuid4().hex,
                "size": len(text_embeddings),
            }
            # Add before deleting, so a failed upload loses nothing.
            self._upsert(text_embeddings, metadatas, upload)
            self._drop_superseded(source)
            self._bump_version()
        return [m.get("id", "") for m in metadatas]

    def delete(self, ids: list[str]) -> None:
        """Remove chunks whose metadata ``id`` or ``source`` is in ``ids``."""
        if not ids:
            return
        wanted = set(ids)
        with self._lock:
            points = [
                p.id
                for p in self._scroll()
                if p.payload["metadata"].get("id") in wanted
                or p.payload["metadata"].get("source") in wanted
            ]
            if not points:
                logger.warning("None of the provided IDs were found in the index")
                return
            self._client.delete(self._collection, points_selector=points)
            self._bump_version()

    # -- reads -----------------------------------------------------------

    def similarity_search(self, query: str, k: int = 5) -> list[Document]:
        vector = self._embedding.embed_query(query)
        with self._lock:
            if not self._client.collection_exists(self._collection):
                return []
            hits = self._client.query_points(self._collection, query=vector, limit=k).points
        return [
            Document(page_content=h.payload["page_content"], metadata=h.payload["metadata"])
            for h in hits
            if h.payload
        ]

    def list_documents(self) -> dict[str, int]:
        counts: dict[str, int] = {}
        with self._lock:
            for point in self._scroll():
                source = point.payload["metadata"].get("source", "unknown")
                counts[source] = counts.get(source, 0) + 1
        return counts

    def version(self) -> str:
        with self._lock:
            if not self._client.collection_exists(self._meta):
                return ""
            points = self._client.retrieve(self._meta, ids=[_VERSION_POINT_ID])
        return str(points[0].payload["version"]) if points and points[0].payload else ""

    def health_check(self) -> bool:
        try:
            with self._lock:
                self._client.get_collections()
            return True
        except Exception:
            logger.warning("Qdrant health check failed", exc_info=True)
            return False

    # -- helpers ---------------------------------------------------------

    def _ensure_collection(self, name: str, size: int) -> None:
        from qdrant_client import models

        if self._client.collection_exists(name):
            return
        try:
            self._client.create_collection(
                name,
                vectors_config=models.VectorParams(size=size, distance=models.Distance.COSINE),
            )
        except Exception:
            # Another process may have created it between the two calls.
            if not self._client.collection_exists(name):
                raise

    def _upsert(self, text_embeddings, metadatas, upload: dict | None = None) -> None:
        from qdrant_client import models

        self._ensure_collection(self._collection, len(text_embeddings[0][1]))
        points = [
            models.PointStruct(
                id=str(uuid.uuid4()),
                vector=vector,
                payload={
                    "page_content": text,
                    "metadata": metadata,
                    **({"upload": upload} if upload else {}),
                },
            )
            for (text, vector), metadata in zip(text_embeddings, metadatas)
        ]
        for start in range(0, len(points), _PAGE_SIZE):
            self._write(self._collection, points[start : start + _PAGE_SIZE])

    def _source_points(self, source: str) -> list:
        return [p for p in self._scroll() if p.payload["metadata"].get("source") == source]

    def _drop_superseded(self, source: str) -> None:
        """Delete chunks of ``source`` older than its newest complete upload.

        The lock does not reach other processes, so uploads of one file can
        overlap. Each cleans up after writing all its chunks, so whichever
        cleans up last sees them all and only the newest upload remains.
        """
        points = self._source_points(source)
        written = Counter(_stamp(p) for p in points)
        sizes = {_stamp(p): p.payload.get("upload", {}).get("size", 0) for p in points}
        newest = max((s for s, n in written.items() if n >= sizes[s]), default=None)
        if newest is None:
            return
        old = [p.id for p in points if _stamp(p) < newest]
        if old:
            self._client.delete(self._collection, points_selector=old)

    def _write(self, collection: str, points: list) -> None:
        """Upsert, retrying server errors.

        A collection another process is still creating already "exists" but
        rejects writes for a moment. Point ids are fixed here, so repeating an
        upsert cannot duplicate anything.
        """
        from qdrant_client.http.exceptions import UnexpectedResponse

        for attempt in range(1, _WRITE_ATTEMPTS + 1):
            try:
                self._client.upsert(collection, points=points)
                return
            except UnexpectedResponse as exc:
                if (exc.status_code or 0) < 500 or attempt == _WRITE_ATTEMPTS:
                    raise
                time.sleep(0.1 * 2 ** (attempt - 1))

    def _bump_version(self) -> None:
        """Record a new content version where every process can see it."""
        from qdrant_client import models

        self._ensure_collection(self._meta, 1)
        point = models.PointStruct(
            id=_VERSION_POINT_ID, vector=[1.0], payload={"version": uuid.uuid4().hex}
        )
        self._write(self._meta, [point])

    def _scroll(self):
        """Yield every chunk point (payload only)."""
        if not self._client.collection_exists(self._collection):
            return
        offset = None
        while True:
            points, offset = self._client.scroll(
                self._collection, limit=_PAGE_SIZE, offset=offset, with_payload=True
            )
            yield from points
            if offset is None:
                return
