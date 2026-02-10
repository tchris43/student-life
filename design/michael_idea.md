# Overview

This chrome extension will help students succeed and catch up in courses by letting them know what assignments they should be working on (whether they are past due or upcoming). It will have some nice UX features to code items that are over due or coming in hot versus items that have plenty of time to complete. The idea of "fire" and "ice" was proposed for ux signals on how important it is to get an assignment done.

There are two learning management systems at BYU where will build this tool. canvas.byu.edu and learningsuite.byu.edu. Learning suite is eventually going away, but we will support it fully. Our ambition is to collect all relevant course data including syllabus, assignments, weighted categories, submission of assignments, descriptions, etc.. The idea of using an extension is that we will be able to quickly fetch data using js to and their current auth get all the data we need with no app-specific sign-in experience. There will be some setup UX like a wizard that detects what data we have and what access tokens we have and direct them to the URLs to login if we don't have the data yet. The extension manifest will have site permissions for those URLs and will be able to get the data once they visit them.

Once they have been visisted the site will show some UX that lists upcoming assignments (or past due ones) and the associated "time estimate" for those aasigments.


There are main areas for development here:
- Cloud API that we will build and manage that will take the data about an assignment and course and calculate the "time estimate" for that assignment.