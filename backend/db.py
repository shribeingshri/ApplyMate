"""SQLite Knowledge Base manager for ApplyMate 2.0."""

import json
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .config import DB_PATH


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def init_db(db_path: Path = DB_PATH) -> None:
    """Create SQLite tables and indexes if they do not exist."""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(db_path) as conn:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS facts (
                id TEXT PRIMARY KEY,
                category TEXT NOT NULL,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                structured_json TEXT NOT NULL DEFAULT '{}',
                source TEXT NOT NULL DEFAULT 'manual',
                verified INTEGER NOT NULL DEFAULT 0,
                confidence REAL NOT NULL DEFAULT 1.0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS documents (
                id TEXT PRIMARY KEY,
                doc_type TEXT NOT NULL,
                name TEXT NOT NULL,
                source_ref TEXT NOT NULL,
                raw_text TEXT NOT NULL,
                metadata_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS chunks (
                id TEXT PRIMARY KEY,
                document_id TEXT,
                fact_id TEXT,
                chunk_text TEXT NOT NULL,
                embedding_blob BLOB,
                embedding_dim INTEGER NOT NULL DEFAULT 0,
                source TEXT NOT NULL DEFAULT 'manual',
                verified INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
                FOREIGN KEY (fact_id) REFERENCES facts(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS github_repos (
                id TEXT PRIMARY KEY,
                username TEXT NOT NULL,
                repo_name TEXT NOT NULL,
                full_name TEXT NOT NULL UNIQUE,
                description TEXT NOT NULL DEFAULT '',
                html_url TEXT NOT NULL,
                language TEXT NOT NULL DEFAULT '',
                languages_json TEXT NOT NULL DEFAULT '{}',
                topics_json TEXT NOT NULL DEFAULT '[]',
                readme_summary TEXT NOT NULL DEFAULT '',
                stars INTEGER NOT NULL DEFAULT 0,
                is_fork INTEGER NOT NULL DEFAULT 0,
                indexed_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_facts_category ON facts(category);
            CREATE INDEX IF NOT EXISTS idx_facts_verified ON facts(verified);
            CREATE INDEX IF NOT EXISTS idx_chunks_source ON chunks(source);
            """
        )


@contextmanager
def get_conn(db_path: Path = DB_PATH):
    init_db(db_path)
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def create_fact(
    *,
    category: str,
    title: str,
    content: str,
    structured_data: dict[str, Any] | None = None,
    source: str = "manual",
    verified: bool = False,
    confidence: float = 1.0,
    db_path: Path = DB_PATH,
) -> dict[str, Any]:
    fact_id = f"fact_{uuid.uuid4().hex[:12]}"
    now = utc_now()
    structured_json = json.dumps(structured_data or {})
    with get_conn(db_path) as conn:
        conn.execute(
            """
            INSERT INTO facts (id, category, title, content, structured_json, source, verified, confidence, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (fact_id, category, title, content, structured_json, source, int(verified), confidence, now, now),
        )
        row = conn.execute("SELECT * FROM facts WHERE id = ?", (fact_id,)).fetchone()
    return row_to_fact(row)


def list_facts(
    category: str | None = None,
    verified_only: bool = False,
    db_path: Path = DB_PATH,
) -> list[dict[str, Any]]:
    clauses = []
    params: list[Any] = []
    if category:
        clauses.append("category = ?")
        params.append(category)
    if verified_only:
        clauses.append("verified = 1")
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with get_conn(db_path) as conn:
        rows = conn.execute(f"SELECT * FROM facts {where} ORDER BY updated_at DESC", params).fetchall()
    return [row_to_fact(r) for r in rows]


def update_fact(
    fact_id: str,
    *,
    title: str | None = None,
    content: str | None = None,
    verified: bool | None = None,
    structured_data: dict[str, Any] | None = None,
    db_path: Path = DB_PATH,
) -> dict[str, Any] | None:
    with get_conn(db_path) as conn:
        existing = conn.execute("SELECT * FROM facts WHERE id = ?", (fact_id,)).fetchone()
        if not existing:
            return None
        new_title = title if title is not None else existing["title"]
        new_content = content if content is not None else existing["content"]
        new_verified = int(verified) if verified is not None else existing["verified"]
        new_json = json.dumps(structured_data) if structured_data is not None else existing["structured_json"]
        now = utc_now()
        conn.execute(
            """
            UPDATE facts
            SET title = ?, content = ?, verified = ?, structured_json = ?, updated_at = ?
            WHERE id = ?
            """,
            (new_title, new_content, new_verified, new_json, now, fact_id),
        )
        updated = conn.execute("SELECT * FROM facts WHERE id = ?", (fact_id,)).fetchone()
    return row_to_fact(updated)


def delete_fact(fact_id: str, db_path: Path = DB_PATH) -> bool:
    with get_conn(db_path) as conn:
        cur = conn.execute("DELETE FROM facts WHERE id = ?", (fact_id,))
        return cur.rowcount > 0


def get_kb_stats(db_path: Path = DB_PATH) -> dict[str, int]:
    with get_conn(db_path) as conn:
        facts_total = conn.execute("SELECT COUNT(*) FROM facts").fetchone()[0]
        facts_verified = conn.execute("SELECT COUNT(*) FROM facts WHERE verified = 1").fetchone()[0]
        documents_total = conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0]
        chunks_total = conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0]
        repos_total = conn.execute("SELECT COUNT(*) FROM github_repos").fetchone()[0]
    return {
        "facts_total": facts_total,
        "facts_verified": facts_verified,
        "facts_unverified": facts_total - facts_verified,
        "documents_total": documents_total,
        "chunks_total": chunks_total,
        "repos_total": repos_total,
    }


def export_kb(db_path: Path = DB_PATH) -> dict[str, Any]:
    with get_conn(db_path) as conn:
        facts = [row_to_fact(r) for r in conn.execute("SELECT * FROM facts ORDER BY created_at DESC").fetchall()]
        documents = [dict(r) for r in conn.execute("SELECT id, doc_type, name, source_ref, metadata_json, created_at FROM documents").fetchall()]
        repos = [dict(r) for r in conn.execute("SELECT * FROM github_repos").fetchall()]
    return {
        "exported_at": utc_now(),
        "facts": facts,
        "documents": documents,
        "github_repos": repos,
    }


def reset_kb(db_path: Path = DB_PATH) -> None:
    with get_conn(db_path) as conn:
        conn.executescript(
            """
            DELETE FROM chunks;
            DELETE FROM facts;
            DELETE FROM documents;
            DELETE FROM github_repos;
            """
        )


def row_to_fact(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "category": row["category"],
        "title": row["title"],
        "content": row["content"],
        "structured_data": json.loads(row["structured_json"] or "{}"),
        "source": row["source"],
        "verified": bool(row["verified"]),
        "confidence": row["confidence"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }
