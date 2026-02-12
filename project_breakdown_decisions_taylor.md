**Some Brainstorming found in design/ideas/taylor_ideas/options.md**

10. Don't ask for user grades in MVP. May ask for them in the future to show them if they are on track.

14. Use stepper buttons and also the option to directly click on the number and type to replace it. (MR: this is for days, so each day has a stepper that would push hours around for that day)

15. For now we will just be giving Estimates of how long each thing will take, not scheduling it. So for MVP no buffers are necessary. (MR: That means just like the picture, we have a hours allotted to each day but we don't schedule the exact time of day they will do it.... just that it fits on that day (assuming they have that many hours available that day as updated by the steppers))

7.  (MR: for MVP let's not worry about this, hopefully we only make a few calls to canvas anyway)

8. Content script so that we are authenticated and not blocked by CORS (MR: Also on learningsuite we may even want to inject into the page from the content script if possible to get the existing js objects....)

11. Store locally to make it more simple for Learning Suite (MR: we have to brocker the data transfer using our extension. So get all data locally and then send it up. That is the point of the extension - it gives us access to the data, nothing else has access.)

12. For MVP, we will absorb it because it will be minimal. Once we scale, we will switch to a backend database and just make the estimation call once for each course (unless the course updates). Then the users can access those estimates if their course fingerprint is the same. This way we can absorb the cost. (MR: I'll pay it)

13. Automatic since caching estimates will help control cost. (MR: We are not trying to save money on the MVP - Automatically processing the whole course will hopefully be just fine for our 10 users. (at most 50 courses))

16. For the MVP, probably go with Option D from options.md : (estimated_hours / available_hours_until_due (that aren't scheduled for other assignments)) × category_weight × (points / category_total_points) * Credit_hours. May continue to experiment with this one though especially on whether credit_hours should have that much of a weight. May also experiment with the other options, but for now, Option D seems like the most comprehensive option. For a simple option simply based on time, we could experiment with option A. 

17. In the priority algorithm, when calculating the hours/available hours, if the assignment is overdue, then it will actually pull it out of the normal ranking. It will label it as overdue, pull TA hours (from syllabus if possible), and then prioritize it with the normal algorithm but showing hours/available hours as 1. The user can either check it off or ignore it so that it goes away if it is trivial. I think every item should have that checkoff/ignore option. 

18. If possible to detect latework policies from canvas for that course, then list that next to the assignment once it is overdue or the time constraint gets close to 1 or more. (Or some other threshold)