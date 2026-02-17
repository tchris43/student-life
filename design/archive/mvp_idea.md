THinking for MVP should include late things otherwise it isn't real enough. But stay true to the original UX and be more focused on informing our suggested time estimates. The day breakdowns of large assignments or study sessions is true to the original design (impage.png).

So for MVP just do AI time estimates (including for late items) and subtask breakdowns. Save for future iterations including late policy in priority calculations and building block assignments.


Let's use GCP function that uses google for ai for our time estimation funciton, secrets in "Secret Manager", IAM roles ... really there are no secrests to manage if we use google apis for AI. SO GCP for the time estimation service and everything else is in the chrome extension. We want to explore using apis from a content script for canvas and either webscraping or injecting to get at JS data for learningsuite (see sample_api). 

There is one other API we will create. Could be on the same service or maybe even the same call as time estimation. But essentially we don't want blocks of time greater than 3 hrs. For a big term paper it should have like a draft 2hrs... research sources 1 hr or something that keeps it under 3 hrs and spread accross multiple days when that makes sense. 

We have an algorithm for putting assignments/study-time to days in a week. First esitmate all times for the week. Then divde total time by 6 (no sundays). We use that result for a "daily time". Then start with the first day and pack it with things that are due soon up to the daily time limit. If we get to a day where it doesn't fit (say Wednesday needs 3 more hours). Then we adjust thursday/friday down by 3 hours (1.5 each) and adjust Mon tues wed up by 3 hours (1 each). Then try again. It is probalby ok to have one day about 20% more than other days without having to redistribute, but not like more than 20%. 

When we break up assignments into chunks the resulting json data representing the assignment should have a property that refers the chunk that needs to happen before it (dependencies). When scheduling those pieces need to go in order and before the final due date. We can help write this algorithm if it is too ambiguous or difficult. 


For now please put all our designs that are past in an archive folder and make a new consolidated MVP plan i nthe root fo the design folder. Please think deeply about this and use this as the direction, but consider all the previous thoughts while staying true to a trimmed focused MVP as described here.