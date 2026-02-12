
4. 
Has session-based Canvas API been tested from an extension?

Tested this out and it needs to be injected from a content script, it will not work from any other location. CORS is very much enabled, but that is the whole point of using an extension. Tested a specific api documented here: design\sample_api\canvas_assignments.md


9. 
We will just sync user data that we cannot download from Canvas (under 100K - things like their goals and whatever data we have from "plus/minus" buttons they've clicked). We think for the MVP the amount of text description data that we will download will fit in the 10mb local storage limit6.

6. Seems like in design\sample_api\canvas_assignments.md it was able to get a large course list of assignments without pagination. We are not using HTML scraping we are using APIs.

In general we will support learningsuite. IT is 100% a deal breaker if students cannot access their learning suite data.

Learning suite is not a SPA and it is more hacky to get the info. However, it is not going to ever change! So if we figure it out, it will work going forward. See design\sample_api\learningsuite_assignements.md for an example of fetching the "documents page". Open question that you might be able to answer is whether some injected script could just grab the giant js data object they have on that page or if we'd need to parse it out.




MVP for us means a small pilot for 10 users.

Since MVP is only 10 users, we will not do any "cost saving" features like centralized storage or hashing assignments for MVP. We want to first just get the experience working.

