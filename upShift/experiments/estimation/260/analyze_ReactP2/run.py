"""
Experiment Runner — Automated Gemini prompt testing.

Usage:
    python run.py trial3               # Run: snapshot current/ into trial3/runs/, call Gemini
    python run.py trial3 --dry-run     # Preview the assembled prompt without calling API

Workflow:
    1. Edit current/prompt.md   — change the prompt template (uses {{placeholder}} syntax)
    2. Edit current/config.json — change model, temperature, file paths, assignment info
    3. Run: python run.py trial3 — snapshots current/ into trial3/runs/<timestamp>/,
                                    calls Gemini, saves results, shows diff vs previous run
"""

import json
import os
import sys
import time
import shutil
import difflib
import argparse
from pathlib import Path
from datetime import datetime

from google import genai
from dotenv import load_dotenv

# Load .env by searching upward from the script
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

SCRIPT_DIR = Path(__file__).resolve().parent
CURRENT_DIR = SCRIPT_DIR / "current"


def load_config(config_path: Path) -> dict:
    with open(config_path, "r", encoding="utf-8") as f:
        return json.load(f)


def load_text_file(file_path: Path, base_dir: Path) -> str:
    """Load a text/markdown file. Relative paths are resolved from base_dir."""
    resolved = file_path if file_path.is_absolute() else (base_dir / file_path).resolve()
    if not resolved.exists():
        print(f"  Warning: File not found: {resolved}")
        return f"[FILE NOT FOUND: {resolved}]"
    with open(resolved, "r", encoding="utf-8") as f:
        return f.read()


def assemble_prompt(config: dict, base_dir: Path) -> str:
    """Load the prompt template and fill in all {{placeholders}}."""
    prompt_path = Path(config.get("prompt_file", "prompt.md"))
    template = load_text_file(prompt_path, base_dir)

    calendar_content = ""
    if config.get("calendar_file"):
        calendar_content = load_text_file(Path(config["calendar_file"]), base_dir)

    syllabus_content = ""
    if config.get("syllabus_file"):
        syllabus_content = load_text_file(Path(config["syllabus_file"]), base_dir)

    rubric_content = ""
    if config.get("rubric_file"):
        rubric_content = load_text_file(Path(config["rubric_file"]), base_dir)

    replacements = {
        "assignment_title": config.get("assignment_title", ""),
        "course": config.get("course", ""),
        "calendar": calendar_content,
        "syllabus": syllabus_content,
        "rubric": rubric_content if rubric_content else "(No rubric provided)",
        "week1_start": config.get("week1_start", "2026-01-07"),
    }

    for key, value in replacements.items():
        template = template.replace("{{" + key + "}}", str(value))

    return template


def call_gemini(prompt: str, config: dict) -> dict:
    """Call the Gemini API and return the response with timing metadata."""
    api_key = os.environ.get("GOOGLE_API_KEY")
    if not api_key:
        print("Error: GOOGLE_API_KEY not found in environment. Check your .env file.")
        sys.exit(1)

    model_name = config.get("model", "gemini-2.5-flash")
    if not model_name.startswith("models/"):
        model_name = f"models/{model_name}"

    temperature = config.get("temperature", 0.2)

    print(f"  Model:       {model_name}")
    print(f"  Temperature: {temperature}")
    print(f"  Prompt size: {len(prompt):,} characters")
    print()

    client = genai.Client(api_key=api_key)
    t0 = time.time()

    response = client.models.generate_content(
        model=model_name,
        contents=prompt,
        tools=config.get("tools"),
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
        print("  Warning: Response was not valid JSON. Raw text saved.")
        parsed = None

    return {
        "parsed_response": parsed,
        "raw_response": raw_text,
        "elapsed_seconds": round(elapsed, 2),
        "token_usage": usage,
        "model": model_name,
        "temperature": temperature,
    }


# -- Snapshot & Diff ---------------------------------------------------

def get_previous_run_dir(runs_dir: Path) -> Path | None:
    """Find the most recent run directory."""
    if not runs_dir.exists():
        return None
    run_dirs = sorted([d for d in runs_dir.iterdir() if d.is_dir() and d.name.startswith("run_")])
    return run_dirs[-1] if run_dirs else None


def compute_prompt_diff(prev_run_dir: Path, current_prompt_text: str) -> str:
    """Compute unified diff between previous run's prompt.md and the current one."""
    prev_prompt_file = prev_run_dir / "prompt.md"
    if not prev_prompt_file.exists():
        return ""

    prev_text = prev_prompt_file.read_text(encoding="utf-8")
    if prev_text == current_prompt_text:
        return "(no changes)"

    diff = difflib.unified_diff(
        prev_text.splitlines(keepends=True),
        current_prompt_text.splitlines(keepends=True),
        fromfile=f"runs/{prev_run_dir.name}/prompt.md",
        tofile="current/prompt.md",
        lineterm="",
    )
    return "".join(diff)


def snapshot_and_save(runs_dir: Path, config: dict, result: dict, prompt_diff: str, checks: dict = None) -> Path:
    """Copy current/ into runs/<timestamp>/ and write result.json alongside."""
    runs_dir.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    run_dir = runs_dir / f"run_{timestamp}"

    # Copy all files from current/ into the run snapshot
    shutil.copytree(CURRENT_DIR, run_dir)

    # Write result.json
    result_data = {
        "timestamp": datetime.now().isoformat(),
        "config": config,
        "prompt_diff": prompt_diff if prompt_diff else "(first run)",
        "result": result.get("parsed_response"),
        "raw_response": result.get("raw_response"),
        "elapsed_seconds": result.get("elapsed_seconds"),
        "token_usage": result.get("token_usage"),
        "model": result.get("model"),
        "temperature": result.get("temperature"),
    }

    if checks is not None:
        result_data["checks"] = checks

    with open(run_dir / "result.json", "w", encoding="utf-8") as f:
        json.dump(result_data, f, indent=2)

    return run_dir


def print_result(result: dict):
    parsed = result.get("parsed_response")
    if not parsed:
        print("\nWarning: No valid JSON response. Raw text:")
        print(result.get("raw_response", "[empty]"))
        return

    print("\n" + "=" * 60)
    print("RESULT")
    print("=" * 60)
    print(json.dumps(parsed, indent=2))
    print()
    print(f"Generation time: {result['elapsed_seconds']}s")
    if result.get("token_usage"):
        u = result["token_usage"]
        print(f"Tokens -- prompt: {u.get('prompt_tokens')}, "
              f"response: {u.get('response_tokens')}, "
              f"total: {u.get('total_tokens')}")


# -- Tools / Skills ----------------------------------------------------

def search_course_material(query: str) -> str:
    """Skill for the AI to query specific course material. 
    Currently a scaffold awaiting RAG integration."""
    print(f"\n[Skill used] search_course_material: '{query}'")
    return f"Simulated RAG result for query: {query}. RAG integration pending."


# -- Main --------------------------------------------------------------

def main():
    parser = argparse.ArgumentParser(description="Run a Gemini estimation experiment")
    parser.add_argument("trial", help="Trial folder name (e.g. trial3)")
    parser.add_argument("--dry-run", "-d", action="store_true",
                        help="Preview the assembled prompt without calling the API")
    args = parser.parse_args()

    # Resolve paths
    trial_dir = SCRIPT_DIR / args.trial
    runs_dir = trial_dir / "runs"
    trial_dir.mkdir(exist_ok=True)

    # Verify current/ exists
    config_path = CURRENT_DIR / "config.json"
    if not config_path.exists():
        print(f"Error: {config_path} not found. Create current/config.json first.")
        sys.exit(1)

    print(f"Trial:  {args.trial}")
    print(f"Config: {config_path}")
    config = load_config(config_path)

    # Assemble prompt (resolve file paths relative to current/)
    print("Assembling prompt...")
    prompt_template_text = load_text_file(Path(config.get("prompt_file", "prompt.md")), CURRENT_DIR)
    prompt = assemble_prompt(config, CURRENT_DIR)

    # Compute diff vs previous run in this trial
    prev_run_dir = get_previous_run_dir(runs_dir)
    prompt_diff = ""
    if prev_run_dir:
        prompt_diff = compute_prompt_diff(prev_run_dir, prompt_template_text)
        if prompt_diff and prompt_diff != "(no changes)":
            print("\n" + "=" * 60)
            print("PROMPT DIFF (vs previous run)")
            print("=" * 60)
            print(prompt_diff)
        elif prompt_diff == "(no changes)":
            print("\nPrompt unchanged from previous run.")
    else:
        print("\nFirst run for this trial.")

    if args.dry_run:
        print("\n" + "=" * 60)
        print("DRY RUN -- Assembled Prompt:")
        print("=" * 60)
        print(prompt)
        print("=" * 60)
        print(f"\nTotal prompt length: {len(prompt):,} characters")
        return

    # Load golden file once
    golden = None
    golden_path = SCRIPT_DIR / "golden.json"
    if golden_path.exists():
        with open(golden_path) as gf:
            content = gf.read().strip()
            if content:
                golden = json.loads(content)

    from check import check_result, print_report

    MAX_RETRIES = 3
    attempt = 0
    checks = None
    result = None

    # Enable the semantic skill by default
    config["tools"] = [search_course_material]

    while attempt < MAX_RETRIES:
        attempt += 1
        print(f"\nCalling Gemini API (Attempt {attempt}/{MAX_RETRIES})...")
        
        result = call_gemini(prompt, config)
        parsed = result.get("parsed_response")

        if not parsed:
            print("  Response was not valid JSON. Retrying...")
            prompt += f"\n\nERROR IN PREVIOUS ATTEMPT:\nYou returned invalid JSON. Please return valid JSON."
            continue

        checks = check_result(parsed, golden)
        print_report(checks)

        if checks["passed"]:
            print("✅ Passed all checks!")
            break
        
        # If failed and we have retries left, append errors and retry
        if attempt < MAX_RETRIES:
            errors_flat = []
            for cat in ["structural", "sanity", "golden"]:
                errors_flat.extend(checks.get(cat, []))
            
            error_msg = "; ".join(errors_flat)
            print(f"⚠️ Failed {len(errors_flat)} checks: {error_msg}. Auto-retrying...")
            
            prompt += f"\n\nERROR IN PREVIOUS ATTEMPT:\nYou failed these checks: {error_msg}. Please fix your output."
        else:
            print("❌ Max retries reached. Saving failed result.")

    # Snapshot current/ + save results into this trial
    run_dir = snapshot_and_save(runs_dir, config, result, prompt_diff, checks)
    print(f"\nRun saved to: {run_dir}")

    # Display
    print_result(result)


if __name__ == "__main__":
    main()
