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
    now = utc_now()
    structured_json = json.dumps(structured_data or {})
    with get_conn(db_path) as conn:
        # Prevent exact duplicate facts from repeated ingestion/submissions
        dup = conn.execute(
            """
            SELECT * FROM facts
            WHERE category = ? AND lower(trim(title)) = lower(trim(?)) AND lower(trim(content)) = lower(trim(?))
            LIMIT 1
            """,
            (category, title, content),
        ).fetchone()
        if dup:
            return row_to_fact(dup)

        fact_id = f"fact_{uuid.uuid4().hex[:12]}"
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


def bulk_verify_facts(fact_ids: list[str], db_path: Path = DB_PATH) -> int:
    if not fact_ids:
        return 0
    now = utc_now()
    placeholders = ",".join("?" for _ in fact_ids)
    with get_conn(db_path) as conn:
        cur = conn.execute(
            f"UPDATE facts SET verified = 1, updated_at = ? WHERE id IN ({placeholders})",
            [now, *fact_ids],
        )
        conn.execute(
            f"UPDATE chunks SET verified = 1 WHERE fact_id IN ({placeholders})",
            fact_ids,
        )
        return cur.rowcount


def delete_document_and_facts(
    doc_id: str,
    *,
    delete_facts: bool = True,
    db_path: Path = DB_PATH,
) -> dict[str, Any] | None:
    with get_conn(db_path) as conn:
        doc = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
        if not doc:
            return None
        source_ref = doc["source_ref"]
        deleted_facts = 0
        if delete_facts and source_ref:
            # Remove chunks tied to facts from this source, then facts, then document
            conn.execute(
                "DELETE FROM chunks WHERE fact_id IN (SELECT id FROM facts WHERE source = ?)",
                (source_ref,),
            )
            cur_f = conn.execute("DELETE FROM facts WHERE source = ?", (source_ref,))
            deleted_facts = cur_f.rowcount
        conn.execute("DELETE FROM chunks WHERE document_id = ?", (doc_id,))
        conn.execute("DELETE FROM documents WHERE id = ?", (doc_id,))
        return {"deleted": True, "id": doc_id, "source_ref": source_ref, "deleted_facts": deleted_facts}


def save_document(
    *,
    doc_type: str,
    name: str,
    source_ref: str,
    raw_text: str,
    metadata: dict[str, Any] | None = None,
    db_path: Path = DB_PATH,
) -> dict[str, Any]:
    doc_id = f"doc_{uuid.uuid4().hex[:12]}"
    now = utc_now()
    with get_conn(db_path) as conn:
        conn.execute(
            """
            INSERT INTO documents (id, doc_type, name, source_ref, raw_text, metadata_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (doc_id, doc_type, name, source_ref, raw_text, json.dumps(metadata or {}), now),
        )
        row = conn.execute(
            "SELECT id, doc_type, name, source_ref, metadata_json, created_at FROM documents WHERE id = ?",
            (doc_id,),
        ).fetchone()
    return {
        "id": row["id"],
        "doc_type": row["doc_type"],
        "name": row["name"],
        "source_ref": row["source_ref"],
        "metadata": json.loads(row["metadata_json"] or "{}"),
        "created_at": row["created_at"],
    }


def list_documents(doc_type: str | None = None, db_path: Path = DB_PATH) -> list[dict[str, Any]]:
    with get_conn(db_path) as conn:
        if doc_type:
            rows = conn.execute(
                "SELECT id, doc_type, name, source_ref, metadata_json, created_at FROM documents WHERE doc_type = ? ORDER BY created_at DESC",
                (doc_type,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, doc_type, name, source_ref, metadata_json, created_at FROM documents ORDER BY created_at DESC"
            ).fetchall()
    return [
        {
            "id": r["id"],
            "doc_type": r["doc_type"],
            "name": r["name"],
            "source_ref": r["source_ref"],
            "metadata": json.loads(r["metadata_json"] or "{}"),
            "created_at": r["created_at"],
        }
        for r in rows
    ]


def upsert_github_repo(
    *,
    username: str,
    repo_name: str,
    full_name: str,
    description: str,
    html_url: str,
    language: str,
    languages: dict[str, int],
    topics: list[str],
    readme_summary: str,
    stars: int,
    is_fork: bool,
    db_path: Path = DB_PATH,
) -> dict[str, Any]:
    repo_id = f"repo_{uuid.uuid4().hex[:12]}"
    now = utc_now()
    with get_conn(db_path) as conn:
        conn.execute(
            """
            INSERT INTO github_repos (
                id, username, repo_name, full_name, description, html_url,
                language, languages_json, topics_json, readme_summary, stars, is_fork, indexed_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(full_name) DO UPDATE SET
                description = excluded.description,
                html_url = excluded.html_url,
                language = excluded.language,
                languages_json = excluded.languages_json,
                topics_json = excluded.topics_json,
                readme_summary = excluded.readme_summary,
                stars = excluded.stars,
                is_fork = excluded.is_fork,
                indexed_at = excluded.indexed_at
            """,
            (
                repo_id,
                username,
                repo_name,
                full_name,
                description,
                html_url,
                language,
                json.dumps(languages),
                json.dumps(topics),
                readme_summary,
                stars,
                int(is_fork),
                now,
            ),
        )
        row = conn.execute("SELECT * FROM github_repos WHERE full_name = ?", (full_name,)).fetchone()
    return {
        "id": row["id"],
        "username": row["username"],
        "repo_name": row["repo_name"],
        "full_name": row["full_name"],
        "description": row["description"],
        "html_url": row["html_url"],
        "language": row["language"],
        "languages": json.loads(row["languages_json"] or "{}"),
        "topics": json.loads(row["topics_json"] or "[]"),
        "readme_summary": row["readme_summary"],
        "stars": row["stars"],
        "is_fork": bool(row["is_fork"]),
        "indexed_at": row["indexed_at"],
    }


def list_github_repos(username: str | None = None, db_path: Path = DB_PATH) -> list[dict[str, Any]]:
    with get_conn(db_path) as conn:
        if username:
            rows = conn.execute(
                "SELECT * FROM github_repos WHERE lower(username) = lower(?) ORDER BY stars DESC, indexed_at DESC",
                (username,),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM github_repos ORDER BY stars DESC, indexed_at DESC").fetchall()
    return [
        {
            "id": r["id"],
            "username": r["username"],
            "repo_name": r["repo_name"],
            "full_name": r["full_name"],
            "description": r["description"],
            "html_url": r["html_url"],
            "language": r["language"],
            "languages": json.loads(r["languages_json"] or "{}"),
            "topics": json.loads(r["topics_json"] or "[]"),
            "readme_summary": r["readme_summary"],
            "stars": r["stars"],
            "is_fork": bool(r["is_fork"]),
            "indexed_at": r["indexed_at"],
        }
        for r in rows
    ]


def upsert_fact_chunk(
    *,
    fact_id: str,
    chunk_text: str,
    embedding_blob: bytes | None,
    embedding_dim: int,
    source: str,
    verified: bool,
    db_path: Path = DB_PATH,
) -> str:
    """Replace any existing chunk for a fact_id with updated text and embedding."""
    chunk_id = f"chk_{uuid.uuid4().hex[:12]}"
    now = utc_now()
    with get_conn(db_path) as conn:
        conn.execute("DELETE FROM chunks WHERE fact_id = ?", (fact_id,))
        conn.execute(
            """
            INSERT INTO chunks (id, document_id, fact_id, chunk_text, embedding_blob, embedding_dim, source, verified, created_at)
            VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?)
            """,
            (chunk_id, fact_id, chunk_text, embedding_blob, embedding_dim, source, int(verified), now),
        )
    return chunk_id


def delete_fact_chunks(fact_id: str, db_path: Path = DB_PATH) -> int:
    with get_conn(db_path) as conn:
        cur = conn.execute("DELETE FROM chunks WHERE fact_id = ?", (fact_id,))
        return cur.rowcount


def list_chunks(
    *,
    verified_only: bool | None = None,
    source_prefix: str | None = None,
    db_path: Path = DB_PATH,
) -> list[dict[str, Any]]:
    clauses = []
    params: list[Any] = []
    if verified_only is True:
        clauses.append("c.verified = 1")
    elif verified_only is False:
        clauses.append("c.verified = 0")
    if source_prefix:
        clauses.append("c.source LIKE ?")
        params.append(f"{source_prefix}%")

    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with get_conn(db_path) as conn:
        rows = conn.execute(
            f"""
            SELECT c.*, f.category AS fact_category, f.title AS fact_title, f.content AS fact_content, f.confidence AS fact_confidence
            FROM chunks c
            LEFT JOIN facts f ON c.fact_id = f.id
            {where}
            """,
            params,
        ).fetchall()
    return [dict(r) for r in rows]


def list_facts_without_embeddings(db_path: Path = DB_PATH) -> list[dict[str, Any]]:
    with get_conn(db_path) as conn:
        rows = conn.execute(
            """
            SELECT f.* FROM facts f
            LEFT JOIN chunks c ON f.id = c.fact_id
            WHERE c.id IS NULL OR c.embedding_blob IS NULL OR c.embedding_dim = 0
            """
        ).fetchall()
    return [row_to_fact(r) for r in rows]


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
