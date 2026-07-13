# Canvas LTI — Technical Feasibility (Taylor's half of #82)

*Taylor's technical half of shared_todos #82, companion to Scott's `canvas_lti_findings_2026-07-03.md`. Researched + spiked by Claude with Taylor, 2026-07-06.*

## Bottom line

**Feasible. ~1 week AI-assisted for a single-course pilot — and the lift is NOT the LTI protocol.** The protocol mechanics (OIDC login, id_token JWT/JWKS verification, NRPS, AGS) are a solved problem (`ltijs` handles them; a from-scratch spike proved the launch in ~200 lines). The real work is the **identity/session bridge**: LTI's auth paradigm collides with Summit's current one.

**Recommendation: capture this and hold.** The only piece worth doing before there's a real pilot prof + the BYU infosec review in motion is a de-risking spike — and the launch half of that is already done (see below). Revisit the full build when Canvas is actually on deck. *(Gated on BYU review anyway; outside Tier-1 July work.)*

## The core mismatch (the hard part)

- **Summit today:** SPA + Supabase Auth. A JWT bearer token obtained *client-side* via `supabase.auth.getSession()`, sent in the `Authorization` header, validated server-side by `supabase.auth.getUser()` → `req.user_id` (`server.js:110-176`).
- **LTI launch:** Canvas does a *server-side* POST of a signed `id_token` into an **iframe**; the session is a **cookie**, not a bearer token; identity is a Canvas user (`iss` + `sub`), not a Supabase user.
- So none of the existing API routes authenticate an LTI-launched user out of the box. You must bridge Canvas identity → a Summit session. The **iframe** makes it worse: cross-site cookies need `SameSite=None; Secure`, and a client-side Supabase session inside a third-party iframe hits browser storage-partitioning (Safari/Chrome) — which likely rules out the "just mint a Supabase session" approach.

### Identity-bridge options
- **(A) Mint a Supabase session per LTI user.** Reuses every existing route, but the iframe third-party-cookie problem probably breaks it, and Supabase doesn't natively trust an arbitrary external OIDC IdP.
- **(B) Parallel `ltijs` cookie-session; teach the auth middleware to also accept it.** More auth code paths, but decouples from Supabase's session machinery and handles the `SameSite=None` cookie server-side. **← recommended.**
- **(C) Register Canvas as a Supabase OIDC provider.** Would collapse the bridge, but LTI's platform-initiated launch isn't a standard Auth-Code flow to Supabase — low confidence it fits. Needs a spike.

## What maps cleanly (low risk)

- **NRPS → `course_enrollments`** — real Canvas roster replaces join codes; direct reuse for probe cohort gating (#35). Model already exists (`migrations/016_courses_and_enrollments.sql`).
- **AGS → completion tracking (#34)** — post scores to the Canvas gradebook line item.
- **Multi-tenancy** — additive migration: a **platform registry** (issuer / client_id / deployment_id / auth+token+JWKS URLs) + a `context_id → course` map + an `(issuer, sub) → user` map. Existing `courses` / `course_enrollments` stay untouched (nullable LTI columns). Multi-institution = multiple registered platforms.

## Spike result (2026-07-06) — the launch half is proven

Location: `summit/v1/spikes/lti/` (throwaway, NOT wired into the app; deps: express + jose only). Simulates "Canvas" locally end-to-end, so it runs headless — no ngrok, no Mongo, no Canvas account. `npm run spike`:

```
[PASS] valid instructor launch validates — role=Instructor
       user_key=https://canvas.instructure.com::canvas-user-777
       course_key=https://canvas.instructure.com::dep-1::course-econ101
[PASS] tampered id_token is rejected      (status=401)
[PASS] forged state is rejected           (status=401)
[PASS] nonce mismatch is rejected         (status=401)
```

It proves: OIDC login initiation, `id_token` signature verification against the platform JWKS, `state` + `nonce` anti-replay, `iss`/`aud`/`exp`/message-type validation, claim extraction, and the **identity-bridge mapping stub** (Canvas `iss`+`sub`+role+context → Summit user/course keys — option B).

**What the spike does NOT prove** (the remaining unknown): the third-party-**iframe cookie** behaviour. That needs a real browser + a real Canvas embed, and it's exactly where option A could fail and where option B earns its place. That is the first thing a real spike against an Instructure sandbox should test.

## Effort (AI-assisted)

| Piece | Est. | Notes |
|---|---|---|
| Launch (OIDC/JWT/JWKS) | ~0.5–1 day | **already spiked**; `ltijs` in the real build |
| Identity bridge + iframe cookies | ~1–2 days | the uncertain part; the real risk |
| NRPS → enrollments | ~1 day | once launch works |
| AGS → completion | ~1 day | once launch works |
| Multi-tenancy schema + platform registry | ~0.5–1 day | additive migration |

**Single-course pilot ≈ 1 week**, risk concentrated in the bridge, not the protocol.

## Library + dev loop

- **Use `ltijs`** for the real build (handles OIDC/JWT/JWKS/nonce/NRPS/AGS/Deep-Linking + platform registration + the `SameSite=None` cookie). Don't hand-roll. **Caveat:** ltijs defaults to MongoDB; its Postgres plugin is less battle-tested and wants its own tables on the Supabase PG — a storage decision to make.
- **Dev loop:** free Instructure sandbox + an LTI 1.3 Developer Key (paste Summit's OIDC-login / launch / JWKS URLs → get client_id + deployment_id) + an HTTPS tunnel (ngrok) or Render staging, since Canvas must reach Summit's endpoints.

## Decisions (for when this is picked back up)

1. **Identity bridge: A / B / C** → rec **B**; confirm with an iframe-cookie spike against a sandbox.
2. **ltijs vs hand-roll** → rec **ltijs**.
3. **ltijs storage** → Postgres plugin on Supabase vs a separate store.
4. **Sequencing** → launch spike is done; build NRPS/AGS/tenancy only when a pilot prof + the BYU review path are real.

## Status

**⏸ REVISIT LATER.** Feasibility established, launch mechanics proven. Not building further pre-July — gated on a real Canvas pilot + BYU infosec/privacy review (Scott's institutional half, `canvas_team@byu.edu`). Pick back up when a prof + the review path materialize.
