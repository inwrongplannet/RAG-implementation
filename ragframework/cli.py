"""Command-line interface: index / query / clear / info / serve / worker."""
import argparse
import os
import sys
import uuid
from collections.abc import Sequence

from ragframework.config import Settings, validate_config
from ragframework.observability.logging import configure_logging
from ragframework.observability.metrics import setup_metrics
from ragframework.observability.tracing import setup_tracing

DEFAULT_SESSION_PREFIX = "cli-"


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="ragframework",
        description="RAG Framework CLI — index PDFs, query them, and run the API server. "
        "Configuration comes from environment variables / .env (see README).",
    )
    sub = parser.add_subparsers(dest="command", required=True, metavar="COMMAND")

    p = sub.add_parser(
        "index",
        help="Index PDF files (or directories of PDFs) into the vector store",
        description="Extract, chunk, embed and index PDFs. Directories are scanned "
        "(non-recursively) for *.pdf. Exits non-zero if any file fails.",
    )
    p.add_argument("paths", nargs="+", metavar="PATH", help="PDF file(s) and/or directories")
    p.add_argument("--chunk-size", type=int, default=None,
                   help="Characters per chunk (default: CHUNK_SIZE setting)")
    p.add_argument("--chunk-overlap", type=int, default=None,
                   help="Overlap between chunks (default: CHUNK_OVERLAP setting)")

    p = sub.add_parser(
        "query", help="Ask a question; streams the answer then prints sources",
        description="Retrieve relevant chunks and stream the LLM answer to stdout.",
    )
    p.add_argument("question", help="The question to ask")
    p.add_argument("--top-k", type=int, default=None,
                   help="Chunks to retrieve (default: TOP_K setting)")
    p.add_argument("--session-id", default=None,
                   help="Chat session id for conversation memory "
                   "(default: a fresh random id)")

    p = sub.add_parser(
        "clear", help="Remove ALL documents from the index",
        description="Delete every indexed document. Asks for confirmation unless --yes.",
    )
    p.add_argument("-y", "--yes", action="store_true", help="Skip the confirmation prompt")

    sub.add_parser(
        "info", help="Show active configuration and index statistics",
        description="Print vector store, LLM provider/model, index path, document and "
        "chunk counts, and whether auth / async ingestion are enabled. Never prints secrets.",
    )
    sub.add_parser("serve", help="Start the API server")
    w = sub.add_parser("worker", help="Start the RQ ingestion worker")
    w.add_argument("--queues", default="ingestion",
                   help="Comma-separated queue names to listen on (default: ingestion)")
    return parser


# -- helpers (lazy imports keep `--help` fast; tests patch these) ------------

def _get_store(settings):
    from ragframework.vectorstores.registry import get_vector_store
    return get_vector_store(settings)


def _get_llm(settings):
    from ragframework.llms.registry import get_llm
    return get_llm(settings)


def _bump_fingerprint(settings) -> None:
    from ragframework.cache import bump_index_fingerprint
    if settings.redis_url:
        import redis
        rc = redis.from_url(
            settings.redis_url,
            socket_connect_timeout=settings.object_storage_timeout_seconds,
            socket_timeout=settings.object_storage_timeout_seconds,
        )
        try:
            bump_index_fingerprint(redis_client=rc)
        finally:
            rc.connection_pool.disconnect()
    else:
        bump_index_fingerprint()


def _collect_pdfs(paths: Sequence[str]) -> tuple[list[str], list[str]]:
    """Expand files/directories into PDF paths. Returns (pdfs, errors)."""
    pdfs: list[str] = []
    errors: list[str] = []
    for raw in paths:
        if os.path.isdir(raw):
            found = sorted(
                os.path.join(raw, n) for n in os.listdir(raw) if n.lower().endswith(".pdf")
            )
            if not found:
                errors.append(f"{raw}: no PDF files found in directory")
            pdfs.extend(found)
        elif os.path.isfile(raw):
            if raw.lower().endswith(".pdf"):
                pdfs.append(raw)
            else:
                errors.append(f"{raw}: not a PDF file")
        else:
            errors.append(f"{raw}: no such file or directory")
    return pdfs, errors


# -- commands ---------------------------------------------------------------

def cmd_index(args, settings) -> int:
    from ragframework.cache import get_cache
    from ragframework.core.chunking import chunk_text
    from ragframework.core.ingestion import embed_and_index_chunks, load_and_extract_text_from_pdfs

    pdfs, errors = _collect_pdfs(args.paths)
    for e in errors:
        print(f"ERROR {e}", file=sys.stderr)
    if not pdfs:
        return 1

    chunk_size = args.chunk_size if args.chunk_size is not None else settings.chunk_size
    chunk_overlap = (
        args.chunk_overlap if args.chunk_overlap is not None else settings.chunk_overlap
    )
    cache = get_cache(settings)
    store = _get_store(settings)

    failed = len(errors)
    total_chunks = 0
    indexed = 0
    for path in pdfs:
        name = os.path.basename(path)
        try:
            docs = load_and_extract_text_from_pdfs([path], raise_on_error=True)
            if not docs:
                raise ValueError("No text could be extracted from the PDF")
            chunks = chunk_text(docs, chunk_size, chunk_overlap)
            if not chunks:
                raise ValueError("PDF produced no chunks")
            embed_and_index_chunks(chunks, settings, cache, store, source_filename=name)
        except Exception as exc:
            failed += 1
            print(f"FAIL  {name}: {exc}", file=sys.stderr)
            continue
        indexed += 1
        total_chunks += len(chunks)
        print(f"OK    {name}: {len(chunks)} chunks")

    if indexed:
        _bump_fingerprint(settings)
    print(f"Indexed {indexed} file(s), {total_chunks} chunks; {failed} failed.")
    return 1 if failed else 0


def cmd_query(args, settings) -> int:
    from langchain_core.runnables import RunnableLambda

    from ragframework.core.generation import build_rag_chain
    from ragframework.memory import get_memory

    top_k = args.top_k if args.top_k is not None else settings.top_k
    session_id = args.session_id or DEFAULT_SESSION_PREFIX + uuid.uuid4().hex[:12]

    store = _get_store(settings)
    llm = _get_llm(settings)
    docs = store.similarity_search(args.question, k=top_k)
    if not docs:
        print("No documents are indexed (or nothing matched). Run `ragframework index` first.",
              file=sys.stderr)
        return 1

    # Same call shape as api/routers/query.py (kept in one place for easy rebasing).
    chain = build_rag_chain(
        llm, RunnableLambda(lambda _: docs), get_session_history=get_memory(settings).get_history,
    )
    try:
        for chunk in chain.stream(
            {"input": args.question}, config={"configurable": {"session_id": session_id}},
        ):
            token = chunk.get("answer", "")
            if token:
                sys.stdout.write(token)
                sys.stdout.flush()
    except Exception as exc:
        print(f"\nERROR generation failed: {exc}", file=sys.stderr)
        return 1
    sys.stdout.write("\n")

    print("\nSources:")
    for i, d in enumerate(docs, 1):
        meta = d.metadata or {}
        page = meta.get("page")
        loc = f", page {page + 1}" if isinstance(page, int) else ""
        print(f"  [{i}] {meta.get('source', '?')}{loc}")
    return 0


def cmd_clear(args, settings) -> int:
    store = _get_store(settings)
    sources = list(store.list_documents())
    if not sources:
        print("Index is already empty.")
        return 0
    if not args.yes:
        if not sys.stdin.isatty():
            print("ERROR refusing to clear the index non-interactively; pass --yes.",
                  file=sys.stderr)
            return 1
        answer = input(f"Delete ALL {len(sources)} document(s) from the index? [y/N] ")
        if answer.strip().lower() not in ("y", "yes"):
            print("Aborted.")
            return 1
    store.delete(sources)
    _bump_fingerprint(settings)
    remaining = store.list_documents()
    if remaining:
        print(f"ERROR {len(remaining)} document(s) could not be removed.", file=sys.stderr)
        return 1
    print(f"Removed {len(sources)} document(s).")
    return 0


def cmd_info(args, settings) -> int:
    store = _get_store(settings)
    docs = store.list_documents()
    config = settings.vector_store_config
    if settings.vector_store == "qdrant":
        from ragframework.vectorstores.qdrant_store import DEFAULT_PATH
        index_path = config.get("url") or config.get("path", DEFAULT_PATH)
    else:
        index_path = config.get("index_path", "n/a")
    print(f"Vector store:     {settings.vector_store}")
    print(f"Index path:       {index_path}")
    print(f"LLM provider:     {settings.llm_provider}")
    print(f"LLM model:        {settings.llm_config.get('model', '(provider default)')}")
    print(f"Embedding model:  {settings.embedding_model}")
    print(f"Documents:        {len(docs)}")
    print(f"Chunks:           {sum(docs.values())}")
    for name, count in sorted(docs.items()):
        print(f"  - {name}: {count} chunks")
    print(f"Auth enabled:     {settings.auth_enabled}")
    print(f"Async ingestion:  {settings.async_ingestion}")
    return 0


def cmd_serve(args, settings) -> int:
    import uvicorn
    uvicorn.run("ragframework.api.main:app", host="0.0.0.0", port=8000, reload=False)
    return 0


def cmd_worker(args, settings) -> int:
    if not settings.redis_url:
        raise ValueError(
            "REDIS_URL must be set to run the async ingestion worker. "
            "Set it in your .env or configure it via environment variables."
        )
    import redis as redis_module
    from rq import Worker
    redis_conn = redis_module.from_url(
        settings.redis_url,
        socket_connect_timeout=settings.object_storage_timeout_seconds,
        socket_timeout=settings.object_storage_timeout_seconds,
    )
    Worker([q.strip() for q in args.queues.split(",")], connection=redis_conn).work()
    return 0


COMMANDS = {
    "index": cmd_index, "query": cmd_query, "clear": cmd_clear, "info": cmd_info,
    "serve": cmd_serve, "worker": cmd_worker,
}
# Commands that need a working LLM/server config (index/clear/info don't need an API key).
_VALIDATED = {"query", "serve", "worker"}
_ONE_SHOT = {"index", "query", "clear", "info"}


def _send_logs_to_stderr() -> None:
    """One-shot commands print results on stdout; keep structured logs off it."""
    import logging
    for h in logging.getLogger().handlers:
        if isinstance(h, logging.StreamHandler) and h.stream is sys.stdout:
            h.setStream(sys.stderr)


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    settings = Settings()
    configure_logging(settings.log_level)
    one_shot = args.command in _ONE_SHOT
    if one_shot:
        _send_logs_to_stderr()
    if args.command in _VALIDATED:
        validate_config(settings)
    # The default (no endpoint) exporters print spans/metrics to stdout, which would
    # corrupt CLI output; one-shot commands only enable them with a real endpoint.
    if not one_shot or settings.otel_exporter_endpoint:
        setup_tracing(service_name="ragframework",
                      otel_exporter_endpoint=settings.otel_exporter_endpoint)
        setup_metrics(service_name="ragframework",
                      otel_exporter_endpoint=settings.otel_exporter_endpoint)
    return COMMANDS[args.command](args, settings)


if __name__ == "__main__":
    sys.exit(main())
