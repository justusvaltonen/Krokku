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
