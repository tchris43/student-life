# Momentum Estimator Worker

Cloudflare Worker that proxies Gemini calls from the Momentum extension. Holds the Gemini API key server-side and gates access with a shared token header.

**Scope: Option A.** Extension still owns the prompt template and sends the full Gemini request body. This Worker is a thin authenticated proxy. Option B (Worker owns prompt template) is deferred.

## One-time setup

1. Install wrangler globally:
   ```bash
   npm install -g wrangler
   ```
2. Log in to Cloudflare:
   ```bash
   wrangler login
   ```
3. From this directory (`upShift/v1_dev/worker/`), set secrets:
   ```bash
   wrangler secret put GEMINI_API_KEY
   # paste: AIzaSyAkJd-FWKvA2utk1xPcVLnZydHBc8FktmM (or rotate to a new key — recommended)

   wrangler secret put MOMENTUM_CLIENT_TOKEN
   # paste a long random string, e.g. generated with: openssl rand -hex 32
   ```

## Deploy

```bash
wrangler deploy
```

Output gives you the deployed URL, e.g. `https://momentum-estimator.<your-subdomain>.workers.dev`.

## Wire up the extension

After deploy, update two things in the extension:

1. **`extension/estimator.js`** — replace `GEMINI_URL` with your Worker URL and add the client token. Remove `GEMINI_API_KEY`.
2. **`extension/manifest.json`** — replace the `generativelanguage.googleapis.com` host permission with your Worker URL.

## Rotate the old Gemini key

The current key (`AIzaSyAkJd-FWKvA2utk1xPcVLnZydHBc8FktmM`) has been in a public-ish location (the extension) and should be assumed compromised. After the Worker is live:

1. Generate a new key in Google AI Studio.
2. `wrangler secret put GEMINI_API_KEY` with the new key.
3. Revoke the old key.

## Testing

```bash
curl -X POST https://<your-worker-url> \
  -H "Content-Type: application/json" \
  -H "X-Momentum-Client: <your-token>" \
  -d '{"contents":[{"parts":[{"text":"Say hi in one word."}]}]}'
```

Without the header → 403. Wrong token → 403. Valid → Gemini response forwarded.

## Future (Option B)

When ready to enforce "time estimates only," move these from `extension/estimator.js` into the Worker:
- `PROMPT_TEMPLATE`
- `responseSchema`
- `CALIBRATION_BY_ARCHETYPE` + `getCalibrationText()`
- `assembleBatchPrompt()`

Change the request contract to accept `{ courseName, syllabusText, archetype, batch }` instead of a raw Gemini body. Extension sends structured data only; Worker builds the prompt.
