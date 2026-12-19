import { describe, expect, it } from 'vitest'
import { OBSTACLE_PROFILES, createCourseObject, createDefaultCourse, resolveTreeShot, validateTreeRoutes, type CourseDocument } from '../src/game/course'
import { HITTING_STYLE_IDS, HITTING_STYLES, simulateStyleShot } from '../src/game/hitting-styles'

describe('Wembly trees and hitting styles', () => {
  it('registers all four fixed tree profiles', () => {
    expect(Object.keys(OBSTACLE_PROFILES)).toEqual(['fallen-tree', 'fallen-tree-with-jump', 'big-tree', 'small-tree'])
    expect(OBSTACLE_PROFILES['fallen-tree-with-jump']?.clearanceHeight).toBe(1.6)
  })
  it('keeps tree collisions finite and immovable', () => {
    const shot = { position: { x: 0, y: 0, z: 0 }, velocity: { x: 4, y: 0, z: 1 }, handleHeight: 0.4, verticalLaunch: 0 }
    const result = resolveTreeShot(createCourseObject('fallen-tree', 0), shot)
    expect(result.collided).toBe(true); expect(result.obstacleMoved).toBe(false); expect(Number.isFinite(result.velocity.x)).toBe(true); expect(Number.isFinite(result.velocity.z)).toBe(true)
  })
  it('only clears the jump log at the explicit threshold', () => {
    const tree = createCourseObject('fallen-tree-with-jump', 0)
    expect(resolveTreeShot(tree, { position: { x: 0, y: 0, z: 0 }, velocity: { x: 1, y: 0, z: 0 }, handleHeight: 0.3, verticalLaunch: 1.59 }).collided).toBe(true)
    expect(resolveTreeShot(tree, { position: { x: 0, y: 0, z: 0 }, velocity: { x: 1, y: 0, z: 0 }, handleHeight: 0.3, verticalLaunch: 1.6 }).cleared).toBe(true)
  })
  it('classifies a deliberately blocked route and an open route', () => {
    const open = createDefaultCourse(); open.objects = open.objects.filter(object => !object.type.includes('tree')); expect(validateTreeRoutes(open).status).toBe('open')
    const blocked = { ...open, objects: [...open.objects, createCourseObject('big-tree', 0, { x: 0.5, z: 0.5 }), createCourseObject('small-tree', 0, { x: 0.5, z: 0.5 })] } as CourseDocument
    expect(validateTreeRoutes(blocked).overlapping.length).toBeGreaterThan(0)
  })
  it.each(HITTING_STYLE_IDS)('simulates %s with bounded finite physics', style => {
    const shot = simulateStyleShot(style, { x: 1, z: 0.2 }, 8)
    expect(HITTING_STYLES[style].pose.length).toBeGreaterThan(0); expect(Number.isFinite(shot.velocity.x)).toBe(true); expect(Number.isFinite(shot.velocity.y)).toBe(true); expect(Math.hypot(shot.velocity.x, shot.velocity.z)).toBeLessThanOrEqual(24)
  })
})
