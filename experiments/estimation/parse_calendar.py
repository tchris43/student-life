import re
import os
from datetime import datetime

def clean_html(html_content):
    if not html_content:
        return ""
    # Strip <style> and <script> tags and their contents
    html_content = re.sub(r'<(style|script).*?>.*?</\1>', '', html_content, flags=re.DOTALL | re.IGNORECASE)
    # Strip <link> and other single tags
    html_content = re.sub(r'<(link|meta|br|hr).*?>', '', html_content, flags=re.IGNORECASE)
    
    # Strip all remaining tags
    clean = re.compile('<.*?>')
    text = re.sub(clean, '', html_content)
    
    # Decode some common HTML entities
    text = text.replace('&nbsp;', ' ').replace('&amp;', '&').replace('&lt;', '<').replace('&gt;', '>')
    
    # Clean up whitespace
    lines = (line.strip() for line in text.splitlines())
    return '\n'.join(line for line in lines if line)

def parse_ics(file_path):
    with open(file_path, 'r', encoding='utf-8') as f:
        content = f.read()

    # Split by VEVENT
    events = re.findall(r'BEGIN:VEVENT.*?END:VEVENT', content, re.DOTALL)
    
    parsed_data = {}

    for event in events:
        # Extract Summary
        summary_match = re.search(r'SUMMARY:(.*)', event)
        summary = summary_match.group(1).strip() if summary_match else "Unknown"
        
        # Extract Course Code from Summary (e.g., [C S 260])
        course_match = re.search(r'\[(.*?)\]', summary)
        course = course_match.group(1).strip() if course_match else "General"
        
        # Extract Date - handle any number of VALUE=DATE or other parameters
        date_match = re.search(r'DTSTART(?:;.*?)*:(\d{8})', event)
            
        date_str = date_match.group(1) if date_match else "Unknown"
        formatted_date = "Unknown"
        if date_str != "Unknown":
            try:
                formatted_date = datetime.strptime(date_str, '%Y%m%d').strftime('%Y-%m-%d')
            except:
                formatted_date = date_str

        # Extract Description (HTML)
        # In ICS, descriptions can be spread across multiple folded lines.
        # Everything after X-ALT-DESC;FMTTYPE=text/html: until the next field or END:VEVENT
        desc_match = re.search(r'X-ALT-DESC;FMTTYPE=text/html:(.*?)(?=\r?\n[A-Z-]*[:;]|$)', event, re.DOTALL)
        raw_desc = desc_match.group(1).strip() if desc_match else ""
        
        # Clean up folded lines: in ICS, a newline followed by a space means a continuation
        raw_desc = re.sub(r'\r?\n ', '', raw_desc)
        # Also clean up escaped commas and other ICS escapes
        raw_desc = raw_desc.replace('\\,', ',').replace('\\;', ';').replace('\\n', '\n')
        
        clean_desc = clean_html(raw_desc)
        # Limit description size to keep token count low
        if len(clean_desc) > 300:
            clean_desc = clean_desc[:300] + "..."

        if course not in parsed_data:
            parsed_data[course] = []
        
        parsed_data[course].append({
            "title": re.sub(r'\s*\[.*?\]', '', summary).strip(), # Strip course code from title
            "date": formatted_date,
            "description": clean_desc
        })

    return parsed_data

def save_to_markdown(data, output_dir):
    if not os.path.exists(output_dir):
        os.makedirs(output_dir)

    for course, events in data.items():
        # Sanitize filename
        safe_course = re.sub(r'[^a-zA-Z0-9]', '_', course)
        file_path = os.path.join(output_dir, f"{safe_course}_calendar.md")
        
        # Sort events by date
        events.sort(key=lambda x: x['date'])

        with open(file_path, 'w', encoding='utf-8') as f:
            f.write(f"# {course} Calendar Context\n\n")
            for event in events:
                f.write(f"## {event['title']}\n")
                f.write(f"- **Due Date:** {event['date']}\n")
                if event['description']:
                    f.write(f"- **Details:** {event['description']}\n")
                f.write("\n")
        print(f"Generated: {file_path}")

if __name__ == "__main__":
    ics_file = r"c:\Users\taych\projects\student-life\experiments\estimation\canvas.ics"
    output_directory = r"c:\Users\taych\projects\student-life\experiments\estimation\course_calendars"
    
    if os.path.exists(ics_file):
        print(f"Parsing {ics_file}...")
        parsed_events = parse_ics(ics_file)
        save_to_markdown(parsed_events, output_directory)
    else:
        print(f"Error: {ics_file} not found.")
