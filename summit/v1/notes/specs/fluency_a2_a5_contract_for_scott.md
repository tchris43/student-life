# Fluency Mode — A2 & A5 Prompt Contract (for Scott)

*Handoff · 2026-06-24. What Scott needs to write the A2 changes + the new A5 prompt against the real engineering. Companion to `fluency_mode_encoding_record_spec.md` (Spec A — now reflects your rulings) and `fluency_encoding_rulings_scott_v1.md` (your rulings). The engineering substrate (migration 036, `lib/encoding-record.js`) is built and matches this contract.*

**The split (your ruling):** **A2 owns structure** (identity + trunk/leaf). **A5 captures only learner-generation** (their words/reasoning). The full transcript stays intact separately.

---

## A2 — two prompt changes

A2 today emits `gameplan.principle_hierarchy`: per principle `{ id, label, depends_on, analogical_rating }`. Two additions:

1. **Stable cross-session node identity (at master-gameplan time).** Today's `p1`/`p2` ids are minted per session and don't survive across a project's sessions. They must be **stable across the project**: session 3's "price elasticity" principle must carry the **same id** it had in session 1, so the encoding record anchors to one node across the whole climb. Mint these once on the **master gameplan** and preserve them into each per-session gameplan.
   - *Standalone sessions* (no project) don't accumulate — per-session ids are fine there (the record scopes them to the session).

2. **Tag each principle's `type` from the `depends_on` graph.** Your rule:
   - **trunk (structural)** = something else `depends_on` it → Fluency *consolidates only*.
   - **leaf** = nothing depends on it → Fluency *may originate*.
   - **ambiguous → trunk** (safe; protects the P11 boundary).
   - Emit this as a field on each principle (e.g. `type: "trunk" | "leaf"`).

**Until A2 emits `type`, the record stores `type` and the parent/child tree as `null`** (Taylor's "decision B" — engineering will not guess structure; it waits for A2). So this A2 change is what *activates* trunk/leaf in the record. Nothing else is blocked on it.

---

## A5 — the new prompt (the encoding-record extractor)

**What it is:** a **standalone** structured-output prompt (like Probe), run **once at session close, right after A4**, server-side. It reads the transcript + the session gameplan + the existing nodes, and emits — via the forced `record_encoding` tool — one entry per node the learner **engaged** this session.

**The tool contract (engineering-fixed — write the prompt to produce exactly this):**

| Field | Meaning |
|---|---|
| `node_key` *(req)* | Which gameplan principle this engaged node IS — use that principle's id. Match against the EXISTING NODES list to avoid duplicates. |
| `verbatim_snippet` *(req, nullable)* | The single most important snippet of the **learner's OWN words** for this node. **Exact words — you may TRIM to the tightest verbatim span, but NEVER reword.** Null only when they produced no usable phrasing (then `is_thin: true`). |
| `is_thin` *(req)* | True when the node was engaged but produced no clear phrasing → Fluency re-elicits a fresh durable anchor later. |
| `reasoning_trace` *(nullable)* | The reasoning the learner built/regenerated for this node. |
| `analogy_landed` *(nullable)* | The analogy/domain that landed for this learner on this node. |
| `correction` *(nullable)* | A misconception the learner corrected, as misconception → fix. Null if none. |

**A5 must NOT:**
- classify trunk/leaf or build the tree (that's A2 — A5 omits `type`/`parent` entirely),
- capture the tutor's words (learner-generation only),
- originate brand-new nodes not in the gameplan (new-leaf origination is Fluency runtime / Spec C, not session-close).

**Engaged vs. not:** a node the session *named* but the learner produced *nothing* on is **not** engaged → omit it. Engaged-but-no-phrasing → include it with `is_thin: true`.

**Versioning:** when a later session revisits a node, A5's write **appends a new version** of the trace — history is retained, never overwritten (engineering handles the append; the prompt just emits the node again).

---

## Model + status — RESOLVED (Scott 2026-06-25; see `scott_open_todos_brief_2026-06-25.md` + `fluency_a2_edits.md`)

- **A5 model = `claude-sonnet-4-6`** (Scott #43 — close-time structured-extraction, like the Scorer; Haiku risks slipping the no-reach + verbatim discipline). Set via `A5_MODEL` env / a code default. **Engineering todo.**
- **A2 #41 (stable id):** id minted **once at master-gameplan time**, carried unchanged into each per-session gameplan (never re-minted); a genuinely-new mid-project principle is appended to the master with a new stable id. **Id format = engineering's choice (UUID/index, not slug).** The A2 *prompt* now instructs the behavior; **engineering owns the mechanism.**
- **A2 #42 (`type`):** A2 emits trunk/leaf per principle, computed over the **master** `depends_on` graph (global; ambiguous → trunk), carried into the encoding record — which **activates** the `type`/tree half of the record (was `null` per decision B).
- **A5 prompt:** Scott's production prompt replaces the stub (#43). **Prompts are Scott's lane.**
- **Feature flag stays OFF** (`FLUENCY_ENCODING_ENABLED`) until the A5 prompt + #42 `type`-tagging land; flip to `'1'` to go live.
- Everything else (migration, db writes, atomic job-claim, retry/defer, loading-bar status, the `record_encoding` tool contract) is built and matches.
