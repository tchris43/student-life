"""
embed_content.py — Phase 1: Vectorization Pipeline

Reads course data from Michael's scraper output (*_canvas.json, *_ls.json),
creates fragments from syllabi, assignment descriptions, and rubrics,
chunks the text, embeds using Google AI, and stores in ChromaDB.

Usage:
    # Activate venv first: .venv\Scripts\Activate.ps1
    python rag/embed_content.py ingest          # embed all fragments into ChromaDB
    python rag/embed_content.py query "Study 7" # test retrieval
"""

import json
import os
import time
from pathlib import Path

import chromadb
import chromadb.utils.embedding_functions as ef
from google import genai
from dotenv import load_dotenv
from langchain_text_splitters import RecursiveCharacterTextSplitter

# ── Config ──────────────────────────────────────────────────────────────────

load_dotenv()

DIR = Path(__file__).parent                     # rag/
PROJECT_ROOT = DIR.parent                       # student-life/
# Michael's scraper output — use latest output directory
SCRAPER_DIR = PROJECT_ROOT / "scraper" / "michael_attempt"
CHROMA_DIR = str(DIR / "chroma_db")             # rag/chroma_db/
COLLECTION_NAME = "course_content"

CHUNK_SIZE = 800        # ~200 words — smaller chunks = more precise search
CHUNK_OVERLAP = 100     # ~25 words overlap to preserve context at boundaries

# ── Google Cloud Config ─────────────────────────────────────────────────────
EMBED_MODEL = "models/gemini-embedding-001"

class GoogleAIEmbeddingFunction(chromadb.EmbeddingFunction):
    """Custom embedding function to bypass ChromaDB sdk constraints."""
    def __init__(self, api_key: str, model_name: str):
        self.api_key = api_key
        self.model_name = model_name
        self._client = None

    def __call__(self, input: list[str]) -> list[list[float]]:
        if self._client is None:
            self._client = genai.Client(api_key=self.api_key)
        
        response = self._client.models.embed_content(
            model=self.model_name,
            contents=input
        )
        return [list(e.values) for e in response.embeddings]

# Global clients to prevent redundant file I/O
_embedding_function = None
_chroma_client = None
_collection = None

def get_embedding_function():
    global _embedding_function
    if _embedding_function is None:
        api_key = os.environ.get("GOOGLE_API_KEY")
        if not api_key:
            raise ValueError("GOOGLE_API_KEY not found in .env file")
        # Use our custom class instead of ChromaDB's built-in one
        _embedding_function = GoogleAIEmbeddingFunction(
            api_key=api_key,
            model_name=EMBED_MODEL
        )
    return _embedding_function

def get_collection():
    global _chroma_client, _collection
    if _chroma_client is None:
        _chroma_client = chromadb.PersistentClient(path=CHROMA_DIR)
    if _collection is None:
        # Use get_or_create to be resilient during parallel access
        _collection = _chroma_client.get_or_create_collection(
            COLLECTION_NAME, 
            embedding_function=get_embedding_function()
        )
    return _collection


def _find_latest_scraper_output() -> Path:
    """Find the latest output directory from Michael's scraper."""
    output_dirs = sorted(
        [d for d in SCRAPER_DIR.iterdir() if d.is_dir() and d.name.startswith("output_")],
        key=lambda d: d.name,
        reverse=True,
    )
    if not output_dirs:
        raise FileNotFoundError(
            f"No scraper output directories found in {SCRAPER_DIR}. "
            "Run the scraper first: python scraper/michael_attempt/run_scraper.py"
        )
    return output_dirs[0]


def _format_rubric(rubric: dict) -> str:
    """Format a rubric dict into readable text for embedding."""
    if not rubric:
        return ""
    parts = [f"Rubric: {rubric.get('title', 'Untitled')}"]
    parts.append(f"Total Points: {rubric.get('pointsPossible', 0)}")
    for crit in rubric.get("criteria", []):
        desc = crit.get("description", "")
        pts = crit.get("points", 0)
        parts.append(f"  - {desc} ({pts} pts)")
        for rating in crit.get("ratings", []):
            parts.append(f"      {rating.get('description', '')} ({rating.get('points', 0)} pts)")
    return "\n".join(parts)


def load_fragments(scraper_output_dir: Path = None) -> list[dict]:
    """Load fragments from Michael's scraper output JSON files."""
    if scraper_output_dir is None:
        scraper_output_dir = _find_latest_scraper_output()

    print(f"📂 Loading from: {scraper_output_dir.name}")

    # Find all course JSON files (not enumeration files)
    course_files = [
        f for f in scraper_output_dir.glob("*.json")
        if not f.name.endswith("_enumeration.json")
    ]

    if not course_files:
        raise FileNotFoundError(f"No course JSON files found in {scraper_output_dir}")

    fragments = []
    for course_file in course_files:
        data = json.loads(course_file.read_text(encoding="utf-8"))
        course_name = data.get("course", "Unknown")
        course_id = data.get("courseId", data.get("courseID", ""))
        platform = data.get("platform", "unknown")

        # 1. Syllabus fragment
        syllabus = data.get("syllabus", {})
        syllabus_text = syllabus.get("text", "").strip()
        if syllabus_text and len(syllabus_text) > 50:
            fragments.append({
                "text": syllabus_text,
                "title": f"{course_name} — Syllabus",
                "type": "syllabus",
                "courseId": str(course_id),
                "courseName": course_name,
                "platform": platform,
                "source": str(course_file.name),
            })

        # 2. Assignment fragments (description + rubric)
        for a in data.get("assignments", []):
            name = a.get("name", "")
            desc = a.get("description", "").strip()
            rubric = a.get("rubric")
            rubric_text = _format_rubric(rubric) if rubric else ""

            # Combine description and rubric
            combined = ""
            if desc:
                combined += f"Assignment: {name}\n{desc}"
            if rubric_text:
                combined += f"\n\n{rubric_text}"

            if combined.strip() and len(combined.strip()) > 20:
                fragments.append({
                    "text": combined.strip(),
                    "title": name,
                    "type": "assignment",
                    "courseId": str(course_id),
                    "courseName": course_name,
                    "platform": platform,
                    "source": str(course_file.name),
                    "metadata": {
                        "dueDate": a.get("dueDate"),
                        "points": a.get("points"),
                        "category": a.get("category", ""),
                    },
                })

            # 3. Standalone rubric fragment (if rubric is substantial)
            if rubric_text and len(rubric_text) > 100:
                fragments.append({
                    "text": rubric_text,
                    "title": f"{name} — Rubric",
                    "type": "rubric",
                    "courseId": str(course_id),
                    "courseName": course_name,
                    "platform": platform,
                    "source": str(course_file.name),
                })

    return fragments


# ── Step 2: Chunk Fragments ─────────────────────────────────────────────────

def chunk_fragments(fragments: list[dict]) -> tuple[list[str], list[str], list[dict]]:
    """Split fragment text into smaller chunks for embedding."""
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=CHUNK_SIZE,
        chunk_overlap=CHUNK_OVERLAP,
        length_function=len,
    )

    ids: list[str] = []
    docs: list[str] = []
    metas: list[dict] = []

    for i, frag in enumerate(fragments):
        text = frag.get("text", "").strip()
        if not text:
            continue

        # Unique ID for this fragment (used to stitch chunks back together)
        # We include 'i' to ensure absolute uniqueness if two fragments share title/type
        fragment_id = f"{frag['courseId']}-{i}::{frag['type']}::{frag.get('title', 'Untitled')}"
        
        base_meta = {
            "fragment_id": fragment_id,
            "courseId":     str(frag["courseId"]),
            "courseName":  frag["courseName"],
            "platform":    frag["platform"],
            "type":        frag["type"],
            "title":       frag.get("title", ""),
            "source":      frag.get("source", ""),
        }

        if len(text) <= CHUNK_SIZE:
            chunks = [text]
        else:
            chunks = splitter.split_text(text)

        title = frag.get("title", f"frag_{i}")
        for j, chunk in enumerate(chunks):
            if j == 0:
                print(f"   Chunking fragment {i+1}/{len(fragments)}: {title[:40]}... ({len(chunks)} chunks)", end="\r")
            
            chunk_id = f"{fragment_id}::chunk_{j}"
            ids.append(chunk_id)
            docs.append(chunk)
            metas.append({**base_meta, "chunk_index": j, "total_chunks": len(chunks)})

    return ids, docs, metas


# ── Step 3: Embed + Store ──────────────────────────────────────────────────

def embed_and_store(ids: list[str], docs: list[str], metas: list[dict]) -> None:
    """Embed all chunks using a Local SentenceTransformer model and store in ChromaDB."""
    client = chromadb.PersistentClient(path=CHROMA_DIR)
    
    # Define local embedding function
    emb_fn = get_embedding_function()

    # Clean slate required because vector dimension changed
    if COLLECTION_NAME in [c.name for c in client.list_collections()]:
        client.delete_collection(COLLECTION_NAME)
        print(f"🗑️  Deleted existing '{COLLECTION_NAME}' (handling dim change)")
    
    collection = client.create_collection(COLLECTION_NAME, embedding_function=emb_fn)

    print(f"\n🚀 Embedding {len(ids)} chunks with Google AI ({EMBED_MODEL})...")
    print("   (Using your project budget — Estimated cost < $0.05)")

    # Batch additions for progress reporting only
    batch_size = 50
    for start in range(0, len(ids), batch_size):
        end = min(start + batch_size, len(ids))
        collection.add(
            ids=ids[start:end],
            documents=docs[start:end],
            metadatas=metas[start:end]
        )
        print(f"   ✅ {end}/{len(ids)} chunks stored", end="\r")

    print(f"\n💾 Saved to ChromaDB at {CHROMA_DIR}")


# ── Step 4: Retrieve ────────────────────────────────────────────────────────

def query_chunks(query_text: str, n_results: int = 5) -> list[dict]:
    """Embed query locally and find top-n matches in ChromaDB."""
    collection = get_collection()
    
    results = collection.query(
        query_texts=[query_text],
        n_results=n_results,
        include=["metadatas", "documents", "distances"],
    )

    hits = []
    # collection.query returns nested lists matching the input query_texts list
    for i in range(len(results["ids"][0])):
        hits.append({
            "id":    results["ids"][0][i],
            "doc":   results["documents"][0][i],
            "meta":  results["metadatas"][0][i],
            "distance": results["distances"][0][i],
        })
    return hits

def stitch_full_fragments(hits: list[dict]) -> list[dict]:
    """Reassemble full fragments from chunks identified in a similarity search."""
    collection = get_collection()

    seen_fragment_ids = set()
    full_fragments = []

    for hit in hits:
        fragment_id = hit["meta"]["fragment_id"]
        if fragment_id in seen_fragment_ids:
            continue
        seen_fragment_ids.add(fragment_id)

        all_chunks = collection.get(
            where={"fragment_id": fragment_id},
            include=["documents", "metadatas"],
        )
        
        chunk_pairs = sorted(
            zip(all_chunks["documents"], all_chunks["metadatas"]),
            key=lambda x: x[1]["chunk_index"],
        )

        full_text = " ".join(doc for doc, _ in chunk_pairs)
        meta = chunk_pairs[0][1]

        full_fragments.append({
            "text":   full_text,
            "title":  meta.get("title", ""),
            "course": meta.get("courseName", ""),
            "type":   meta.get("type", ""),
        })

    return full_fragments


# ── Main ────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    import fire

    def ingest():
        """Embed all fragments and store in ChromaDB."""
        frags = load_fragments()
        print(f"📄 Loaded {len(frags)} fragments")
        
        ids, docs, metas = chunk_fragments(frags)
        print(f"\n✂️  Chunked into {len(ids)} pieces")
        
        embed_and_store(ids, docs, metas)

    def query(text: str, n: int = 5):
        """Query the vector DB and return the top n full source fragments."""
        print(f"\n🔍 Query: '{text}'\n")
        hits = query_chunks(text, n_results=n)
        fragments = stitch_full_fragments(hits)

        for i, frag in enumerate(fragments):
            print(f"── Source {i+1}: [{frag['course']}] {frag['title']} ({frag['type']}) ──")
            print(frag["text"][:500] + ("..." if len(frag["text"]) > 500 else ""))
            print()

    fire.Fire({"ingest": ingest, "query": query})
