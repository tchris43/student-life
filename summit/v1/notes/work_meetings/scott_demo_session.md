# Scott Demo Session — April 1, 2026

## Part 1: Prototype Demo

Taylor showed Scott the Summit prototype. Scott's first time seeing it.

### Scott's feedback
- **Looks good** — Scott liked how the website looks
- **Logo idea** — Scott wants a mountain in the logo. Taylor said this could be done quickly
- **Theming** — went too dark mode, easy to edit
- **System prompt** — Taylor explained how system instructions work. Scott understood this is the differentiator and users won't see it
- **Access control** — currently no auth; needs to be locked down before releasing to real users

---

## Part 2: Post-MVP Strategy Discussion

### User Testing Plan
- **Keep it small first** — 5-10 people max for initial testing
- **Pick people carefully** — not a public launch. Reach out individually to people who:
  - Would actually use the app seriously
  - Are easy to stay in contact with for ongoing feedback
  - Share the vision around desirable difficulties / actually wanting to learn (not just passing classes)
  - Won't leak info
- **James** — Scott thinks he'd be a perfect early tester
- **Both Taylor and Scott** should think about specific individuals to reach out to
- **Frequent communication** — want to call testers regularly, check in on how they're doing
- **Standardized feedback** — create Google Forms or baked-in survey questions after each session

### Data Tracking
- Scott emphasized data tracking as a big moat / competitive advantage
- Taylor mentioned some tracking already exists — need to verify it's comprehensive and working well

### Semester Timing Constraint
- Only ~1-2 weeks left of useful semester time for scheduling features
- Summit (learning) still useful for test prep in remaining weeks
- Can target spring/summer students after that
- Could also convert for door-to-door sales use case

### Momentum (Scheduling App) Status
- Taylor pushed Momentum to the App Store, waiting on approval (couple days)
- First user tested it, found bugs Taylor needs to fix
- Looks clean overall

### Testing Summit vs Momentum: Together or Separate?
- Could test them separately first — easier to validate each on its own
- Integration would mainly mean: each scheduling block links to a LearnHard session for that task
- Together they're more valuable (scheduling becomes learning-aware, learning becomes planning-aware)
- AI-powered schedule building would be a big change — not in current version
- **No decision made yet** — could go either way. Agreed to not overthink it right now

### UniSync Acquisition Opportunity
- Team at UVU built "UniSync" — pulls Canvas + LearningSuite into one to-do list with due dates
- They have ~1,700 installs, planning another ~1,000 at UVU launch
- They want to sell the app and user base
- Asking ~$3,000 (discounted from $8,000 someone else offered)
- **Verdict:** App itself isn't worth much (could recreate in an hour). User base is interesting but probably not worth $3,000. If price dropped to a couple hundred dollars, could be worth it. Not a priority right now.
- Taylor agreed to put a link on Momentum pointing users to UniSync (Professor Reynolds' request)

### Professor Outreach
- Scott has a couple professors in mind who might use Summit in their courses
- Two approaches: professors using it themselves vs. having students use it
- Agreed professors using it = super valuable even if education market is hard to crack initially
- Plan: Scott meets with professors, gives them a live demo ("put in anything you want")
- Education market is best for testing even if long-term entry has barriers
- Strategy: act like building it for education first (free download, easy feedback loop), then validate and decide on real first market later

### How the Prototype Works Right Now
- Users paste in a URL or copy text from whatever they're studying
- Could add file upload with minor fixes
- A full document panel (like Claude Projects) would take more work — future feature
- The 2.0 blueprint prompt can be plugged directly into the system instructions

### Scott's Role / What He Can Help With
- Focus on improving the blueprint / going through bugs
- Help with user testing outreach
- Professor connections

---

## Action Items

### Immediate (Today)
1. **Get API key set up** — needed to get prototype running on a real server
2. **Rent a server** — last step to have a live prototype
3. **Taylor and Scott go through the live prototype together** — identify what to fix about feel, functionality, and flow before letting anyone else use it

### This Week
4. **Both make a list of 5-10 potential testers** — specific people, not public. Prioritize people who genuinely want to learn
5. **Create a feedback system** — Google Form with standard post-session questions (could also bake into the prototype later)
6. **Verify data tracking is working** — make sure session data, usage patterns, etc. are being captured
7. **Add auth/access control** — lock down the prototype before sharing with testers

### Soon
8. **Scott reaches out to professors** — in-person demo, let them try it live
9. **Fix Momentum bugs** Natalie found — get it stable for potential parallel testing
10. **Decide: test Summit and Momentum separately or together** — revisit after both are stable
11. **Follow up with UniSync team** — see how low they'd go on price, just to have the option. No rush.
