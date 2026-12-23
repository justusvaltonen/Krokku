import * as THREE from 'three'
import type { CourseObject, WemblyCourse } from './world'
import { groundY } from './world'
import { OBJECT_SPECS } from './objectTypes'
import type { CourseObjectType } from './objectTypes'
import { clubIdentity } from './club'
import type { ClubIdentity } from './club'
import { MMA_MIKE_ID, MMA_MIKE_PROFILE } from './mmaMike'

const TAU = Math.PI * 2

export function makeMaterial(color: number, roughness = 0.82): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.04 })
}

export function cylinderBetween(a: THREE.Vector3, b: THREE.Vector3, radius: number, material: THREE.Material): THREE.Mesh {
  const direction = new THREE.Vector3().subVectors(b, a)
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, direction.length(), 10), material)
  mesh.position.copy(a).add(b).multiplyScalar(0.5)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
  return mesh
}

export function makeTextSprite(text: string, color = '#fff7d1'): THREE.Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const context = canvas.getContext('2d')!
  context.font = '700 44px system-ui, sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillStyle = 'rgba(28, 31, 37, .76)'
  context.roundRect(12, 12, 488, 104, 24)
  context.fill()
  context.fillStyle = color
  context.fillText(text, 256, 64)
  const texture = new THREE.CanvasTexture(canvas)
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }))
  sprite.scale.set(2.4, 0.6, 1)
  return sprite
}

/** Ground plane displaced by the course's procedural height field. */
export function createGround(scene: THREE.Scene, course: WemblyCourse): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(course.bounds.width, course.bounds.depth, 64, 48)
  geometry.rotateX(-Math.PI / 2)
  const positions = geometry.attributes.position
  for (let i = 0; i < positions.count; i += 1) {
    const x = positions.getX(i)
    const z = positions.getZ(i)
    positions.setY(i, groundY(x, z, course))
  }
  geometry.computeVertexNormals()
  const ground = new THREE.Mesh(geometry, makeMaterial(0x6f9b52))
  ground.receiveShadow = true
  scene.add(ground)
  return ground
}

export function createPentagram(scene: THREE.Scene, cx: number, cz: number, course: WemblyCourse): THREE.Group {
  const group = new THREE.Group()
  const wood = makeMaterial(0x7c442b)
  const y = groundY(cx, cz, course)
  const points: THREE.Vector3[] = []
  for (let i = 0; i < 5; i += 1) {
    const angle = -Math.PI / 2 + (i * TAU) / 5
    points.push(new THREE.Vector3(cx + Math.cos(angle) * 1.6, y + 0.09, cz + Math.sin(angle) * 1.6))
  }
  for (let i = 0; i < 5; i += 1) {
    group.add(cylinderBetween(points[i], points[(i * 2) % 5], 0.09, wood))
  }
  const label = makeTextSprite('START / PENTAGRAM', '#ffe2a6')
  label.position.set(cx, y + 1.5, cz)
  label.scale.set(2.8, 0.7, 1)
  group.add(label)
  scene.add(group)
  return group
}

export function createGate(scene: THREE.Scene, obj: CourseObject, course: WemblyCourse): THREE.Group {
  const group = new THREE.Group()
  const width = (obj.properties.width as number) || 3.2
  const height = (obj.properties.height as number) || 2.8
  const material = makeMaterial(0xffc857)
  const cx = (obj.transform.x - 0.5) * course.bounds.width
  const cz = (obj.transform.z - 0.5) * course.bounds.depth
  const y = groundY(cx, cz, course)
  const postHeight = height * 0.45
  const left = new THREE.Vector3(-width / 2, postHeight / 2, 0)
  const right = new THREE.Vector3(width / 2, postHeight / 2, 0)
  const postGeo = new THREE.CylinderGeometry(0.1, 0.12, postHeight, 10)
  const leftPost = new THREE.Mesh(postGeo, material)
  leftPost.position.copy(left)
  group.add(leftPost)
  const rightPost = new THREE.Mesh(postGeo, material)
  rightPost.position.copy(right)
  group.add(rightPost)
  group.add(cylinderBetween(new THREE.Vector3(left.x, postHeight, left.z), new THREE.Vector3(right.x, postHeight, right.z), 0.1, material))
  const sign = makeTextSprite(obj.label, '#fff3bd')
  sign.position.set(0, postHeight + 0.5, 0)
  sign.scale.set(1.5, 0.38, 1)
  group.add(sign)
  group.position.set(cx, y, cz)
  group.rotation.y = obj.transform.rotationY
  group.scale.setScalar(obj.transform.scale || 1)
  group.userData.gateId = obj.id
  group.userData.material = material
  scene.add(group)
  return group
}

export function createStick(scene: THREE.Scene, cx: number, cz: number, label: string, course: WemblyCourse): THREE.Group {
  const group = new THREE.Group()
  const wood = makeMaterial(0x7c442b)
  const y = groundY(cx, cz, course)
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 2, 10), wood)
  post.position.set(0, 1, 0)
  group.add(post)
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 8), makeMaterial(0xf5c95e))
  cap.position.set(0, 2.04, 0)
  group.add(cap)
  const sign = makeTextSprite(label, '#ffdf86')
  sign.position.set(0, 2.5, 0)
  sign.scale.set(2, 0.5, 1)
  group.add(sign)
  group.position.set(cx, y, cz)
  scene.add(group)
  return group
}

export function createChair(scene: THREE.Scene, obj: CourseObject, course: WemblyCourse): THREE.Group {
  const group = new THREE.Group()
  const wood = makeMaterial(0xd56a43)
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.15, 1.15), wood)
  seat.position.y = 1.05
  group.add(seat)
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.2, 0.15), wood)
  back.position.set(0, 1.65, -0.5)
  group.add(back)
  for (const x of [-0.5, 0.5]) for (const z of [-0.42, 0.42]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 1.05, 8), wood)
    leg.position.set(x, 0.52, z)
    group.add(leg)
  }
  placeAt(scene, group, obj, course)
  return group
}

export function createBicycle(scene: THREE.Scene, obj: CourseObject, course: WemblyCourse): THREE.Group {
  const group = new THREE.Group()
  const metal = makeMaterial(0x2d4d62, 0.48)
  const wheelMaterial = makeMaterial(0x18242d, 0.42)
  for (const x of [-0.8, 0.8]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.06, 8, 22), wheelMaterial)
    wheel.rotation.y = Math.PI / 2
    wheel.position.set(x, 0.66, 0)
    group.add(wheel)
  }
  group.add(cylinderBetween(new THREE.Vector3(-0.8, 0.66, 0), new THREE.Vector3(-0.05, 1.18, 0), 0.05, metal))
  group.add(cylinderBetween(new THREE.Vector3(-0.05, 1.18, 0), new THREE.Vector3(0.8, 0.66, 0), 0.05, metal))
  group.add(cylinderBetween(new THREE.Vector3(-0.8, 0.66, 0), new THREE.Vector3(0.8, 0.66, 0), 0.05, metal))
  group.add(cylinderBetween(new THREE.Vector3(-0.05, 1.18, 0), new THREE.Vector3(0.2, 1.6, 0), 0.045, metal))
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.04, 6, 12, Math.PI), metal)
  handle.rotation.z = Math.PI / 2
  handle.position.set(0.2, 1.68, 0)
  group.add(handle)
  placeAt(scene, group, obj, course)
  return group
}

export function createCrate(scene: THREE.Scene, obj: CourseObject, course: WemblyCourse): THREE.Group {
  const group = new THREE.Group()
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), makeMaterial(0x9b6a3c))
  mesh.position.y = 0.5
  group.add(mesh)
  placeAt(scene, group, obj, course)
  return group
}

export function createRock(scene: THREE.Scene, obj: CourseObject, course: WemblyCourse): THREE.Group {
  const group = new THREE.Group()
  const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.6, 0), makeMaterial(0x5e6670))
  mesh.position.y = 0.52
  group.add(mesh)
  placeAt(scene, group, obj, course)
  return group
}

/** Nap-Man: a sleeping figure, fixed obstacle with soft deflection + breathing feedback. */
export function createNapMan(scene: THREE.Scene, obj: CourseObject, course: WemblyCourse): THREE.Group {
  const group = new THREE.Group()
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 0.9, 6, 12), makeMaterial(0x8a9bb0))
  body.rotation.z = Math.PI / 2
  body.position.y = 0.4
  group.add(body)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), makeMaterial(0xf0b88f))
  head.position.set(0.75, 0.45, 0)
  group.add(head)
  const label = makeTextSprite(`${obj.label} 💤`, '#cdd6e6')
  label.position.set(0, 1.3, 0)
  label.scale.set(2.2, 0.55, 1)
  group.add(label)
  placeAt(scene, group, obj, course)
  return group
}

/** Generic player body: blue capsule, head and orange hat. */
function buildGenericBody(group: THREE.Group): void {
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.72, 6, 12), makeMaterial(0x3d82a8))
  body.position.y = 0.78
  group.add(body)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), makeMaterial(0xf0b88f))
  head.position.y = 1.52
  group.add(head)
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.42, 0.18, 12), makeMaterial(0xef8c4a))
  hat.position.y = 1.82
  group.add(hat)
}

/**
 * MMA-Mike: ripped bare torso, MMA shorts, Rambo headband and MMA gloves.
 * Torso, arms and legs are articulated groups so the game can pose his
 * air-karate moves (userData.karate).
 */
function buildMmaMikeBody(group: THREE.Group, identity: ClubIdentity): void {
  const profile = MMA_MIKE_PROFILE
  const skin = makeMaterial(profile.skinColor, 0.68)
  const skinShade = makeMaterial(profile.skinShade, 0.72)
  const glove = makeMaterial(profile.gloveColor, 0.5)
  const shorts = makeMaterial(profile.shortsColor, 0.78)
  const trim = makeMaterial(identity.color, 0.7)
  const band = makeMaterial(profile.headbandColor, 0.7)
  const hair = makeMaterial(profile.hairColor, 0.9)

  // Legs pivot at the hips so the karate kicks swing from the hip.
  const makeLeg = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group()
    pivot.position.set(side * 0.17, 0.86, 0)
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.42, 5, 12), skin)
    leg.position.y = -0.36
    pivot.add(leg)
    const calf = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), skinShade)
    calf.position.set(0, -0.4, -0.04)
    pivot.add(calf)
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.11, 0.32), skinShade)
    foot.position.set(0, -0.78, 0.07)
    pivot.add(foot)
    group.add(pivot)
    return pivot
  }
  const legL = makeLeg(-1)
  const legR = makeLeg(1)

  // MMA shorts: dark trunks with the club colour waistband.
  const trunks = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.44, 14), shorts)
  trunks.position.y = 0.9
  group.add(trunks)
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.315, 0.315, 0.11, 14), trim)
  waist.position.y = 1.11
  group.add(waist)

  // Torso group sits at hip height so the lean stays natural in the air.
  const torso = new THREE.Group()
  torso.position.y = 1.12
  group.add(torso)
  const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.22, 6, 14), skin)
  chest.position.y = 0.2
  torso.add(chest)
  const shoulderBar = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.16, 0.3), skin)
  shoulderBar.position.set(0, 0.42, 0)
  torso.add(shoulderBar)
  // Ripped detail: pecs, lats and a six-pack in the shaded skin tone.
  for (const side of [-1, 1]) {
    const pec = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), skinShade)
    pec.scale.set(1.05, 0.85, 0.55)
    pec.position.set(side * 0.135, 0.36, 0.2)
    torso.add(pec)
    const lat = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), skinShade)
    lat.scale.set(0.8, 1, 0.7)
    lat.position.set(side * 0.27, 0.26, -0.02)
    torso.add(lat)
    const trap = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), skinShade)
    trap.scale.set(1, 0.7, 0.9)
    trap.position.set(side * 0.17, 0.52, 0)
    torso.add(trap)
  }
  for (let row = 0; row < 3; row += 1) {
    for (const side of [-1, 1]) {
      const ab = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.075, 0.05), skinShade)
      ab.position.set(side * 0.055, 0.2 - row * 0.105, 0.245)
      torso.add(ab)
    }
  }

  // Neck and head with an angry brow, short hair and a Rambo headband.
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.14, 10), skinShade)
  neck.position.y = 0.55
  torso.add(neck)
  const head = new THREE.Group()
  head.position.y = 0.72
  torso.add(head)
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.255, 16, 12), skin))
  const hairTop = new THREE.Mesh(new THREE.SphereGeometry(0.262, 14, 8, 0, TAU, 0, Math.PI / 2), hair)
  head.add(hairTop)
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), skinShade)
  nose.position.set(0, -0.02, 0.25)
  head.add(nose)
  const eyeMat = makeMaterial(0x251b16, 0.4)
  for (const side of [-1, 1]) {
    const white = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 6), makeMaterial(0xffffff, 0.5))
    white.position.set(side * 0.09, 0.05, 0.22)
    head.add(white)
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 6), eyeMat)
    pupil.position.set(side * 0.09 + 0.006, 0.046, 0.26)
    head.add(pupil)
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.026, 0.025), hair)
    brow.position.set(side * 0.09, 0.115, 0.235)
    brow.rotation.z = side * 0.34
    head.add(brow)
  }
  // Rambo headband: red band around the forehead with two tails at the back.
  const headband = new THREE.Mesh(new THREE.CylinderGeometry(0.262, 0.262, 0.085, 16), band)
  headband.position.y = 0.075
  head.add(headband)
  for (const side of [-1, 1]) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.3, 0.025), band)
    tail.position.set(side * 0.06, -0.06, -0.32)
    tail.rotation.set(0.55, 0, side * 0.22)
    head.add(tail)
  }

  // Arms pivot at the shoulders, with padded MMA gloves on the fists.
  const makeArm = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group()
    pivot.position.set(side * 0.39, 0.42, 0)
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.2, 5, 10), skin)
    upper.position.y = -0.14
    pivot.add(upper)
    const bicep = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 8), skinShade)
    bicep.position.set(0, -0.12, 0.015)
    pivot.add(bicep)
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.2, 5, 10), skin)
    forearm.position.y = -0.42
    pivot.add(forearm)
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 10), glove)
    fist.scale.set(1, 1.15, 1.1)
    fist.position.y = -0.66
    pivot.add(fist)
    const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), glove)
    thumb.position.set(side * -0.09, -0.63, 0.07)
    pivot.add(thumb)
    torso.add(pivot)
    return pivot
  }
  const armL = makeArm(-1)
  const armR = makeArm(1)

  group.userData.gear = ['mma-shorts', 'rambo-headband', 'mma-gloves', 'ripped-torso']
  group.userData.karate = { torso, legL, legR, armL, armR }
}

export function createCharacter(
  scene: THREE.Scene,
  cx: number,
  cz: number,
  course: WemblyCourse,
  identity: ClubIdentity = clubIdentity(),
): THREE.Group {
  const group = new THREE.Group()
  if (identity.playerId === MMA_MIKE_ID) buildMmaMikeBody(group, identity)
  else buildGenericBody(group)
  // Mallet: a pivot at hand height whose head hangs near the ground, so rotating
  // the pivot about local X swings the head down through the ball's line.
  // Positive rotation = cocked back, negative = driven forward (see aim.ts).
  // The full club — grip, shaft (with accent ring) and headed mallet with an
  // identity marker band — carries the player's colour (BACKLOG B5).
  const mallet = new THREE.Group()
  mallet.position.set(-0.3, 0.95, 0.2)
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.75, 8), makeMaterial(0x7a462b))
  shaft.position.y = -0.375
  mallet.add(shaft)
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.041, 0.2, 8), makeMaterial(identity.gripColor, 0.6))
  grip.position.y = -0.1
  mallet.add(grip)
  const accent = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.06, 8), makeMaterial(identity.shaftAccentColor, 0.55))
  accent.position.y = -0.52
  mallet.add(accent)
  const malletHead = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.2), makeMaterial(0xd68f4a))
  malletHead.position.y = -0.76
  mallet.add(malletHead)
  // Marker band wrapping the head so the active player is identifiable at a
  // glance from any angle; same identity colour as the grip.
  const marker = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.17, 0.21), makeMaterial(identity.headMarkerColor, 0.5))
  marker.position.y = -0.76
  mallet.add(marker)
  mallet.rotation.x = 0
  group.add(mallet)
  group.userData.mallet = mallet
  group.userData.playerId = identity.playerId
  group.userData.club = { grip, shaft, accent, head: malletHead, marker }
  // Stow/show the whole club without touching the character body — non-active
  // players keep their club hidden, the active player's stays out at all times.
  group.userData.setClubVisible = (visible: boolean) => {
    mallet.visible = visible
  }
  group.position.set(cx, groundY(cx, cz, course), cz)
  scene.add(group)
  return group
}

/** MMA-Mike's corner coach: stands beside the bench and holds a towel, ready to
 *  wave it. Pure scenery: no ball, no collision, never part of the party. */
export function createCoach(scene: THREE.Scene, cx: number, cz: number, course: WemblyCourse): THREE.Group {
  const group = new THREE.Group()
  const profile = MMA_MIKE_PROFILE.coach
  const skin = makeMaterial(0xd9a37c, 0.72)
  const shirt = makeMaterial(profile.shirtColor, 0.8)
  const pants = makeMaterial(profile.pantsColor, 0.84)
  const cap = makeMaterial(profile.capColor, 0.78)
  const towel = makeMaterial(profile.towelColor, 0.92)

  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.42, 5, 10), pants)
    leg.position.set(side * 0.12, 0.42, 0)
    group.add(leg)
  }
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.48, 6, 12), shirt)
  torso.position.y = 0.92
  group.add(torso)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10), skin)
  head.position.y = 1.58
  group.add(head)
  const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.14, 14), cap)
  capTop.position.y = 1.78
  group.add(capTop)
  const brim = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.04, 0.22), cap)
  brim.position.set(0, 1.72, 0.24)
  group.add(brim)

  // Raised arm holds the towel up on the sideline.
  group.add(cylinderBetween(new THREE.Vector3(0.28, 1.3, 0), new THREE.Vector3(0.36, 1.62, 0.12), 0.075, shirt))
  const hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), skin)
  hand.position.set(0.37, 1.65, 0.12)
  group.add(hand)
  const towelMesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.44, 0.06), towel)
  towelMesh.position.set(0.4, 1.42, 0.15)
  towelMesh.rotation.z = -0.35
  group.add(towelMesh)
  group.position.set(cx, groundY(cx, cz, course), cz)
  group.userData.coach = true
  group.userData.towel = towelMesh
  scene.add(group)
  return group
}

export function createBall(
  scene: THREE.Scene,
  cx: number,
  cz: number,
  radius: number,
  course: WemblyCourse,
  color: number = 0xd94d46,
): THREE.Mesh {
  const ball = new THREE.Mesh(new THREE.SphereGeometry(radius, 18, 12), makeMaterial(color, 0.4))
  ball.castShadow = true
  ball.position.set(cx, groundY(cx, cz, course) + radius, cz)
  scene.add(ball)
  return ball
}

function placeAt(scene: THREE.Scene, group: THREE.Group, obj: CourseObject, course: WemblyCourse): void {
  const cx = (obj.transform.x - 0.5) * course.bounds.width
  const cz = (obj.transform.z - 0.5) * course.bounds.depth
  group.position.set(cx, groundY(cx, cz, course), cz)
  group.rotation.y = obj.transform.rotationY
  group.scale.setScalar(obj.transform.scale || 1)
  group.userData.objectId = obj.id
  scene.add(group)
}

/** A floating marker the game positions above the current target gate (or the finish
 * stick) so large fields stay readable. */
export function createNextGateMarker(scene: THREE.Scene): { group: THREE.Group; cone: THREE.Mesh; label: THREE.Sprite } {
  const group = new THREE.Group()
  const beaconMaterial = new THREE.MeshStandardMaterial({ color: 0x8be8af, emissive: 0x2f7d52, emissiveIntensity: 1.2, roughness: 0.4 })
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.2, 12), beaconMaterial)
  cone.rotation.x = Math.PI
  cone.position.y = 0
  group.add(cone)
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.7, 0.06, 8, 24),
    new THREE.MeshStandardMaterial({ color: 0x8be8af, emissive: 0x2f7d52, emissiveIntensity: 1, roughness: 0.4 }),
  )
  ring.rotation.x = Math.PI / 2
  group.add(ring)
  const label = makeTextSprite('▼ NEXT', '#8be8af')
  label.position.set(0, 1.1, 0)
  label.scale.set(2.6, 0.65, 1)
  group.add(label)
  group.userData.beaconMaterial = beaconMaterial
  scene.add(group)
  return { group, cone, label }
}

/** Collision radius (world units) for an obstacle object. */
export function objectRadius(obj: CourseObject): number {
  return OBJECT_SPECS[obj.type].radius
}

// --- Tree obstacles (placeholder geometry) ---------------------------------

/** Trunk + canopy in whatever colour the type needs. */
function createTreeMesh(height: number, trunkRadius: number, canopyRadius: number, leafColor: number): THREE.Group {
  const group = new THREE.Group()
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(trunkRadius * 0.8, trunkRadius, height, 10),
    makeMaterial(0x6f4a2e),
  )
  trunk.position.y = height / 2
  group.add(trunk)
  const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(canopyRadius, 0), makeMaterial(leafColor))
  canopy.position.y = height + canopyRadius * 0.55
  group.add(canopy)
  return group
}

/** Low log lying across the field; `raised` lifts it to leave a jump gap. */
function createFallenLog(length: number, thickness: number, raised: number): THREE.Group {
  const group = new THREE.Group()
  const log = new THREE.Mesh(new THREE.CylinderGeometry(thickness, thickness * 0.92, length, 10), makeMaterial(0x7c442b))
  log.rotation.z = Math.PI / 2
  log.position.y = thickness + raised
  group.add(log)
  // Cut ends so the log reads as timber, not a pipe.
  for (const side of [-1, 1]) {
    const end = new THREE.Mesh(new THREE.CircleGeometry(thickness, 12), makeMaterial(0xd8b273))
    end.position.set((side * length) / 2 + side * 0.01, thickness + raised, 0)
    end.rotation.y = side * (Math.PI / 2)
    group.add(end)
  }
  if (raised > 0) {
    // Two stub supports mark the clearance gap visually.
    for (const side of [-1, 1]) {
      const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, raised, 8), makeMaterial(0x5c3b24))
      stub.position.set((side * length) / 2.6, raised / 2, 0)
      group.add(stub)
    }
  }
  return group
}

export function createFallenTree(scene: THREE.Scene, obj: CourseObject, course: WemblyCourse): THREE.Group {
  const group = createFallenLog(3.2, 0.34, 0)
  placeAt(scene, group, obj, course)
  return group
}

export function createFallenTreeWithJump(scene: THREE.Scene, obj: CourseObject, course: WemblyCourse): THREE.Group {
  const raw = obj.properties.jumpClearance
  const clearance = typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0.7
  const group = createFallenLog(2.8, 0.3, clearance)
  const marker = makeTextSprite(`JUMP ≥ ${clearance.toFixed(2)} m`, '#ffd35c')
  marker.position.set(0, clearance + 1.0, 0)
  marker.scale.set(2.6, 0.65, 1)
  group.add(marker)
  placeAt(scene, group, obj, course)
  return group
}

export function createBigTree(scene: THREE.Scene, obj: CourseObject, course: WemblyCourse): THREE.Group {
  const group = createTreeMesh(4.4, 0.55, 2.6, 0x3f7d3a)
  placeAt(scene, group, obj, course)
  return group
}

export function createSmallTree(scene: THREE.Scene, obj: CourseObject, course: WemblyCourse): THREE.Group {
  const group = createTreeMesh(2.6, 0.3, 1.3, 0x5c9447)
  placeAt(scene, group, obj, course)
  return group
}

// --- Mesh registry -----------------------------------------------------------
//
// Every placeable type registers its builder here (slope-zone is editor-only:
// the editor draws its own translucent stamp, the game just bakes it into the
// terrain). `createObjectMesh` is the one entry point both the editor viewport
// and the game's setupLevel use, so adding a type = one registry entry.

type MeshFactory = (scene: THREE.Scene, obj: CourseObject, course: WemblyCourse) => THREE.Group

export const OBJECT_MESHES: Partial<Record<CourseObjectType, MeshFactory>> = {
  gate: createGate,
  chair: createChair,
  bicycle: createBicycle,
  crate: createCrate,
  rock: createRock,
  'nap-man': createNapMan,
  'fallen-tree': createFallenTree,
  'fallen-tree-with-jump': createFallenTreeWithJump,
  'big-tree': createBigTree,
  'small-tree': createSmallTree,
}

/** Build the visual mesh for an object, or null when the type has no mesh
 *  (slope-zone — terrain only). */
export function createObjectMesh(
  scene: THREE.Scene,
  obj: CourseObject,
  course: WemblyCourse,
): THREE.Group | null {
  const factory = OBJECT_MESHES[obj.type]
  return factory ? factory(scene, obj, course) : null
}
