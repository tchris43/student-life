"""
embed_content.py — Phase 1: Vectorization Pipeline

Reads course_content.json (unified fragments from Canvas + LS),
chunks the text, embeds with Google AI, and stores in ChromaDB.

Usage:
    # Activate venv first: .venv\Scripts\Activate.ps1
    python rag/embed_content.py ingest          # embed all fragments into ChromaDB
    python rag/embed_content.py query "Study 7" # test retrieval
"""

import json
import os
from pathlib import Path

from dotenv import load_dotenv

# ── Config ──────────────────────────────────────────────────────────────────

load_dotenv()  # loads GOOGLE_API_KEY from .env

DIR = Path(__file__).parent                     # rag/
PROJECT_ROOT = DIR.parent                       # student-life/
CONTENT_FILE = PROJECT_ROOT / "experiments" / "super_scraper" / "course_content.json"
CHROMA_DIR = str(DIR / "chroma_db")             # rag/chroma_db/
COLLECTION_NAME = "course_content"

CHUNK_SIZE = 2000       # ~500 words (avg 4 chars/word)
CHUNK_OVERLAP = 200     # ~50 words overlap between chunks


# ── Step 1: Load Fragments ──────────────────────────────────────────────────

def load_fragments() -> list[dict]:
    """
    Read course_content.json and flatten all fragments into a single list.
    Each fragment gets its parent course info attached as metadata.

    This is the equivalent of gc_bot.py's iter_files() — but instead of
    walking a folder of text files, we read pre-structured JSON.
    """
    raw = json.loads(CONTENT_FILE.read_text(encoding="utf-8"))

    fragments = []
    for course in raw:
        for frag in course["fragments"]:
            # Attach course-level info to each fragment
            frag["courseId"] = course["courseId"]
            frag["courseName"] = course["courseName"]
            frag["platform"] = course["platform"]
            fragments.append(frag)

    return fragments


# ── Main ────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    import fire

    def ingest():
        """Embed all fragments and store in ChromaDB."""
        frags = load_fragments()
        print(f"📄 Loaded {len(frags)} fragments from {CONTENT_FILE.name}")

        # Show breakdown by course
        by_course = {}
        for f in frags:
            name = f["courseName"]
            by_course[name] = by_course.get(name, 0) + 1
        for name, count in by_course.items():
            print(f"   {name}: {count} fragments")

        # TODO: Step 2 — chunk
        # TODO: Step 3 — embed + store in ChromaDB

    def query(text: str, n: int = 5):
        """Query the vector DB and return top-k matching chunks."""
        print(f"🔍 Querying: {text}")
        # TODO: Step 5 — retrieve from ChromaDB

    fire.Fire({
        "ingest": ingest,
        "query": query,
    })
