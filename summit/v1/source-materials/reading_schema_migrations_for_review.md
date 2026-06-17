# Reading Schema Migrations for Review — A Beginner's Decoder

*Companion to `ai_assisted_dev_sprints.md`. That doc says schema migrations are a top-priority **boundary** to review (§3 human-mandatory lane, §6 Phase 2). This doc is the missing piece: HOW to actually read one when you don't have the muscle yet. Worked against your real `migrations/028_probe_v2.sql`.*

---

## 0. The mental reframe (read this first)

A migration is **not** "some SQL." It's a **change to the shape of your data** — and unlike code, the data is *already there and real*. If you delete a column, the data in it is gone. If you add a `NOT NULL` constraint, every existing row that violates it makes the migration **fail halfway**, leaving the DB in a weird half-applied state.

So the question you're reviewing for is never "is this SQL valid." Postgres checks that. The question is:

> **"What happens to the real rows already in the table when this runs — and does the running app keep working the whole time?"**

That's the intent-vs-behavior gap the sprints doc says only *you* can catch. The SQL can be perfect and the *decision* still wrong.

---

## 1. The four things every migration statement does

Strip any migration down and every line is doing one of four things. Learn to label each line as you read:

| Verb | What it does | Risk level |
|---|---|---|
| **`CREATE TABLE`** | Makes a brand-new table | **Low** — nothing existed before, nothing to break |
| **`ALTER TABLE ... ADD COLUMN`** | Adds a column to an existing table | **Low–medium** — safe IF nullable / has default |
| **`ALTER TABLE ... DROP / ALTER COLUMN`** | Removes or changes an existing column | **HIGH** — touches real data, can break old code |
| **`ADD CONSTRAINT` / `CHECK`** | Adds a rule existing rows must obey | **HIGH** — fails if any current row violates it |

**First pass on any migration: just classify every statement into this table.** All `CREATE` and `ADD COLUMN`? Relax — it's *additive*, the safe kind. Any `DROP` or `ALTER COLUMN` or new `CHECK` on a populated table? Slow down, that's where the blast radius lives.

> Migration 028 is **entirely additive** — `ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, and constraints it `DROP`s-then-re-adds (more on that trick in §5). The header even says so: *"Additive."* That single word is a bug-likelihood verdict — it tells you the high-risk category isn't present. Verify the claim is true (it is), then spend your attention elsewhere.

---

## 2. Reading a column definition (the atom)

Every column is: **`name  type  [constraints]  [default]`**. Read them in that order. Example from your file:

```sql
probe_completion text CHECK (probe_completion IN ('complete', 'incomplete'))
```

- **`probe_completion`** — the name. What does it hold? (A status string.)
- **`text`** — the **type**. The kind of data allowed. (See §3.)
- **`CHECK (...)`** — a **constraint**. A rule the value must satisfy.

### The types you'll actually see in your schema

| Type | Holds | Note for review |
|---|---|---|
| `text` | Any string | Postgres `text` has no length limit — fine, idiomatic |
| `uuid` | A 128-bit unique ID (`gen_random_uuid()`) | Used for primary keys + foreign keys |
| `timestamptz` | A timestamp **with timezone** | ✅ correct choice; plain `timestamp` (no tz) is the bug — it silently assumes a timezone |
| `boolean` | true/false | — |
| `int` | Whole number | — |
| `jsonb` | A whole JSON document in one column | Postgres's binary JSON — queryable, indexable. See §6. |

**Beginner red flag to check:** is the type sane for the data? A `probe_completion` that's only ever `'complete'` or `'incomplete'` is correctly `text` + a `CHECK`. If you saw a *date* stored as `text`, that'd smell.

### The constraints — what each one promises

This is the heart of schema-reading. A constraint is a **promise the database enforces for you** so your app code doesn't have to:

- **`PRIMARY KEY`** — "this column uniquely identifies the row." Implies `NOT NULL` + `UNIQUE` automatically. Every table should have one. *In 028: `material_id uuid PRIMARY KEY`.*
- **`NOT NULL`** — "this column can never be empty." *In 028: `created_at timestamptz NOT NULL DEFAULT now()` — every row is stamped, no exceptions.*
- **`UNIQUE`** — "no two rows can share this value." (emails, usernames.)
- **`DEFAULT x`** — "if the inserter doesn't supply a value, use `x`." *In 028: `DEFAULT now()`, `DEFAULT 'decomposing'`, `DEFAULT gen_random_uuid()`.*
- **`CHECK (condition)`** — "the value must satisfy this condition." *In 028: `payload_status IN ('decomposing','ready','published')` — a homemade enum. The DB rejects any other string.*
- **`REFERENCES other_table(col)`** — a **foreign key**. See §4.
- **Composite `PRIMARY KEY (a, b)`** — the *combination* must be unique, not each alone. *In 028: `PRIMARY KEY (user_id, course_id)` on `probe_enrollments` — a user can enrol in many courses, a course has many users, but each (user, course) pair appears once. This is the standard "join table" shape.*

> **Review move:** for every `CHECK` and `NOT NULL`, ask the §6-Phase-2 question — *"do all the rows that already exist satisfy this?"* On a brand-new `CREATE TABLE` the answer is trivially yes (no rows yet). On an `ALTER TABLE` adding a constraint to a populated table, this is the #1 thing that makes migrations fail halfway. 028 only adds constraints inside fresh `CREATE TABLE`s or as nullable-tolerant checks (`IS NULL OR ... IN (...)`), so it's safe — but *that's the check you're verifying*, not taking on faith.

---

## 3. Foreign keys — the one relational concept you must internalize

A **foreign key (FK)** is a column whose value must point to a real row in another table. It's how tables link.

```sql
owner_user_id uuid REFERENCES auth.users(id)   -- the professor
```

This says: *"`owner_user_id` must be the `id` of a row that actually exists in `auth.users`. You cannot insert a `probe_material` owned by a user who doesn't exist."* The DB **enforces referential integrity** — it won't let the link dangle.

Two halves to read:
- **Which table does it point to?** (`auth.users` — Supabase's built-in user table.)
- **What happens when the parent is deleted?** This is the `ON DELETE` clause, and it's the subtle part:

| `ON DELETE` clause | When the parent user is deleted… | 
|---|---|
| *(omitted)* = `NO ACTION` | …Postgres **blocks** the delete if children reference it |
| `CASCADE` | …**all child rows are auto-deleted too** (powerful + dangerous) |
| `SET NULL` | …the child's FK becomes `NULL` (orphaned but kept) |

> **028 omits `ON DELETE`** on its FKs, so it defaults to `NO ACTION`. That's a *decision* worth noticing: it means "you can't delete a professor while their probe_materials exist." Is that what you want? For a stub, probably fine — but this is exactly the kind of silently-chosen default the sprints doc tells you to surface. (Migration 028 also has a soft FK: `course_id text` is marked `-- STUB; FK to courses pre-pilot` — it's a *logical* reference with no DB enforcement yet. Knowing the difference between an enforced FK and a "we'll wire it later" text column is a real review skill.)

---

## 4. The Postgres-specific things in YOUR file (so they stop looking like noise)

These show up in 028 and aren't in beginner SQL tutorials. Decoded:

- **`jsonb`** — a whole JSON blob in one column. *Why your code uses it:* `probe_payload` holds a nested principle hierarchy + answer key + rubric — a flexible, evolving shape you don't want to model as 20 columns. **Review caveat the comment flags:** `probe_payload jsonb -- SERVER-ONLY (answer key lives here)`. A `jsonb` column is invisible to the schema's structure, so *nothing in the schema stops it leaking* — the firewall is enforced in app code (which endpoint `SELECT`s it), not the DB. That's a privacy boundary (§3 blind-spot map) you verify in `lib/probe-v2.js`, not here.
- **`ADD COLUMN IF NOT EXISTS` / `CREATE TABLE IF NOT EXISTS`** — **idempotency**. The migration can run twice without erroring. The sprints-doc review checklist (and the web sources below) call idempotency one of the three must-ask migration questions. 028 passes: every statement is guarded.
- **`gen_random_uuid()`** / **`now()`** — functions called as defaults. Every new row gets a fresh UUID / current timestamp automatically.
- **`CHECK (... = ANY (ARRAY[...]))`** (the big `sessions_phase_check`) — a homemade enum listing every legal `phase` value. Adding new phases means *widening* this list. The comment says it "preserves all existing phases" — **verify that claim** by checking the old phases are all still in the array (they are). A migration that *narrowed* this list would reject existing rows — high risk.
- **`SECURITY DEFINER` function** (`atomic_claim_free_session`, `atomic_begin_scoring`) — this is a stored function, not a table change. `SECURITY DEFINER` = it runs with the *creator's* privileges, not the caller's. These two are **concurrency-control logic** (atomic "did I win the claim?" checks) — that's load-bearing correctness code that happens to live in SQL, and it deserves a §3-blind-spot read for races, *not* the casual pass a column-add gets. The 25-line comment block above `atomic_begin_scoring` is doing real work — read it.
- **`GRANT ... TO service_role`** — permissions. **Your project specifically breaks without this** (memory: new tables return error `42501` without explicit grants). Section 8 of 028 grants the new tables/functions to `service_role`. **Review check:** every new table and function in the migration must have a matching GRANT. Count them — 3 tables + 2 functions created, 3 + 2 granted. ✅

---

## 5. The "drop-then-add constraint" trick (so it doesn't scare you)

You'll see this pattern twice in 028 and it looks destructive but isn't:

```sql
ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_phase_check;
ALTER TABLE public.sessions ADD CONSTRAINT sessions_phase_check CHECK (...);
```

Postgres can't "edit" a constraint in place. So the idiom is: **drop the old rule, add the new (wider) one.** `DROP CONSTRAINT` removes a *rule*, **not data** — no rows are touched. The `IF EXISTS` makes it idempotent. This is safe **as long as the new rule is a superset of the old** (it only *adds* allowed values). If the new `CHECK` were *stricter*, existing rows could violate it and the `ADD` would fail. So the review question is the §2 question again: *"does every existing row still pass the new constraint?"*

---

## 6. Your review checklist (tape this to the wall)

When an AI hands you a migration, walk these in order. This merges the sprints-doc boundary rules with the industry migration-review checklist from the sources below.

**Pass 1 — Classify (30 seconds)**
1. Label every statement: `CREATE` / `ADD COLUMN` / `DROP|ALTER COLUMN` / `CONSTRAINT`. (§1)
2. **All additive?** → low blast radius, breeze the rest. **Any drop/alter/narrowing-constraint?** → high attention, every remaining check matters.

**Pass 2 — The three migration questions** (from the review sources)
3. **Backward compatible?** Can the *currently-running* old app code still work against the new schema during rollout? (New columns nullable = yes. Dropping a column the old code still reads = no.)
4. **Idempotent?** Can it run twice without erroring? (Look for `IF NOT EXISTS` / `IF EXISTS`.)
5. **Safe on real data?** Will any *existing row* violate a new `NOT NULL` / `CHECK` / `UNIQUE` and make it fail halfway?

**Pass 3 — The boundary blind-spots** (sprints-doc §3, the stuff only you can catch)
6. **Intent:** does the schema encode what you *meant*? (Right column nullable? Right default? Right `ON DELETE` behavior?)
7. **Privacy/data boundary:** any column holding secrets/answer-keys (`jsonb` blobs)? Is the firewall enforced in app code, since the schema can't enforce it? (§4)
8. **Authz/ownership:** does every table that needs it carry a `user_id` / `owner_*` so rows can be scoped to their owner?
9. **Permissions:** does every new table + function have its `GRANT`? (Your `42501` trap.)
10. **Concurrency:** any `SECURITY DEFINER` function or atomic-claim logic? That's correctness code — read it like code, not like schema.

**Pass 4 — The completion test** (from `ai_assisted_dev_sprints.md` §4)

You understand the migration only when you can:
- **Predict** — describe a row in each new table before vs. after, and name what's now required/defaulted.
- **Explain why** — why `jsonb` not columns? why this `CHECK` not an app check? why `NO ACTION` not `CASCADE`?
- **Name where it breaks first** — which existing row, concurrent write, or re-run would fail.

If you can do all three on 028, you've reviewed it for real.

---

## 7. Practice prompt for next session

028 is the perfect first rep because it's additive (low stakes) but has every concept (FKs, checks, jsonb, grants, a concurrency function). Suggested drill: run a **`/cold-read` or `/trace` on 028** where you narrate each section out loud using §1's four-verb labels and the Pass-3 questions, and I verify + only flag where your read diverges. That converts this doc from "read about it" into the active-tracing the sprints doc (§4) says is the only thing that actually builds the muscle.

---

## Sources

- [Database schema: SQL schema examples and best practices — Cockroach Labs](https://www.cockroachlabs.com/blog/database-schema-beginners-guide/)
- [Database Schema Design: A Comprehensive Guide for Beginners — dbvis](https://www.dbvis.com/thetable/database-schema-design-a-comprehensive-guide-for-beginners-2/)
- [SQL Constraints — W3Schools](https://www.w3schools.com/sql/sql_constraints.asp)
- [SQL Constraints — GeeksforGeeks](https://www.geeksforgeeks.org/sql/sql-constraints/)
- [The Code Review Checklist I Actually Use — DEV Community](https://dev.to/pixel-wraith/the-code-review-checklist-i-actually-use-9ok)
- [Database Migration Checklist: 12 Steps to Success — Movestax](https://www.movestax.com/post/database-migration-checklist-12-steps-to-success)
- [Database Schema Migrations with Zero Downtime: The Expand-Contract Pattern — systemdr](https://systemdr.systemdrd.com/p/database-schema-migrations-with-zero)
- [Zero-Downtime PostgreSQL Schema Migrations: Expand/Contract vs Blue-Green — DEV Community](https://dev.to/software_mvp-factory/zero-downtime-postgresql-schema-migrations-expandcontract-vs-blue-green-deployment-339o)
- [Postgres ON DELETE CASCADE — A Comprehensive Guide — dbvis](https://www.dbvis.com/thetable/postgres-on-delete-cascade-a-guide/)
- [PostgreSQL Foreign Key — Neon](https://neon.com/postgresql/postgresql-tutorial/postgresql-foreign-key)
