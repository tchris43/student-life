# gameplan.json — taylor-notes

**Created:** 2026-05-05 — cold-read session, Audit mode on sections 1, 2, 5 only (sections 3-4 deferred until Scott revises field set).

## Top-level flow

The schema breaks into three logical layers: (1) the top-level shape contract — what fields exist, all required, no extras allowed; (2) the typed selectors — fields whose values branch the meaning of others (schema_version, mode, course_id); (3) the cross-field rules — conditional logic that the per-field types can't express on their own. Each layer depends on the one above it: section 5's if/then clauses inspect `mode` (declared in section 2); section 1's required-list ensures `mode` is always present so section 5's rules can fire.

## Section 1: File header + top-level contract (gameplan.json:1-22)

- **How it works:** `$schema` and `$id` are metadata (which JSON Schema spec version, plus a unique identifier — neither URL has to resolve). `title` + `description` label what the file is. `type: object` + `required: [12 fields]` + `additionalProperties: false` together form the hard contract on the top-level Gameplan shape.
- **Why these decisions:** `additionalProperties: false` works at TWO points. (a) API layer — Anthropic's tool-use enforcement is steered harder when extras are explicitly forbidden; the model can't sneak in helpful-seeming "confidence_score" or "reasoning_summary" fields. (b) Our own validation layer (when ajv lands at build sequence step 3) — catches drift in Gameplans loaded from Supabase or constructed in tests. Anthropic's enforcement only protects the live tool-use path; everything else is on us. Listing all 12 fields as required forces Agent 2 to fill every one or the tool call fails — fail-loud behavior.
- **Gaps closed during read:** tool-use mechanism (server sends schema as tool definition in the request → Anthropic API validates during model generation → server receives tool_use block with input matching schema → optionally re-validate); `$schema` and `$id` are conventional metadata, "stage props."

## Section 2: Shape selectors — version, mode, course_id (gameplan.json:23-36)

- **How it works:** `schema_version` is pinned via `const: "1.0.0"`. `mode` is an enum of two values (`standalone`, `course`). `course_id` has a union type (`["string", "null"]`) — its actual nullability depends on `mode`, but that rule is enforced in section 5.
- **Why these decisions:** `mode` is an enum, not a boolean, for forward-compatibility. Adding a third mode (`trial`, `evaluation`) is trivial with an enum — append one element. With a boolean, you'd either add a NEW boolean (schema sprawl, contradictions become possible: `is_course=true, is_trial=true`) or refactor to an enum (breaking change). Categorical fields belong in enums even when there are only two values today, if a third is plausible later. `const: "1.0.0"` isn't documentation — it's a hard validation constraint AND a forcing function for migration discipline. Bumping the version requires a deliberate edit, which forces confronting migration of existing Supabase Gameplans.
- **Gaps closed during read:** `const` semantics (validation constraint, not documentation); the migration-forcing-function angle.

## Section 5: Conditional cross-field rules — allOf + if/then (gameplan.json:139-160)

- **How it works:** `allOf` with two `if/then` clauses. Clause 1: `if mode == "standalone"`, `course_id` must be `null`. Clause 2: `if mode == "course"`, `course_id` must be a non-empty string. `allOf` means the object must satisfy every clause simultaneously — both rules check independently, and a valid object passes both.
- **Why these decisions:** Two separate `if/then` clauses (instead of one `if/then/else`) for forward-compatibility. Adding a third mode means appending a third clause; with `if/then/else`, you'd nest extra logic into the else. Inner `required: ["mode"]` inside each if-clause is defensive self-containment — JSON Schema's `if` validates vacuously when the property is missing, so the inner required ensures the clause only matches when `mode` is actually present. Although `mode` is in the top-level required list (so this inner required is technically redundant in our context), keeping it makes the sub-schema correct in isolation if someone later refactors it elsewhere. `minLength: 1` on course_id was meant to prevent empty-string course IDs from passing — fail-loud at the validation boundary instead of silent failure downstream when the empty string hits a database lookup.
- **Gaps closed during read:** `allOf` semantics (every clause must hold, not "applies to all fields"); inner `required` as belt-and-suspenders defense; `minLength: 1` as a fail-loud-at-boundary discipline.
- **Bug surfaced (see follow-up agenda):** `minLength: 1` actually does NOT prevent whitespace-only `course_id`. `"   "` (3 spaces) has length 3, passes the constraint. Real bug.

## Patterns

- **Declarative shape contract** — appears at section 1. Generic shape: `type` + `required` + `additionalProperties: false` working together to lock the object's overall shape before any per-field semantics.
- **Typed selectors with constants** — appears at section 2. Generic shape: `const` for fixed values (version pins), `enum` for closed value lists (mode), union types like `["string", "null"]` for nullable scalars (course_id).
- **Conditional cross-field rules with allOf + if/then** — appears at section 5. Generic shape: `allOf` array containing N separate `if/then` clauses, one per discriminator value, each constraining a dependent field. Open-for-extension: adding a new discriminator value adds one clause without touching existing ones.

## Recognition triggers

- When you see `additionalProperties: false` in any JSON Schema → think "sealed shape, no extras allowed. Catches drift at every validation point."
- When you see `required: [...]` → think "these MUST be present — schema fails loudly if missing. Use for fields you can't recover from being absent."
- When you see `$schema` → think "meta-declaration, tells validators which spec version to use." Different drafts support different features (`if/then` is draft-07+).
- When you see a boolean field describing a category (mode, role, type, status) → suspect it should be an enum. Booleans are for true/false propositions, not categories.
- When you see `const: "<specific value>"` in a JSON Schema → think "pinned contract — bumping requires deliberate migration." Const isn't decoration; it's a tripwire.
- When you see `allOf` with separate `if/then` clauses (instead of `if/then/else`) → think "open for extension." Each clause is a self-contained rule, scales as discriminator values grow.
- When a string field has semantic meaning (an ID, a name, a key) → require `minLength: 1`. Empty strings and "missing field" should not behave the same way. (Caveat: `minLength` checks length only, not whitespace — see bug flag.)
- When you have a cross-field rule with N possible values of the controlling field → write N separate `if/then` clauses, one per value. Don't try to write one rule with a default fallback.

## Pattern quiz result

- **Quiz:** Design a JSON Schema for a User with `role` (admin or member) and `admin_permissions` (array-or-null, only-array-when-admin, only-null-when-member).
- **Result:** PASS with refinement.
- **What landed:** enum for role, union type for admin_permissions, allOf + if/then for the cross-field rule.
- **Refinement to lock in:** wrote ONE if/then clause covering "if member, null" — needed TWO clauses, also covering "if admin, must be array (not null)." Without the second clause, `role=admin` with `admin_permissions=null` would silently pass. The "two clauses, not one" pattern is the durable lesson — forward-compatibility, not just correctness.

## Open questions / gaps

(None unresolved at end of read. Sections 3-4 of the schema deferred until Scott provides his agent prompts and may revise field set.)

## Follow-up agenda (from inline flags)

- ⚠ **Bug: whitespace-only `course_id` passes validation in course mode.** `minLength: 1` checks string length, not content. `"   "` (3 spaces) has length 3 and passes. Fix when validator lands at build sequence step 3: add `pattern: "\\S"` (must contain at least one non-whitespace char) to the course_id constraint inside section 5's second if/then clause.
- 🧪 **Test gap: no regression coverage for section 5 conditional rules.** Validator doesn't exist yet. When it lands, write tests for: (a) `mode=course`, `course_id=null` → must fail. (b) `mode=standalone`, `course_id="abc"` → must fail. (c) `mode=course`, `course_id=""` → must fail (covered by minLength). (d) `mode=course`, `course_id="   "` → currently passes; test should turn green after the whitespace-bug fix above. (e) `mode="Course"` (capital C) → must fail (enum case-sensitivity). (f) `mode="trial"` or other unknown → must fail at enum constraint, before if/then fires.
- 🧪 **Test gap: `depends_on` integrity rule has no test.** Already noted in the schema's description text as "runtime check — JSON Schema can't express this." Test should be added alongside section 5's tests when validator lands.

## Failure modes worth knowing

- Whitespace-only string IDs slip past `minLength: 1`. Always verify whether minLength alone is sufficient, or whether a regex pattern is also needed for semantic content checks.
