
import os
import json
from pathlib import Path
from dotenv import load_dotenv
from google import genai

# Import retrieval logic from the existing pipeline
import sys
sys.path.append(str(Path(__file__).parent))
from embed_content import query_chunks, stitch_full_fragments

load_dotenv()

def measure_one(title_fragment="Official Programming Exam"):
    from analyze_assignments import load_raw_assignments
    
    all_assignments = load_raw_assignments()
    target = next((a for a in all_assignments if title_fragment.lower() in a["title"].lower()), None)
    
    if not target:
        print(f"Could not find assignment: {title_fragment}")
        return

    title = target.get("title", "Untitled")
    course = target.get("courseName", "Unknown Course")
    desc = target.get("text", "")
    due_date = target.get("metadata", {}).get("dueDate", None)

    # 1. Retrieve RAG context
    query_text = f"Course: {course}. Assignment: {title}. Details: {desc[:200]}"
    hits = query_chunks(query_text, n_results=5)
    fragments = stitch_full_fragments(hits)

    context_str = "\n\n".join([
        f"--- Source: {f['title']} ({f['type']}) ---\n{f['text']}"
        for f in fragments
    ])

    print(f"\n--- DATA METRICS FOR: {title} ---")
    print(f"Course: {course}")
    print(f"Assignment Desc Chars: {len(desc)}")
    print(f"Context (RAG) Chars:   {len(context_str)}")
    
    # 2. Re-create the prompt as defined in analyze_assignments.py
    prompt = f"""You are a ... (rest of prompt) ...
ASSIGNMENT: {title} | {course} | {desc} | {due_date}
CONTEXT: {context_str}
TASK: ... (instructions) ...
"""
    print(f"Total Prompt Chars:    {len(prompt)}")
    print(f"Estimated Tokens:      ~{len(prompt) // 4}")
    print(f"Number of hits:        {len(hits)}")
    print(f"Number of fragments:   {len(fragments)}")

if __name__ == "__main__":
    measure_one()
