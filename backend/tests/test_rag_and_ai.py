"""Tests for Phase 6 (SQLite RAG & Embeddings) and Phase 7 (Application Intelligence)."""

import asyncio
import os
from pathlib import Path
import pytest

TEST_DIR = Path(__file__).resolve().parent / ".tmp_test_rag_ai"
TEST_DIR.mkdir(parents=True, exist_ok=True)
DB_FILE = TEST_DIR / "test_rag_ai.db"
os.environ["APPLYMATE_DB_PATH"] = str(DB_FILE)
os.environ["APPLYMATE_TOKEN_PATH"] = str(TEST_DIR / ".test_token")

from backend.application_intelligence import process_application_intelligence  # noqa: E402
from backend.db import create_fact, list_chunks, reset_kb, update_fact, delete_fact  # noqa: E402
from backend.ollama_client import OllamaError  # noqa: E402
from backend.rag_engine import (  # noqa: E402
    index_fact,
    reindex_missing_embeddings,
    remove_fact_embedding,
    retrieve_relevant_facts,
)


@pytest.fixture(autouse=True)
def clean_db():
    reset_kb(DB_FILE)
    yield
    reset_kb(DB_FILE)


async def deterministic_embed(text: str) -> list[float]:
    """Deterministic 4-dim semantic mock vector for fast unit testing."""
    t = text.lower()
    return [
        1.0 if ("python" in t or "fastapi" in t or "backend" in t) else 0.1,
        1.0 if ("react" in t or "chrome" in t or "extension" in t) else 0.1,
        1.0 if ("university" in t or "b.tech" in t or "graduation" in t or "education" in t) else 0.1,
        1.0 if ("github" in t or "project" in t or "applymate" in t) else 0.1,
    ]


# --- Phase 6 Tests ---

def test_rag_empty_database_and_ollama_unavailable():
    empty_res = asyncio.run(
        retrieve_relevant_facts("Python backend", embed_fn=deterministic_embed, db_path=DB_FILE)
    )
    assert empty_res["results"] == []
    assert empty_res["retrieval_mode"] == "empty_kb"

    # Seed a fact without embeddings and simulate Ollama unavailable
    fact = create_fact(
        category="skill",
        title="Python",
        content="3 years of Python and FastAPI backend development.",
        verified=True,
        db_path=DB_FILE,
    )

    async def failing_embed(_text: str) -> list[float]:
        raise OllamaError("Ollama down")

    ok = asyncio.run(index_fact(fact, embed_fn=failing_embed, db_path=DB_FILE))
    assert ok is False

    # Retrieval still succeeds via keyword fallback when Ollama is down
    fallback_res = asyncio.run(
        retrieve_relevant_facts("Python backend", embed_fn=failing_embed, db_path=DB_FILE)
    )
    assert len(fallback_res["results"]) == 1
    assert fallback_res["results"][0]["fact_id"] == fact["id"]

    # Reindex backfills when Ollama comes back
    reindexed = asyncio.run(reindex_missing_embeddings(embed_fn=deterministic_embed, db_path=DB_FILE))
    assert reindexed["indexed"] == 1
    assert reindexed["failed"] == 0


def test_rag_similarity_verified_priority_filtering_and_updates():
    f_unverified = create_fact(
        category="skill",
        title="Python Draft",
        content="Python and FastAPI experience from resume.",
        source="resume:cv.pdf",
        verified=False,
        db_path=DB_FILE,
    )
    f_verified = create_fact(
        category="skill",
        title="Python Verified",
        content="Python and FastAPI experience confirmed by user.",
        source="manual",
        verified=True,
        db_path=DB_FILE,
    )
    f_github = create_fact(
        category="project",
        title="ApplyMate Extension",
        content="Chrome extension built with React and JavaScript.",
        source="github:shribeingshri/ApplyMate",
        verified=False,
        db_path=DB_FILE,
    )

    for f in (f_unverified, f_verified, f_github):
        assert asyncio.run(index_fact(f, embed_fn=deterministic_embed, db_path=DB_FILE)) is True

    # Verified fact must rank above identical-similarity unverified fact
    res = asyncio.run(retrieve_relevant_facts("Python FastAPI backend", top_k=3, embed_fn=deterministic_embed, db_path=DB_FILE))
    assert res["retrieval_mode"] == "semantic"
    assert res["results"][0]["fact_id"] == f_verified["id"]
    assert res["results"][0]["verified"] is True

    # Source filtering
    gh_only = asyncio.run(
        retrieve_relevant_facts("Chrome extension", source_type="github:", embed_fn=deterministic_embed, db_path=DB_FILE)
    )
    assert len(gh_only["results"]) == 1
    assert gh_only["results"][0]["source"].startswith("github:")

    # Verified-only filtering
    ver_only = asyncio.run(
        retrieve_relevant_facts("Python", verified_only=True, embed_fn=deterministic_embed, db_path=DB_FILE)
    )
    assert all(r["verified"] is True for r in ver_only["results"])

    # Update fact & re-index embedding
    updated = update_fact(f_unverified["id"], verified=True, content="Updated verified Python FastAPI.", db_path=DB_FILE)
    asyncio.run(index_fact(updated, embed_fn=deterministic_embed, db_path=DB_FILE))
    chunks = [c for c in list_chunks(db_path=DB_FILE) if c["fact_id"] == f_unverified["id"]]
    assert chunks[0]["verified"] == 1

    # Delete fact & embedding
    delete_fact(f_unverified["id"], db_path=DB_FILE)
    remove_fact_embedding(f_unverified["id"], db_path=DB_FILE)
    assert all(c["fact_id"] != f_unverified["id"] for c in list_chunks(db_path=DB_FILE))


# --- Phase 7 Tests ---

def test_application_intelligence_verified_unverified_unsupported_conflicts_and_invalid_llm():
    f_proj = create_fact(
        category="project",
        title="ApplyMate",
        content="Built a local Chrome extension and Python FastAPI backend.",
        source="github:shribeingshri/ApplyMate",
        verified=True,
        db_path=DB_FILE,
    )
    f_unver_edu_1 = create_fact(
        category="education",
        title="DTU B.Tech",
        content="B.Tech CSE graduating 2027",
        source="resume:v1.pdf",
        verified=False,
        db_path=DB_FILE,
    )
    f_unver_edu_2 = create_fact(
        category="education",
        title="DTU B.Tech",
        content="B.Tech ECE graduating 2026",
        source="resume:v2.pdf",
        verified=False,
        db_path=DB_FILE,
    )
    for f in (f_proj, f_unver_edu_1, f_unver_edu_2):
        asyncio.run(index_fact(f, embed_fn=deterministic_embed, db_path=DB_FILE))

    async def mock_llm(prompt: str, **_kwargs):
        if "Job Description:" in prompt:
            return {
                "required_skills": ["Python", "FastAPI"],
                "preferred_qualifications": ["Chrome Extensions"],
                "domain": "Software Engineering",
                "summary": "Backend & browser tooling internship.",
            }
        if "Strongest Project" in prompt:
            return {
                "insufficient_evidence": False,
                "answer": "I built ApplyMate using Python, FastAPI, and Chrome extension APIs.",
                "used_fact_ids": [f_proj["id"]],
                "relies_on_unverified": False,
                "confidence": 0.94,
                "missing_info": "",
            }
        if "Graduation Year" in prompt:
            return {
                "insufficient_evidence": False,
                "answer": "2027",
                "used_fact_ids": [f_unver_edu_1["id"]],
                "relies_on_unverified": True,
                "confidence": 0.7,
                "missing_info": "",
            }
        return {
            "insufficient_evidence": True,
            "answer": "",
            "used_fact_ids": [],
            "relies_on_unverified": False,
            "confidence": 0.0,
            "missing_info": "No security clearance data found.",
        }

    result = asyncio.run(
        process_application_intelligence(
            job_title="SWE Intern",
            company="Acme",
            job_description="Looking for Python and FastAPI skills.",
            fields=[
                {"field_id": "f1", "label": "Strongest Project", "field_type": "textarea"},
                {"field_id": "f2", "label": "Graduation Year", "field_type": "text"},
                {"field_id": "f3", "label": "Security Clearance Number", "field_type": "text"},
            ],
            llm_fn=mock_llm,
            embed_fn=deterministic_embed,
            db_path=DB_FILE,
        )
    )

    assert result["job_analysis"]["domain"] == "Software Engineering"
    by_id = {a["field_id"]: a for a in result["field_answers"]}

    # Verified project answer
    assert by_id["f1"]["status"] == "answered"
    assert by_id["f1"]["uses_unverified_facts"] is False
    assert "ApplyMate" in by_id["f1"]["answer"]

    # Unverified & conflicting education facts flagged
    assert by_id["f2"]["status"] == "needs_verification"
    assert by_id["f2"]["uses_unverified_facts"] is True
    assert any("conflicting" in w.lower() or "multiple education" in w.lower() for w in by_id["f2"]["verification_warnings"])

    # Unsupported question returns insufficient_evidence, never fabricates
    assert by_id["f3"]["status"] == "insufficient_evidence"
    assert by_id["f3"]["answer"] == ""

    # Invalid LLM response handled gracefully
    async def broken_llm(_prompt: str, **_kwargs):
        raise OllamaError("Invalid JSON from model")

    broken_res = asyncio.run(
        process_application_intelligence(
            job_title="SWE Intern",
            company="Acme",
            job_description="Python",
            fields=[{"field_id": "f1", "label": "Strongest Project"}],
            llm_fn=broken_llm,
            embed_fn=deterministic_embed,
            db_path=DB_FILE,
        )
    )
    assert broken_res["field_answers"][0]["status"] == "insufficient_evidence"
    assert broken_res["field_answers"][0]["answer"] == ""
