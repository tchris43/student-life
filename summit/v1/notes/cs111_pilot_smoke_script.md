# CS111 Exam 1 pilot — learner-side smoke script (run on PROD, 2026-09-29 night)

Run it as a brand-new student: a fresh browser profile or incognito, a fresh email.
Write down anything that surprises you. Fix nothing mid-walk; log it and keep going.

## 0. Sign-in change (commit 4306fbf) — do this first
- [ ] Open `https://<prod>/supabase-config.js` → the text contains `fqrbvnmkwabruuxeeyge`.
- [ ] Sign in on prod, open the dashboard → no "please sign in" anywhere.
- If either fails: `git revert 4306fbf`, push, re-check. Everything below depends on sign-in.

## 1. Getting in (what a student does off the Teams post)
- [ ] Open the probe link Reynolds will post (`/probe.html?materialId=…`) while signed OUT
      → you are sent to sign up / sign in, and come BACK to the probe afterward.
- [ ] Sign up with a new email → terms/consent screens appear once, and nothing asks for payment.
- [ ] You land on the probe start screen. If the professor's report mode is on, the
      disclosure notice says what Reynolds will see BEFORE the first question.

## 2. The scan itself (be a real CS111 student — get some things wrong)
- [ ] First question shows up within ~10 s.
- [ ] Questions are about Exam 1 topics, not generic programming trivia.
- [ ] Answer one question badly on purpose → it digs in on that topic instead of moving on.
- [ ] Answer one really well → it moves on instead of drilling you further.
- [ ] No reply ever says just "(Something went wrong.)".

## 3. Leave and come back
- [ ] Mid-scan, close the tab. Re-open the SAME probe link → you land on the question you
      were on, not question 1.

## 4. The end
- [ ] The scan finishes by itself (median real session: ~14 min, ~19 model calls).
- [ ] The report loads. It names topics to go study; it doesn't claim to teach them.
- [ ] If a score shows: does a student understand what the number means? (Known gap: the
      "harder than a school grade" framing is missing.)

## 5. Professor side (2 min)
- [ ] Reynolds' material card counts you: started / reached report / completed.

## Capacity (for the headcount call)
From 19 real probe sessions (last 45 days, all Sonnet 4.6):
- Cost: ~$0.20 median, $0.28 p90, $0.46 worst per session → 60 students ≈ $12–28.
- Load: one active learner ≈ 2.2k uncached input + ~360 output tokens per minute.
  20 at once ≈ 44k input/min, 7k output/min.
- Org limits, Sonnet 4.x (checked 2026-09-29): 500K input/min, 80K output/min, 1K requests/min
  → ~220 simultaneous learners in theory, ~100 with margin for bursts. **No cap needed
  for the 60-student section.**
