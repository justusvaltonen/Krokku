import * as THREE from 'three'
import { GRASS_LEVELS, type GrassLevel } from './config'
import { cylinderBetween, makeTextSprite } from './render'
import { rng } from './rng'
import { groundY, type WemblyCourse } from './world'

export const COURSE_EVENTS = [
  ['auto', 'Wrestling — automatic'], ['players', 'Wrestling — player brawl'],
  ['watering', 'Wrestling — watering dispute'], ['yoga', 'Blackmetal Yoga Crew'],
  ['geese', 'Goose Invasion'], ['off', 'None — scenery only'],
] as const
export type ParkEvent = 'geese' | 'yoga'

/** Grass tick 0 is Trimmed, the marble-smooth floor. */
export function gooseGrass(grass: GrassLevel): GrassLevel {
  return GRASS_LEVELS[Math.max(0, GRASS_LEVELS.indexOf(grass) - 2)]
}

export function parkEventScenery(kind: ParkEvent, course: WemblyCourse, x: number, z: number): THREE.Group {
  const group = new THREE.Group()
  group.name = `park-event-${kind}`
  const at = (mesh: THREE.Object3D, px: number, pz: number, lift: number) => {
    mesh.position.set(px, groundY(px, pz, course) + lift, pz)
    group.add(mesh)
  }
  if (kind === 'geese') {
    const random = rng(course.seed ^ 0x6005e)
    const material = new THREE.MeshBasicMaterial({ color: 0xfffdef, polygonOffset: true, polygonOffsetFactor: -4 })
    const geometry = new THREE.CircleGeometry(1, 7).rotateX(-Math.PI / 2)
    for (let i = 0; i < 80; i++) {
      const spot = new THREE.Mesh(geometry, material)
      spot.scale.set(0.13 + random() * 0.22, 1, 0.12 + random() * 0.27)
      const px = i < 40 ? THREE.MathUtils.clamp(x + (random() - .5) * 15, -course.bounds.width / 2, course.bounds.width / 2) : (random() - .5) * course.bounds.width
      const pz = i < 40 ? THREE.MathUtils.clamp(z + (random() - .5) * 15, -course.bounds.depth / 2, course.bounds.depth / 2) : (random() - .5) * course.bounds.depth
      at(spot, px, pz, 0.035)
    }
  } else {
    const black = new THREE.MeshStandardMaterial({ color: 0x17121e, emissive: 0x221334, emissiveIntensity: .45 })
    const face = new THREE.MeshStandardMaterial({ color: 0xf3eeee })
    const mat = new THREE.MeshStandardMaterial({ color: 0x652a77 })
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
    for (let i = -1; i <= 1; i++) {
      const yogi = new THREE.Group()
      const bench = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.06, 1.25), mat)
      bench.position.y = .04
      const head = new THREE.Mesh(new THREE.SphereGeometry(.21, 12, 8), face)
      head.position.y = 1.07
      yogi.add(bench, head, cylinderBetween(v(0,.27,0), v(0,.89,0), .21, black))
      for (const side of [-1, 1]) {
        yogi.add(cylinderBetween(v(0,.78,0), v(side * .39,1.32,0), .078, black),
          cylinderBetween(v(0,.27,0), v(side * .61,.18,.24), .12, black),
          cylinderBetween(v(side * .61,.18,.24), v(-side * .19,.15,.43), .1, black))
      }
      at(yogi, x + i * 1.95, z, 0)
    }
  }
  const label = makeTextSprite(kind === 'geese' ? 'GOOSE INVASION' : 'BLACKMETAL YOGA CREW')
  at(label, x, z, 2.15)
  return group
}
