This file details how I would like to redesign the RAG pipeline. 

We will use Michael's scraper (gets the calendar, syllabi, and rubrics). Then we will provide this context directly to the AI using our new `batch_run.py` prompt template to do the estimation. Note: injecting full rubrics tends to make the AI's time estimates lean slightly high, which provides a safe buffer but should be monitored.

After that, we will schedule with a completely different algorithm:

Start at the due date for the assignment and work backwards. If it can be completed in one sitting, then it can sit on the due date. If it has to be broken up, then make sure to add a buffer day and artificially move the due date one day earlier to give space for additional time. An assignment that has multiple time blocks can have one time block each day, but there should be a buffer day after every two days.