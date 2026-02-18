# Canvas Scraper Debugging Log

## 1. Authentication (Cookies vs. Headers)
- **Browser**: Uses `credentials: 'include'` to piggyback on existing session cookies.
- **Node.js**: Requires manually setting the `Cookie` header.
- **Tokens Needed**:
  - `canvas_session`: The main identity token.
  - `_csrf_token`: Required for `x-requested-with: XMLHttpRequest` requests.

## 2. API Quirks
- **JSON Hijacking Protection**: Canvas API responses often start with `while(1);`.
  - **Reason**: Prevents malicious sites from loading the JSON via `<script>` tags and stealing data.
  - **Fix**: Must strip this prefix before parsing: `text.replace(/^while\(1\);/, '')`.

- **Pagination**:
  - Default `per_page` is 10.
  - We use `per_page=50`.
  - Link headers provide next page URLs: `<url>; rel="next"`.

## 3. Common Errors
- **401 Unauthorized**:
  - Check `_csrf_token` value. It should be a long string, NOT usage of `byu.instructure.com` directly.
  - Cookies must be semicolon-separated: `key=value; key=value`.

## 4. Query Parameters
- **Arrays**: Canvas expects array parameters as repeated keys: `include[]=assignments&include[]=submission`.
  - **DO NOT** use `new URLSearchParams({ 'include[]': [...] })` because it encodes commas.
  - **DO** use `params.append('include[]', 'value')` for each item.
  - If you mess this up, Canvas silently ignores the parameter (e.g., returns groups but without assignments).

## 5. HTML Cleaning for AI
- **Syllabus/Descriptions**: Returned as dense HTML. AI models handle "clean" text much better (less noise, lower tokens).
- **Dual Environment**: The `cleanHTML` utility uses:
  - **Browser**: `document.createElement('div')` for robust parsing.
  - **Node.js**: Regex fallbacks for local testing.
- **Normalization**: Be sure to handle `&nbsp;`, `<br>`, and duplicate newlines to keep the text compact.
