import * as THREE from 'three'
import { clubIdentity } from '../game/club'
import { cylinderBetween, makeMaterial } from '../game/render'

/** Articulated placeholder wrestler used only by the spectacle comparison page. */
export type WrestlerRig = {
  root: THREE.Group
  torso: THREE.Group
  head: THREE.Group
  armL: THREE.Group
  armR: THREE.Group
  legL: THREE.Group
  legR: THREE.Group
  can: THREE.Group
  canMouth: THREE.Object3D
  playerId: string
}

export function shadowed<T extends THREE.Object3D>(object: T): T {
  object.traverse(node => {
    if (node instanceof THREE.Mesh) {
      node.castShadow = true
      node.receiveShadow = true
    }
  })
  return object
}

function capsuleDown(radius: number, length: number, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 5, 12), material)
  mesh.position.y = -(length / 2 + radius)
  return mesh
}

function buildWateringCan(metal: THREE.Material): { can: THREE.Group; canMouth: THREE.Object3D } {
  const can = new THREE.Group()
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.3, 12), metal)
  can.add(body)
  const spout = cylinderBetween(
    new THREE.Vector3(0, -0.03, 0.1),
    new THREE.Vector3(0, 0.24, 0.56),
    0.045,
    metal,
  )
  can.add(spout)
  const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.055, 0.08, 10), metal)
  rose.position.set(0, 0.255, 0.58)
  rose.rotation.x = -0.7
  can.add(rose)
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.025, 6, 14, Math.PI), metal)
  handle.position.set(0, 0.12, -0.14)
  handle.rotation.x = -Math.PI / 2
  can.add(handle)
  const canMouth = new THREE.Object3D()
  canMouth.position.set(0, 0.28, 0.63)
  can.add(canMouth)
  shadowed(can)
  return { can, canMouth }
}

/** Create Ukko or Garden Hippy with movable arms, legs, torso and head. */
export function createWrestler(playerId: string): WrestlerRig {
  const identity = clubIdentity(playerId)
  const isHippy = playerId === 'garden-hippy'

  const root = new THREE.Group()
  root.name = `wrestler-${playerId}`
  root.rotation.order = 'YXZ'

  const skin = makeMaterial(0xf0b88f, 0.72)
  const skinDark = makeMaterial(0xe2a27c, 0.75)
  const outfit = makeMaterial(identity.color, 0.72)
  const outfitDark = makeMaterial(identity.shaftAccentColor, 0.78)
  const boot = makeMaterial(0x4a3324, 0.86)
  const eye = makeMaterial(0x251b16, 0.4)
  const hair = makeMaterial(0x68442c, 0.9)

  // Legs: pivots at the hips; each leg is a capsule plus a small boot.
  const makeLeg = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group()
    pivot.position.set(side * 0.17, 0.88, 0)
    pivot.add(capsuleDown(0.105, 0.44, outfitDark))
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.15, 0.36), boot)
    foot.position.set(0, -0.71, 0.07)
    pivot.add(foot)
    root.add(pivot)
    return pivot
  }
  const legL = makeLeg(-1)
  const legR = makeLeg(1)

  // Torso group sits at hip height so leaning and bowing stay natural.
  const torso = new THREE.Group()
  torso.position.y = 0.88
  root.add(torso)

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.29, 0.44, 6, 14), outfit)
  body.position.y = 0.32
  torso.add(body)

  // Belt + chest band in the darker club shade.
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.305, 0.305, 0.1, 14), boot)
  belt.position.y = 0.01
  torso.add(belt)
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.06), makeMaterial(0xffd35c, 0.5))
  buckle.position.set(0, 0.01, 0.295)
  torso.add(buckle)

  // Arms: pivots at the shoulders, capsules plus hands.
  const makeArm = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group()
    pivot.position.set(side * 0.37, 0.76, 0)
    pivot.add(capsuleDown(0.095, 0.41, outfit))
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), skin)
    hand.position.y = -0.63
    pivot.add(hand)
    torso.add(pivot)
    return pivot
  }
  const armL = makeArm(-1)
  const armR = makeArm(1)

  // Head with simple eyes, nose, and a player-specific hat.
  const head = new THREE.Group()
  head.position.y = 0.99
  torso.add(head)

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.27, 16, 12), skin)
  head.add(skull)
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), skinDark)
  nose.position.set(0, -0.02, 0.265)
  head.add(nose)
  for (const side of [-1, 1]) {
    const white = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 6), makeMaterial(0xffffff, 0.5))
    white.position.set(side * 0.095, 0.055, 0.235)
    head.add(white)
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 6), eye)
    pupil.position.set(side * 0.095 + 0.008, 0.052, 0.278)
    head.add(pupil)
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.024, 0.025), hair)
    brow.position.set(side * 0.095, 0.128, 0.245)
    brow.rotation.z = side * 0.16
    head.add(brow)
  }

  if (isHippy) {
    // Straw hat with wide brim + droopy moustache.
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.48, 0.06, 18), makeMaterial(0xe8c56a, 0.82))
    brim.position.y = 0.225
    head.add(brim)
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.29, 0.21, 14), makeMaterial(0xd9b04d, 0.82))
    crown.position.y = 0.35
    head.add(crown)
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.286, 0.298, 0.055, 14), makeMaterial(0xf1785f, 0.7))
    band.position.y = 0.275
    head.add(band)
    for (const side of [-1, 1]) {
      const stache = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.04, 0.035), hair)
      stache.position.set(side * 0.07, -0.095, 0.252)
      stache.rotation.z = side * 0.28
      head.add(stache)
    }
  } else {
    // Ukko: orange knit cap with a small folded rim.
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.39, 0.2, 14), makeMaterial(0xef8c4a, 0.75))
    cap.position.y = 0.275
    head.add(cap)
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.405, 0.405, 0.065, 14), makeMaterial(0xd97434, 0.78))
    rim.position.y = 0.19
    head.add(rim)
    const stache = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.038, 0.04), hair)
    stache.position.set(0, -0.1, 0.25)
    head.add(stache)
  }

  const { can, canMouth } = buildWateringCan(makeMaterial(0x83b0c0, 0.45))
  can.position.set(0.5, 0.96, 0.18)
  can.visible = false
  root.add(can)

  shadowed(root)
  return { root, torso, head, armL, armR, legL, legR, can, canMouth, playerId }
}

/** Put a rig back into its neutral standing pose before a variant poses it. */
export function resetRig(rig: WrestlerRig): void {
  rig.root.position.set(0, 0, 0)
  rig.root.rotation.set(0, 0, 0)
  rig.root.scale.set(1, 1, 1)
  rig.torso.position.y = 0.88
  rig.torso.rotation.set(0, 0, 0)
  rig.head.rotation.set(0, 0, 0)
  rig.armL.rotation.set(0, 0, -0.16)
  rig.armR.rotation.set(0, 0, 0.16)
  rig.legL.rotation.set(0, 0, 0)
  rig.legR.rotation.set(0, 0, 0)
  rig.can.visible = false
  rig.can.position.set(0.5, 0.96, 0.18)
  rig.can.rotation.set(0, 0, 0)
}
