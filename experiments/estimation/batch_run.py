"""
batch_run.py — Estimate all assignments in a course at once.

Usage:
    python batch_run.py 260                          # Run CS 260 with defaults
    python batch_run.py 260 --dry-run                # Preview without API calls
    python batch_run.py 260 --model gemini-2.5-flash # Specify model

Directory layout expected:
    experiments/estimation/
        prompt_template.md          # Shared prompt (this script reads it)
        course_calendars/
            C_S_260_calendar.md     # Calendar for the course
        260/
            syllabus.md             # Syllabus for the course
        batch_results/
            260_20260305_123456/    # Output (auto-created)
                results.json
                summary.txt
"""

import json
import os
import re
import sys
import time
import argparse
from pathlib import Path
from datetime import datetime

from google import genai
from dotenv import load_dotenv

# -- Setup ----------------------------------------------------------------

SCRIPT_DIR = Path(__file__).resolve().parent

def find_dotenv():
    d = Path(__file__).resolve().parent
    while d != d.parent:
        if (d / ".env").exists():
            return d / ".env"
        d = d.parent
    return None

_env_path = find_dotenv()
if _env_path:
    load_dotenv(_env_path)
else:
    print("Warning: .env file not found in any parent directory.")


# -- Calendar Parsing ----------------------------------------------------

def parse_calendar(calendar_text: str) -> list[dict]:
    """
    Parse a calendar markdown file into a list of assignments.
    Expected format:
        ## Assignment Title
        - **Due Date:** YYYY-MM-DD
        - **Details:** ...
    """
    assignments = []
    current = None

    for line in calendar_text.split("\n"):
        line = line.strip()

        # New assignment header
        if line.startswith("## "):
            if current:
                assignments.append(current)
            title = line[3:].strip()
            current = {"title": title, "due_date": None, "details": ""}

        elif current:
            # Due date line
            date_match = re.search(r"\*\*Due Date:\*\*\s*(\d{4}-\d{2}-\d{2})", line)
            if date_match:
                current["due_date"] = date_match.group(1)

            # Details line
            details_match = re.search(r"\*\*Details:\*\*\s*(.*)", line)
            if details_match:
                current["details"] = details_match.group(1).strip()

    if current:
        assignments.append(current)

    return assignments


def get_scraper_context(target_title: str, scraper_data: dict) -> str:
    if not scraper_data or "assignments" not in scraper_data:
        return ""
    
    target_lower = target_title.lower()
    best_match = None
    
    for a in scraper_data["assignments"]:
        a_title = a.get("name", "").lower()
        if target_lower == a_title or target_lower in a_title or a_title in target_lower:
            best_match = a
            break
            
    if not best_match:
        return ""
        
    parts = []
    desc = best_match.get("description", "").strip()
    if desc:
        parts.append(f"### Description from Canvas:\n{desc}\n")
        
    rubric = best_match.get("rubric")
    if rubric:
        parts.append("### Rubric:\n")
        parts.append(f"Title: {rubric.get('title', 'N/A')} (Points: {rubric.get('pointsPossible', 0)})\n")
        for crit in rubric.get("criteria", []):
            parts.append(f"- {crit.get('description')} ({crit.get('points')} pts)")
            
    return "\n".join(parts)


# -- Prompt Assembly -------------------------------------------------------

def assemble_prompt(template: str, assignment_title: str, course: str,
                    calendar_text: str, syllabus_text: str, rubric_text: str = "") -> str:
    """Fill in all {{placeholders}} in the prompt template."""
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


# -- Gemini API -----------------------------------------------------------

def call_gemini(prompt: str, model_name: str, temperature: float) -> dict:
    """Call the Gemini API and return the response with timing metadata."""
    api_key = os.environ.get("GOOGLE_API_KEY")
    if not api_key:
        print("Error: GOOGLE_API_KEY not found in environment.")
        sys.exit(1)

    if not model_name.startswith("models/"):
        model_name = f"models/{model_name}"

    client = genai.Client(api_key=api_key)
    t0 = time.time()

    response = client.models.generate_content(
        model=model_name,
        contents=prompt,
        config={
            "response_mime_type": "application/json",
            "temperature": temperature,
        },
    )

    elapsed = time.time() - t0

    usage = {}
    if hasattr(response, "usage_metadata") and response.usage_metadata:
        um = response.usage_metadata
        usage = {
            "prompt_tokens": getattr(um, "prompt_token_count", None),
            "response_tokens": getattr(um, "candidates_token_count", None),
            "total_tokens": getattr(um, "total_token_count", None),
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
        "model": model_name,
        "temperature": temperature,
    }


# -- Checks (imported from single-assignment check.py) --------------------

REQUIRED_FIELDS = ["realWork", "estimatedHours", "type", "timeBlocks", "dueDate", "skipFromUI"]
VALID_TYPES = {"study", "completion", "admin"}

def check_result(result: dict) -> dict:
    """Run structural + sanity checks (no golden file for batch mode)."""
    errors = []

    # Structural
    for field in REQUIRED_FIELDS:
        if field not in result:
            errors.append(f"Missing: {field}")
    if "type" in result and result["type"] not in VALID_TYPES:
        errors.append(f"Invalid type: {result['type']}")

    # Sanity
    hours = result.get("estimatedHours", 0)
    if isinstance(hours, (int, float)):
        if hours < 0.5:
            errors.append(f"Hours too low: {hours}")
        if hours > 40:
            errors.append(f"Hours too high: {hours}")

    blocks = result.get("timeBlocks", [])
    if isinstance(blocks, list) and len(blocks) > 0:
        block_sum = sum(b.get("hours", 0) for b in blocks if isinstance(b, dict))
        if isinstance(hours, (int, float)) and abs(block_sum - hours) > 0.5:
            errors.append(f"Block sum {block_sum} != total {hours}")
        for i, b in enumerate(blocks):
            if isinstance(b, dict) and b.get("hours", 0) > 3.0:
                errors.append(f"Block {i+1} exceeds 3h: {b.get('hours')}h")

    return {"passed": len(errors) == 0, "errors": errors}


# -- Main -----------------------------------------------------------------

def main():
    parser = argparse.ArgumentParser(description="Batch estimate all assignments in a course")
    parser.add_argument("course_id", help="Course folder name (e.g. 260)")
    parser.add_argument("--model", default="gemini-2.5-flash", help="Model name")
    parser.add_argument("--temperature", type=float, default=0.2)
    parser.add_argument("--dry-run", "-d", action="store_true",
                        help="Preview assignments without calling API")
    parser.add_argument("--delay", type=float, default=2.0,
                        help="Seconds between API calls (rate limiting)")
    parser.add_argument("--scraper-data", help="Path to JSON file output from the scraper (for descriptions/rubrics)")
    args = parser.parse_args()

    # Load scraper data if provided
    scraper_data = None
    if args.scraper_data:
        scraper_path = Path(args.scraper_data)
        if scraper_path.exists():
            with open(scraper_path, "r", encoding="utf-8") as f:
                scraper_data = json.load(f)
            print(f"Loaded scraper data with {len(scraper_data.get('assignments', []))} assignments.")
        else:
            print(f"Warning: Scraper data file not found at {scraper_path}")

    course_dir = SCRIPT_DIR / args.course_id
    if not course_dir.exists():
        print(f"Error: Course directory not found: {course_dir}")
        sys.exit(1)

    # Load prompt template
    template_path = SCRIPT_DIR / "prompt_template.md"
    if not template_path.exists():
        print(f"Error: Prompt template not found: {template_path}")
        sys.exit(1)
    template = template_path.read_text(encoding="utf-8")

    # Find calendar
    calendar_dir = SCRIPT_DIR / "course_calendars"
    calendar_files = list(calendar_dir.glob(f"*{args.course_id}*calendar*.md"))
    if not calendar_files:
        print(f"Error: No calendar file found matching '{args.course_id}' in {calendar_dir}")
        sys.exit(1)
    calendar_path = calendar_files[0]
    calendar_text = calendar_path.read_text(encoding="utf-8")
    print(f"Calendar: {calendar_path.name}")

    # Load syllabus
    syllabus_path = course_dir / "syllabus.md"
    syllabus_text = ""
    if syllabus_path.exists():
        syllabus_text = syllabus_path.read_text(encoding="utf-8")
        print(f"Syllabus: {syllabus_path.name} ({len(syllabus_text):,} chars)")
    else:
        print(f"Warning: No syllabus found at {syllabus_path}")

    # Parse calendar into assignments
    assignments = parse_calendar(calendar_text)
    print(f"\nFound {len(assignments)} assignments:")
    for i, a in enumerate(assignments, 1):
        print(f"  {i}. {a['title']} (due {a['due_date'] or '?'})")

    if args.dry_run:
        print("\n--- DRY RUN: No API calls made ---")
        # Show one assembled prompt as preview
        if assignments:
            rubric_text = get_scraper_context(assignments[0]["title"], scraper_data) if scraper_data else ""
            sample = assemble_prompt(
                template, assignments[0]["title"], f"C S {args.course_id}",
                calendar_text, syllabus_text, rubric_text
            )
            print(f"\nSample prompt length: {len(sample):,} characters")
            print(f"Prompt preview (first 500 chars):\n{sample[:500]}...")
        return

    # Derive course name from calendar header or folder
    course_name = f"C S {args.course_id}"

    # Create output directory
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    output_dir = SCRIPT_DIR / "batch_results" / f"{args.course_id}_{timestamp}"
    output_dir.mkdir(parents=True, exist_ok=True)

    # Process each assignment
    results = []
    total_hours = 0
    total_tokens = 0

    print(f"\n{'='*70}")
    print(f"  BATCH ESTIMATION: {course_name} ({len(assignments)} assignments)")
    print(f"  Model: {args.model} | Temp: {args.temperature} | Delay: {args.delay}s")
    print(f"{'='*70}\n")

    for i, assignment in enumerate(assignments, 1):
        title = assignment["title"]
        print(f"[{i}/{len(assignments)}] {title}...", end=" ", flush=True)

        rubric_text = get_scraper_context(title, scraper_data) if scraper_data else ""
        
        prompt = assemble_prompt(
            template, title, course_name,
            calendar_text, syllabus_text, rubric_text
        )

        MAX_RETRIES = 3
        attempt = 0
        success = False
        
        while attempt < MAX_RETRIES and not success:
            attempt += 1
            if attempt > 1:
                print(f"     [Retry {attempt}/{MAX_RETRIES}]...", end=" ", flush=True)

            try:
                result = call_gemini(prompt, args.model, args.temperature)
                parsed = result.get("parsed_response")

                if not parsed:
                    print("⚠️ No valid JSON response")
                    prompt += f"\n\nERROR IN PREVIOUS ATTEMPT:\nYou returned invalid JSON. Please return valid JSON."
                    
                    if attempt == MAX_RETRIES:
                        results.append({
                            "assignment": title,
                            "due_date": assignment["due_date"],
                            "result": None,
                            "raw_response": result.get("raw_response"),
                            "error": "Invalid JSON response",
                        })
                    continue

                checks = check_result(parsed)
                hours = parsed.get("estimatedHours", 0)
                blocks = len(parsed.get("timeBlocks", []))
                atype = parsed.get("type", "?")
                skip = parsed.get("skipFromUI", False)
                status = "✅" if checks["passed"] else "❌"

                if checks["passed"]:
                    success = True
                    total_hours += hours
                    total_tokens += result.get("token_usage", {}).get("total_tokens", 0)

                    print(f"{hours}h | {blocks} blocks | {atype} | skip={skip} | {status}")
                    
                    results.append({
                        "assignment": title,
                        "due_date": assignment["due_date"],
                        "result": parsed,
                        "checks": checks,
                        "elapsed_seconds": result["elapsed_seconds"],
                        "token_usage": result["token_usage"],
                    })
                else:
                    error_msg = "; ".join(checks["errors"])
                    print(f"❌ Failed checks: {error_msg}")
                    prompt += f"\n\nERROR IN PREVIOUS ATTEMPT:\nYou failed these checks: {error_msg}. Please fix your output."
                    
                    if attempt == MAX_RETRIES:
                        print(f"     [Failed after {MAX_RETRIES} attempts] {hours}h | {blocks} blocks | {atype} | {status}")
                        for e in checks["errors"]:
                            print(f"       ✗ {e}")
                        
                        total_hours += hours
                        total_tokens += result.get("token_usage", {}).get("total_tokens", 0)
                        
                        results.append({
                            "assignment": title,
                            "due_date": assignment["due_date"],
                            "result": parsed,
                            "checks": checks,
                            "elapsed_seconds": result["elapsed_seconds"],
                            "token_usage": result["token_usage"],
                        })

            except Exception as e:
                print(f"💥 Error: {e}")
                if attempt == MAX_RETRIES:
                    results.append({
                        "assignment": title,
                        "due_date": assignment["due_date"],
                        "result": None,
                        "error": str(e),
                    })
                break

        # Rate limit
        if i < len(assignments):
            time.sleep(args.delay)

    # Save results
    output_data = {
        "timestamp": datetime.now().isoformat(),
        "course": course_name,
        "model": args.model,
        "temperature": args.temperature,
        "total_assignments": len(assignments),
        "total_estimated_hours": round(total_hours, 1),
        "total_tokens": total_tokens,
        "results": results,
    }

    results_path = output_dir / "results.json"
    with open(results_path, "w", encoding="utf-8") as f:
        json.dump(output_data, f, indent=2)

    # Print summary
    print(f"\n{'='*70}")
    print(f"  SUMMARY: {course_name}")
    print(f"{'='*70}")
    print(f"  Assignments processed: {len(results)}")
    print(f"  Total estimated hours: {total_hours:.1f}h")
    print(f"  Total tokens used:     {total_tokens:,}")
    passed = sum(1 for r in results if r.get("checks", {}).get("passed"))
    failed = sum(1 for r in results if r.get("result") and not r.get("checks", {}).get("passed"))
    errors = sum(1 for r in results if r.get("error"))
    print(f"  Checks passed:         {passed}")
    print(f"  Checks failed:         {failed}")
    print(f"  Errors:                {errors}")
    print(f"\n  Results saved to: {output_dir}")

    # Summary table
    print(f"\n{'='*70}")
    print(f"  {'Assignment':<40} {'Hours':>6} {'Blocks':>7} {'Type':<12} {'Skip':>5} {'Check':>6}")
    print(f"  {'-'*40} {'-'*6} {'-'*7} {'-'*12} {'-'*5} {'-'*6}")
    for r in results:
        if r.get("result"):
            p = r["result"]
            chk = "✅" if r.get("checks", {}).get("passed") else "❌"
            print(f"  {r['assignment']:<40} {p.get('estimatedHours',0):>6.1f} "
                  f"{len(p.get('timeBlocks',[])):>7} {p.get('type','?'):<12} "
                  f"{str(p.get('skipFromUI',False)):>5} {chk:>6}")
        else:
            print(f"  {r['assignment']:<40} {'ERR':>6} {'':>7} {'':>12} {'':>5} {'💥':>6}")

    print(f"\n  {'TOTAL':<40} {total_hours:>6.1f}")
    print(f"{'='*70}")


if __name__ == "__main__":
    main()
