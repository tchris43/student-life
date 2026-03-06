"""
check.py — Validate estimation results against structural rules and golden files.

Usage:
    python check.py trial5/runs/run_20260226_141720/result.json
    python check.py trial5/runs/run_20260226_141720/result.json --golden golden.json

If --golden is not specified, looks for golden.json in the assignment directory
(two levels up from the result file's run directory).
"""

import json
import sys
import argparse
from pathlib import Path

REQUIRED_FIELDS = ["realWork", "estimatedHours", "type", "timeBlocks", "dueDate", "skipFromUI"]
VALID_TYPES = {"study", "completion", "admin"}


def check_structure(result: dict) -> list[str]:
    """Check that the result has valid structure and required fields."""
    errors = []

    for field in REQUIRED_FIELDS:
        if field not in result:
            errors.append(f"Missing required field: {field}")

    if "type" in result and result["type"] not in VALID_TYPES:
        errors.append(f"Invalid type '{result['type']}' — must be one of {VALID_TYPES}")

    if "timeBlocks" in result and not isinstance(result["timeBlocks"], list):
        errors.append("timeBlocks must be a list")

    if "estimatedHours" in result:
        try:
            float(result["estimatedHours"])
        except (TypeError, ValueError):
            errors.append(f"estimatedHours is not a number: {result['estimatedHours']}")

    return errors


def check_sanity(result: dict) -> list[str]:
    """Check that values are within reasonable ranges."""
    errors = []

    hours = result.get("estimatedHours", 0)
    if isinstance(hours, (int, float)):
        if hours < 0.5:
            errors.append(f"Unreasonably low hours: {hours}")
        if hours > 40:
            errors.append(f"Unreasonably high hours: {hours}")

    blocks = result.get("timeBlocks", [])
    if isinstance(blocks, list) and len(blocks) > 0:
        # Check block hours sum vs total
        block_sum = sum(b.get("hours", 0) for b in blocks if isinstance(b, dict))
        if isinstance(hours, (int, float)) and abs(block_sum - hours) > 0.5:
            errors.append(f"Block hours sum ({block_sum}) != estimatedHours ({hours}), diff={abs(block_sum - hours):.1f}")

        # Check individual block sizes
        for i, b in enumerate(blocks):
            if isinstance(b, dict):
                bh = b.get("hours", 0)
                if isinstance(bh, (int, float)) and bh > 3.0:
                    errors.append(f"Block {i+1} '{b.get('title', '?')}' is {bh}h (max 3.0h)")
                if not b.get("title", "").strip():
                    errors.append(f"Block {i+1} has empty title")

    return errors


def check_golden(result: dict, golden: dict) -> list[str]:
    """Check that the result matches golden file expectations."""
    errors = []

    # Hours within tolerance
    hours = result.get("estimatedHours", 0)
    golden_hours = golden.get("estimatedHours", 0)
    tolerance = golden.get("estimatedHours_tolerance", 3.0)
    if isinstance(hours, (int, float)) and abs(hours - golden_hours) > tolerance:
        errors.append(
            f"Hours drifted from golden: expected {golden_hours} ±{tolerance}, got {hours}"
        )

    # Type match
    if "type" in golden and result.get("type") != golden["type"]:
        errors.append(f"Type mismatch: expected '{golden['type']}', got '{result.get('type')}'")

    # Due date match
    if "dueDate" in golden and result.get("dueDate") != golden["dueDate"]:
        errors.append(
            f"dueDate mismatch: expected '{golden['dueDate']}', got '{result.get('dueDate')}'"
        )

    # skipFromUI match
    if "skipFromUI" in golden and result.get("skipFromUI") != golden["skipFromUI"]:
        errors.append(
            f"skipFromUI mismatch: expected {golden['skipFromUI']}, got {result.get('skipFromUI')}"
        )

    # Block count range
    blocks = result.get("timeBlocks", [])
    if isinstance(blocks, list):
        count = len(blocks)
        min_blocks = golden.get("timeBlocks_count_min")
        max_blocks = golden.get("timeBlocks_count_max")
        if min_blocks is not None and count < min_blocks:
            errors.append(f"Too few timeBlocks: {count} (min {min_blocks})")
        if max_blocks is not None and count > max_blocks:
            errors.append(f"Too many timeBlocks: {count} (max {max_blocks})")

    # Max block hours
    max_bh = golden.get("timeBlocks_hours_max")
    if max_bh is not None and isinstance(blocks, list):
        for i, b in enumerate(blocks):
            if isinstance(b, dict):
                bh = b.get("hours", 0)
                if isinstance(bh, (int, float)) and bh > max_bh:
                    errors.append(f"Block {i+1} exceeds golden max: {bh}h > {max_bh}h")

    return errors


def check_result(result: dict, golden: dict | None = None) -> dict:
    """
    Run all checks and return a summary dict.

    Returns:
        {
            "passed": bool,
            "structural": [...],
            "sanity": [...],
            "golden": [...],
            "total_errors": int
        }
    """
    structural = check_structure(result)
    sanity = check_sanity(result)
    golden_errors = check_golden(result, golden) if golden else []

    total = len(structural) + len(sanity) + len(golden_errors)

    return {
        "passed": total == 0,
        "structural": structural,
        "sanity": sanity,
        "golden": golden_errors,
        "total_errors": total,
    }


def print_report(checks: dict):
    """Print a human-readable PASS/FAIL report."""
    status = "✅ PASSED" if checks["passed"] else "❌ FAILED"
    print(f"\n{'='*50}")
    print(f"  CHECK RESULT: {status}  ({checks['total_errors']} error(s))")
    print(f"{'='*50}")

    for category in ["structural", "sanity", "golden"]:
        errors = checks[category]
        label = category.upper()
        if errors:
            print(f"\n  {label}:")
            for e in errors:
                print(f"    ✗ {e}")
        else:
            print(f"\n  {label}: ✓ all clear")

    print()


def main():
    parser = argparse.ArgumentParser(description="Check an estimation result against golden file")
    parser.add_argument("result_file", help="Path to result.json")
    parser.add_argument("--golden", "-g", help="Path to golden.json (auto-detected if not given)")
    args = parser.parse_args()

    result_path = Path(args.result_file)
    if not result_path.exists():
        print(f"Error: {result_path} not found")
        sys.exit(1)

    with open(result_path) as f:
        data = json.load(f)

    # The actual AI output is nested under "result" in the run's result.json
    result = data.get("result", data)

    # Find golden file
    golden = None
    if args.golden:
        golden_path = Path(args.golden)
    else:
        # Auto-detect: golden.json lives in the assignment root (2 dirs up from run dir)
        golden_path = result_path.parent.parent.parent.parent / "golden.json"

    if golden_path.exists():
        with open(golden_path) as f:
            content = f.read().strip()
            if content:
                golden = json.loads(content)
                print(f"Golden file: {golden_path}")
            else:
                print(f"Golden file exists but is empty: {golden_path}")
    else:
        print(f"No golden file found at {golden_path}")

    # Run checks
    checks = check_result(result, golden)
    print_report(checks)

    sys.exit(0 if checks["passed"] else 1)


if __name__ == "__main__":
    main()
