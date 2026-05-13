# Scott's Chrome-extension session — Supabase capture (2026-05-13)

The session Scott referenced in his 2026-05-13 feedback conversation. Pulled from Supabase `messages` + `sessions` tables. Session ID: `65218e3d-f42f-41c9-a992-9113fcb60281`. Tester name: Scott. Duration: 17:13–17:22 UTC (~9 min). 34 messages total. Phase reached: `loop`. Synthesis duration: 18.97s. Session ended mid-Push-Back — Scott stopped to go give feedback.

This file exists as the source-of-truth capture for the actual session that drove Scott's design feedback in `scott_feedback_chrome_extension_2026-05-13.md`.

---

## Gameplan that Agent 2 built (from `sessions.gameplan`)

- **Topic:** Build a Chrome extension that scrapes Canvas assignment due dates using JavaScript.
- **Posture:** tier_2
- **Motivation:** Practical tool the learner would use daily.
- **Huge vein:** *Learner is building Summit — a multi-agent system where structured output is handed off between agents. This is a direct analogy to Chrome extension architecture: distinct components (manifest, content script, background service worker, popup) that communicate via structured message passing. The handoff pattern they've already built maps cleanly onto chrome.runtime.sendMessage / onMessage.*
- **Analogical domain:** Summit itself, verified. Other landscape items (pickleball, watching shows) noted but not load-bearing.
- **What didn't surface:** content scripts vs. background service workers, manifest v3 specifics, permissions model, message-passing mechanics, CORS/same-origin constraints.
- **Observed relationship to material:** "Vocabulary is accurate but surface-level — no mention of content scripts vs. background scripts, permissions, message passing, or manifest v3 specifics. Conclusions are right; architecture is absent."

### Principle hierarchy (6 principles)
1. A Chrome extension is a system of isolated components — manifest, content script, background service worker, popup — each with a distinct role and scope. *(analogical: strong)*
2. The manifest.json is the extension's contract with the browser — declares components, permissions, page scope. *(workable)*
3. Content scripts run in the context of the web page and are the only component that can read and manipulate the DOM — the scraping layer. *(strong)*
4. Components cannot directly call each other's functions — they communicate by passing structured messages via chrome.runtime.sendMessage and onMessage listeners. *(strong)*
5. Scraping Canvas due dates means querying the DOM for assignment elements and extracting date text. *(workable)*
6. The popup is a small UI that can trigger content script actions and display results, but cannot hold persistent state. *(workable)*

---

## Transcript

### Agent 1 — Intake (7 turns)

**user (17:13):** I want to learn how to build a chrome extension

**agent1 — Priming:** Welcome! Building a Chrome extension is a great thing to learn — there's something satisfying about shipping a tool that lives right in your browser. What's bringing you to this right now? Is there something specific you want to build, or are you more in "I want to understand how this works" territory?

**user (17:14):** I want to build a chrome extension that scrapes canvas assignment due dates

**agent1 — Priming:** That's a specific, useful thing to build — the kind of tool you'd actually use every day. I like it. Before we go further, tell me a little about yourself. What does your life look like outside of this project? What do you do, what do you care about, what do you spend time on?

**user (17:15):** I am building Summit which is a 3 agent ai learning tool

**agent1 — Priming:** That's a rich context to be coming from — you're literally building a system that teaches people, and now you're sitting on the learner side of it. That's a good place to be. Anything else about your world? Other roles, interests, things you've put serious time into?

**user (17:15):** I like pickleball and watching shows

**agent1 — Priming:** Got it — AI builder, pickleball player, show watcher. You're building Summit, so you clearly spend time thinking about how learning works, how systems fit together, how agents hand off to each other. That kind of systems thinking is actually directly relevant here — a Chrome extension is its own little system with distinct moving parts that have to communicate with each other. When you think about your Canvas assignment page, what's your instinct about what a scraper would actually need to *do* to pull that data out? What's happening on that page that the extension would have to interact with?

**user (17:16):** it would need to access the assignment objects and parse for due dates by using js

**agent1 — Priming:** Exactly the right instinct — the page is a DOM full of objects, and you'd need to reach in and pull specific data out with JavaScript. That's a solid starting point. Let's map where you actually are with this. Walk me through what building a Chrome extension means to you — whatever you already know about how they're structured or how they work, wherever you are with it.

**user (17:16):** I think it needs a manifest.json and a popup and js

**agent1 — Priming:** Good — you've got the basic scaffolding in your head: manifest, popup, JS. Those are real pieces. You mentioned you're building Summit — an AI system with agents that hand off to each other. Walk me through how you structured that handoff system. What's actually going on under the hood that someone who hadn't built it wouldn't see?

**user (17:18):** an agent produces structured output and then hands it to the next agent

**agent1 — Handoff:** Good — I have a sense of who you are. Give me a moment to put a session together for you, and we'll get to work.

### Agent 3 — Core Loop

**user (17:18):** Begin.

**agent3 — Upward Build, Tier 2:** Good. You're in the right headspace for this — you're already building a system where isolated components produce structured output and hand off to the next layer. That mental model is going to matter here. You said a Chrome extension needs a manifest, a popup, and JS. That's the right vocabulary. Now let's go deeper. In Summit, your agents are isolated — they don't share state directly, they communicate through structured handoffs. With that in mind: do you think the different pieces of a Chrome extension work the same way, or do you think they share a runtime and can call each other's functions directly?

**user (17:19):** I think they share a run time and call each other directly

**agent3 — Upward Build, Tier 2:** Interesting instinct. Let's pressure test it. In Summit — can Agent 1 directly call a function inside Agent 3? Or does it have to produce output and pass it through?

**user (17:19):** it has to produce output and pass it through

**agent3 — Upward Build, Tier 2:** Right. And why is that? What would break if Agent 1 could just reach into Agent 3 and call its functions directly?

**user (17:20):** well it would start accessing things that isn't supposed to be able to

**agent3 — Upward Build, Tier 2:** Exactly — isolation is what gives each agent a clean boundary. It only knows what it's been handed. So now bring that back to the Chrome extension. If the pieces are actually isolated the same way your agents are — what does that tell you about how the manifest, the popup, and the JavaScript scraper would have to communicate with each other?

**user (17:20):** they would have to make sure that isolated pieces stay isolated and public pieces stay public

**agent3 — Upward Build, Tier 2:** You're on the right track with isolation. Let me make it more concrete. In Summit, what's the actual *mechanism* of the handoff? When Agent 1 finishes, what physically happens to get the output to Agent 2?

**user (17:20):** it just calls the next agent

**agent3 — Upward Build, Tier 2:** Right — but what does it pass? What's the format?

**user (17:21):** it passes the scheam

**agent3 — Upward Build, Tier 2:** Exactly — structured data. A defined schema that the next agent knows how to read. Chrome extension components do the same thing. They can't call each other's functions directly, but they can pass structured messages — JSON objects — and the receiving component listens for them. So here's the question: if your content script (the piece that actually reads the Canvas DOM) finds all the due dates, and your popup needs to display them — how do you think that data gets from one to the other?

**user (17:21):** it sends a structured message to the front end

**agent3 — Push Back, Tier 2:** Yes. That's the right mental model. Now let's get specific about the architecture. You've got the scraping layer — the piece that reads the Canvas DOM — and you've got the popup. In Summit you have three distinct agents. In a Chrome extension, there are also distinct named components, each with a specific role. You already know about the manifest and the popup. The scraping layer has a specific name in Chrome extension architecture. Based on what you know — it runs in the context of the web page, reads the DOM, sends a message out — what would you call that component?

**user (17:22):** content injection js

**agent3 — Push Back, Tier 2:** Close — you've got the right idea. It's a script that gets injected into the page context. The official term is a **content script**. Now here's what matters about that name: it's not just a label. The fact that it runs *inside* the page context — not in some separate browser environment — is what gives it access to the DOM. That's why it's the only component that can actually scrape Canvas. So you've got three components now: manifest, content script, popup. What do you think the manifest's job is in relation to the other two?

**user (17:22):** it handles permissions

**agent3 — Push Back, Tier 2:** Permissions is part of it. But think broader — in Summit, is there anything that describes the whole system? Something that tells the outside world what agents exist, what they're allowed to do, where they run?

*[Session ended here — Scott stopped to give feedback. The final question is open.]*

---

## Observations relevant to demo design

- **Analogical bridging worked exactly as designed.** Agent 2 identified "Summit's 3-agent handoff" as the bridge to "Chrome extension component isolation + message passing," and Agent 3 executed on it immediately. The first Tier 2 prompt explicitly invokes the analogy.
- **Scott's "bridge-in" idea is already happening — but later than he wants.** It happens at the start of Agent 3, not in Agent 1. Agent 1's opening is still "tell me what building a Chrome extension means to you" — abstract. Scott's proposal: move the concrete/scenario framing earlier into Agent 1 itself.
- **The "abstract foundation phase" Scott felt impatient with is visible** — turns 17:18 through 17:22 are all "isolation → message passing → architecture vocabulary." None of them are "now write your manifest.json." Pedagogically necessary; user-experientially feels foundational-but-not-yet-building.
- **Vocabulary correction is gentle but real** — "content injection js" → "content script" (with bolding emphasis on the official term). This is one of the few places Summit explicitly gives an answer — the *name* of a thing. Pattern: name reveals are okay; conceptual answers are not.
- **Intake exit was clean and fast** — 5 user turns to reach Handoff. The verified analogical domain (Summit itself) was the load-bearing data; pickleball/shows were surfaced but noted as non-load-bearing.
- **Push Back tier 2 didn't drift into Tier 3** — Scott noted this himself in his feedback ("answered quickly, got pushed again"). The session shows Agent 3 staying with one foundational concept (isolation/messaging) for ~6 turns before the manifest pivot. Tunable.
