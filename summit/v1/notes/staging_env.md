# Staging environment variables (Render → summit-staging → Environment)

**No secret values live in this file** — only names and where each value comes from.
Open production's Render service → Environment in a second tab and work down the list.

Staging Supabase project ref: `omtuezwefqknkeucvdta`.

---

## 1. COPY from production, unchanged

Staging must run the same settings production does — that is its whole job.

- `ANTHROPIC_API_KEY` — or a separate key, if staging's spend should be tracked apart.
  It costs real money either way.
- `NODE_ENV`
- Every model setting: `MODEL` and anything ending in `_MODEL`, plus `AGENT4_EFFORT`
- **Every feature flag** — anything ending in `_ENABLED` — with production's exact value.
  A flag that is on in prod and off on staging means staging is testing a different
  product. **Exception: `REPLAY_WORKER_ENABLED`, see section 3.**
- Tuning values if production sets them: `SUBSCRIPTION_SPEND_CAP_USD`,
  `INTEREST_CREDITS_GRANT`, `DECOMPOSE_IDLE_TIMEOUT_MS`, `PROBE_CARVE_SPLIT_CONCURRENCY`,
  `LEAF_TRIAGE_MODE`, `SENTRY_DSN`

## 2. CHANGE for staging

| Variable | Staging value |
|---|---|
| `SUPABASE_URL` | `https://omtuezwefqknkeucvdta.supabase.co` |
| `SUPABASE_SERVICE_KEY` | Staging project → Project Settings → API Keys → the **service_role / secret** key |
| `SUPABASE_ANON_KEY` | Staging's **anon** key (public by design; the sync script sets it). Without it every page refuses to sign in — the browser must sign in to the same project the server checks (risk register L20) |
| `ADMIN_PASSWORD`, `OPS_PASSWORD`, `DRAFT_PASSWORD` | New values, different from production (only set the ones production sets) |
| `PUBLIC_URL`, `ALLOWED_ORIGIN` | The staging web address, e.g. `https://summit-staging-xxxx.onrender.com` (only if production sets them) |
| `SENTRY_ENVIRONMENT` | `staging` — **new**, production doesn't have it. Tags staging errors so they can be told apart from the pilot's. |
| `STRIPE_SECRET_KEY` | Stripe dashboard → **Test mode** toggle on → Developers → API keys → `sk_test_...` |
| `STRIPE_PRICE_SUBSCRIPTION` | The price ID of the subscription product **in test mode** (test mode has its own products — create a matching one if none exists) |
| `STRIPE_WEBHOOK_SECRET` | Test mode → Developers → Webhooks → add endpoint `https://<staging address>/api/stripe/webhook`, same events as the live webhook → its signing secret `whsec_...` |

## 3. LEAVE OUT — do not set these on staging

| Variable | Why |
|---|---|
| `GITHUB_TOKEN`, `GITHUB_OWNER`, `GITHUB_REPO` | Publishing a prompt from staging would commit it to the real repo. |
| `SUPABASE_TODOS_URL`, `SUPABASE_TODOS_SERVICE_KEY`, `REPLAY_WORKER_ENABLED` | The replay worker would poll the same queue as production and run every replay twice — double the API spend, duplicate results. |
| `RESEND_API_KEY`, `SIGNUP_ALERT_EMAIL`, `OPS_ALERT_EMAIL`, `FEEDBACK_ALERT_EMAIL`, `SIGNUP_ALERT_FROM` | Staging would email your real inbox on every test signup and error. Unset = emails off (the code no-ops). |
| `DISCORD_INTEREST_WEBHOOK_URL` | Would post test signups to the real channel. |
| `SUMMIT_TEST_AUTH`, `PAYWALL_DISABLED`, `TEST_MOCK_ANTHROPIC`, `FORCE_A2_THROW`, `FORCE_A2_FAIL`, `LEGAL_REACCEPT_DISABLED` | Test-only switches. Staging runs the real thing. |
| `PORT`, `RENDER*` | Render sets these itself. |

---

## After saving

Render redeploys by itself. Then Supabase Auth on staging (step 5 of
`testing_system_setup.md`): Staging project → Authentication → URL Configuration →
Site URL = the staging address, and add `<staging address>/**` to Redirect URLs.

AUDIT: Sentry alert rules still fire on staging errors unless each rule filters to
`environment:production`. Check the rules once staging starts sending.
AUDIT: a variable added to production later must be added here too, or staging
quietly stops matching.
