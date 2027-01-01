"""Tests for ApplyMate 2.0 Phase 2 & 3 Backend."""

import asyncio
import os
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

# Isolate DB & token for tests before importing backend modules
TEST_DIR = Path(__file__).resolve().parent / ".tmp_test"
TEST_DIR.mkdir(parents=True, exist_ok=True)
os.environ["APPLYMATE_DB_PATH"] = str(TEST_DIR / "test_applymate.db")
os.environ["APPLYMATE_TOKEN_PATH"] = str(TEST_DIR / ".test_token")

from backend.main import app  # noqa: E402
from backend.security import get_or_create_token  # noqa: E402
from backend.db import reset_kb  # noqa: E402
from backend.ollama_client import embed_text  # noqa: E402


@pytest.fixture(autouse=True)
def clean_db():
    reset_kb()
    yield
    reset_kb()


def test_health_is_public():
    with TestClient(app) as client:
        resp = client.get("/health")
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "ok"
        assert "127.0.0.1:8765" in data["binding"]


def test_api_requires_valid_local_token():
    with TestClient(app) as client:
        resp = client.get("/api/status")
        assert resp.status_code == 401

        resp_bad = client.get("/api/status", headers={"X-ApplyMate-Token": "wrong-token"})
        assert resp_bad.status_code == 401


def test_status_and_models_with_valid_token():
    token = get_or_create_token()
    with TestClient(app) as client:
        resp = client.get("/api/status", headers={"X-ApplyMate-Token": token})
        assert resp.status_code == 200
        body = resp.json()
        assert body["backend"] == "ok"
        assert body["models"]["primary_llm"] == "qwen3:4b-instruct"
        assert body["models"]["embedding"] == "nomic-embed-text:latest"
        assert body["ollama"]["running"] is True
        assert body["ollama"]["primary_llm_ready"] is True
        assert body["ollama"]["embedding_ready"] is True


def test_kb_fact_crud_and_verification_flow():
    token = get_or_create_token()
    headers = {"X-ApplyMate-Token": token}
    with TestClient(app) as client:
        # Create unverified fact
        create_resp = client.post(
            "/api/kb/facts",
            headers=headers,
            json={
                "category": "education",
                "title": "B.Tech Computer Science",
                "content": "Graduating in 2027 with 8.9 CGPA.",
                "structured_data": {"degree": "B.Tech", "year": "2027"},
                "source": "resume:cv.pdf",
                "verified": False,
                "confidence": 0.92,
            },
        )
        assert create_resp.status_code == 201
        fact = create_resp.json()["fact"]
        assert fact["verified"] is False
        assert fact["source"] == "resume:cv.pdf"

        # Stats show 1 unverified
        stats = client.get("/api/kb/stats", headers=headers).json()
        assert stats["facts_total"] == 1
        assert stats["facts_unverified"] == 1

        # Verify fact
        patch_resp = client.patch(
            f"/api/kb/facts/{fact['id']}",
            headers=headers,
            json={"verified": True},
        )
        assert patch_resp.status_code == 200
        assert patch_resp.json()["fact"]["verified"] is True

        # Export includes the verified fact
        export_resp = client.get("/api/kb/export", headers=headers).json()
        assert len(export_resp["facts"]) == 1
        assert export_resp["facts"][0]["verified"] is True

        # Delete fact
        del_resp = client.delete(f"/api/kb/facts/{fact['id']}", headers=headers)
        assert del_resp.status_code == 200
        assert del_resp.json()["deleted"] is True


def test_local_ollama_structured_json_and_embeddings():
    token = get_or_create_token()
    headers = {"X-ApplyMate-Token": token}
    with TestClient(app) as client:
        resp = client.post(
            "/api/ai/test",
            headers=headers,
            json={
                "prompt": 'Return a JSON object with exact keys "status" set to "ok" and "ready" set to true.'
            },
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["ok"] is True
        assert isinstance(data["response"], dict)


def test_local_ollama_embedding_vector():
    vec = asyncio.run(embed_text("Python backend developer with FastAPI and SQLite experience"))
    assert isinstance(vec, list)
    assert len(vec) > 100
