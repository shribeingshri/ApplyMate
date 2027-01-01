"""Phase 4: Resume PDF Ingestion & Structured Extraction Module."""

import re
from typing import Any, Callable, Awaitable
import fitz  # PyMuPDF

from .config import PRIMARY_LLM_MODEL
from .db import create_fact, save_document
from .ollama_client import OllamaError, generate_json

RESUME_SYSTEM_PROMPT = """You are a precise resume parser. Extract ONLY facts explicitly present in the resume text.
Never invent dates, degrees, companies, or skills.
Return valid JSON with this exact structure:
{
  "personal": {"fullName": "", "email": "", "phone": "", "location": "", "linkedin": "", "github": "", "portfolio": ""},
  "education": [{"institution": "", "degree": "", "branch": "", "startYear": "", "graduationYear": "", "cgpa": ""}],
  "experience": [{"company": "", "designation": "", "startDate": "", "endDate": "", "description": ""}],
  "projects": [{"name": "", "technologies": [], "description": "", "url": ""}],
  "skills": ["skill1", "skill2"],
  "certifications": [{"name": "", "issuer": "", "date": ""}],
  "achievements": [{"title": "", "description": ""}]
}"""


def extract_text_from_pdf(pdf_bytes: bytes) -> tuple[str, int]:
    """Extract plain text and page count from PDF bytes using PyMuPDF."""
    if not pdf_bytes:
        raise ValueError("Uploaded PDF file is empty.")
    try:
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    except Exception as exc:
        raise ValueError(f"Could not open PDF file: {exc}") from exc

    pages_text: list[str] = []
    try:
        page_count = doc.page_count
        for page in doc:
            txt = page.get_text("text").strip()
            if txt:
                pages_text.append(txt)
    finally:
        doc.close()

    full_text = "\n\n".join(pages_text).strip()
    if not full_text:
        raise ValueError("No readable text found in PDF (scanned image PDFs without OCR are not supported).")
    return full_text, page_count


def extract_contact_fallback(text: str) -> dict[str, str]:
    """Deterministic regex fallback for email, phone, GitHub, and LinkedIn."""
    email_m = re.search(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", text)
    phone_m = re.search(r"(?:\+?\d{1,3}[\s.-]?)?\(?\d{3,5}\)?[\s.-]?\d{3,5}[\s.-]?\d{3,5}", text)
    gh_m = re.search(r"https?://(?:www\.)?github\.com/[A-Za-z0-9_-]+", text, re.IGNORECASE)
    li_m = re.search(r"https?://(?:www\.)?linkedin\.com/in/[A-Za-z0-9_-]+", text, re.IGNORECASE)
    return {
        "email": email_m.group(0) if email_m else "",
        "phone": phone_m.group(0).strip() if phone_m else "",
        "github": gh_m.group(0) if gh_m else "",
        "linkedin": li_m.group(0) if li_m else "",
    }


async def ingest_resume_pdf(
    *,
    filename: str,
    pdf_bytes: bytes,
    llm_fn: Callable[..., Awaitable[dict[str, Any]]] = generate_json,
) -> dict[str, Any]:
    """Parse a PDF resume, extract structured facts via local LLM, and store as unverified facts."""
    raw_text, page_count = extract_text_from_pdf(pdf_bytes)
    source_ref = f"resume:{filename}"

    doc_record = save_document(
        doc_type="resume",
        name=filename,
        source_ref=source_ref,
        raw_text=raw_text,
        metadata={"page_count": page_count, "char_count": len(raw_text)},
    )

    prompt = f"Resume Text:\n{raw_text[:8000]}"
    try:
        parsed = await llm_fn(prompt, system=RESUME_SYSTEM_PROMPT, model=PRIMARY_LLM_MODEL)
    except OllamaError:
        parsed = {}

    fallback = extract_contact_fallback(raw_text)
    personal = parsed.get("personal") if isinstance(parsed.get("personal"), dict) else {}
    for k, v in fallback.items():
        if v and not personal.get(k):
            personal[k] = v

    created_facts: list[dict[str, Any]] = []

    if any(str(v).strip() for v in personal.values()):
        summary = ", ".join(f"{k}: {v}" for k, v in personal.items() if str(v).strip())
        created_facts.append(
            create_fact(
                category="personal",
                title=f"Personal Info ({personal.get('fullName') or filename})",
                content=summary,
                structured_data=personal,
                source=source_ref,
                verified=False,
                confidence=0.85,
            )
        )

    for edu in parsed.get("education") or []:
        if not isinstance(edu, dict) or not (edu.get("institution") or edu.get("degree")):
            continue
        title = " — ".join(p for p in [edu.get("degree"), edu.get("institution")] if p)
        content = ", ".join(f"{k}: {v}" for k, v in edu.items() if v)
        created_facts.append(
            create_fact(
                category="education",
                title=title or "Education Record",
                content=content,
                structured_data=edu,
                source=source_ref,
                verified=False,
                confidence=0.85,
            )
        )

    for exp in parsed.get("experience") or []:
        if not isinstance(exp, dict) or not (exp.get("company") or exp.get("designation")):
            continue
        title = " — ".join(p for p in [exp.get("designation"), exp.get("company")] if p)
        content = exp.get("description") or ", ".join(f"{k}: {v}" for k, v in exp.items() if v)
        created_facts.append(
            create_fact(
                category="experience",
                title=title or "Experience Record",
                content=content,
                structured_data=exp,
                source=source_ref,
                verified=False,
                confidence=0.85,
            )
        )

    for proj in parsed.get("projects") or []:
        if not isinstance(proj, dict) or not proj.get("name"):
            continue
        techs = ", ".join(proj.get("technologies") or []) if isinstance(proj.get("technologies"), list) else str(proj.get("technologies") or "")
        content = f"{proj.get('description', '')} Technologies: {techs}".strip()
        created_facts.append(
            create_fact(
                category="project",
                title=proj["name"],
                content=content,
                structured_data=proj,
                source=source_ref,
                verified=False,
                confidence=0.85,
            )
        )

    skills = [str(s).strip() for s in (parsed.get("skills") or []) if str(s).strip()]
    if skills:
        created_facts.append(
            create_fact(
                category="skill",
                title=f"Skills from {filename}",
                content=", ".join(skills),
                structured_data={"skills": skills},
                source=source_ref,
                verified=False,
                confidence=0.85,
            )
        )

    for cert in parsed.get("certifications") or []:
        if not isinstance(cert, dict) or not cert.get("name"):
            continue
        created_facts.append(
            create_fact(
                category="certification",
                title=cert["name"],
                content=", ".join(f"{k}: {v}" for k, v in cert.items() if v),
                structured_data=cert,
                source=source_ref,
                verified=False,
                confidence=0.85,
            )
        )

    for ach in parsed.get("achievements") or []:
        if not isinstance(ach, dict) or not ach.get("title"):
            continue
        created_facts.append(
            create_fact(
                category="achievement",
                title=ach["title"],
                content=ach.get("description") or ach["title"],
                structured_data=ach,
                source=source_ref,
                verified=False,
                confidence=0.85,
            )
        )

    return {
        "document": doc_record,
        "facts_created": len(created_facts),
        "facts": created_facts,
    }
