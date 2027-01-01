"""ApplyMate 2.0 Local FastAPI Backend."""

from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from .config import (
    APP_VERSION,
    EMBEDDING_MODEL,
    FALLBACK_LLM_MODEL,
    HOST,
    PORT,
    PRIMARY_LLM_MODEL,
)
from .db import (
    bulk_verify_facts,
    create_fact,
    delete_document_and_facts,
    delete_fact,
    export_kb,
    get_kb_stats,
    init_db,
    list_documents,
    list_facts,
    list_github_repos,
    reset_kb,
    update_fact,
)
from .github_ingestor import ingest_github_profile
from .models import (
    AITestRequest,
    ApplicationIntelligenceRequest,
    BulkVerifyRequest,
    FactCreate,
    FactUpdate,
    GitHubIngestRequest,
    RAGSearchRequest,
)
from .ollama_client import OllamaError, check_ollama_health, generate_json
from .rag_engine import index_fact, reindex_missing_embeddings, remove_fact_embedding, retrieve_relevant_facts
from .resume_ingestor import ingest_resume_pdf
from .application_intelligence import process_application_intelligence
from .security import get_or_create_token, verify_token


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    token = get_or_create_token()
    print(f"[ApplyMate Backend] Listening on http://{HOST}:{PORT}")
    print(f"[ApplyMate Backend] Local auth token ready (stored in backend/.applymate_token, length={len(token)})")
    yield


app = FastAPI(
    title="ApplyMate 2.0 Local AI Backend",
    version=APP_VERSION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^(chrome-extension://.*|http://127\.0\.0\.1(:\d+)?|http://localhost(:\d+)?)$",
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-ApplyMate-Token"],
)


@app.get("/health")
async def health():
    """Unauthenticated liveness check."""
    return {"status": "ok", "version": APP_VERSION, "binding": f"{HOST}:{PORT}"}


@app.get("/api/status", dependencies=[Depends(verify_token)])
async def system_status():
    ollama_status = await check_ollama_health()
    kb_stats = get_kb_stats()
    return {
        "backend": "ok",
        "version": APP_VERSION,
        "models": {
            "primary_llm": PRIMARY_LLM_MODEL,
            "fallback_llm": FALLBACK_LLM_MODEL,
            "embedding": EMBEDDING_MODEL,
        },
        "ollama": ollama_status,
        "knowledge_base": kb_stats,
    }


@app.get("/api/models", dependencies=[Depends(verify_token)])
async def models_info():
    ollama_status = await check_ollama_health()
    return {
        "configured": {
            "primary_llm": PRIMARY_LLM_MODEL,
            "fallback_llm": FALLBACK_LLM_MODEL,
            "embedding": EMBEDDING_MODEL,
        },
        "ollama": ollama_status,
    }


@app.get("/api/kb/stats", dependencies=[Depends(verify_token)])
async def kb_stats():
    return get_kb_stats()


@app.get("/api/kb/facts", dependencies=[Depends(verify_token)])
async def kb_list_facts(
    category: str | None = Query(default=None),
    verified_only: bool = Query(default=False),
):
    return {"facts": list_facts(category=category, verified_only=verified_only)}


@app.post("/api/kb/facts", dependencies=[Depends(verify_token)], status_code=201)
async def kb_create_fact(payload: FactCreate):
    fact = create_fact(
        category=payload.category,
        title=payload.title,
        content=payload.content,
        structured_data=payload.structured_data,
        source=payload.source,
        verified=payload.verified,
        confidence=payload.confidence,
    )
    embedded = await index_fact(fact)
    return {"fact": fact, "embedded": embedded}


@app.patch("/api/kb/facts/{fact_id}", dependencies=[Depends(verify_token)])
async def kb_update_fact(fact_id: str, payload: FactUpdate):
    updated = update_fact(
        fact_id,
        title=payload.title,
        content=payload.content,
        verified=payload.verified,
        structured_data=payload.structured_data,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Fact not found")
    embedded = await index_fact(updated)
    return {"fact": updated, "embedded": embedded}


@app.delete("/api/kb/facts/{fact_id}", dependencies=[Depends(verify_token)])
async def kb_delete_fact(fact_id: str):
    if not delete_fact(fact_id):
        raise HTTPException(status_code=404, detail="Fact not found")
    remove_fact_embedding(fact_id)
    return {"deleted": True, "id": fact_id}


@app.post("/api/kb/facts/bulk-verify", dependencies=[Depends(verify_token)])
async def kb_bulk_verify(payload: BulkVerifyRequest):
    updated_count = bulk_verify_facts(payload.fact_ids)
    return {"verified_count": updated_count}


@app.get("/api/kb/export", dependencies=[Depends(verify_token)])
async def kb_export():
    return export_kb()


@app.delete("/api/kb/reset", dependencies=[Depends(verify_token)])
async def kb_reset():
    reset_kb()
    return {"reset": True}


@app.post("/api/ai/test", dependencies=[Depends(verify_token)])
async def ai_smoke_test(payload: AITestRequest):
    model = payload.model or PRIMARY_LLM_MODEL
    try:
        result = await generate_json(payload.prompt, model=model)
        return {"ok": True, "model": model, "response": result}
    except OllamaError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/ingest/resume", dependencies=[Depends(verify_token)], status_code=201)
async def ingest_resume_endpoint(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF resume files are supported.")
    pdf_bytes = await file.read()
    if len(pdf_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="PDF file exceeds 10 MB limit.")
    try:
        res = await ingest_resume_pdf(filename=file.filename, pdf_bytes=pdf_bytes)
        for f in res.get("facts", []):
            await index_fact(f)
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/documents", dependencies=[Depends(verify_token)])
async def get_documents(doc_type: str | None = Query(default=None)):
    return {"documents": list_documents(doc_type=doc_type)}


@app.delete("/api/documents/{doc_id}", dependencies=[Depends(verify_token)])
async def delete_document_endpoint(doc_id: str, delete_facts: bool = Query(default=True)):
    res = delete_document_and_facts(doc_id, delete_facts=delete_facts)
    if not res:
        raise HTTPException(status_code=404, detail="Document not found")
    return res


@app.post("/api/ingest/github", dependencies=[Depends(verify_token)])
async def ingest_github_endpoint(payload: GitHubIngestRequest):
    try:
        res = await ingest_github_profile(payload.username, max_repos=payload.max_repos)
        for f in res.get("facts", []):
            await index_fact(f)
        return res
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc


@app.get("/api/github/repos", dependencies=[Depends(verify_token)])
async def get_github_repos(username: str | None = Query(default=None)):
    return {"repos": list_github_repos(username=username)}


@app.post("/api/rag/search", dependencies=[Depends(verify_token)])
async def rag_search_endpoint(payload: RAGSearchRequest):
    return await retrieve_relevant_facts(
        payload.query,
        top_k=payload.top_k,
        verified_only=payload.verified_only,
        source_type=payload.source_type,
    )


@app.post("/api/rag/reindex", dependencies=[Depends(verify_token)])
async def rag_reindex_endpoint():
    return await reindex_missing_embeddings()


@app.post("/api/ai/application-intelligence", dependencies=[Depends(verify_token)])
async def application_intelligence_endpoint(payload: ApplicationIntelligenceRequest):
    return await process_application_intelligence(
        job_title=payload.job_title,
        company=payload.company,
        job_description=payload.job_description,
        fields=[f.model_dump() for f in payload.fields],
        questions=payload.questions,
    )
