"""Phase 6: SQLite RAG & NumPy Cosine Similarity Engine."""

from pathlib import Path
from typing import Any, Awaitable, Callable
import numpy as np

from .config import DB_PATH, EMBEDDING_MODEL
from .db import (
    delete_fact_chunks,
    list_chunks,
    list_facts,
    list_facts_without_embeddings,
    upsert_fact_chunk,
)
from .ollama_client import OllamaError, embed_text

EmbedFn = Callable[[str], Awaitable[list[float]]]


def _vector_to_blob(vec: list[float]) -> tuple[bytes, int]:
    arr = np.asarray(vec, dtype=np.float32)
    return arr.tobytes(), int(arr.shape[0])


def _blob_to_vector(blob: bytes | None, dim: int) -> np.ndarray | None:
    if not blob or dim <= 0:
        return None
    arr = np.frombuffer(blob, dtype=np.float32)
    if arr.shape[0] != dim:
        return None
    return arr


def cosine_similarity(a: np.ndarray, b: np.ndarray) -> float:
    norm_a = float(np.linalg.norm(a))
    norm_b = float(np.linalg.norm(b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return float(np.dot(a, b) / (norm_a * norm_b))


def format_fact_for_embedding(fact: dict[str, Any]) -> str:
    return f"[{fact.get('category', 'other')}] {fact.get('title', '')}: {fact.get('content', '')}".strip()


async def index_fact(
    fact: dict[str, Any],
    *,
    embed_fn: EmbedFn = embed_text,
    db_path: Path = DB_PATH,
) -> bool:
    """Generate and store embedding for a fact. Returns False if Ollama is unavailable."""
    text = format_fact_for_embedding(fact)
    try:
        vec = await embed_fn(text)
        blob, dim = _vector_to_blob(vec)
        upsert_fact_chunk(
            fact_id=fact["id"],
            chunk_text=text,
            embedding_blob=blob,
            embedding_dim=dim,
            source=fact.get("source", "manual"),
            verified=bool(fact.get("verified")),
            db_path=db_path,
        )
        return True
    except OllamaError:
        # Store chunk text without embedding so reindex can backfill later
        upsert_fact_chunk(
            fact_id=fact["id"],
            chunk_text=text,
            embedding_blob=None,
            embedding_dim=0,
            source=fact.get("source", "manual"),
            verified=bool(fact.get("verified")),
            db_path=db_path,
        )
        return False


def remove_fact_embedding(fact_id: str, *, db_path: Path = DB_PATH) -> int:
    return delete_fact_chunks(fact_id, db_path=db_path)


async def reindex_missing_embeddings(
    *,
    embed_fn: EmbedFn = embed_text,
    db_path: Path = DB_PATH,
) -> dict[str, int]:
    """Backfill embeddings for any facts missing valid vectors."""
    pending = list_facts_without_embeddings(db_path=db_path)
    indexed = 0
    failed = 0
    for fact in pending:
        ok = await index_fact(fact, embed_fn=embed_fn, db_path=db_path)
        if ok:
            indexed += 1
        else:
            failed += 1
    return {"pending": len(pending), "indexed": indexed, "failed": failed}


def _keyword_fallback_search(
    query: str,
    *,
    top_k: int = 5,
    verified_only: bool | None = None,
    source_type: str | None = None,
    db_path: Path = DB_PATH,
) -> list[dict[str, Any]]:
    facts = list_facts(verified_only=bool(verified_only is True), db_path=db_path)
    if verified_only is False:
        facts = [f for f in facts if not f["verified"]]
    if source_type:
        facts = [f for f in facts if (f.get("source") or "").startswith(source_type)]

    q_tokens = {w for w in query.lower().split() if len(w) > 2}
    scored = []
    for f in facts:
        haystack = f"{f['title']} {f['content']} {f['category']}".lower()
        hits = sum(1 for t in q_tokens if t in haystack)
        sim = hits / max(len(q_tokens), 1)
        if hits == 0 and q_tokens:
            continue
        boost = 0.15 if f["verified"] else 0.0
        scored.append(
            {
                "fact_id": f["id"],
                "category": f["category"],
                "title": f["title"],
                "content": f["content"],
                "source": f["source"],
                "verified": f["verified"],
                "similarity": round(sim, 4),
                "score": round(sim + boost, 4),
                "retrieval_mode": "keyword_fallback",
            }
        )
    scored.sort(key=lambda x: (x["score"], x["verified"]), reverse=True)
    return scored[:top_k]


async def retrieve_relevant_facts(
    query: str,
    *,
    top_k: int = 5,
    verified_only: bool | None = None,
    source_type: str | None = None,
    min_similarity: float = 0.25,
    embed_fn: EmbedFn = embed_text,
    db_path: Path = DB_PATH,
) -> dict[str, Any]:
    """Retrieve top-k facts using local NumPy cosine similarity, prioritising verified facts."""
    if not query.strip():
        return {"results": [], "retrieval_mode": "empty_query", "embedding_model": EMBEDDING_MODEL}

    chunks = list_chunks(verified_only=verified_only, source_prefix=source_type, db_path=db_path)
    valid_chunks = [c for c in chunks if c.get("embedding_blob") and c.get("embedding_dim", 0) > 0]

    if not valid_chunks:
        # Empty DB or no embeddings yet -> safe keyword fallback
        fallback = _keyword_fallback_search(
            query, top_k=top_k, verified_only=verified_only, source_type=source_type, db_path=db_path
        )
        return {"results": fallback, "retrieval_mode": "keyword_fallback" if fallback else "empty_kb", "embedding_model": EMBEDDING_MODEL}

    try:
        q_vec_list = await embed_fn(query)
        q_vec = np.asarray(q_vec_list, dtype=np.float32)
    except OllamaError:
        fallback = _keyword_fallback_search(
            query, top_k=top_k, verified_only=verified_only, source_type=source_type, db_path=db_path
        )
        return {"results": fallback, "retrieval_mode": "ollama_unavailable_fallback", "embedding_model": EMBEDDING_MODEL}

    results: list[dict[str, Any]] = []
    for c in valid_chunks:
        c_vec = _blob_to_vector(c["embedding_blob"], c["embedding_dim"])
        if c_vec is None or c_vec.shape[0] != q_vec.shape[0]:
            continue
        sim = cosine_similarity(q_vec, c_vec)
        if sim < min_similarity:
            continue
        is_verified = bool(c["verified"])
        # Prioritise verified facts over unverified facts
        score = sim + (0.15 if is_verified else 0.0)
        results.append(
            {
                "fact_id": c["fact_id"],
                "category": c.get("fact_category") or "other",
                "title": c.get("fact_title") or "",
                "content": c.get("fact_content") or c["chunk_text"],
                "source": c["source"],
                "verified": is_verified,
                "similarity": round(sim, 4),
                "score": round(score, 4),
                "retrieval_mode": "semantic",
            }
        )

    results.sort(key=lambda r: (r["score"], r["verified"], r["similarity"]), reverse=True)
    return {
        "results": results[:top_k],
        "retrieval_mode": "semantic",
        "embedding_model": EMBEDDING_MODEL,
    }
