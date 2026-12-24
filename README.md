<div align="center">

# RAG Framework

**Bring-your-own-vector-store, bring-your-own-LLM — RAG orchestration you deploy yourself.**

[![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?style=flat-square&logo=python)](https://www.python.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688?style=flat-square&logo=fastapi)](https://fastapi.tiangolo.com)
[![LangChain](https://img.shields.io/badge/LangChain-0.3%2B-0E7C86?style=flat-square)](https://www.langchain.com)
[![FAISS](https://img.shields.io/badge/FAISS-Vector%20Store-2B6CB0?style=flat-square)](https://github.com/facebookresearch/faiss)
[![Gemini](https://img.shields.io/badge/Gemini-LLM-4285F4?style=flat-square&logo=google)](https://ai.google.dev)
[![License](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE)

[Quickstart](#quickstart) • [Native Setup](#detailed-setup-instructions-native) • [Docker Setup](#docker-setup) • [Configuration](#configuration) • [API](#api) • [Contributing](CONTRIBUTING.md)

</div>

RAG Framework is a **distributable RAG orchestration framework** you run on your own infrastructure — never a hosted service. It supplies:

- Pluggable contracts for vector stores and LLM providers
- Shipped connectors: **FAISS** (local on-disk) and **Qdrant** vector stores, **Google Gemini** LLM
- A FastAPI backend with query (SSE streaming), document ingestion, health probes
- Configurable caching, session memory, auth, rate limiting
- Async ingestion pipeline (RQ + Redis)
- OpenTelemetry observability (metrics, tracing, structured logging)
- A web UI: chat with the retrieved passages beside each answer, document management, server status, and a landing page
- Containerized deployment (Docker + docker-compose)

## Quickstart

Clone the repository and set up your `.env` configuration file:

```bash
git clone https://github.com/Abhishek-M-29/RAG-implementation.git
cd RAG-implementation

# Create .env from the template
cp .env.example .env

# Edit .env and set your Gemini API key:
# LLM_CONFIG__API_KEY=your-gemini-key
# LLM_CONFIG__MODEL=gemini-3.5-flash-lite

# Also set an API key for the framework itself (auth is on by default):
# python -c 'import secrets; print(secrets.token_urlsafe(32))'
# API_KEYS={"<that-key>":["query","ingest"]}
```

The web UI asks for this key; API clients send it as `Authorization: Bearer <key>`.

Next, follow the instructions for either **[Native Setup](#detailed-setup-instructions-native)** or **[Docker Setup](#docker-setup)**.

---

## Detailed Setup Instructions (Native)

If you prefer to run the backend and frontend locally without Docker, follow these steps. 
**Note:** Running natively defaults to the in-memory cache and synchronous ingestion.

### 1. Backend Setup

The backend runs on Python 3.10+ using FastAPI.

```bash
# 1. Create and activate a virtual environment
python -m venv .venv
source .venv/bin/activate  # On Windows use: .venv\Scripts\activate

# 2. Install dependencies (including optional 'redis' and 'dev' features)
pip install -e ".[redis,dev]"

# 3. Start the FastAPI backend server
python main.py serve
```

The backend API is now running at `http://localhost:8000`. You can test the liveness probe:
```bash
curl http://localhost:8000/v1/health
```

### 2. Frontend Setup

The frontend is a React Single Page Application (SPA) built with Vite and TypeScript.

```bash
# 1. Open a new terminal and navigate to the frontend directory
cd frontend

# 2. Install Node dependencies (requires Node.js 20.19+ (or 22+))
npm install

# 3. Start the Vite development server
npm run dev
```

The frontend application is now running at `http://localhost:5173`. Open this URL in your browser to interact with the RAG Framework.

The first visit shows a landing page; once you have opened the app, `/` goes straight to the chat.
The landing page stays available at `/about`. The other pages are `/chat`, `/documents` and `/status`.

---

## Docker Setup

For the full production-ready stack including asynchronous job queues (Redis + RQ worker), run the following:

```bash
# Assuming you have already created and edited your .env file
docker compose -f docker/docker-compose.yml up --build
```

This starts:
- **Redis** — job queue + cache/memory backend
- **API** — FastAPI on `:8000`
- **Worker** — RQ ingestion worker
- **Frontend** — React SPA on `:3000` (Note: Docker maps the frontend to port 3000)

## Configuration

All configuration is via environment variables or a `.env` file in the root directory.

### Connector selection

| Variable | Default | Description |
|---|---|---|
| `VECTOR_STORE` | `faiss` | Vector store backend: `faiss` or [`qdrant`](#qdrant) |
| `VECTOR_STORE_CONFIG__INDEX_PATH` | `index_store/faiss_index` | FAISS index on-disk path |
| `VECTOR_STORE_TIMEOUT_SECONDS` | `30.0` | Timeout for vector store operations |
| `LLM_PROVIDER` | `google_genai` | LLM provider (`google_genai` only in this release) |
| `LLM_CONFIG__API_KEY` | — | **Required.** Your Google Gemini API key |
| `LLM_CONFIG__MODEL` | `gemini-3.5-flash-lite` | Gemini model name |
| `LLM_TIMEOUT_SECONDS` | `30.0` | Timeout for LLM calls |
| `LLM_CONFIG__MAX_RETRIES` | `3` | Total attempts for transient Gemini errors (`1` disables retrying) |
| `MAX_TOKENS_PER_REQUEST` | `4000` | Upper bound on tokens per request |

### Qdrant

Install the extra (`pip install -e ".[qdrant]"`; the Docker images already include it) and set
`VECTOR_STORE=qdrant`. Switching stores does not move data, so index your documents again.

| Variable | Default | Description |
|---|---|---|
| `VECTOR_STORE_CONFIG__URL` | — | Qdrant server, e.g. `http://localhost:6333`. Use a server whenever more than one process needs the index (API plus worker or CLI) |
| `VECTOR_STORE_CONFIG__API_KEY` | — | Qdrant API key, if the server requires one |
| `VECTOR_STORE_CONFIG__PATH` | `index_store/qdrant` | Without a URL, Qdrant runs inside the process and stores data here. **One process only**: not for the Docker stack |
| `VECTOR_STORE_CONFIG__COLLECTION` | `ragframework` | Collection name (`<name>__meta` is also created) |

```bash
VECTOR_STORE=qdrant
VECTOR_STORE_CONFIG__URL=http://localhost:6333
```

Deleting, listing and replacing documents read every chunk's metadata, so they slow down as
the collection grows.

### Chunking & retrieval

| Variable | Default | Description |
|---|---|---|
| `CHUNK_SIZE` | `1000` | Characters per chunk |
| `CHUNK_OVERLAP` | `100` | Overlap between chunks |
| `TOP_K` | `5` | Documents retrieved per query |
| `EMBEDDING_MODEL` | `sentence-transformers/all-MiniLM-L6-v2` | Embedding model used for ingestion and search (set this one; `VECTOR_STORE_CONFIG__MODEL_NAME` is not a supported override) |

### Caching & memory

| Variable | Default | Description |
|---|---|---|
| `CACHE_BACKEND` | `memory` | Query cache backend (`memory` or `redis`) |
| `QUERY_CACHE_TTL` | `3600` | Query cache TTL in seconds. Only the first turn of a session is cached, since later answers depend on chat history |
| `MEMORY_BACKEND` | `memory` | Session memory backend (`memory` or `redis`) |
| `REDIS_URL` | — | Redis connection URL (required when using `redis` backends or async ingestion) |

### Auth & rate limiting

| Variable | Default | Description |
|---|---|---|
| `AUTH_ENABLED` | `true` | API-key authentication. Chat history is private to each API key |
| `API_KEYS` | `{}` | JSON dict mapping API keys to scope lists: `{"sk-abc":["query"],"sk-xyz":["ingest"]}` |
| `QUERY_RATE_LIMIT` | `60/minute` | Rate limit for query endpoint |
| `INGESTION_RATE_LIMIT` | `10/minute` | Rate limit for ingestion endpoint |

### Ingestion

| Variable | Default | Description |
|---|---|---|
| `ASYNC_INGESTION` | `false` | Enable async ingestion via RQ (requires Redis) |
| `OBJECT_STORAGE_PATH` | `uploads/` | Directory for uploaded files |
| `MAX_UPLOAD_SIZE_BYTES` | `50000000` | Maximum upload file size (50 MB) |
| `OBJECT_STORAGE_TIMEOUT_SECONDS` | `30.0` | Timeout for Redis/object-storage calls during ingestion |

### Observability

| Variable | Default | Description |
|---|---|---|
| `LOG_LEVEL` | `INFO` | Logging level |
| `LOG_RAW_QUERIES` | `false` | Log full query text |
| `OTEL_EXPORTER_ENDPOINT` | — | OTLP gRPC endpoint for traces (optional) |
| `RAG_TRACING_PROVIDER` | `none` | `none`, `langsmith` or `langfuse` |

### CORS

| Variable | Default | Description |
|---|---|---|
| `CORS_ALLOWED_ORIGINS` | `[]` | JSON list of allowed CORS origins, e.g. `["http://localhost:3000", "http://localhost:5173"]` |

## API

All endpoints are served from `http://localhost:8000`.

| Method | Path | Description |
|---|---|---|
| `GET` | `/v1/health` | Liveness probe — always returns `{"status": "ok"}` |
| `GET` | `/v1/ready` | Readiness probe — checks the vector store and probes the Gemini API (a free model-metadata lookup, no generation) |
| `GET` | `/v1/config` | Returns active `vector_store`, `llm_provider`, `auth_enabled` |
| `POST` | `/v1/query` | RAG query — accepts `{"query": "...", "top_k": 5, "session_id": "..."}`, returns SSE stream |
| `POST` | `/v1/documents` | Upload a PDF for ingestion (multipart form) |
| `GET` | `/v1/documents` | List ingested documents |
| `GET` | `/v1/documents/{job_id}` | Poll async ingestion job status |
| `DELETE` | `/v1/documents/{id}` | Delete a document from the index |

### Query response format

The query endpoint streams [Server-Sent Events](https://html.spec.whatwg.org/multipage/server-sent-events.html):

```
data: {"type": "token", "content": "The answer begins..."}
data: {"type": "token", "content": " and continues."}
data: {"type": "metadata", "sources": [...], "cached": false, "history_turns": 0}
```

`history_turns` is the number of earlier questions and answers of the session that were sent to the
language model along with the question and the passages in `sources`. When `cached` is true, nothing was
sent.

## CLI

The `ragframework` console script (installed with the package) works against the
same configuration (`.env` / environment variables) and the same ingestion and
query code as the API.

| Command | Description |
|---|---|
| `ragframework index PATH...` | Index PDF files and/or directories of PDFs (non-recursive). Prints per-file chunk counts; exits non-zero if any file fails (corrupt, empty or missing). Options: `--chunk-size`, `--chunk-overlap` (default to `CHUNK_SIZE` / `CHUNK_OVERLAP`). The file name is stored as the document `source`; indexing the same name again (here or via the API) replaces it. |
| `ragframework query "QUESTION"` | Retrieve and stream the answer to stdout, then print the sources. Options: `--top-k` (default `TOP_K`), `--session-id` (conversation memory; default a fresh id). Needs `LLM_CONFIG__API_KEY`. |
| `ragframework clear [--yes]` | Remove **all** documents from the index. Prompts for confirmation; refuses to run non-interactively without `--yes`. |
| `ragframework info` | Show vector store, index path, LLM provider/model, embedding model, document/chunk counts, and whether auth / async ingestion are enabled. Never prints secrets. |
| `ragframework serve` / `worker` | Start the API server / the RQ ingestion worker. |

```bash
ragframework index docs/ extra/paper.pdf
ragframework query "What does the paper conclude?" --top-k 3
ragframework info
ragframework clear --yes
```

`index` always ingests synchronously in the CLI process (even with
`ASYNC_INGESTION=true`). Logs go to stderr so stdout stays clean for results.

## Adding a connector

This framework ships with **FAISS** and **Qdrant** (vector stores) and **Google Gemini** (LLM).
Adding a new backend requires writing exactly one class and registering it:

1. Implement `BaseVectorStore` or `BaseLLMProvider` in a new module
2. Register it in the corresponding registry (`vectorstores/registry.py` or `llms/registry.py`)
3. Add vendor dependencies as an extras group in `pyproject.toml`

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the full walkthrough.

## Known limitations / TODO

- **Sessions belong to API keys, not people.** Clients sharing a key can read each other's
  chat history if they know the `session_id`, and every key sees the same documents. With
  `AUTH_ENABLED=false` there is no isolation at all.

- **FAISS file locking is single-host only.** The lock covers replicas sharing one volume
  on one host; multi-host replicas need a networked vector store (use [Qdrant](#qdrant)).

## License

MIT
