/**
 * Momentum estimator Worker — Option A proxy.
 *
 * Responsibility: hold the Gemini API key server-side and forward requests
 * from the Momentum extension. The extension still owns the prompt template;
 * this Worker only adds auth (shared header check) and key injection.
 *
 * Future (Option B): move the prompt template here so the Worker rejects
 * anything that isn't a time-estimate-shaped request. Not yet.
 */

const GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

// AUDIT: Hardcoded model. If Momentum switches models, change here AND in
// estimator.js — they must stay in sync so the extension knows what to expect.

export default {
    async fetch(request, env) {
        if (request.method === 'OPTIONS') return cors(new Response(null, { status: 204 }));
        if (request.method !== 'POST') return cors(json({ error: 'method not allowed' }, 405));

        const clientToken = request.headers.get('X-Momentum-Client');
        if (!clientToken || clientToken !== env.MOMENTUM_CLIENT_TOKEN) {
            return cors(json({ error: 'forbidden' }, 403));
        }

        // AUDIT: Body is forwarded as-is to Gemini. In Option A this is intentional
        // (extension owns the prompt). In Option B this changes — the Worker will
        // build the prompt itself from structured assignment data.
        let body;
        try {
            body = await request.json();
        } catch {
            return cors(json({ error: 'invalid JSON body' }, 400));
        }

        const geminiResp = await fetch(`${GEMINI_URL}?key=${env.GEMINI_API_KEY}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });

        // AUDIT: Forward Gemini status + body verbatim (minus the URL key).
        // If Gemini ever echoes the key in errors, this would leak it — current
        // Gemini error format does not, but revisit if the API changes.
        const respText = await geminiResp.text();
        return cors(new Response(respText, {
            status: geminiResp.status,
            headers: { 'Content-Type': geminiResp.headers.get('Content-Type') || 'application/json' },
        }));
    },
};

function json(obj, status = 200) {
    return new Response(JSON.stringify(obj), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

function cors(response) {
    // AUDIT: '*' origin is fine for an extension service-worker proxy — the token
    // header is the real gate. If this Worker ever serves a browser page directly,
    // tighten to the specific extension origin.
    response.headers.set('Access-Control-Allow-Origin', '*');
    response.headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    response.headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Momentum-Client');
    return response;
}
