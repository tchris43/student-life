// course-access — does a course pay for this session?
//
// A student who joins a course with its code works on the course's own items at no
// charge: the professor's course is the access, not the student's wallet (handoff
// 2026-11-11, Taylor: "Unpaid students can start course projects"). This module is
// the one place that decides it, so the session-start gate never has to know what a
// course copy looks like.
//
// HIDES: the copy shape (is_template=false + course_id), and that enrollment is
// re-checked on every session start rather than trusted from the copy existing.
//
// AUDIT: fails CLOSED. Any read that comes back empty (db.getProject returns null on
// error) answers false, and the caller falls through to the normal paywall. A DB
// hiccup can cost a student a 402 they should not see; it can never hand out a free
// session.
// AUDIT: the course OWNER is covered too, so a professor previewing their own course
// copy is never charged. Owners do not normally hold copies (they preview templates).
'use strict';

async function courseCoversProject(db, userId, projectId) {
  if (!userId || !projectId) return false;
  const project = await db.getProject(userId, projectId);   // owner-scoped
  if (!project || project.isTemplate || !project.courseId) return false;
  const course = await db.getCourseLight(project.courseId);
  if (!course) return false;
  if (course.owner_id === userId) return true;
  // Re-checked every start: a student removed from the course loses the free pass
  // even though their copy still exists.
  return !!(await db.isEnrolledIn(userId, project.courseId));
}

module.exports = { courseCoversProject };
