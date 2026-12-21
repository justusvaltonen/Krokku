import * as THREE from 'three'
import { makeMaterial } from '../game/render'
import { shadowed } from './puppet'

/** Bunting flags strung between two poles behind the wrestlers. */
export function createBunting(): THREE.Group {
  const group = new THREE.Group()
  const flagColors = [0xffd35c, 0xf1785f, 0x8be8af]
  const ropePoints: THREE.Vector3[] = []
  for (let i = 0; i <= 20; i += 1) {
    const x = -5.1 + (i / 20) * 10.2
    ropePoints.push(new THREE.Vector3(x, 3.55 - 0.42 * (1 - (x / 5.1) ** 2), -2.35))
  }
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ropePoints), new THREE.LineBasicMaterial({ color: 0xf5e6b8 })))

  const shape = new THREE.Shape()
  shape.moveTo(-0.17, 0)
  shape.lineTo(0.17, 0)
  shape.lineTo(0, -0.42)
  shape.closePath()
  const flagGeo = new THREE.ShapeGeometry(shape)
  for (let i = 0; i < 10; i += 1) {
    const x = -4.6 + i * 1.02
    const y = 3.55 - 0.42 * (1 - (x / 5.1) ** 2)
    const flag = new THREE.Mesh(
      flagGeo,
      new THREE.MeshStandardMaterial({ color: flagColors[i % 3], side: THREE.DoubleSide, roughness: 0.8 }),
    )
    flag.position.set(x, y, -2.34)
    flag.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.05
    group.add(flag)
  }
  const poleMat = makeMaterial(0x5b3a26, 0.9)
  for (const side of [-1, 1]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.085, 3.5, 8), poleMat)
    pole.position.set(side * 5.25, 1.75, -2.35)
    group.add(pole)
  }
  shadowed(group)
  return group
}

export type CrowdMember = {
  root: THREE.Group
  head: THREE.Group
  armL: THREE.Group
  armR: THREE.Group
  phase: number
}

export type Crowd = {
  group: THREE.Group
  members: CrowdMember[]
}

const CROWD_COLORS = [0x4fa3d1, 0xf1785f, 0x8be8af, 0xffd35c, 0xb48ad8, 0xe8c56a, 0x8fd3c7, 0xd97b8f]
const CROWD_HATS = [0xef8c4a, 0xd9b04d, 0x3b4a6b, 0xf5e6b8]

/** A small standing crowd on the camera side, just outside the ring. */
export function createCrowd(): Crowd {
  const group = new THREE.Group()
  group.name = 'wrestling-crowd'
  const members: CrowdMember[] = []
  const count = 14
  const bodyGeo = new THREE.CapsuleGeometry(0.21, 0.34, 4, 10)
  const headGeo = new THREE.SphereGeometry(0.16, 10, 8)
  const armGeo = new THREE.CapsuleGeometry(0.065, 0.3, 3, 8)
  const hatGeo = new THREE.CylinderGeometry(0.14, 0.21, 0.12, 10)
  for (let i = 0; i < count; i += 1) {
    // Two side arcs of the ring (local +z is the side the camera looks from),
    // so the crowd flanks the action and is not hidden by the HUD banner.
    const side = i % 2 === 0 ? 1 : -1
    const rank = Math.floor(i / 2) / (count / 2 - 1)
    const angle = side * (0.6 + rank * 0.85)
    const jitter = Math.sin(i * 12.9898) * 0.22
    const radius = 4.5 + jitter + (i % 2) * 0.4
    const x = Math.sin(angle) * radius
    const z = Math.cos(angle) * radius + 0.4
    const root = new THREE.Group()
    root.position.set(x, 0, z)
    root.rotation.y = Math.atan2(-x, -z)

    const skin = makeMaterial(0xf0b88f, 0.75)
    const shirt = makeMaterial(CROWD_COLORS[i % CROWD_COLORS.length], 0.78)
    const body = new THREE.Mesh(bodyGeo, shirt)
    body.position.y = 0.5
    root.add(body)

    const head = new THREE.Group()
    head.position.y = 0.98
    root.add(head)
    head.add(new THREE.Mesh(headGeo, skin))
    const hat = new THREE.Mesh(hatGeo, makeMaterial(CROWD_HATS[i % CROWD_HATS.length], 0.82))
    hat.position.y = 0.13
    head.add(hat)

    const makeArm = (side: -1 | 1): THREE.Group => {
      const pivot = new THREE.Group()
      pivot.position.set(side * 0.25, 0.72, 0)
      const mesh = new THREE.Mesh(armGeo, shirt)
      mesh.position.y = -0.17
      pivot.add(mesh)
      root.add(pivot)
      return pivot
    }
    const armL = makeArm(-1)
    const armR = makeArm(1)

    shadowed(root)
    group.add(root)
    members.push({ root, head, armL, armR, phase: i * 1.7 })
  }
  return { group, members }
}

/** Pose the crowd: quiet sway when calm, jump and wave when awake. */
export function updateCrowd(crowd: Crowd, time: number, awake: boolean): void {
  for (const member of crowd.members) {
    const t = time + member.phase
    if (awake) {
      const jump = Math.abs(Math.sin(time * 5 + member.phase))
      member.root.position.y = jump * 0.12
      member.root.rotation.z = Math.sin(time * 4 + member.phase) * 0.06
      const wave = Math.sin(time * 9 + member.phase) * 0.35
      member.armL.rotation.set(0, 0, -2.38 + wave)
      member.armR.rotation.set(0, 0, 2.38 + wave)
      member.head.rotation.set(-0.1 + Math.sin(time * 5 + member.phase) * 0.08, 0, 0)
    } else {
      member.root.position.y = 0
      member.root.rotation.z = Math.sin(t * 0.45) * 0.015
      member.armL.rotation.set(0, 0, -0.22 + Math.sin(t * 0.6) * 0.05)
      member.armR.rotation.set(0, 0, 0.22 - Math.sin(t * 0.6) * 0.05)
      member.head.rotation.set(0, Math.sin(t * 0.35) * 0.18, 0)
    }
  }
}

/** Padded corner post for the top-rope moves, on the right side of the ring. */
export function createCornerPost(): THREE.Group {
  const group = new THREE.Group()
  group.position.set(3.5, 0, 0)
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 2.55, 10), makeMaterial(0x3b4a6b, 0.8))
  pole.position.y = 1.275
  group.add(pole)
  const padColors = [0xffd35c, 0xf1785f, 0xfff5d4]
  padColors.forEach((color, index) => {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.62), makeMaterial(color, 0.75))
    pad.position.set(-0.16, 0.62 + index * 0.46, 0)
    group.add(pad)
  })
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.14, 10), makeMaterial(0xd94f3d, 0.7))
  cap.position.y = 2.6
  group.add(cap)
  shadowed(group)
  return group
}
