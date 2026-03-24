# LearnHard — Design Decisions

*Audit trail of design decisions. Each entry records what was decided, what alternatives were considered, and why.*

---

### What data does the learner profile include, and how is it collected?
**Options considered:**
- A. Minimal profile — AI discovers interests organically through conversation each time it needs an analogy
- B. Light upfront question ("what are you into?") + AI deepens in-context as needed
- C. Structured onboarding survey that captures interests, passions, past experiences upfront, with optional resume/document upload for richer context

**Decision:** C — Structured onboarding survey + optional document upload (e.g., resume)
**Why:** The AI's analogical reasoning is only as good as its knowledge of the learner. Discovering interests mid-conversation is natural but repetitive across sessions and limits the AI's ability to plan analogies in advance. A structured onboarding gives the AI a rich foundation from day one — interests, passions, past experiences, expertise areas — so it can draw connections immediately. Resume upload adds professional/academic history without forcing the learner to type it all out. This also feeds directly into the Personalized Analogical Learning system (Spec Section 3.0).

**MVP scope:** Current classes + onboarding survey (interests, passions, past experiences) + optional resume/document upload. Major, previous classes, and detailed academic history can be inferred from the survey/resume rather than requiring separate fields.

**Note:** Survey details and onboarding flow design to be figured out later. The decision here is that there WILL be a structured onboarding process, not what it looks like yet.

**Date:** 2026-03-18

