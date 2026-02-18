import json
import re
import sys
from pathlib import Path
import requests

# Re-use logic from ls_scraper
ROOT = Path(__file__).parent.parent.parent
COOKIE_FILE = ROOT / "scraper" / "cookies.txt"
if not COOKIE_FILE.exists():
    print("Missing cookies.txt")
    sys.exit(1)
COOKIES = COOKIE_FILE.read_text().strip()

BASE = "https://learningsuite.byu.edu"
SESSION = requests.Session()
SESSION.headers.update({
    "Cookie": COOKIES,
    "User-Agent": "Mozilla/5.0",
    "Connection": "close",
    "Accept": "text/html",
})

def fetch(url):
    resp = SESSION.get(url, timeout=(5, 30), allow_redirects=False)
    resp.raise_for_status()
    return resp.text

def get_courses():
    print(f"Fetching base URL: {BASE}")
    html = fetch(BASE)
    m = re.search(r'location\.href\s*=\s*".*?\.([A-Za-z0-9]{4})"', html)
    if not m:
        print("   Warning: Could not find subsession ID in splash page.")
        # Try to find it in the HTML anyway or check if we are already on a course page
        debug_path = Path(__file__).parent / "debug_splash.html"
        debug_path.write_text(html, encoding="utf-8")
        print(f"   [DEBUG] Saved splash HTML to {debug_path}")
        return []
        
    subsession = m.group(1)
    print(f"   Subsession ID: {subsession}")
    
    top_url = f"{BASE}/.{subsession}/student/top"
    print(f"   Fetching Top Page: {top_url}")
    html = fetch(top_url)
    courses = []
    # Refined regex for course links
    course_regex = r'href="\.(?P<sub>[A-Za-z0-9]{4})/cid-(?P<cid>[A-Za-z0-9_-]{12})/student/(?P<tab>[^"]*)"[^>]*>(?P<name>[\s\S]*?)</a>'
    for m in re.finditer(course_regex, html):
        sub, cid, name = m.group('sub'), m.group('cid'), m.group('name')
        name = re.sub(r"<[^>]+>", "", name).strip()
        if len(name) > 2 and cid not in [c['courseID'] for c in courses]:
            print(f"   Found Course: {name} ({cid})")
            courses.append({"courseID": cid, "subsession": sub, "name": name})
    
    if not courses:
        print("   Warning: No courses found on Top Page.")
        debug_path = Path(__file__).parent / "debug_top_page.html"
        debug_path.write_text(html, encoding="utf-8")
        print(f"   [DEBUG] Saved Top Page HTML to {debug_path}")

    return courses

def discover_resources(course):
    dashboard_url = f"{BASE}/.{course['subsession']}/cid-{course['courseID']}/student/home/dashboard"
    print(f"   Crawling Dashboard: {dashboard_url}")
    try:
        html = fetch(dashboard_url)
        # Debug: Save Dashboard HTML to inspect
        debug_path = (Path(__file__).parent / f"debug_ls_dashboard_{course['courseID']}.html").resolve()
        debug_path.write_text(html, encoding="utf-8")
        print(f"      [DEBUG] Saved Dashboard HTML (Length: {len(html)})")
        
        # Look for all links within this course's scope
        links = []
        found_tabs = []
        
        # Regex to find links inside the course
        tab_regex = rf'href="(\.\w+/cid-{course["courseID"]}/student/([^"/]+)[^"]*)"[^>]*>([\s\S]*?)</a>'
        for m in re.finditer(tab_regex, html):
            full_href, tab_name, tab_text = m.group(1), m.group(2), re.sub(r"<[^>]+>", "", m.group(3)).strip()
            if tab_name not in [t[0] for t in found_tabs]:
                found_tabs.append((tab_name, tab_text, full_href))

        print(f"   Tabs found: {', '.join([f'{t[1]} ({t[0]})' for t in found_tabs])}")
        
        # Now try to fetch promising tabs for resources
        # 'pages' is often the name for the 'Content' tab in LS
        resource_tab_names = ['content', 'materials', 'learningpath', 'path', 'pages', 'syllabus', 'dashboard', 'assignments']
        target_tabs = [t for t in found_tabs if t[0] in resource_tab_names]
        
        # Add explicit dashboard and assignments check if not in found_tabs
        if 'dashboard' not in [t[0] for t in target_tabs]:
             target_tabs.append(('dashboard', 'Dashboard', f".{course['subsession']}/cid-{course['courseID']}/student/home/dashboard"))
        if 'assignments' not in [t[0] for t in target_tabs]:
             target_tabs.append(('assignments', 'Assignments', f".{course['subsession']}/cid-{course['courseID']}/student/home/assignments"))

        for resource_tab in target_tabs:
            target_url = f"{BASE}/{resource_tab[2]}"
            print(f"   Targeting Tab: {resource_tab[1]} ({resource_tab[0]}) -> {target_url}")
            try:
                html = fetch(target_url)
                
                # Debug: Save HTML to inspect
                safe_name = resource_tab[0].replace("/", "_")
                debug_path = (Path(__file__).parent / f"debug_ls_{safe_name}_{course['courseID']}.html").resolve()
                debug_path.write_text(html, encoding="utf-8")
                
                # 1. Traditional <a> link extraction
                for m in re.finditer(r'href=["\']([^"\']+)["\'][^>]*>([\s\S]*?)</a>', html):
                    href, text = m.group(1), re.sub(r"<[^>]+>", "", m.group(2)).strip()
                    is_file = "download" in href.lower() or any(ext in href.lower() for ext in ['.pdf', '.ppt', '.doc', '.docx', '.zip'])
                    is_external = "drive.google.com" in href or "dropbox.com" in href
                    if is_file or is_external:
                        url = href if href.startswith("http") else f"{BASE}{href}"
                        if url not in [l['url'] for l in links]:
                            links.append({"name": text or "Untitled Resource", "url": url, "source": resource_tab[1]})

                # 2. JSON 'let' block extraction (for dynamic Content/Assignments)
                # Matches: let assignments = [...]; or let pathUnits = [...];
                for m in re.finditer(r'let\s+(\w+)\s*=\s*(\[[\s\S]*?\]);', html):
                    var_name, var_json = m.group(1), m.group(2)
                    try:
                        data = json.loads(var_json)
                        # Helper to find URLs in nested dicts/lists
                        def find_urls(obj):
                            if isinstance(obj, str):
                                # Look for URLs in the string
                                for match in re.finditer(r'https?://[^\s"\'<>]+', obj):
                                    u = match.group(0).rstrip('.,;)')
                                    if any(ext in u.lower() for ext in ['.pdf', '.ppt', '.doc', '.docx']) or "drive.google.com" in u:
                                        if u not in [l['url'] for l in links]:
                                            links.append({"name": f"Link in {var_name}", "url": u, "source": f"{resource_tab[1]} ({var_name})"})
                            elif isinstance(obj, dict):
                                for v in obj.values(): find_urls(v)
                            elif isinstance(obj, list):
                                for i in obj: find_urls(i)
                        
                        find_urls(data)
                    except:
                        pass # Not valid JSON or too complex
            except Exception as e:
                print(f"      Error fetching tab {resource_tab[0]}: {e}")
        
        if not links:
            print("   No obvious resources found in discovered tabs.")
        
        return links
    except Exception as e:
        print(f"   Error fetching content: {e}")
        return []

def main():
    print("Starting LS Resource Discovery Experiment...")
    courses = get_courses()
    
    catalog = []
    for c in courses:
        print(f"\nCataloging: {c['name']} ({c['courseID']})")
        resources = discover_resources(c)
        print(f"   Found {len(resources)} target resources.")
        catalog.append({
            "course": c['name'],
            "courseID": c['courseID'],
            "resources": resources
        })
    
    out_path = Path(__file__).parent / "ls_catalog.json"
    out_path.write_text(json.dumps(catalog, indent=2), encoding="utf-8")
    print(f"\nCreated: {out_path}")

if __name__ == "__main__":
    main()
