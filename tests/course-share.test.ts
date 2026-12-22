import { describe, expect, it } from 'vitest'
import rawCourse from '../wembly-course.json'
import { buildShareUrl, decodeShareCourse, encodeShareCourse, parseShareHash } from '../src/game/share'
import { loadCourse } from '../src/game/world'
import type { WemblyCourse } from '../src/game/world'

const course = loadCourse(rawCourse)

describe('course sharing (F4)', () => {
  it('encodes a course into URL-safe base64 and decodes it unchanged', () => {
    const encoded = encodeShareCourse(course)
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(decodeShareCourse(encoded)).toEqual(course)
    expect(parseShareHash(`#course=${encoded}`)).toEqual(course)
    expect(parseShareHash(`course=${encoded}`)).toEqual(course)
    expect(parseShareHash('#other=1')).toBeNull()
    expect(parseShareHash('')).toBeNull()
  })

  it('rejects bad base64, bad JSON and invalid courses', () => {
    expect(decodeShareCourse('')).toBeNull()
    expect(decodeShareCourse(null)).toBeNull()
    expect(decodeShareCourse('!!!not-base64!!!')).toBeNull()
    expect(decodeShareCourse(btoa('{not json').replace(/=+$/, ''))).toBeNull()
    // Valid base64 + JSON, but not a course file.
    expect(decodeShareCourse(btoa('{}').replace(/=+$/, ''))).toBeNull()
    expect(decodeShareCourse(btoa('"a string"').replace(/=+$/, ''))).toBeNull()
    const broken = { ...rawCourse, objects: [{ ...rawCourse.objects[0], type: 'unknown-type' }] }
    expect(decodeShareCourse(encodeShareCourse(broken as unknown as WemblyCourse))).toBeNull()
  })

  it('builds a play link whose hash decodes back to the same course', () => {
    const url = buildShareUrl(course, { origin: 'https://example.test', pathname: '/Krokku/' })
    expect(url.startsWith('https://example.test/Krokku/?mode=play#course=')).toBe(true)
    expect(url.length).toBeLessThan(20000)
    const parsed = new URL(url)
    expect(parsed.searchParams.get('mode')).toBe('play')
    expect(parseShareHash(parsed.hash)).toEqual(course)
  })
})
