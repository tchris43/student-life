---
name: manage-users
description: >
  Surface Summit's paying-user state via Supabase MCP. Use when the user types
  "/manage-users" or asks "who's paid?", "any refunds pending?", "what's our
  revenue?", or any variant about user/billing state. Reports paying users with
  contact info, refund-pending users with reason + age, and a revenue snapshot.
  Read-only — never modifies user state.
---

# /manage-users

Quick admin lookup for Summit's paying-user state. Driven by Supabase MCP queries against `public.profiles`, `public.credit_refunds_owed` (if exists), and `auth.users` for emails.

## What to output

Three sections, in this order:

### 1. Revenue snapshot
- Total paid sessions (sum of `total_paid_sessions` across `public.profiles`)
- Estimated revenue (sessions × current per-session price — default $5 unless overridden)
- Number of unique paying users (count where `total_paid_sessions > 0`)
- Number of free-tier-only users (count where `total_paid_sessions = 0`)

### 2. Paying users
Table of users where `total_paid_sessions > 0`. Columns:
- Email (from `auth.users.email` joined on `user_id`)
- `total_paid_sessions`
- `credit_balance` (remaining)
- `updated_at` (most recent activity)

Sort by most recent activity descending.

### 3. Refund-pending users
Read `public.credit_refunds_owed` where `status = 'pending'`. For each:
- Email (joined from `auth.users`)
- Reason (e.g. `a2_synthesis_failed`, `a3_crashed_early`)
- `refund_credits` amount
- Age in days since `created_at`
- ⚠ flag if waiting >3 days

If the `credit_refunds_owed` table doesn't exist yet, say so plainly:
*"Refund table not yet created — refund tracking will surface here once it's migrated. See scoring_tool_call_architecture_pseudocode.md for the planned schema."*

## How to query

Use `mcp__supabase__execute_sql` for each section. Sample queries:

**Revenue snapshot:**
```sql
SELECT
  COALESCE(SUM(total_paid_sessions), 0) AS total_paid_sessions,
  COUNT(*) FILTER (WHERE total_paid_sessions > 0) AS paying_users,
  COUNT(*) FILTER (WHERE total_paid_sessions = 0) AS free_only_users
FROM public.profiles;
```

**Paying users:**
```sql
SELECT u.email, p.total_paid_sessions, p.credit_balance, p.updated_at
FROM public.profiles p
JOIN auth.users u ON u.id = p.user_id
WHERE p.total_paid_sessions > 0
ORDER BY p.updated_at DESC;
```

**Refund-pending (if table exists):**
```sql
SELECT
  u.email,
  r.reason,
  r.refund_credits,
  r.session_id,
  EXTRACT(DAY FROM now() - r.created_at)::int AS days_waiting,
  r.notes
FROM public.credit_refunds_owed r
JOIN auth.users u ON u.id = r.user_id
WHERE r.status = 'pending'
ORDER BY r.created_at ASC;
```

**Defensive query for table existence** (run before the refund query):
```sql
SELECT EXISTS (
  SELECT 1 FROM information_schema.tables
  WHERE table_schema = 'public' AND table_name = 'credit_refunds_owed'
);
```

If false, skip the refund query and emit the placeholder message.

## Output format

Terse markdown — tables for the lists, a 4-line summary at the top. Never run actions that modify state. Don't dump full SQL output unless explicitly asked — present the parsed shape.

If any query fails with a "permission denied" / 42501 error: surface the table name and remind that GRANTs may be needed per `project_supabase_data_api_grant_change` memory (Oct 30, 2026 — new tables need explicit GRANTs).

## What this skill does NOT do

- Does not issue refunds (manual policy for Demo 1; refund via Stripe dashboard + UPDATE refund row to `status='processed'`)
- Does not modify user state
- Does not message users (output is informational; Taylor reaches out manually)
- Does not query Stripe directly — Stripe state is reflected in Supabase via the webhook handler
