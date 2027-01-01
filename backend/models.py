"""Pydantic schemas for ApplyMate 2.0 FastAPI backend."""

from typing import Any, Literal
from pydantic import BaseModel, Field

FactCategory = Literal[
    "personal",
    "education",
    "experience",
    "project",
    "skill",
    "certification",
    "achievement",
    "other",
]


class FactCreate(BaseModel):
    category: FactCategory
    title: str = Field(..., min_length=1, max_length=200)
    content: str = Field(..., min_length=1)
    structured_data: dict[str, Any] = Field(default_factory=dict)
    source: str = Field(default="manual", max_length=200)
    verified: bool = False
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)


class FactUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    content: str | None = Field(default=None, min_length=1)
    verified: bool | None = None
    structured_data: dict[str, Any] | None = None


class AITestRequest(BaseModel):
    prompt: str = Field(
        default='Return a JSON object with keys "status" ("ok") and "summary" ("ApplyMate local AI ready").'
    )
    model: str | None = None


class GitHubIngestRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=100)
    max_repos: int = Field(default=8, ge=1, le=30)


class RAGSearchRequest(BaseModel):
    query: str = Field(..., min_length=1)
    top_k: int = Field(default=5, ge=1, le=20)
    verified_only: bool | None = None
    source_type: str | None = None


class ApplicationFieldInput(BaseModel):
    field_id: str = Field(default="")
    label: str = Field(..., min_length=1)
    description: str = Field(default="")
    field_type: str = Field(default="text")
    context: str = Field(default="")


class ApplicationIntelligenceRequest(BaseModel):
    job_title: str = Field(default="")
    company: str = Field(default="")
    job_description: str = Field(default="")
    fields: list[ApplicationFieldInput] = Field(default_factory=list)
    questions: list[str] = Field(default_factory=list)


class BulkVerifyRequest(BaseModel):
    fact_ids: list[str] = Field(default_factory=list, min_length=1, max_length=200)
