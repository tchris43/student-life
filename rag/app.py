"""
rag/app.py — Gradio chat UI for testing RAG retrieval.

Usage:
    python rag/app.py

How it works:
  1. User types a question (e.g. "What is Study 7 in CS 393?")
  2. query_chunks() embeds the question and finds the top-5 matching chunks
  3. stitch_full_fragments() reassembles the full source fragments
  4. Gemini Flash is given those fragments as context and answers the question
  5. The answer + sources are shown in the UI
"""

import os
import sys
import time
sys.path.insert(0, os.path.dirname(__file__))  # allow import from rag/

from dotenv import load_dotenv
load_dotenv()

import gradio as gr
from google import genai

from embed_content import query_chunks, stitch_full_fragments

# Default to high-performance model with large context
LLM_MODEL = "models/gemini-2.5-flash" 


# ── RAG answer function ───────────────────────────────────────────────────────
def answer(question: str, n_frags: int = 3) -> tuple[str, str]:
    """
    Retrieve relevant fragments and ask Local LLM (Ollama) to answer.
    Returns (answer_text, sources_text).
    """
    if not question.strip():
        return "Please enter a question.", ""

    # Phase 1: vector search (already local)
    print(f"🔍 Searching for: '{question}'...")
    t0 = time.time()
    hits = query_chunks(question, n_results=n_frags)
    t_search = time.time() - t0
    
    if not hits:
        print(f"   ⚠️ No matching content found. ({t_search:.2f}s)")
        return "No matching content found in the database.", ""
    print(f"   ✅ Found matches in {t_search:.2f}s")

    # Phase 2: stitch full fragments (High Context Restoration)
    # Gemini 1.5 Pro has a 1M+ context window; sending 5 full pages is effortless
    # and vastly superior to sending 5 disconnected snippets.
    print(f"🧵 Stitching {len(hits)} source fragments...")
    fragments = stitch_full_fragments(hits)
    
    if not fragments:
        print(f"   ⚠️ Couldn't reconstruct fragments. ({t_search:.2f}s)")
        return "Couldn't reconstruct source fragments.", ""
    print(f"   ✅ Stitched {len(fragments)} full documents.")

    # Build context block for the prompt
    context_parts = []
    for i, frag in enumerate(fragments):
        label = f"[{frag['course']}] {frag['title']} ({frag['type']})"
        context_parts.append(f"--- Source {i+1}: {label} ---\n{frag['text']}")
    context = "\n\n".join(context_parts)
    
    print(f"📦 Context size: ~{len(context)//4} tokens")

    prompt = f"""You are a helpful student assistant. Using only the course content below,
answer the student's question as clearly and concisely as possible.
If the answer isn't in the provided content, say so.

COURSE CONTENT:
{context}

STUDENT QUESTION: {question}

ANSWER:"""

    # Phase 3: Generate answer with Google Cloud Gemini
    print(f"🤖 Generating answer with {LLM_MODEL}...")
    t1 = time.time()
    try:
        api_key = os.environ.get("GOOGLE_API_KEY")
        client = genai.Client(api_key=api_key)
        
        response = client.models.generate_content(
            model=LLM_MODEL,
            contents=prompt
        )
        t_gen = time.time() - t1
        answer_text = response.text.strip()
        print(f"   ✅ Done! (Gen: {t_gen:.2f}s, Total: {t_search + t_gen:.2f}s)")
    except Exception as e:
        print(f"   ❌ Error: {e}")
        answer_text = f"❌ Gemini API Error: {str(e)}\n\n(Verify your GOOGLE_API_KEY is correct in .env)"

    # Build sources summary
    sources = "\n".join(
        f"• [{f['course']}] {f['title']} ({f['type']})" for f in fragments
    )
    return answer_text, sources


# ── Gradio UI ─────────────────────────────────────────────────────────────────
def chat(question: str, n_frags: int):
    ans, sources = answer(question, int(n_frags))
    return ans, sources


with gr.Blocks(title="Student Life RAG") as demo:
    gr.Markdown("## 🎓 Student Life — Course Q&A")
    gr.Markdown(
        "Ask questions about your course content. "
        "The system retrieves relevant fragments from your syllabi, "
        "assignments, and module pages, then asks Gemini to answer."
    )

    with gr.Row():
        question_box = gr.Textbox(
            label="Your Question",
            placeholder='e.g. "What is Study 7 in CS 393?" or "When is the final for REL 225?"',
            lines=2,
        )

    with gr.Row():
        n_slider = gr.Slider(
            minimum=1, maximum=10, value=5, step=1,
            label="Fragments to retrieve (more = richer context, slower)"
        )
        submit_btn = gr.Button("Ask", variant="primary")

    answer_box = gr.Textbox(label="Answer", lines=8, interactive=False)
    sources_box = gr.Textbox(label="Sources", lines=5, interactive=False)

    submit_btn.click(
        fn=chat,
        inputs=[question_box, n_slider],
        outputs=[answer_box, sources_box],
    )
    question_box.submit(
        fn=chat,
        inputs=[question_box, n_slider],
        outputs=[answer_box, sources_box],
    )

    gr.Examples(
        examples=[
            ["What is Study 7 in CS 393?", 5],
            ["What assignments do I have for REL C 225?", 5],
            ["What is the chess project?", 5],
            ["When is the SWELL 139 final?", 3],
        ],
        inputs=[question_box, n_slider],
    )

if __name__ == "__main__":
    print("🚀 Starting Gradio server on port 7861...")
    demo.launch(
        server_name="127.0.0.1",
        server_port=7861,
        inbrowser=True,
        debug=True,
        show_error=True
    )

