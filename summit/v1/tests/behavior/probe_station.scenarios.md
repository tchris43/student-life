# Probe station — behavior scenarios

**Author: Taylor (2026-09-26).** These are the WHAT: what a student sees, from the
outside. Wording below is Taylor's, lightly formatted only. Claude gap-finds; it does
not write scenarios here.

Each scenario has an ID. A test proves a scenario by carrying `@covers <ID>`. A scenario
with no test is UNCOVERED; a scenario whose test fails is RED. Source: the pilot walk
script, student lane (steps 8–12), in `notes/pilot_hub.md`.

Status: not yet wired to any test or to the guarantees dashboard.

---

## Opening the link

**PB1: student opens probe link and signs in**
Given they put in their name
When they click enter
Then they should see a response: the first question

**PB2: no name**
Given they do not put in their name
When they click enter
Then they should be prompted to put in name

**PB3: disclosure notice**
Given a student enters probe link
When they hit enter
Then they should see the disclosure before putting in their name

## During the scan

**PB4: refresh mid-scan**
Given they have done a few messages but are not done
When they refresh
Then they should be able to see their previous messages and the one they were working on

**PB5: refresh while the first message loads**
Given they just hit enter and the first message is loading
When they refresh
Then they should be in the same spot and get the first message

**PB6: refresh at the transfer problem**
Given they just got to the transfer problem
When they refresh
Then they should still be at the transfer problem with all history saved

**PB11: submitting the closing problem** (walk-script step 11)
Given the student reached the closing problem
When they submit
Then they should see the scoring loading screen

**PB12: the model fails mid-scan** (the 2026-09-22 outage shape)
Given the student is mid-scan
When the model fails to answer
Then the student should have their message kept and just see "we are experiencing difficulties. Try again later."

## Scoring and the report

**PB7: refresh after submitting**
Given they just submitted
When they refresh
Then the scorer should continue running and they should see the same page until it finishes

**PB8: full session report**
Given the user did a full session
When the scorer finishes
Then they should see their misconceptions and leet code if relevant. If none relevant, they don't need to see problems with leet code

**PB9: too-short session**
Given the user did a too short session
When they score
Then they should see no score and it was too short

**PB10: no misconceptions**
Given the user had no misconceptions
When the scorer finishes
Then they should see a big celebration that they have no misconceptions. It should make it clear rather than vague and be celebratory.
> [NOTE] Likely RED today: the only all-clear message found (`public/probe.html:2989`) sits in a view marked no longer rendered.
