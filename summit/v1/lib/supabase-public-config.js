// supabase-public-config.js — which Supabase project the BROWSER signs in to.
//
// Served to every page as /supabase-config.js (a tiny script that sets
// window.SUMMIT_SUPABASE). Before this existed, 26 pages each carried production's
// URL + anon key typed in, so a second environment (staging) signed its users in to
// PRODUCTION's auth while its server checked tokens against staging's — every
// authed call came back "please sign in".
//
// The browser and the server must name the SAME project. This reads the server's own
// SUPABASE_URL, so they cannot drift apart.
//
// The anon key is public by design (it ships in every Supabase browser bundle); it is
// not a secret, which is why production's pair can live here as the fallback.

const PROD_URL = 'https://fqrbvnmkwabruuxeeyge.supabase.co';
const PROD_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZxcmJ2bm1rd2FicnV1eGVleWdlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc1MTcyOTYsImV4cCI6MjA5MzA5MzI5Nn0.Bc3wkuNdIx6AI32ez8VzJLMQVjYOG-ATkDZ0ADPpqK8';

function projectRef(url) {
  try { return new URL(url).hostname.split('.')[0]; } catch { return null; }
}

// Returns { url, anonKey, ref } or { error }.
//
// - SUPABASE_URL unset (tests, the gate) or production's → production's pair. This is
//   exactly what every page did before, so production and the test suite are unchanged.
// - SUPABASE_URL is some OTHER project → SUPABASE_ANON_KEY is required.
//   AUDIT: never fall back to production's key for a non-production URL. That pairing is
//   the original bug in a new costume: the page would sign in to one project while the
//   server trusts another. A missing key is an error the page shows, not a guess.
// True only for a key that is SAFE to hand every visitor: a legacy JWT whose role is
// `anon`, or a new-format publishable key. Anything else — a service_role JWT, an
// sb_secret_ key, garbage — is refused.
// AUDIT: this is the guard that stops a pasted service-role key from shipping to every
// browser, where it would bypass row-level security for anyone who opened a page.
function isPublicAnonKey(key) {
  if (key.startsWith('sb_publishable_')) return true;
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return payload.role === 'anon';
  } catch { return false; }
}

function resolvePublicSupabaseConfig(env = process.env) {
  const envUrl = (env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const envKey = (env.SUPABASE_ANON_KEY || '').trim();

  // Production ALWAYS gets its known key, whatever SUPABASE_ANON_KEY says — the pages
  // shipped exactly this pair before, and an unvetted env value must not replace it.
  if (!envUrl || envUrl === PROD_URL) {
    return { url: PROD_URL, anonKey: PROD_ANON_KEY, ref: projectRef(PROD_URL) };
  }
  if (!envKey) {
    return { error: `SUPABASE_URL points at ${projectRef(envUrl)} but SUPABASE_ANON_KEY is not set` };
  }
  if (!isPublicAnonKey(envKey)) {
    return { error: 'SUPABASE_ANON_KEY is not a public anon/publishable key — refusing to send it to browsers' };
  }
  return { url: envUrl, anonKey: envKey, ref: projectRef(envUrl) };
}

// The body of /supabase-config.js. On error the page gets null plus a console error,
// and createClient() then throws "supabaseUrl is required" — loud, never a silent
// sign-in to the wrong project.
function renderSupabaseConfigScript(env = process.env) {
  const cfg = resolvePublicSupabaseConfig(env);
  if (cfg.error) {
    return `window.SUMMIT_SUPABASE = null;\nconsole.error(${JSON.stringify('[supabase-config] ' + cfg.error)});\n`;
  }
  return `window.SUMMIT_SUPABASE = ${JSON.stringify(cfg)};\n`;
}

module.exports = { resolvePublicSupabaseConfig, renderSupabaseConfigScript, PROD_URL, PROD_ANON_KEY };
