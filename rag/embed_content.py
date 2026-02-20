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
from langchain_text_splitters import RecursiveCharacterTextSplitter

# ── Config ──────────────────────────────────────────────────────────────────

load_dotenv()  # loads GOOGLE_API_KEY from .env

DIR = Path(__file__).parent                     # rag/
PROJECT_ROOT = DIR.parent                       # student-life/
CONTENT_FILE = PROJECT_ROOT / "experiments" / "super_scraper" / "course_content.json"
CHROMA_DIR = str(DIR / "chroma_db")             # rag/chroma_db/
COLLECTION_NAME = "course_content"

CHUNK_SIZE = 800        # ~200 words — smaller chunks = more precise search
CHUNK_OVERLAP = 100     # ~25 words overlap to preserve context at boundaries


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


# ── Step 2: Chunk Fragments ─────────────────────────────────────────────────

def chunk_fragments(fragments: list[dict]) -> tuple[list[str], list[str], list[dict]]:
    """
    Split fragment text into smaller chunks for embedding.

    How it works:
      - Short fragments (< CHUNK_SIZE chars) are kept whole — no point
        splitting "Week 3: Flexibility and Stretching" into pieces.
      - Longer fragments get split by RecursiveCharacterTextSplitter,
        which tries paragraph → sentence → word boundaries (in that order).

    Returns three parallel lists (same pattern as gc_bot.py's ingest_folder):
      - ids:   unique ID for each chunk, e.g. "CS393::syllabus::chunk_0"
      - docs:  the actual text of each chunk
      - metas: metadata dict for each chunk, used for filtering + stitching

    The key metadata field is 'fragment_id' — this lets us stitch all chunks
    from the same fragment back together at retrieval time (like gc_bot.py's
    _get_whole_documents uses 'filename' to reassemble docs).
    """
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=CHUNK_SIZE,
        chunk_overlap=CHUNK_OVERLAP,
        length_function=len,         # count characters, not tokens
        is_separator_regex=False,
    )

    ids: list[str] = []
    docs: list[str] = []
    metas: list[dict] = []

    for i, frag in enumerate(fragments):
        text = frag.get("text", "").strip()
        if not text:
            continue  # skip empty fragments

        # Unique ID for this fragment (used to stitch chunks back together)
        fragment_id = f"{frag['courseId']}::{frag['type']}::{frag.get('title', f'frag_{i}')}"

        # Metadata that every chunk from this fragment shares
        base_meta = {
            "fragment_id": fragment_id,    # for stitching chunks back together
            "courseId":     str(frag["courseId"]),
            "courseName":  frag["courseName"],
            "platform":    frag["platform"],
            "type":        frag["type"],
            "title":       frag.get("title", ""),
            "source":      frag.get("source", ""),
        }

        # Short text? Keep it whole. Long text? Split it.
        if len(text) <= CHUNK_SIZE:
            chunks = [text]
        else:
            chunks = splitter.split_text(text)

        for j, chunk in enumerate(chunks):
            chunk_id = f"{fragment_id}::chunk_{j}"
            ids.append(chunk_id)
            docs.append(chunk)
            metas.append({**base_meta, "chunk_index": j, "total_chunks": len(chunks)})

    return ids, docs, metas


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

        # Step 2: Chunk
        ids, docs, metas = chunk_fragments(frags)
        print(f"\n✂️  Chunked into {len(ids)} pieces")
        print(f"   ({sum(1 for m in metas if m['total_chunks'] == 1)} kept whole, "
              f"{sum(1 for m in metas if m['total_chunks'] > 1)} from split fragments)")

        # TODO: Step 3 — embed + store in ChromaDB

    def query(text: str, n: int = 5):
        """Query the vector DB and return top-k matching chunks."""
        print(f"🔍 Querying: {text}")
        # TODO: Step 4 — retrieve from ChromaDB

    fire.Fire({
        "ingest": ingest,
        "query": query,
    })
