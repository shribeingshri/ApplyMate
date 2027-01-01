"""Phase 7: Local AI Application Intelligence Service."""

from pathlib import Path
from typing import Any, Awaitable, Callable

from .config import DB_PATH, PRIMARY_LLM_MODEL
from .ollama_client import OllamaError, generate_json
from .rag_engine import EmbedFn, retrieve_relevant_facts
from .ollama_client import embed_text

LLMJsonFn = Callable[..., Awaitable[dict[str, Any]]]

JD_ANALYSIS_SYSTEM_PROMPT = """You are ApplyMate, a local job-application analyst.
Extract the core requirements from the job description.
Return valid JSON with exact keys:
{
  "required_skills": ["skill1", "skill2"],
  "preferred_qualifications": ["qual1"],
  "domain": "e.g. Software Engineering / AI / Data",
  "summary": "1-2 sentence summary of the role"
}"""

ANSWER_SYSTEM_PROMPT = """You are ApplyMate, a strictly factual local application assistant.
RULES:
1. Answer ONLY using the provided Evidence Facts below.
2. Prefer [VERIFIED] facts. If you must rely on an [UNVERIFIED] fact, still answer concisely and set "relies_on_unverified" to true.
3. NEVER invent qualifications, experience, achievements, dates, skills, or project contributions not explicitly in the Evidence Facts.
4. If the Evidence Facts do NOT support answering the question, set "insufficient_evidence" to true, "answer" to "", and explain what is missing in "missing_info".
5. Return valid JSON with exact keys:
{
  "insufficient_evidence": false,
  "answer": "concise tailored answer",
  "used_fact_ids": ["fact_xxx"],
  "relies_on_unverified": false,
  "confidence": 0.0,
  "missing_info": ""
}"""


def detect_fact_conflicts(facts: list[dict[str, Any]]) -> list[str]:
    """Detect potential conflicts across retrieved facts (e.g., differing values in same category)."""
    warnings: list[str] = []
    by_cat: dict[str, list[dict[str, Any]]] = {}
    for f in facts:
        by_cat.setdefault(f.get("category", "other"), []).append(f)

    # Flag if multiple distinct verified/unverified facts in single-value categories like personal/education disagree
    for cat in ("personal", "education"):
        items = by_cat.get(cat, [])
        if len(items) > 1:
            contents = {i.get("content", "").strip().lower() for i in items}
            if len(contents) > 1:
                sources = ", ".join(sorted({i.get("source", "unknown") for i in items}))
                warnings.append(
                    f"Multiple {cat} facts found across sources ({sources}); verify which record is current."
                )
    return warnings


async def analyse_job_description(
    *,
    job_title: str,
    company: str,
    job_description: str,
    llm_fn: LLMJsonFn = generate_json,
) -> dict[str, Any]:
    if not job_description.strip():
        return {
            "required_skills": [],
            "preferred_qualifications": [],
            "domain": "",
            "summary": f"{job_title} at {company}".strip(),
        }

    prompt = f"Job Title: {job_title}\nCompany: {company}\n\nJob Description:\n{job_description[:4000]}"
    try:
        parsed = await llm_fn(prompt, system=JD_ANALYSIS_SYSTEM_PROMPT, model=PRIMARY_LLM_MODEL)
        return {
            "required_skills": list(parsed.get("required_skills") or []),
            "preferred_qualifications": list(parsed.get("preferred_qualifications") or []),
            "domain": str(parsed.get("domain") or ""),
            "summary": str(parsed.get("summary") or ""),
        }
    except OllamaError:
        return {
            "required_skills": [],
            "preferred_qualifications": [],
            "domain": "",
            "summary": f"Local LLM unavailable; using raw job description for {job_title or 'role'}.",
        }


async def generate_field_answer(
    *,
    field_id: str,
    label: str,
    description: str = "",
    field_type: str = "text",
    context: str = "",
    job_title: str = "",
    company: str = "",
    job_description: str = "",
    top_k: int = 5,
    llm_fn: LLMJsonFn = generate_json,
    embed_fn: EmbedFn = embed_text,
    db_path: Path = DB_PATH,
) -> dict[str, Any]:
    query = " ".join(p for p in [label, description, context, job_title] if p).strip()
    rag = await retrieve_relevant_facts(
        query,
        top_k=top_k,
        min_similarity=0.22,
        embed_fn=embed_fn,
        db_path=db_path,
    )
    facts = rag["results"]

    if not facts:
        return {
            "field_id": field_id,
            "label": label,
            "status": "insufficient_evidence",
            "answer": "",
            "supporting_facts": [],
            "confidence": 0.0,
            "uses_unverified_facts": False,
            "verification_warnings": ["No relevant facts found in your local knowledge base."],
            "missing_info": f"Add or verify information related to: {label}",
        }

    conflicts = detect_fact_conflicts(facts)
    evidence_lines = [
        f"- id={f['fact_id']} | [{'VERIFIED' if f['verified'] else 'UNVERIFIED'}] | source={f['source']} | {f['title']}: {f['content']}"
        for f in facts
    ]

    prompt = (
        f"Target Role: {job_title} at {company}\n"
        f"Job Description Summary: {job_description[:800]}\n"
        f"Application Field Label: {label}\n"
        f"Field Description/Context: {description} {context}\n"
        f"Field Type: {field_type}\n\n"
        f"Evidence Facts:\n" + "\n".join(evidence_lines)
    )

    try:
        llm_out = await llm_fn(prompt, system=ANSWER_SYSTEM_PROMPT, model=PRIMARY_LLM_MODEL)
    except OllamaError as exc:
        return {
            "field_id": field_id,
            "label": label,
            "status": "insufficient_evidence",
            "answer": "",
            "supporting_facts": facts,
            "confidence": 0.0,
            "uses_unverified_facts": any(not f["verified"] for f in facts),
            "verification_warnings": conflicts + [f"Local AI response unavailable or invalid: {exc}"],
            "missing_info": "Local LLM could not produce a valid structured answer.",
        }

    if not isinstance(llm_out, dict) or "answer" not in llm_out:
        return {
            "field_id": field_id,
            "label": label,
            "status": "insufficient_evidence",
            "answer": "",
            "supporting_facts": facts,
            "confidence": 0.0,
            "uses_unverified_facts": any(not f["verified"] for f in facts),
            "verification_warnings": conflicts + ["Model returned malformed JSON structure."],
            "missing_info": "Retry or enter answer manually.",
        }

    insufficient = bool(llm_out.get("insufficient_evidence"))
    answer_text = str(llm_out.get("answer") or "").strip()
    if insufficient or not answer_text:
        return {
            "field_id": field_id,
            "label": label,
            "status": "insufficient_evidence",
            "answer": "",
            "supporting_facts": facts,
            "confidence": 0.0,
            "uses_unverified_facts": any(not f["verified"] for f in facts),
            "verification_warnings": conflicts + ["Insufficient verified evidence in knowledge base."],
            "missing_info": str(llm_out.get("missing_info") or f"No supporting evidence for '{label}'."),
        }

    used_ids = set(llm_out.get("used_fact_ids") or [])
    supporting = [f for f in facts if not used_ids or f["fact_id"] in used_ids] or facts
    uses_unverified = any(not f["verified"] for f in supporting) or bool(llm_out.get("relies_on_unverified"))

    warnings = list(conflicts)
    if uses_unverified:
        warnings.append("Answer relies on unverified knowledge-base facts; please review before filling.")

    try:
        conf = float(llm_out.get("confidence") or (0.72 if uses_unverified else 0.9))
    except (TypeError, ValueError):
        conf = 0.72 if uses_unverified else 0.85
    conf = max(0.0, min(1.0, conf))

    return {
        "field_id": field_id,
        "label": label,
        "status": "needs_verification" if (uses_unverified or warnings) else "answered",
        "answer": answer_text,
        "supporting_facts": supporting,
        "confidence": round(conf, 2),
        "uses_unverified_facts": uses_unverified,
        "verification_warnings": warnings,
        "missing_info": "",
    }


async def process_application_intelligence(
    *,
    job_title: str = "",
    company: str = "",
    job_description: str = "",
    fields: list[dict[str, Any]] | None = None,
    questions: list[str] | None = None,
    llm_fn: LLMJsonFn = generate_json,
    embed_fn: EmbedFn = embed_text,
    db_path: Path = DB_PATH,
) -> dict[str, Any]:
    """Full Phase 7 pipeline: analyse JD, retrieve RAG facts, validate & generate answers."""
    jd_analysis = await analyse_job_description(
        job_title=job_title,
        company=company,
        job_description=job_description,
        llm_fn=llm_fn,
    )

    all_fields = list(fields or [])
    for idx, q in enumerate(questions or []):
        all_fields.append({"field_id": f"q_{idx+1}", "label": q, "field_type": "textarea"})

    field_answers = []
    for f in all_fields:
        ans = await generate_field_answer(
            field_id=str(f.get("field_id") or ""),
            label=str(f.get("label") or ""),
            description=str(f.get("description") or ""),
            field_type=str(f.get("field_type") or "text"),
            context=str(f.get("context") or ""),
            job_title=job_title,
            company=company,
            job_description=job_description,
            llm_fn=llm_fn,
            embed_fn=embed_fn,
            db_path=db_path,
        )
        field_answers.append(ans)

    return {
        "job_title": job_title,
        "company": company,
        "job_analysis": jd_analysis,
        "field_answers": field_answers,
    }
