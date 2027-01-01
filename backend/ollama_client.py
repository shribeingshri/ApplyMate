"""Async Ollama client for local LLM structured JSON & embeddings."""

import json
from typing import Any
import httpx

from .config import (
    EMBEDDING_MODEL,
    FALLBACK_LLM_MODEL,
    OLLAMA_BASE_URL,
    OLLAMA_KEEP_ALIVE,
    PRIMARY_LLM_MODEL,
)


class OllamaError(RuntimeError):
    """Raised when local Ollama cannot be reached or returns an invalid response."""


async def list_local_models(base_url: str = OLLAMA_BASE_URL) -> list[dict[str, Any]]:
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{base_url}/api/tags")
            resp.raise_for_status()
            data = resp.json()
            return data.get("models", [])
    except Exception as exc:
        raise OllamaError(f"Ollama unavailable at {base_url}: {exc}") from exc


async def check_ollama_health(base_url: str = OLLAMA_BASE_URL) -> dict[str, Any]:
    try:
        models = await list_local_models(base_url)
        names = [m.get("name", "") for m in models]
        return {
            "running": True,
            "models_count": len(names),
            "available_models": names,
            "primary_llm_ready": any(PRIMARY_LLM_MODEL in n for n in names),
            "fallback_llm_ready": any(FALLBACK_LLM_MODEL in n for n in names),
            "embedding_ready": any(EMBEDDING_MODEL.split(":")[0] in n for n in names),
        }
    except OllamaError as exc:
        return {
            "running": False,
            "error": str(exc),
            "available_models": [],
            "primary_llm_ready": False,
            "fallback_llm_ready": False,
            "embedding_ready": False,
        }


async def generate_json(
    prompt: str,
    *,
    system: str = "",
    model: str = PRIMARY_LLM_MODEL,
    base_url: str = OLLAMA_BASE_URL,
    timeout: float = 90.0,
) -> dict[str, Any]:
    """Call Ollama /api/generate with format='json' and parse the JSON response."""
    payload: dict[str, Any] = {
        "model": model,
        "prompt": prompt,
        "format": "json",
        "stream": False,
        "keep_alive": OLLAMA_KEEP_ALIVE,
        "options": {
            "temperature": 0.1,
            "num_ctx": 4096,
        },
    }
    if system:
        payload["system"] = system

    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(f"{base_url}/api/generate", json=payload)
            resp.raise_for_status()
            body = resp.json()
    except Exception as exc:
        raise OllamaError(f"Ollama generation failed ({model}): {exc}") from exc

    raw_text = (body.get("response") or "").strip()
    if not raw_text:
        raise OllamaError("Ollama returned an empty response.")

    try:
        return json.loads(raw_text)
    except json.JSONDecodeError as exc:
        raise OllamaError(f"Ollama did not return valid JSON: {raw_text[:200]}") from exc


async def embed_text(
    text: str,
    *,
    model: str = EMBEDDING_MODEL,
    base_url: str = OLLAMA_BASE_URL,
    timeout: float = 30.0,
) -> list[float]:
    """Generate an embedding vector using local Ollama."""
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(
                f"{base_url}/api/embed",
                json={"model": model, "input": text, "keep_alive": OLLAMA_KEEP_ALIVE},
            )
            if resp.status_code == 404:
                # Compatibility fallback for older Ollama /api/embeddings
                resp = await client.post(
                    f"{base_url}/api/embeddings",
                    json={"model": model, "prompt": text, "keep_alive": OLLAMA_KEEP_ALIVE},
                )
            resp.raise_for_status()
            data = resp.json()
    except Exception as exc:
        raise OllamaError(f"Ollama embedding failed ({model}): {exc}") from exc

    if "embeddings" in data and data["embeddings"]:
        return data["embeddings"][0]
    if "embedding" in data:
        return data["embedding"]
    raise OllamaError("Ollama embedding response missing vector.")
