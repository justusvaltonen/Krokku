import { describe, expect, it } from 'vitest'
import manifest from '../shared/course/cases/manifest.json'
import { checkCourseFile, createDefaultCourse, importCourse, serializeCourse, validateCourse } from '../src/game/course'
import { validateCourseFile } from '../shared/course/validate'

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

describe('Manus course files and imports', () => {
  it('the default course exports as a valid course file and imports again', () => {
    const json = serializeCourse(createDefaultCourse())
    expect(checkCourseFile(JSON.parse(json))).toEqual([])
    const imported = importCourse(json)
    expect(imported.objects).toHaveLength(createDefaultCourse().objects.length)
    expect(imported.orderedGates.length).toBeGreaterThan(0)
  })

  it('rejects a bad course file with a readable error', () => {
    expect(() => importCourse('{ not json')).toThrow(/not valid JSON/)
    expect(() => importCourse(JSON.stringify(badUnknownType))).toThrow(/course file is not valid/)
    expect(() => importCourse(JSON.stringify(badDuplicateId))).toThrow(/used more than once/)
    expect(checkCourseFile(badGateMissing)).toEqual(expect.arrayContaining([expect.stringContaining('missing from orderedGates')]))
  })

  it('accepts a Freebuff course and skips slope-zone', () => {
    const imported = importCourse(JSON.stringify(goodFreebuffAll))
    expect(imported.objects.some(object => (object.type as string) === 'slope-zone')).toBe(false)
    expect(imported.objects.length).toBe(goodFreebuffAll.objects.length - 1)
  })

  it('normalizes a valid course file with the existing loader', () => {
    const normalized = validateCourse(goodMinimal)
    expect(normalized.version).toBe(2)
    expect(normalized.objects).toHaveLength(2)
    expect(normalized.orderedGates).toEqual(['gate-1'])
  })
})
