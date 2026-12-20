import { describe, expect, it } from 'vitest'
import manifest from '../shared/course/cases/manifest.json'
import { validateCourseFile } from '../src/game/courseSchema'
import { loadCourse } from '../src/game/world'
import { addObject, createEditor, exportCourse, importCourse, updateCourse } from '../src/editor/model'
import wemblyCourse from '../wembly-course.json'
import wrestlingCourse from '../wrestling-course.json'

import goodMinimal from '../shared/course/cases/good/minimal.json'
import goodFreebuffAll from '../shared/course/cases/good/freebuff-all-types.json'
import goodManusAll from '../shared/course/cases/good/manus-all-types.json'
import badRootNotObject from '../shared/course/cases/bad/root-not-object.json'
import badWrongVersion from '../shared/course/cases/bad/wrong-version.json'
import badMissingBounds from '../shared/course/cases/bad/missing-bounds.json'
import badBounds from '../shared/course/cases/bad/bad-bounds.json'
import badGrassHeight from '../shared/course/cases/bad/bad-grassheight.json'
import badValleyNotFixed from '../shared/course/cases/bad/valley-not-fixed.json'
import badUnknownType from '../shared/course/cases/bad/unknown-object-type.json'
import badMissingTransformField from '../shared/course/cases/bad/missing-transform-field.json'
import badPosition from '../shared/course/cases/bad/position-out-of-range.json'
import badScale from '../shared/course/cases/bad/bad-scale.json'
import badPropertyValue from '../shared/course/cases/bad/bad-property-value.json'
import badDuplicateId from '../shared/course/cases/bad/duplicate-id.json'
import badGateUnknown from '../shared/course/cases/bad/gate-order-unknown.json'
import badGateNotGate from '../shared/course/cases/bad/gate-order-not-gate.json'
import badGateMissing from '../shared/course/cases/bad/gate-order-missing.json'

const CASES: Record<string, unknown> = {
  'good/minimal.json': goodMinimal,
  'good/freebuff-all-types.json': goodFreebuffAll,
  'good/manus-all-types.json': goodManusAll,
  'bad/root-not-object.json': badRootNotObject,
  'bad/wrong-version.json': badWrongVersion,
  'bad/missing-bounds.json': badMissingBounds,
  'bad/bad-bounds.json': badBounds,
  'bad/bad-grassheight.json': badGrassHeight,
  'bad/valley-not-fixed.json': badValleyNotFixed,
  'bad/unknown-object-type.json': badUnknownType,
  'bad/missing-transform-field.json': badMissingTransformField,
  'bad/position-out-of-range.json': badPosition,
  'bad/bad-scale.json': badScale,
  'bad/bad-property-value.json': badPropertyValue,
  'bad/duplicate-id.json': badDuplicateId,
  'bad/gate-order-unknown.json': badGateUnknown,
  'bad/gate-order-not-gate.json': badGateNotGate,
  'bad/gate-order-missing.json': badGateMissing,
}

describe('shared course schema cases', () => {
  for (const entry of manifest.cases) {
    it(`${entry.ok ? 'accepts' : 'rejects'} ${entry.file}`, () => {
      const result = validateCourseFile(CASES[entry.file])
      expect(result.ok, JSON.stringify(result.errors)).toBe(entry.ok)
      expect([...new Set(result.errors.map(error => error.code))].sort()).toEqual(entry.codes)
    })
  }
})

describe('Freebuff course files and imports', () => {
  it('bundled courses follow the shared schema', () => {
    for (const course of [wemblyCourse, wrestlingCourse]) {
      const result = validateCourseFile(course)
      expect(result.errors).toEqual([])
      expect(result.ok).toBe(true)
    }
  })

  it('an editor export passes, including a Freebuff slope-zone', () => {
    let state = createEditor(loadCourse(wemblyCourse))
    state = addObject(state, 'slope-zone', 0, 0)
    state = updateCourse(state, { seed: 4242, name: 'Edited Wembly' })
    const result = validateCourseFile(JSON.parse(exportCourse(state)))
    expect(result.errors).toEqual([])
  })

  it('the editor import rejects a bad course file and keeps the current course', () => {
    const state = createEditor(loadCourse(wemblyCourse))
    expect(() => importCourse(state, JSON.stringify(badUnknownType))).toThrow(/course file is not valid/)
    expect(() => importCourse(state, JSON.stringify(badDuplicateId))).toThrow(/used more than once/)
    expect(() => importCourse(state, JSON.stringify(goodMinimal))).not.toThrow()
  })
})
