# ApplyMate 2.0 — Local AI Architecture & API Specification

## 1. Local-Only Security & Privacy Model
- **Loopback Binding**: FastAPI binds strictly to `127.0.0.1:8765` (never `0.0.0.0`).
- **Token Authentication**: On first startup, `backend/security.py` generates a 32-byte hex token stored in `backend/.applymate_token` (gitignored, `0600` permissions). All `/api/*` endpoints require header `X-ApplyMate-Token`.
- **CORS Allowlist**: Only `chrome-extension://*`, `http://127.0.0.1:*`, and `http://localhost:*` origins are permitted.
- **Zero Cloud Inference**: All LLM & embedding requests go exclusively to local Ollama (`http://127.0.0.1:11434`).

## 2. Models & Memory Budget (Apple M3, 8 GB RAM)
- **Primary LLM**: `qwen3:4b-instruct` (2.5 GB, structured JSON via Ollama `format: "json"`)
- **Fallback LLM**: `llama3.2:latest` (2.0 GB)
- **Embedding Model**: `nomic-embed-text:latest` (274 MB, 768-dim embeddings)
- **Vector Retrieval**: SQLite `BLOB` (`float32` bytes) + NumPy cosine similarity (no external vector database).

## 3. SQLite Knowledge Base Schema (`backend/data/applymate.db`)
- **`facts`**:
  - `id`, `category`, `title`, `content`, `structured_json`, `source`, `verified` (`0`/`1`), `confidence`, `created_at`, `updated_at`
- **`documents`**:
  - `id`, `doc_type`, `name`, `source_ref`, `raw_text`, `metadata_json`, `created_at`
- **`chunks`**:
  - `id`, `document_id`, `fact_id`, `chunk_text`, `embedding_blob`, `embedding_dim`, `source`, `verified`, `created_at`
- **`github_repos`**:
  - `id`, `username`, `repo_name`, `full_name`, `description`, `html_url`, `language`, `languages_json`, `topics_json`, `readme_summary`, `stars`, `is_fork`, `indexed_at`

## 4. Phase 3 Core API Endpoints
- `GET /health` — Unauthenticated liveness check (`status`, `version`).
- `GET /api/status` — Authenticated status of backend, SQLite KB, and Ollama models.
- `GET /api/models` — Lists locally available Ollama models and recommended defaults.
- `GET /api/kb/stats` — Counts of facts (verified vs unverified), documents, chunks, and GitHub repos.
- `GET /api/kb/facts` / `POST /api/kb/facts` / `PATCH /api/kb/facts/{fact_id}` / `DELETE /api/kb/facts/{fact_id}` — Structured fact CRUD & verification.
- `GET /api/kb/export` — Exports all local KB data as JSON.
- `DELETE /api/kb/reset` — Permanently deletes all local KB records.
- `POST /api/ai/test` — Verifies structured JSON generation with `qwen3:4b-instruct` (or configured model).
