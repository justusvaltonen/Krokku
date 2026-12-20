/**
 * Shared course-file validator. BOTH the Freebuff game/editor and the Manus
 * editor use this file, so one schema gives one verdict on both sides.
 *
 * It checks a parsed course file against `course.schema.json` (a small,
 * dependency-free JSON Schema evaluator for the keywords the schema uses),
 * then applies the rules JSON Schema cannot express: unique object ids and a
 * complete, gate-only `orderedGates` list.
 *
 * No DOM and no Node APIs: safe in the browser bundle and in vitest.
 */

import schema from './course.schema.json'

export type CourseIssue = {
  /** JSON Pointer to the bad value, e.g. `/objects/0/transform/scale`. */
  path: string
  /** Rule that failed: a JSON Schema keyword or a named extra rule. */
  code: string
  message: string
}

export type CourseFileValidation = {
  ok: boolean
  errors: CourseIssue[]
}

type SchemaNode = {
  type?: string | string[]
  const?: unknown
  enum?: unknown[]
  required?: string[]
  properties?: Record<string, SchemaNode>
  additionalProperties?: boolean | SchemaNode
  items?: SchemaNode
  minLength?: number
  maxLength?: number
  minimum?: number
  maximum?: number
  exclusiveMinimum?: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function joinPath(path: string, key: string): string {
  return `${path}/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`
}

function matchesType(value: unknown, type: string): boolean {
  switch (type) {
    case 'object':
      return isRecord(value)
    case 'array':
      return Array.isArray(value)
    case 'string':
      return typeof value === 'string'
    case 'boolean':
      return typeof value === 'boolean'
    case 'null':
      return value === null
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value)
    default:
      return false
  }
}

function checkNode(value: unknown, node: SchemaNode, path: string, errors: CourseIssue[]): void {
  if (node.type !== undefined) {
    const types = Array.isArray(node.type) ? node.type : [node.type]
    if (!types.some(type => matchesType(value, type))) {
      errors.push({ path, code: 'type', message: `expected ${types.join(' or ')}` })
      return
    }
  }

  if (node.const !== undefined && value !== node.const) {
    errors.push({ path, code: 'const', message: `must be ${JSON.stringify(node.const)}` })
  }

  if (node.enum !== undefined && !node.enum.includes(value)) {
    errors.push({ path, code: 'enum', message: `must be one of: ${node.enum.join(', ')}` })
  }

  if (typeof value === 'string') {
    if (node.minLength !== undefined && value.length < node.minLength) {
      errors.push({ path, code: 'minLength', message: `must have at least ${node.minLength} characters` })
    }
    if (node.maxLength !== undefined && value.length > node.maxLength) {
      errors.push({ path, code: 'maxLength', message: `must have at most ${node.maxLength} characters` })
    }
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    if (node.minimum !== undefined && value < node.minimum) {
      errors.push({ path, code: 'minimum', message: `must be at least ${node.minimum}` })
    }
    if (node.exclusiveMinimum !== undefined && value <= node.exclusiveMinimum) {
      errors.push({ path, code: 'exclusiveMinimum', message: `must be greater than ${node.exclusiveMinimum}` })
    }
    if (node.maximum !== undefined && value > node.maximum) {
      errors.push({ path, code: 'maximum', message: `must be at most ${node.maximum}` })
    }
  }

  if (Array.isArray(value) && node.items) {
    value.forEach((item, index) => checkNode(item, node.items as SchemaNode, joinPath(path, String(index)), errors))
  }

  if (isRecord(value)) {
    for (const key of node.required ?? []) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) {
        errors.push({ path: joinPath(path, key), code: 'required', message: `missing required field "${key}"` })
      }
    }
    for (const [key, child] of Object.entries(value)) {
      const childPath = joinPath(path, key)
      const propertySchema = node.properties?.[key]
      if (propertySchema) {
        checkNode(child, propertySchema, childPath, errors)
      } else if (node.additionalProperties === false) {
        errors.push({ path: childPath, code: 'additionalProperties', message: `unknown field "${key}"` })
      } else if (isRecord(node.additionalProperties)) {
        checkNode(child, node.additionalProperties as SchemaNode, childPath, errors)
      }
    }
  }
}

/** Rules beyond JSON Schema: ids must be unique; orderedGates must name every gate exactly once. */
function checkCourseRules(raw: unknown, errors: CourseIssue[]): void {
  if (!isRecord(raw)) return
  const objects = raw.objects
  if (!Array.isArray(objects)) return

  const ids = new Set<string>()
  objects.forEach((object, index) => {
    if (!isRecord(object) || typeof object.id !== 'string') return
    if (ids.has(object.id)) {
      errors.push({
        path: joinPath('/objects', `${index}/id`),
        code: 'unique-id',
        message: `object id "${object.id}" is used more than once`,
      })
    }
    ids.add(object.id)
  })

  if (!Array.isArray(raw.orderedGates)) return
  const gateIds = new Set<string>()
  for (const object of objects) {
    if (isRecord(object) && object.type === 'gate' && typeof object.id === 'string') gateIds.add(object.id)
  }

  const listed = new Set<string>()
  raw.orderedGates.forEach((id, index) => {
    if (typeof id !== 'string') return
    if (!ids.has(id)) {
      errors.push({
        path: joinPath('/orderedGates', String(index)),
        code: 'gate-order-unknown',
        message: `orderedGates names "${id}", which is not an object in this course`,
      })
    } else if (!gateIds.has(id)) {
      errors.push({
        path: joinPath('/orderedGates', String(index)),
        code: 'gate-order-not-gate',
        message: `orderedGates names "${id}", which is not a gate`,
      })
    }
    if (listed.has(id)) {
      errors.push({
        path: joinPath('/orderedGates', String(index)),
        code: 'gate-order-duplicate',
        message: `gate "${id}" is listed more than once in orderedGates`,
      })
    }
    listed.add(id)
  })

  objects.forEach((object, index) => {
    if (isRecord(object) && object.type === 'gate' && typeof object.id === 'string' && !listed.has(object.id)) {
      errors.push({
        path: joinPath('/objects', `${index}/id`),
        code: 'gate-order-missing',
        message: `gate "${object.id}" is missing from orderedGates`,
      })
    }
  })
}

/** Check one parsed course file. `ok` is true only when there are no errors. */
export function validateCourseFile(raw: unknown): CourseFileValidation {
  const errors: CourseIssue[] = []
  checkNode(raw, schema as unknown as SchemaNode, '', errors)
  checkCourseRules(raw, errors)
  return { ok: errors.length === 0, errors }
}

/** One-line text for error messages in the editor UI and in thrown errors. */
export function formatCourseIssues(errors: CourseIssue[]): string {
  return errors.map(error => `${error.path || '/'}: ${error.message}`).join('; ')
}
