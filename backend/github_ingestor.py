"""Phase 5: GitHub Public Repository Intelligence Module."""

import base64
from typing import Any, Awaitable, Callable
import httpx

from .config import PRIMARY_LLM_MODEL
from .db import create_fact, save_document, upsert_github_repo
from .ollama_client import OllamaError, generate_json

GITHUB_API_BASE = "https://api.github.com"

REPO_SUMMARY_PROMPT = """You are analysing a public GitHub repository for a candidate's knowledge base.
STRICT RULE: Do NOT assume repository ownership proves every line of code or individual contribution; describe what the repository is neutrally based only on the provided metadata and README.
Return valid JSON with keys:
{
  "summary": "2-3 sentence factual summary of what the project does",
  "technologies": ["tech1", "tech2"],
  "domain": "e.g. Web, AI/ML, Systems, Data"
}"""


async def fetch_public_repos(
    username: str,
    *,
    max_repos: int = 10,
    client: httpx.AsyncClient | None = None,
) -> list[dict[str, Any]]:
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "ApplyMate-Local-AI/2.0"}
    own_client = client is None
    if own_client:
        client = httpx.AsyncClient(timeout=15.0, headers=headers)

    try:
        resp = await client.get(
            f"{GITHUB_API_BASE}/users/{username}/repos",
            params={"sort": "updated", "per_page": min(max(max_repos, 1), 30), "type": "owner"},
        )
        if resp.status_code == 404:
            raise ValueError(f"GitHub user '{username}' was not found.")
        if resp.status_code in (403, 429):
            raise RuntimeError("GitHub public API rate limit reached. Try again later.")
        resp.raise_for_status()
        return resp.json()
    finally:
        if own_client:
            await client.aclose()


async def fetch_repo_details(
    full_name: str,
    client: httpx.AsyncClient,
) -> tuple[dict[str, int], str]:
    """Fetch language breakdown and decoded README excerpt (best-effort)."""
    languages: dict[str, int] = {}
    readme_text = ""

    lang_resp = await client.get(f"{GITHUB_API_BASE}/repos/{full_name}/languages")
    if lang_resp.status_code == 200:
        languages = lang_resp.json()

    readme_resp = await client.get(f"{GITHUB_API_BASE}/repos/{full_name}/readme")
    if readme_resp.status_code == 200:
        data = readme_resp.json()
        content_b64 = data.get("content", "")
        if content_b64:
            try:
                readme_text = base64.b64decode(content_b64).decode("utf-8", errors="ignore")[:3000]
            except Exception:
                readme_text = ""

    return languages, readme_text


async def ingest_github_profile(
    username: str,
    *,
    max_repos: int = 8,
    http_client: httpx.AsyncClient | None = None,
    llm_fn: Callable[..., Awaitable[dict[str, Any]]] = generate_json,
) -> dict[str, Any]:
    """Fetch public GitHub repos, summarise with local LLM, and store as unverified project facts."""
    clean_user = username.strip()
    if not clean_user:
        raise ValueError("GitHub username is required.")

    headers = {"Accept": "application/vnd.github+json", "User-Agent": "ApplyMate-Local-AI/2.0"}
    own_client = http_client is None
    client = http_client or httpx.AsyncClient(timeout=15.0, headers=headers)

    try:
        repos = await fetch_public_repos(clean_user, max_repos=max_repos, client=client)
        indexed_repos: list[dict[str, Any]] = []
        created_facts: list[dict[str, Any]] = []

        for repo in repos[:max_repos]:
            full_name = repo.get("full_name") or f"{clean_user}/{repo.get('name', '')}"
            repo_name = repo.get("name") or full_name
            description = repo.get("description") or ""
            html_url = repo.get("html_url") or ""
            primary_lang = repo.get("language") or ""
            topics = repo.get("topics") or []
            stars = int(repo.get("stargazers_count") or 0)
            is_fork = bool(repo.get("fork"))

            languages, readme_text = await fetch_repo_details(full_name, client)

            prompt = (
                f"Repository: {full_name}\n"
                f"Is Fork: {is_fork}\n"
                f"Description: {description}\n"
                f"Primary Language: {primary_lang}\n"
                f"Languages (bytes): {list(languages.keys())}\n"
                f"Topics: {topics}\n"
                f"README Excerpt:\n{readme_text[:2000]}"
            )
            try:
                ai_summary = await llm_fn(prompt, system=REPO_SUMMARY_PROMPT, model=PRIMARY_LLM_MODEL)
            except OllamaError:
                ai_summary = {}

            summary_text = (
                ai_summary.get("summary")
                or description
                or f"Public GitHub repository ({primary_lang or 'code'}) at {html_url}."
            )
            tech_list = ai_summary.get("technologies") or list(languages.keys()) or ([primary_lang] if primary_lang else [])

            repo_record = upsert_github_repo(
                username=clean_user,
                repo_name=repo_name,
                full_name=full_name,
                description=description,
                html_url=html_url,
                language=primary_lang,
                languages=languages,
                topics=topics,
                readme_summary=summary_text,
                stars=stars,
                is_fork=is_fork,
            )
            indexed_repos.append(repo_record)

            source_ref = f"github:{full_name}"
            save_document(
                doc_type="github_repo",
                name=full_name,
                source_ref=source_ref,
                raw_text=f"{description}\n\n{readme_text}".strip() or summary_text,
                metadata={"url": html_url, "is_fork": is_fork, "stars": stars, "languages": list(languages.keys())},
            )

            fork_note = " (forked repository; verify individual contributions)" if is_fork else ""
            fact = create_fact(
                category="project",
                title=f"GitHub: {repo_name}{fork_note}",
                content=f"{summary_text} Technologies: {', '.join(tech_list)}. Source: {html_url}",
                structured_data={
                    "name": repo_name,
                    "full_name": full_name,
                    "url": html_url,
                    "technologies": tech_list,
                    "is_fork": is_fork,
                    "stars": stars,
                    "domain": ai_summary.get("domain", ""),
                },
                source=source_ref,
                verified=False,
                confidence=0.8 if not is_fork else 0.65,
            )
            created_facts.append(fact)

        return {
            "username": clean_user,
            "repos_indexed": len(indexed_repos),
            "repos": indexed_repos,
            "facts_created": len(created_facts),
            "facts": created_facts,
        }
    finally:
        if own_client:
            await client.aclose()
