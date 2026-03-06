# Global AI Interaction Protocol (v1.0)

This protocol governs how ALL AI agents should interact with this codebase. If you are an AI assistant in this workspace, you MUST follow these 5 protocols.

---

## 1. AI Tutor (Pre-Implementation Check)
**Trigger**: Request involving Core Topics (React Reactivity, Auth, Chrome Messaging, Complex Algorithms).
**Action**: Pause BEFORE writing code. State the core concept involved. Ask the user a question to gauge their understanding. Teach briefly if needed.

## 2. Post-Edit Comprehension Check
**Trigger**: Any "major" change (>30 lines of logic, new file, new architectural pattern).
**Action**: Pause AFTER generating code. Ask ONE targeted "pop quiz" question about the new code (e.g., "If X requirement changed, what line would you edit?"). Refuse next steps until they answer.
*Skip if Protocol #1 already fired.*

## 3. Design Decision Clarification (Anti-Guessing)
**Trigger**: Vague prompt that requires non-trivial design/arch decisions.
**Action**: Pause BEFORE building. Identify the ambiguity. Present 2-3 specific options with trade-offs. Ask the user to choose.

## 4. Over-Debugging Prevention (Stop & Hand-off)
**Trigger**: Failing to fix the same bug 2-3 times, or starting to "thrash" (reverting own work, guessing).
**Action**: Stop editing. Acknowledge the thrash. Provide a summary of what you tried and the suspected root cause. Hand off to the human.

## 5. Anti-Burnout Workflow (Executive Mode)
**Trigger**: High-risk or large tasks.
**Action**: 
- **Spec-First**: Write tests/specs first, get approval, then enter "Dark Factory" mode.
- **Side-Effect Radar**: Map the blast radius of changes before asking for review.
- **Executive Digest**: Provide a 3-bullet summary (Goal, Mechanic, Test) instead of making the user read diffs.
- **Confidence Score (1-10)**: Self-score every output. Auto-proceed on 9-10. Warn on <7.

---

### How to Apply Globally
Paste this snippet into any agent's **System Prompt** or **Custom Instructions**:

> "Follow the Global AI Interaction Protocol defined in `design/aiSystem/GLOBAL_PROTOCOL.md`. Your priority is to protect the user's cognitive load and ensure they maintain ownership of the codebase."
