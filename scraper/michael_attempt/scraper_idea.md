OK There are two LMS here at BYU. Canvas and LearningSuite.

I'd like to explore out he flow using python.
C:\repos\student-life\.venv

1. Visit canvas.byu.edu. Enumerate active courses. Filter to courses where I am a student and they are for the current semester.
2. Visit learningsuite.byu.edu. Enumerate active courses. Filter to courses where I am a student and they are for the current semester.


Using what I learn from 1 and 2 I will now have a list of "paths to courses".

Canvas exposes a "total picture" ICS link that has all due dates for all courses. 
Learning suite has a per course ICS link. Example: https://learningsuite.byu.edu/iCalFeed/ical.php?courseID=HYCZtyCt7UO9

Each course will generally have a syllabus.

I eventually want a content.js script that will be injected and fetch the data I need depending on the page I am on. I'll have a chrome extension that has host permission for canvas.byu.edu and learningsuite.byu.edu. It will also have a flow to get you logged in to both sites so we have access to cookies and auth. 

Right now I'm just wanting to clearly document the steps to go from the root pages to have a clear list of courses. People can be TAs or professors. I want the ability to filter based on ROLE. LearningSuite and Canvas have different ways of determining role.

I think it might be helpful to start a browser and walk through these things and record the URL sequence and html, requests, that are needed to get the data.