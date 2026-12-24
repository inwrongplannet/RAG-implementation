# Changelog

## Unreleased

- **Qdrant connector** (`VECTOR_STORE=qdrant`), against a server or embedded. Optional extra:
  `pip install ragframework[qdrant]`.
- **Web UI:** new landing page and a redesigned app. `/` shows the landing page until the app has
  been used in that browser, then opens the chat, which now lives at `/chat`. The landing page is
  always at `/about` (`/` redirects), and `/settings` is now `/status`. The UI no longer loads fonts
  from Google.
- **Web UI:** new Stop and New chat buttons, passages beside the answer, basic Markdown with
  nested lists and tables, uploads of several files, confirmation before deleting, and an option to
  remember the API key in a tab.
- **Web UI:** the landing page now shows a whole sample lease in fine print, where each clause's type
  follows its closeness to the question you pick, and what of it would be sent to Gemini. In the chat,
  each finished answer says what was sent to the language model for it, and passage previews start at
  the sentence whose wording is closest to the answer.
- **API:** the final `metadata` event of `/v1/query` has a new field, `history_turns`: how many earlier
  turns of the session were sent to the language model.
- **Fix (web UI):** page numbers were one too low; a connection error discarded the conversation;
  a rate-limited status check marked a running upload as failed; entering an API key did not retry
  what had been refused; the app crashed when opened over plain HTTP from another machine; a file
  dropped beside the upload box replaced the app and lost the conversation.
- **Fix:** when a client disconnected mid-answer, the model kept generating the whole answer and
  could hold up other requests until it finished. It now stops.

## v2.0.0 (2026-12-22)

**Upgrading from 1.0.0:** set `API_KEYS` (or `AUTH_ENABLED=false` on a trusted machine), or the
API will not start. Redis is no longer published on the host by Docker Compose.

- **BREAKING:** `AUTH_ENABLED` now defaults to `true`, and the API refuses to start without
  `API_KEYS`. To upgrade, set `API_KEYS`, or `AUTH_ENABLED=false` on a trusted machine.
- **Security:** chat history is now private to each API key.
- **Change:** removed the retry wrapper, which no longer caught the errors the Gemini library
  raises. Retries are done by the Google SDK, now limited to 3 attempts
  (`LLM_CONFIG__MAX_RETRIES`); the library default was 6. The `rag.retry.attempts` metric,
  which never incremented, is gone.
- **Fix:** indexing a file whose name is already in the index now replaces its chunks instead
  of adding a second copy. Different files with the same name therefore replace each other.
- **Fix:** `ragframework index` / `clear` (or any other writer of the FAISS index) now
  invalidates a running API's cached answers.
- **Security:** the query cache no longer serves one session's history-dependent answer to
  another. Only turns with no chat history are cached, and cache hits are now recorded in the
  session history.
- **Security:** Docker Compose no longer publishes Redis on the host. To inspect it, use
  `docker compose -f docker/docker-compose.yml exec redis redis-cli`.
- **Fix:** with `REDIS_URL` set and `ASYNC_INGESTION=false`, uploads and deletes now
  invalidate cached answers.
- **Fix:** `python main.py <command>` now returns the command's exit code.
- **CLI:** implemented `ragframework index`, `query`, `clear` and `info` (previously stubs).
- **Docker:** `api` and `worker` images now install CPU-only torch first, avoiding the
  CUDA stack (images ~2.6 GB instead of ~8.9 GB; build ~9 min instead of 45+ min). Verified
  end to end in containers, including the worker-to-API FAISS reload path.
- **Docker:** fixed the frontend healthcheck always reporting `unhealthy` (`localhost`
  resolved to `::1` while nginx listened on IPv4 only); nginx now also listens on `[::]:80`
  and the check uses `127.0.0.1`.
- **Security:** `GET /v1/documents/{job_id}` now returns only the final exception line for
  failed jobs instead of the full RQ traceback; the traceback stays in the worker logs.
- **Known limitation:** FAISS locking covers only one host's shared volume.

## v1.0.0 (2026-07-07)

Initial public release of RAG Framework — a distributable, bring-your-own-backend
RAG orchestration framework with FAISS and Google Gemini as the shipped connectors.

### Features

- **Pluggable connector contracts** — `BaseVectorStore` and `BaseLLMProvider` ABCs
  with a registry pattern; adding a new connector means one class + one registration,
  no core changes.
- **Shipped connectors** — FAISS (local on-disk vector store) and Google Gemini
  (LLM with `langchain-google-genai`), with a retry wrapper for transient errors.
- **FastAPI backend** — Query endpoint with SSE streaming, document ingestion
  (PDF upload), health/readiness probes, and config introspection.
- **Query caching** — Configurable in-memory (`cachetools.TTLCache`) or Redis-backed
  cache keyed on normalized query + index fingerprint.
- **Session memory** — Configurable per-session chat history (in-memory or Redis).
- **API-key authentication** — Scoped access (`query`, `ingest`) with `slowapi`
  rate limiting.
- **Async ingestion pipeline** — RQ-backed, Redis-queued document processing with
  job status polling.
- **Reliability layer** — Exponential-backoff retry on transient API errors
  (tenacity), configurable timeouts, token-budget guard on query context.
- **Observability** — Structured JSON logging with correlation IDs, OpenTelemetry
  metrics (request counts, latency, cache hit/miss, token usage, queue depth),
  and distributed tracing.
- **Reference frontend** — React 19 / TypeScript / Vite 8 / Tailwind 4 SPA with
  chat UI and document upload.
- **Security hardening** — File-type validation (magic bytes + extension),
  upload size limits, CORS configuration, secret redaction in logs.
- **Containerized deployment** — Multi-stage Dockerfiles for API, worker, and
  frontend; `docker-compose.yml` with Redis, healthchecks, and shared volumes.
- **CI pipeline** — GitHub Actions: ruff lint, pyright typecheck, oxlint frontend
  lint, tsc typecheck, pytest (contract + unit + integration), Docker image build.
- **30+ tests** — Contract tests parametrized over the connector registries,
  integration tests for auth, CORS, upload, health, query flow, and async ingestion.

### Known limitations

- **FAISS `allow_dangerous_deserialization=True`** — FAISS uses pickle for
  index persistence; there is no safe-load path for indexes saved by a prior
  session. This is a property of the FAISS connector, not the framework. Networked vector stores (pgvector,
  Qdrant, etc.) do not share this risk.
- **FAISS `delete()` is O(n)** — deleting a document rebuilds the entire index
  from remaining documents. This is a known FAISS tradeoff; a networked vector
  store is recommended for deployments that need efficient deletion.
- **Only two connectors shipped** — FAISS (vector store) and Google Gemini (LLM).
  Adding pgvector, Qdrant, Pinecone, OpenAI, Anthropic, etc. follows the
  documented extension process in `CONTRIBUTING.md`.
