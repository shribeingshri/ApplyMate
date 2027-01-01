"""Local-only token authentication for ApplyMate backend."""

import os
import secrets
from pathlib import Path
from fastapi import Header, HTTPException, status

from .config import TOKEN_PATH


def get_or_create_token(token_path: Path = TOKEN_PATH) -> str:
    """Load existing local token or generate a cryptographically random one."""
    if token_path.exists():
        existing = token_path.read_text(encoding="utf-8").strip()
        if existing:
            return existing

    token_path.parent.mkdir(parents=True, exist_ok=True)
    token = secrets.token_hex(32)
    token_path.write_text(token, encoding="utf-8")
    try:
        os.chmod(token_path, 0o600)
    except OSError:
        pass
    return token


async def verify_token(x_applymate_token: str | None = Header(default=None)) -> str:
    """FastAPI dependency validating X-ApplyMate-Token against local secret."""
    expected = get_or_create_token()
    if not x_applymate_token or not secrets.compare_digest(x_applymate_token.strip(), expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-ApplyMate-Token header."
        )
    return x_applymate_token
