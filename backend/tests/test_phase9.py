"""Phase 9 Backend Tests: Document Deletion, Duplicate Prevention, Bulk Verify, & Persistence."""

import pytest
from fastapi.testclient import TestClient

from backend.db import create_fact, list_chunks, list_facts, reset_kb, save_document
from backend.main import app
from backend.security import get_or_create_token


@pytest.fixture(autouse=True)
def clean_db():
    reset_kb()
    yield
    reset_kb()


def test_duplicate_facts_are_prevented():
    f1 = create_fact(
        category="skill",
        title="Python",
        content="Python and FastAPI",
        source="manual",
        verified=True,
    )
    f2 = create_fact(
        category="skill",
        title="  python ",
        content="python and fastapi ",
        source="resume:cv.pdf",
        verified=False,
    )
    assert f1["id"] == f2["id"]
    assert len(list_facts()) == 1


def test_bulk_verify_and_document_deletion_with_embeddings():
    token = get_or_create_token()
    headers = {"X-ApplyMate-Token": token}

    with TestClient(app) as client:
        doc = save_document(
            doc_type="resume",
            name="resume_2027.pdf",
            source_ref="resume:resume_2027.pdf",
            raw_text="Sample resume",
        )
        r1 = client.post(
            "/api/kb/facts",
            headers=headers,
            json={
                "category": "education",
                "title": "DTU",
                "content": "B.Tech CSE 2027",
                "source": "resume:resume_2027.pdf",
                "verified": False,
            },
        ).json()["fact"]
        r2 = client.post(
            "/api/kb/facts",
            headers=headers,
            json={
                "category": "skill",
                "title": "FastAPI",
                "content": "FastAPI + SQLite",
                "source": "resume:resume_2027.pdf",
                "verified": False,
            },
        ).json()["fact"]

        # Bulk verify individually selected facts
        bv = client.post(
            "/api/kb/facts/bulk-verify",
            headers=headers,
            json={"fact_ids": [r1["id"], r2["id"]]},
        )
        assert bv.status_code == 200
        assert bv.json()["verified_count"] == 2
        assert all(f["verified"] is True for f in list_facts())

        # Delete resume document + associated facts & embeddings
        del_res = client.delete(f"/api/documents/{doc['id']}?delete_facts=true", headers=headers)
        assert del_res.status_code == 200
        assert del_res.json()["deleted_facts"] == 2
        assert list_facts() == []
        assert list_chunks() == []
