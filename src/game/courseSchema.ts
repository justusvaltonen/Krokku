/**
 * Strict course-file check for the Freebuff game and editor.
 * The schema and the checker live in `shared/course/` and are shared with the
 * Manus editor, so both sides give the same verdict on the same file.
 */

import { formatCourseIssues, validateCourseFile } from '../../shared/course/validate'
import type { CourseFileValidation } from '../../shared/course/validate'

export { validateCourseFile }
export type { CourseFileValidation }

/** Throw a readable error when a parsed course file does not follow the shared schema. */
export function assertValidCourseFile(raw: unknown): void {
  const result = validateCourseFile(raw)
  if (!result.ok) throw new Error(`course file is not valid (${formatCourseIssues(result.errors)})`)
}
