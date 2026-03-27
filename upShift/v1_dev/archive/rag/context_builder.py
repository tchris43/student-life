"""
rag/context_builder.py
Parses the structured JSON output from the Canvas/LS scraper and formats it 
into the context strings expected by the Gemini estimation prompt template.
"""

import json
from pathlib import Path

def extract_course_context(scraper_json_path: Path) -> dict:
    """
    Reads the scraper JSON file and returns the course name, syllabus text, 
    and a list of assignments with their full rubric context.
    """
    with open(scraper_json_path, 'r', encoding='utf-8') as f:
        data = json.load(f)

    course_name = data.get("course", data.get("courseName", "Unknown Course"))
    
    # Extract syllabus
    syllabus = data.get("syllabus", {})
    syllabus_text = syllabus.get("text", "")
    if not syllabus_text and syllabus.get("isLinkOnly") and syllabus.get("links"):
        syllabus_text = f"Syllabus link: {syllabus['links'][0].get('url')}"
        
    # Fallback to direct text if Michael's LS scraper returns a different structure
    if not syllabus and "syllabusText" in data:
        syllabus_text = data.get("syllabusText", "")
        
    # Extract assignments
    assignments = []
    
    for a in data.get("assignments", []):
        title = a.get("name", "Unknown Assignment")
        due_date = a.get("dueDate", "")
        if due_date and "T" in due_date:
            due_date = due_date.split("T")[0] # Just the date
            
        desc = a.get("description", "").strip()
        
        # Build rubric context
        parts = []
        if desc:
            parts.append(f"### Description from Canvas:\n{desc}\n")
            
        rubric = a.get("rubric")
        if rubric:
            parts.append("### Grading Rubric:")
            parts.append(f"Title: {rubric.get('title', 'N/A')} (Total Points: {rubric.get('pointsPossible', 0)})")
            for crit in rubric.get("criteria", []):
                parts.append(f"- {crit.get('description')} ({crit.get('points')} pts)")
                
        full_details = "\n".join(parts)
        
        assignments.append({
            "title": title,
            "due_date": due_date,
            "details": full_details,
            "type": a.get("type", []), # online_url, etc.
        })
        
    # Generate a synthesized calendar text (for the LLM to understand the rhythm of the course)
    # Provide a high-level list of all assignments and due dates
    calendar_lines = ["# Course Calendar Overview"]
    for a in assignments:
        calendar_lines.append(f"- **{a['title']}** (Due: {a['due_date'] or 'No Date'})")
    calendar_text = "\n".join(calendar_lines)
        
    return {
        "course_name": course_name,
        "syllabus_text": syllabus_text,
        "calendar_text": calendar_text,
        "assignments": assignments
    }
