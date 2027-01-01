"""Tests for Phase 4 (Resume Ingestion) & Phase 5 (GitHub Ingestion)."""

import asyncio
import base64
import os
from pathlib import Path
import fitz
import httpx
import pytest
from fastapi.testclient import TestClient

TEST_DIR = Path(__file__).resolve().parent / ".tmp_test_ingest"
TEST_DIR.mkdir(parents=True, exist_ok=True)
os.environ["APPLYMATE_DB_PATH"] = str(TEST_DIR / "test_ingest.db")
os.environ["APPLYMATE_TOKEN_PATH"] = str(TEST_DIR / ".test_token")

from backend.db import list_documents, list_facts, list_github_repos, reset_kb  # noqa: E402
from backend.github_ingestor import ingest_github_profile  # noqa: E402
from backend.main import app  # noqa: E402
from backend.resume_ingestor import extract_text_from_pdf, ingest_resume_pdf  # noqa: E402
from backend.security import get_or_create_token  # noqa: E402


@pytest.fixture(autouse=True)
def clean_db():
    reset_kb()
    yield
    reset_kb()


def make_sample_pdf_bytes(text: str) -> bytes:
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


def test_pdf_text_extraction_and_empty_rejection():
    sample = make_sample_pdf_bytes("Shriram Sharma\nshriram@example.com\nB.Tech Computer Science 2027")
    text, pages = extract_text_from_pdf(sample)
    assert pages == 1
    assert "Shriram Sharma" in text

    with pytest.raises(ValueError):
        extract_text_from_pdf(b"")


def test_resume_ingestion_stores_unverified_facts_with_source():
    sample = make_sample_pdf_bytes(
        "Shriram Sharma\nEmail: shriram@example.com\nGitHub: https://github.com/shribeingshri\n"
        "Education: DTU B.Tech CSE 2023-2027\nSkills: Python, FastAPI, SQLite"
    )

    async def fake_llm(_prompt, **_kwargs):
        return {
            "personal": {"fullName": "Shriram Sharma", "email": "shriram@example.com"},
            "education": [{"institution": "DTU", "degree": "B.Tech", "branch": "CSE", "graduationYear": "2027"}],
            "experience": [],
            "projects": [{"name": "ApplyMate", "technologies": ["Python", "FastAPI"], "description": "Local AI form assistant"}],
            "skills": ["Python", "FastAPI", "SQLite"],
            "certifications": [],
            "achievements": [],
        }

    result = asyncio.run(ingest_resume_pdf(filename="resume_swe.pdf", pdf_bytes=sample, llm_fn=fake_llm))
    assert result["facts_created"] == 4
    docs = list_documents(doc_type="resume")
    assert len(docs) == 1
    assert docs[0]["source_ref"] == "resume:resume_swe.pdf"

    facts = list_facts()
    assert len(facts) == 4
    assert all(f["verified"] is False for f in facts)
    assert all(f["source"] == "resume:resume_swe.pdf" for f in facts)


def test_resume_endpoint_rejects_non_pdf():
    token = get_or_create_token()
    with TestClient(app) as client:
        resp = client.post(
            "/api/ingest/resume",
            headers={"X-ApplyMate-Token": token},
            files={"file": ("notes.txt", b"hello", "text/plain")},
        )
        assert resp.status_code == 400


def test_github_ingestion_handles_forks_and_attribution():
    readme_b64 = base64.b64encode(b"# ApplyMate\nLocal-first job application assistant.").decode("ascii")

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "/users/shribeingshri/repos" in url:
            return httpx.Response(
                200,
                json=[
                    {
                        "name": "ApplyMate",
                        "full_name": "shribeingshri/ApplyMate",
                        "description": "Smart Chrome extension",
                        "html_url": "https://github.com/shribeingshri/ApplyMate",
                        "language": "JavaScript",
                        "topics": ["chrome-extension"],
                        "stargazers_count": 5,
                        "fork": False,
                    },
                    {
                        "name": "upstream-fork",
                        "full_name": "shribeingshri/upstream-fork",
                        "description": "Forked library",
                        "html_url": "https://github.com/shribeingshri/upstream-fork",
                        "language": "Python",
                        "topics": [],
                        "stargazers_count": 0,
                        "fork": True,
                    },
                ],
            )
        if url.endswith("/languages"):
            return httpx.Response(200, json={"JavaScript": 12000, "Python": 8000})
        if url.endswith("/readme"):
            return httpx.Response(200, json={"content": readme_b64})
        return httpx.Response(404)

    transport = httpx.MockTransport(handler)

    async def fake_llm(_prompt, **_kwargs):
        return {
            "summary": "A local-first application assistant built with JavaScript and Python.",
            "technologies": ["JavaScript", "Python"],
            "domain": "Developer Tools",
        }

    async def run():
        async with httpx.AsyncClient(transport=transport) as client:
            return await ingest_github_profile("shribeingshri", max_repos=5, http_client=client, llm_fn=fake_llm)

    res = asyncio.run(run())
    assert res["repos_indexed"] == 2
    assert res["facts_created"] == 2

    repos = list_github_repos("shribeingshri")
    assert len(repos) == 2

    facts = list_facts(category="project")
    assert all(f["verified"] is False for f in facts)
    fork_fact = next(f for f in facts if f["structured_data"]["is_fork"] is True)
    assert "forked repository" in fork_fact["title"].lower()
    assert fork_fact["confidence"] < 0.8
