/**
 * Course sharing (F4): encode a course into a URL hash and open a shared course
 * from a link. No DOM access beyond the URL helpers and no Three.js: the same
 * code runs in the browser and in unit tests.
 */
import { validateCourseFile } from './courseSchema'
import { loadCourse } from './world'
import type { WemblyCourse } from './world'

const SHARE_HASH_KEY = 'course'
const SHARE_MODE = 'play'

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlToBytes(value: string): Uint8Array | null {
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value)) return null
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** Encode a course as URL-safe base64 of its compact JSON. */
export function encodeShareCourse(course: WemblyCourse): string {
  const bytes = new TextEncoder().encode(JSON.stringify(course))
  return bytesToBase64Url(bytes)
}

/** Decode and validate a shared course. Bad, old or unsafe data returns null. */
export function decodeShareCourse(encoded: string | null | undefined): WemblyCourse | null {
  if (!encoded) return null
  try {
    const bytes = base64UrlToBytes(encoded)
    if (!bytes) return null
    const raw: unknown = JSON.parse(new TextDecoder().decode(bytes))
    if (!validateCourseFile(raw).ok) return null
    return loadCourse(raw)
  } catch {
    return null
  }
}

/** Read a shared course from a URL hash like `#course=<encoded>`. */
export function parseShareHash(hash: string): WemblyCourse | null {
  const clean = hash.startsWith('#') ? hash.slice(1) : hash
  if (!clean) return null
  const params = new URLSearchParams(clean)
  return decodeShareCourse(params.get(SHARE_HASH_KEY))
}

/** Share link: opens the course in play mode with the course in the URL hash. */
export function buildShareUrl(course: WemblyCourse, base: { origin: string; pathname: string }): string {
  return `${base.origin}${base.pathname}?mode=${SHARE_MODE}#${SHARE_HASH_KEY}=${encodeShareCourse(course)}`
}
