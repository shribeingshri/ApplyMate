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
