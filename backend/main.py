"""ApplyMate 2.0 Local FastAPI Backend."""

from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI, HTTPException, Query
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
    create_fact,
    delete_fact,
    export_kb,
    get_kb_stats,
    init_db,
    list_facts,
    reset_kb,
    update_fact,
)
from .models import AITestRequest, FactCreate, FactUpdate
from .ollama_client import OllamaError, check_ollama_health, generate_json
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
    return {"fact": fact}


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
    return {"fact": updated}


@app.delete("/api/kb/facts/{fact_id}", dependencies=[Depends(verify_token)])
async def kb_delete_fact(fact_id: str):
    if not delete_fact(fact_id):
        raise HTTPException(status_code=404, detail="Fact not found")
    return {"deleted": True, "id": fact_id}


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
