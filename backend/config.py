"""ApplyMate 2.0 Local Backend Configuration."""

from pathlib import Path
import os

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DB_PATH = Path(os.getenv("APPLYMATE_DB_PATH", str(DATA_DIR / "applymate.db")))
TOKEN_PATH = Path(os.getenv("APPLYMATE_TOKEN_PATH", str(BASE_DIR / ".applymate_token")))

HOST = os.getenv("APPLYMATE_HOST", "127.0.0.1")
PORT = int(os.getenv("APPLYMATE_PORT", "8765"))

OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434")
PRIMARY_LLM_MODEL = os.getenv("APPLYMATE_LLM_MODEL", "qwen3:4b-instruct")
FALLBACK_LLM_MODEL = os.getenv("APPLYMATE_FALLBACK_MODEL", "llama3.2:latest")
EMBEDDING_MODEL = os.getenv("APPLYMATE_EMBED_MODEL", "nomic-embed-text:latest")

# Keep models warm briefly without holding 8 GB RAM indefinitely
OLLAMA_KEEP_ALIVE = os.getenv("APPLYMATE_KEEP_ALIVE", "3m")
APP_VERSION = "2.0.0-phase3"
