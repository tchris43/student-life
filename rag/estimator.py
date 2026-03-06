"""
rag/estimator.py
Asynchronously estimates time and effort for all assignments in a course using Gemini 1.5 Flash.
Features concurrent API calls and explicit token/cost tracking.
"""
import asyncio
import json
import os
import sys
import time
from pathlib import Path

from google import genai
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

PROMPT_TEMPLATE_PATH = DIR.parent / "experiments" / "estimation" / "prompt_template.md"

def assemble_prompt(template: str, assignment_title: str, course: str,
                    calendar_text: str, syllabus_text: str, rubric_text: str) -> str:
    replacements = {
        "assignment_title": assignment_title,
        "course": course,
        "calendar": calendar_text,
        "syllabus": syllabus_text,
        "rubric": rubric_text if rubric_text else "(No rubric provided)",
    }
    result = template
    for key, value in replacements.items():
        result = result.replace("{{" + key + "}}", str(value))
    return result

async def call_gemini_async(client, prompt: str, model_name: str, temperature: float = 0.2):
    """
    Executes a Gemini API call. 
    Uses asyncio.to_thread to run the synchronous client in a background thread
    for maximum compatibility across google-genai library versions.
    """
    t0 = time.time()
    def sync_call():
        return client.models.generate_content(
            model=model_name,
            contents=prompt,
            config={
                "response_mime_type": "application/json",
                "temperature": temperature,
            }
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
            parsed = None
            
        return {
            "parsed_response": parsed,
            "raw_response": raw_text,
            "elapsed_seconds": round(elapsed, 2),
            "token_usage": usage,
            "error": None
        }
    except Exception as e:
        return {
            "parsed_response": None,
            "raw_response": None,
            "elapsed_seconds": 0,
            "token_usage": {},
            "error": str(e)
        }

async def estimate_course(scraper_json_path: Path, model_name: str = "models/gemini-2.5-flash", concurrency: int = 5):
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

    if not PROMPT_TEMPLATE_PATH.exists():
        print(f"❌ Error: Prompt template not found at {PROMPT_TEMPLATE_PATH}")
        return None

    print(f"📦 Loading context from {scraper_json_path.name}...")
    course_context = extract_course_context(scraper_json_path)
    
    template = PROMPT_TEMPLATE_PATH.read_text(encoding="utf-8")
    
    assignments = course_context["assignments"]
    total = len(assignments)
    print(f"🔍 Found {total} assignments. Initiating concurrent estimation...")
    
    # Semaphore to limit concurrent requests and avoid sudden 429s from free tier
    sem = asyncio.Semaphore(concurrency)
    
    async def process_assignment(idx, assignment):
        async with sem:
            prompt = assemble_prompt(
                template=template,
                assignment_title=assignment["title"],
                course=course_context["course_name"],
                calendar_text=course_context["calendar_text"],
                syllabus_text=course_context["syllabus_text"],
                rubric_text=assignment["details"]
            )
            print(f"  [{idx+1}/{total}] ⏳ Estimating: {assignment['title']}")
            result = await call_gemini_async(client, prompt, model_name)
            
            parsed = result.get("parsed_response")
            
            output_item = {
                "id": None, # Will be set by schedule_engine or use hash
                "originalTitle": assignment["title"],
                "courseName": course_context["course_name"],
                "dueDate": assignment["due_date"],
                "error": result.get("error")
            }
            
            if parsed:
                # Merge the parsed response payload into our item
                output_item.update(parsed)
                status = "✅"
            else:
                output_item["error"] = output_item.get("error") or "Invalid JSON response"
                status = "❌"
                
            print(f"  [{idx+1}/{total}] {status} Done: {assignment['title']} ({result.get('elapsed_seconds', 0)}s)")
            
            return {
                "assignment": assignment,
                "output_item": output_item,
                "usage": result.get("token_usage", {}),
                "elapsed": result.get("elapsed_seconds", 0)
            }
            
    # Dispatch all assignments concurrently
    start_time = time.time()
    results = await asyncio.gather(*(process_assignment(i, a) for i, a in enumerate(assignments)))
    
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
    
    # Extract just the analyzed items for the schedule engine
    analyzed_data = [r["output_item"] for r in results]
    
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
        
    concurrency_level = int(sys.argv[2]) if len(sys.argv) > 2 else 5
    asyncio.run(estimate_course(scraper_file, concurrency=concurrency_level))
