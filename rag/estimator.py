"""
rag/estimator.py
Asynchronously estimates time and effort for all assignments in a course using Gemini 1.5 Flash.
Features batched API calls and explicit JSON Schema validation for massive speedups.
"""
import asyncio
import json
import os
import sys
import time
from pathlib import Path

from google import genai
from google.genai import types
from dotenv import load_dotenv

from context_builder import extract_course_context

DIR = Path(__file__).resolve().parent

# Load .env
def load_env():
    d = DIR
    while d != d.parent:
        if (d / ".env").exists():
            load_dotenv(d / ".env")
            return
        d = d.parent

load_env()

# Pricing for Gemini 1.5 Flash
COST_PER_1M_INPUT = 0.075
COST_PER_1M_OUTPUT = 0.300

PROMPT_TEMPLATE = """You are a former BYU student who has taken these classes.

Your goal is to look at the following batch of {{batch_count}} assignments for the course "{{course}}" and, using the syllabus as context, determine the ACTUAL WORK required in order to help the students this semester understand how much work they will need to put in and when.

SYLLABUS CONTEXT (course structure, grading, assignment descriptions):
{{syllabus}}

ESTIMATION METHOD (for each assignment, follow these steps in order):
Step 1 — Identify deliverables: What concrete things must the student produce or submit?
Step 2 — Estimate execution time: For each deliverable, estimate the time for an average student. Use these anchors:
  - Quick task (short writing, simple exercise, config): 0.5-1h
  - Medium task (essay draft, moderate problem set, single feature): 1.5-2.5h
  - Large task (research paper, multi-part project, full integration): 3-4h
Step 3 — Add refinement buffer: Add 15% of the execution time for revisions and refinement.
Step 4 — Sum = estimatedHours (round to nearest 0.5)
Step 5 — Create timeBlocks: Split the work into 1-3 hour blocks. 
IMPORTANT: Each block title MUST include the assignment name or identifier so it is clear which class it belongs to (e.g., "Assignment 1: Draft Section 1").

ASSIGNMENTS TO ESTIMATE:
{{assignments_list}}

TASK:
Evaluate each of the assignments listed above using the syllabus context and the estimation method. 
Return a JSON array containing exactly {{batch_count}} objects, one for each assignment. The JSON schema constraints must be strictly followed.
"""

def assemble_batch_prompt(batch: list, course: str, syllabus_text: str) -> str:
    assignments_list_text = ""
    for idx, a in enumerate(batch):
        assignments_list_text += f"\n--- ASSIGNMENT {idx + 1}: {a['title']} ---\n"
        details = a.get("details", "(No rubric provided)")
        assignments_list_text += f"{details}\n"

    result = PROMPT_TEMPLATE
    result = result.replace("{{batch_count}}", str(len(batch)))
    result = result.replace("{{course}}", course)
    result = result.replace("{{syllabus}}", syllabus_text)
    result = result.replace("{{assignments_list}}", assignments_list_text)
    return result

async def call_gemini_batch_async(client, prompt: str, model_name: str, temperature: float = 0.1):
    t0 = time.time()
    
    # Define Strict JSON Schema
    response_schema = types.Schema(
        type=types.Type.ARRAY,
        description="List of estimated assignments corresponding to the input batch",
        items=types.Schema(
            type=types.Type.OBJECT,
            properties={
                "assignmentTitle": types.Schema(type=types.Type.STRING, description="The title of the assignment exactly as provided"),
                "realWork": types.Schema(type=types.Type.STRING, description="Primary physical/mental action"),
                "estimatedHours": types.Schema(type=types.Type.NUMBER, description="Estimated total execution time in hours (rounded to 0.5)"),
                "type": types.Schema(type=types.Type.STRING, description="Classification: 'study', 'completion', 'admin'"),
                "timeBlocks": types.Schema(
                    type=types.Type.ARRAY,
                    description="The estimated work broken down into 1-3 hour blocks.",
                    items=types.Schema(
                        type=types.Type.OBJECT,
                        properties={
                            "title": types.Schema(type=types.Type.STRING),
                            "hours": types.Schema(type=types.Type.NUMBER)
                        },
                        required=["title", "hours"]
                    )
                ),
                "skipFromUI": types.Schema(type=types.Type.BOOLEAN, description="Skip if minor admin or quick quiz")
            },
            required=["assignmentTitle", "realWork", "estimatedHours", "type", "timeBlocks", "skipFromUI"]
        )
    )

    def sync_call():
        return client.models.generate_content(
            model=model_name,
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=response_schema,
                temperature=temperature,
            )
        )
        
    try:
        response = await asyncio.to_thread(sync_call)
        elapsed = time.time() - t0
        
        usage = {}
        if hasattr(response, "usage_metadata") and response.usage_metadata:
            um = response.usage_metadata
            usage = {
                "prompt_tokens": getattr(um, "prompt_token_count", 0),
                "response_tokens": getattr(um, "candidates_token_count", 0),
                "total_tokens": getattr(um, "total_token_count", 0),
            }
            
        raw_text = response.text
        try:
            parsed = json.loads(raw_text)
        except json.JSONDecodeError:
            parsed = []
            
        return {
            "parsed_response": parsed,
            "raw_response": raw_text,
            "elapsed_seconds": round(elapsed, 2),
            "token_usage": usage,
            "error": None
        }
    except Exception as e:
        return {
            "parsed_response": [],
            "raw_response": None,
            "elapsed_seconds": 0,
            "token_usage": {},
            "error": str(e)
        }

async def estimate_course(scraper_json_path: Path, model_name: str = "models/gemini-2.5-flash", concurrency: int = 3, batch_size: int = 12):
    api_key = os.environ.get("GOOGLE_API_KEY")
    if not api_key:
        print("❌ Error: GOOGLE_API_KEY not found in environment.")
        return None
        
    if not model_name.startswith("models/"):
        model_name = f"models/{model_name}"

    try:
        client = genai.Client(api_key=api_key)
    except AttributeError:
        print("❌ Error: GenAI client initialization failed. Please update your google-genai library.")
        return None

    print(f"📦 Loading context from {scraper_json_path.name}...")
    course_context = extract_course_context(scraper_json_path)
    
    assignments = course_context["assignments"]
    total = len(assignments)
    
    batches = [assignments[i:i+batch_size] for i in range(0, total, batch_size)]
    print(f"🔍 Found {total} assignments. Grouped into {len(batches)} batches. Initiating concurrent estimation...")
    
    # Semaphore to limit concurrent requests
    sem = asyncio.Semaphore(concurrency)
    
    async def process_batch(idx, batch):
        async with sem:
            prompt = assemble_batch_prompt(
                batch=batch,
                course=course_context["course_name"],
                syllabus_text=course_context["syllabus_text"],
            )
            print(f"  [Batch {idx+1}/{len(batches)}] ⏳ Estimating {len(batch)} assignments...")
            result = await call_gemini_batch_async(client, prompt, model_name)
            
            parsed_array = result.get("parsed_response", [])
            output_items = []
            
            for i, assignment in enumerate(batch):
                # Try to map result by title
                parsed = next((p for p in parsed_array if p.get("assignmentTitle") == assignment["title"]), None)
                
                # Fallback to index mapping if exact title match fails but batch lengths match
                if not parsed and len(parsed_array) == len(batch):
                    parsed = parsed_array[i]

                output_item = {
                    "id": None, 
                    "originalTitle": assignment["title"],
                    "courseName": course_context["course_name"],
                    "dueDate": assignment["due_date"], # Due Date handled purely in JS/Python!
                    "error": result.get("error") if result.get("error") else ("Estimation missing" if not parsed else None)
                }
                
                if parsed:
                    output_item.update(parsed)
                    
                output_items.append(output_item)
                
            status = "✅" if not result.get("error") and parsed_array else "❌"
            print(f"  [Batch {idx+1}/{len(batches)}] {status} Done ({result.get('elapsed_seconds', 0)}s)")
            
            return {
                "output_items": output_items,
                "usage": result.get("token_usage", {}),
                "elapsed": result.get("elapsed_seconds", 0)
            }
            
    # Dispatch all batches concurrently
    start_time = time.time()
    results = await asyncio.gather(*(process_batch(i, b) for i, b in enumerate(batches)))
    
    # Calculate costs and summarize
    total_input_tokens = sum(r["usage"].get("prompt_tokens", 0) for r in results)
    total_output_tokens = sum(r["usage"].get("response_tokens", 0) for r in results)
    
    input_cost = (total_input_tokens / 1_000_000) * COST_PER_1M_INPUT
    output_cost = (total_output_tokens / 1_000_000) * COST_PER_1M_OUTPUT
    total_cost = input_cost + output_cost
    
    print("\n" + "═"*60)
    print(f"  ✅ ESTIMATION COMPLETE: {course_context['course_name']}")
    print(f"  ⏱ Time Elapsed: {round(time.time() - start_time, 1)} seconds")
    print(f"  📊 Assignments Processed: {total}")
    print(f"  🪙 Input Tokens:  {total_input_tokens:,} (${input_cost:.4f})")
    print(f"  🪙 Output Tokens: {total_output_tokens:,} (${output_cost:.4f})")
    print(f"  💵 Total Cost:    ${total_cost:.4f}")
    print("═"*60 + "\n")
    
    # Extract
    analyzed_data = []
    for r in results:
        analyzed_data.extend(r["output_items"])
    
    out_file = DIR / "analyzed_assignments.json"
    with open(out_file, "w", encoding="utf-8") as f:
        json.dump(analyzed_data, f, indent=2)
        
    print(f"💾 Saved {len(analyzed_data)} analyzed items to {out_file}")
    return analyzed_data

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python rag/estimator.py <path_to_scraper_json> [concurrency]")
        sys.exit(1)
        
    scraper_file = Path(sys.argv[1])
    if not scraper_file.exists():
        print(f"❌ Error: File not found - {scraper_file}")
        sys.exit(1)
        
    concurrency_level = int(sys.argv[2]) if len(sys.argv) > 2 else 3
    asyncio.run(estimate_course(scraper_file, concurrency=concurrency_level))

