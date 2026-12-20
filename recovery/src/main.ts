import * as THREE from 'three'
import './styles/main.css'
import { BALL_RADIUS, CONTACT_SKIN, GRAVITY, MAX_HANDLE_HEIGHT, grassSpeed, launchComponents, contactOffset, clearanceY, inTarget, validateCourse, type Collider, type Target } from './course-route'

type GrassLevel = 'Trimmed' | 'Lawn' | 'High'
type WobbleMode = 'Sober' | 'Tipsy' | 'Party Chaos'
const obstacleRadii = {
  chair: 0.92, bicycle: 0.82, crate: 0.64, rock: 0.68, 'nap-man': 0.9,
  'fallen-tree': 0.38, 'fallen-tree-with-jump': 0.22, 'big-tree': 0.78, 'small-tree': 0.36,
}
const logHalfLength = 1.15
const isLog = (kind: ObstacleKind) => kind === 'fallen-tree' || kind === 'fallen-tree-with-jump'
const jumpClearance = 2 * obstacleRadii['fallen-tree-with-jump']
type ObstacleKind = keyof typeof obstacleRadii
type Pose = { yaw: number, scale: number }
type Placement = { kind: ObstacleKind, u: number, v: number, id?: string } & Partial<Pose>
const minScale = 0.75, maxScale = 2
const range = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && n >= min && n <= max
const layoutKey = 'wembly-recovery-layout-v1'
const maxObstacles = 60
const unit = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1

type GatePlacement = { id: string, x: number, z: number }
const defaultGates = [
  { id: 'gate-01', x: -5.2, z: 3.5, width: 1.35, label: 'GATE 01' },
  { id: 'gate-02', x: -2.0, z: 0.4, width: 1.05, label: 'GATE 02 / NARROW' },
  { id: 'gate-03', x: 2.0, z: 2.7, width: 1.75, label: 'GATE 03 / WIDE' },
  { id: 'gate-04', x: 5.4, z: -0.7, width: 1.2, label: 'GATE 04' },
]

function parseLayout(text: string): { obstacles: Placement[], gates: GatePlacement[] } {
  const layout = JSON.parse(text)
  if (layout?.format !== layoutKey || !Array.isArray(layout.obstacles) || layout.obstacles.length > maxObstacles) {
    throw new Error('Expected a Wembly Recovery layout.')
  }
  const ids = new Set<string>()
  const obstacles = layout.obstacles.map((item: Partial<Placement> | null, i: number) => {
    if (!item || typeof item.kind !== 'string' || !Object.hasOwn(obstacleRadii, item.kind) || !unit(item.u) || !unit(item.v)) {
      throw new Error('Layout contains an unknown obstacle or invalid coordinates.')
    }
    const id = item.id === undefined ? `obstacle-${i + 1}` : item.id
    if (typeof id !== 'string' || !/^obstacle-[1-9]\d{0,7}$/.test(id) || ids.has(id)) throw new Error('Invalid or duplicate obstacle ID.')
    ids.add(id)
    const yaw = item.yaw === undefined ? 0 : item.yaw
    const scale = item.scale === undefined ? 1 : item.scale
    if (!range(yaw, -180, 180) || !range(scale, minScale, maxScale)) throw new Error('Invalid rotation or scale.')
    if (Object.hasOwn(item, 'jumpClearance') && (item.kind !== 'fallen-tree-with-jump' ||
      (item as { jumpClearance: unknown }).jumpClearance !== jumpClearance * scale)) {
      throw new Error('Jump clearance must match the scaled log.')
    }
    return { kind: item.kind, u: item.u, v: item.v, id, yaw, scale }
  })
  if (layout.gates === undefined) return { obstacles, gates: defaultGates }
  if (!Array.isArray(layout.gates) || layout.gates.length !== defaultGates.length) throw new Error('Expected all four existing gates.')
  const gateIds = new Set(defaultGates.map(gate => gate.id))
  const gates = layout.gates.map((item: Partial<GatePlacement> | null) => {
    if (!item || typeof item.id !== 'string' || !gateIds.delete(item.id) ||
      !range(item.x, -limitX, limitX) || !range(item.z, -limitZ, limitZ)) throw new Error('Invalid gate ID, order or position.')
    return { id: item.id, x: item.x, z: item.z }
  })
  return { obstacles, gates }
}

type Gate = {
  id: string
  sign: THREE.Sprite
  center: THREE.Vector3
  width: number
  label: string
  mesh: THREE.Group
  passed: boolean
  material: THREE.MeshStandardMaterial
}

type Obstacle = Pose & {
  id: string
  kind: ObstacleKind
  position: THREE.Vector3
  radius: number
  mesh: THREE.Group
}

const TAU = Math.PI * 2
const COURSE_WIDTH = 18
const COURSE_DEPTH = 13
const limitX = COURSE_WIDTH / 2 - 0.3
const limitZ = COURSE_DEPTH / 2 - 0.3
const START = new THREE.Vector3(-7.8, 0, 4.4)
const FINISH = new THREE.Vector3(7.8, 0, -3.1)

const groundY = (x: number, z: number): number =>
  0.12 * Math.sin(x * 0.68) + 0.17 * Math.cos(z * 0.55) + 0.07 * Math.sin((x + z) * 1.25)

const grassFriction: Record<GrassLevel, number> = { Trimmed: 0.17, Lawn: 0.28, High: 0.46 }
const wobbleBase: Record<WobbleMode, number> = { Sober: 0, Tipsy: 0.28, 'Party Chaos': 0.62 }

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

function makeMaterial(color: number, roughness = 0.82): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.04 })
}

function cylinderBetween(a: THREE.Vector3, b: THREE.Vector3, radius: number, material: THREE.Material): THREE.Mesh {
  const direction = new THREE.Vector3().subVectors(b, a)
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, direction.length(), 10), material)
  mesh.position.copy(a).add(b).multiplyScalar(0.5)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
  return mesh
}

function drawSpriteText(canvas: HTMLCanvasElement, text: string, color: string): void {
  const context = canvas.getContext('2d')!
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.font = '700 44px system-ui, sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillStyle = 'rgba(28, 31, 37, .76)'
  context.beginPath()
  context.roundRect(12, 12, 488, 104, 24)
  context.fill()
  context.fillStyle = color
  context.fillText(text, 256, 64, 470)
}

function makeTextSprite(text: string, color = '#fff7d1'): THREE.Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  drawSpriteText(canvas, text, color)
  const texture = new THREE.CanvasTexture(canvas)
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }))
  sprite.scale.set(2.4, 0.6, 1)
  return sprite
}

function createPentagram(scene: THREE.Scene): void {
  const wood = makeMaterial(0x7c442b)
  const points: THREE.Vector3[] = []
  for (let i = 0; i < 5; i += 1) {
    const angle = -Math.PI / 2 + i * TAU / 5
    points.push(new THREE.Vector3(START.x + Math.cos(angle) * 1.1, groundY(START.x, START.z) + 0.09, START.z + Math.sin(angle) * 1.1))
  }
  for (let i = 0; i < 5; i += 1) {
    const a = points[i]
    const b = points[(i * 2) % 5]
    scene.add(cylinderBetween(a, b, 0.075, wood))
  }
  const label = makeTextSprite('START / PENTAGRAM', '#ffe2a6')
  label.position.set(START.x, groundY(START.x, START.z) + 1.3, START.z)
  label.scale.set(2.6, 0.65, 1)
  scene.add(label)
}

function createGate(scene: THREE.Scene, { id, x, z, width, label }: typeof defaultGates[number]): Gate {
  const mesh = new THREE.Group()
  const material = makeMaterial(0xffc857)
  const post = new THREE.CylinderGeometry(0.08, 0.1, 1.2, 10)
  const sign = makeTextSprite('', '#fff3bd')
  sign.scale.set(1.35, 0.35, 1)
  mesh.add(new THREE.Mesh(post, material), new THREE.Mesh(post, material),
    new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1, 10), material), sign)
  const gate = { id, center: new THREE.Vector3(), width, label, mesh, passed: false, material, sign }
  placeGate(gate, x, z)
  scene.add(mesh)
  return gate
}

function poseGate({ width, mesh, sign }: Gate, x: number, z: number): void {
  mesh.position.set(x, 0, z)
  const [left, right, bar] = mesh.children
  const half = width / 2
  left.position.set(-half, groundY(x - half, z) + 0.6, 0)
  right.position.set(half, groundY(x + half, z) + 0.6, 0)
  const direction = right.position.clone().sub(left.position)
  bar.scale.y = direction.length()
  bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
  bar.position.set(0, (left.position.y + right.position.y) / 2 + 0.54, 0)
  sign.position.y = groundY(x, z) + 1.75
}

function placeGate(gate: Gate, x: number, z: number): void {
  gate.center.set(x, 0, z)
  poseGate(gate, x, z)
}

function createStick(scene: THREE.Scene, position: THREE.Vector3, label: string, color: number): THREE.Group {
  const group = new THREE.Group()
  const wood = makeMaterial(color)
  const y = groundY(position.x, position.z)
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 1.8, 10), wood)
  post.position.set(position.x, y + 0.9, position.z)
  group.add(post)
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), makeMaterial(0xf5c95e))
  cap.position.set(position.x, y + 1.82, position.z)
  group.add(cap)
  const sign = makeTextSprite(label, '#ffdf86')
  sign.position.set(position.x, y + 2.25, position.z)
  sign.scale.set(1.8, 0.45, 1)
  group.add(sign)
  scene.add(group)
  return group
}

function createChair(scene: THREE.Scene, position: THREE.Vector3): THREE.Group {
  const group = new THREE.Group()
  const wood = makeMaterial(0xd56a43)
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.14, 1.05), wood)
  seat.position.y = 1.05
  group.add(seat)
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.15, 0.14), wood)
  back.position.set(0, 1.6, -0.46)
  group.add(back)
  for (const x of [-0.45, 0.45]) for (const z of [-0.38, 0.38]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 1.05, 8), wood)
    leg.position.set(x, 0.52, z)
    group.add(leg)
  }
  group.position.set(position.x, groundY(position.x, position.z), position.z)
  scene.add(group)
  return group
}

function createBicycle(scene: THREE.Scene, position: THREE.Vector3): THREE.Group {
  const group = new THREE.Group()
  const metal = makeMaterial(0x2d4d62, 0.48)
  const wheelMaterial = makeMaterial(0x18242d, 0.42)
  for (const x of [-0.72, 0.72]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.055, 8, 22), wheelMaterial)
    wheel.rotation.y = Math.PI / 2
    wheel.position.set(x, 0.62, 0)
    group.add(wheel)
  }
  group.add(cylinderBetween(new THREE.Vector3(-0.72, 0.62, 0), new THREE.Vector3(-0.05, 1.1, 0), 0.045, metal))
  group.add(cylinderBetween(new THREE.Vector3(-0.05, 1.1, 0), new THREE.Vector3(0.72, 0.62, 0), 0.045, metal))
  group.add(cylinderBetween(new THREE.Vector3(-0.72, 0.62, 0), new THREE.Vector3(0.72, 0.62, 0), 0.045, metal))
  group.add(cylinderBetween(new THREE.Vector3(-0.05, 1.1, 0), new THREE.Vector3(0.18, 1.5, 0), 0.04, metal))
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.035, 6, 12, Math.PI), metal)
  handle.rotation.z = Math.PI / 2
  handle.position.set(0.18, 1.58, 0)
  group.add(handle)
  group.position.set(position.x, groundY(position.x, position.z), position.z)
  scene.add(group)
  return group
}

function createObstacle(scene: THREE.Scene, kind: 'crate' | 'rock', position: THREE.Vector3): THREE.Group {
  const group = new THREE.Group()
  const material = makeMaterial(kind === 'crate' ? 0x9b6a3c : 0x5e6670)
  const geometry = kind === 'crate' ? new THREE.BoxGeometry(0.9, 0.9, 0.9) : new THREE.DodecahedronGeometry(0.55, 0)
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.y = kind === 'crate' ? 0.45 : 0.48
  group.add(mesh)
  group.position.set(position.x, groundY(position.x, position.z), position.z)
  scene.add(group)
  return group
}

function createTree(scene: THREE.Scene, kind: ObstacleKind, position: THREE.Vector3): THREE.Group {
  const mesh = new THREE.Group()
  const radius = obstacleRadii[kind]
  const wood = makeMaterial(kind === 'fallen-tree-with-jump' ? 0xb47c40 : 0x684733)
  if (isLog(kind)) {
    const log = new THREE.Mesh(new THREE.CapsuleGeometry(radius, 2 * logHalfLength, 5, 12), wood)
    log.rotation.z = Math.PI / 2
    log.position.y = radius
    mesh.add(log)
  } else {
    const height = kind === 'big-tree' ? 3.8 : 2.15
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.75, radius, height, 12), wood)
    trunk.position.y = height / 2
    mesh.add(trunk)
    const leaves = new THREE.Mesh(new THREE.ConeGeometry(height * 0.48, height * 0.85, 10), makeMaterial(0x356142))
    leaves.position.y = height
    mesh.add(leaves)
  }
  mesh.position.set(position.x, groundY(position.x, position.z), position.z)
  scene.add(mesh)
  return mesh
}

function createNapMan(scene: THREE.Scene, position: THREE.Vector3): THREE.Group {
  const group = new THREE.Group()
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.23, 0.72, 4, 10), makeMaterial(0x567d58))
  torso.rotation.z = Math.PI / 2
  torso.position.y = 0.24
  group.add(torso)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), makeMaterial(0xd09768))
  head.position.set(0.6, 0.21, 0)
  group.add(head)
  const sign = makeTextSprite('Nap-Man · zzz')
  sign.position.y = 0.9
  sign.scale.set(1.7, 0.43, 1)
  group.add(sign)
  group.position.set(position.x, groundY(position.x, position.z), position.z)
  scene.add(group)
  return group
}

function createGenericCharacter(scene: THREE.Scene): THREE.Group {
  const group = new THREE.Group()
  const bodyMaterial = makeMaterial(0x3d82a8)
  const skin = makeMaterial(0xf0b88f)
  const hat = makeMaterial(0xef8c4a)
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.72, 6, 12), bodyMaterial)
  body.position.y = 0.78
  group.add(body)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), skin)
  head.position.y = 1.52
  group.add(head)
  const hatMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.42, 0.18, 12), hat)
  hatMesh.position.y = 1.82
  group.add(hatMesh)
  const mallet = new THREE.Group()
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 1.6, 8), makeMaterial(0x7a462b))
  handle.position.y = 0.7
  mallet.add(handle)
  const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.13, 0.14), makeMaterial(0xd68f4a))
  headMesh.position.y = 1.5
  mallet.add(headMesh)
  mallet.rotation.z = -0.45
  mallet.position.set(0.58, 0.05, 0.08)
  group.add(mallet)
  group.position.set(START.x - 1.05, groundY(START.x - 1.05, START.z + 0.3), START.z + 0.3)
  scene.add(group)
  return group
}

class WemblyGame {
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(52, 1, 0.1, 100)
  private readonly renderer: THREE.WebGLRenderer
  private ball!: THREE.Mesh
  private character!: THREE.Group
  private readonly aimLine: THREE.Line
  private readonly aimArrow: THREE.Mesh
  private readonly gates: Gate[] = []
  private readonly obstacles: Obstacle[] = []
  private ground!: THREE.Mesh
  private readonly placementRay = new THREE.Raycaster()
  private readonly clearanceGuide = new THREE.Group()
  private readonly prefersReducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  private readonly nextGate = makeTextSprite('▼ NEXT GATE', '#fff78a')
  private readonly editor = $<HTMLElement>('course-editor')
  private readonly editorObject = $<HTMLSelectElement>('editor-object')
  private readonly editorU = $<HTMLInputElement>('editor-u')
  private readonly editorV = $<HTMLInputElement>('editor-v')
  private readonly editorView = $<HTMLSelectElement>('editor-view')
  private editing = false
  private readonly status = $('status')
  private readonly turnsEl = $('turns')
  private readonly gateEl = $('gate')
  private readonly grassEl = $('grass')
  private readonly wobbleEl = $('wobble')
  private readonly angleEl = $('angle')
  private readonly heightEl = $('height')
  private readonly powerFill = $('power-fill')
  private readonly eventEl = $('event')
  private readonly luckModal = $('luck-modal')
  private readonly luckChanceEl = $('luck-chance')
  private readonly d20El = $('d20')
  private readonly d100El = $('d100')
  private readonly resultEl = $('luck-result')
  private velocity = new THREE.Vector3()
  private lastBallPosition = new THREE.Vector3()
  private angle = 0.35
  private handleHeight = 0.2
  private power = 0
  private charging = false
  private shotInMotion = false
  private turns = 0
  private currentGate = 0
  private grass: GrassLevel = 'High'
  private wobbleMode: WobbleMode = 'Tipsy'
  private wobble = wobbleBase.Tipsy
  private skillshotArmed = false
  private cameraMode = 0
  private won = false
  private shotElapsed = 0
  private lastTime = 0

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.15
    this.scene.background = new THREE.Color(0xd7a26e)
    this.setupLighting()
    this.nextGate.scale.set(2.1, 0.53, 1)
    this.nextGate.material.depthTest = false
    this.nextGate.renderOrder = 2
    this.scene.add(this.nextGate)
    const guideMaterial = new THREE.MeshBasicMaterial({ color: 0x84ebff, transparent: true, opacity: 0.6, depthTest: false, depthWrite: false })
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, jumpClearance, 8), guideMaterial)
    pole.position.y = jumpClearance / 2
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.32, 24), guideMaterial)
    ring.rotation.x = -Math.PI / 2
    ring.position.y = jumpClearance
    const label = makeTextSprite(`${jumpClearance.toFixed(2)} m clearance`, '#84ebff')
    label.position.set(1.25, jumpClearance + 0.3, 0)
    label.material.depthTest = false
    this.clearanceGuide.add(pole, ring, label)
    this.clearanceGuide.visible = false
    this.scene.add(this.clearanceGuide)
    this.setupLevel()
    const aimMaterial = new THREE.LineBasicMaterial({ color: 0xfff0a3, transparent: true, opacity: 0.78 })
    this.aimLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), aimMaterial)
    this.scene.add(this.aimLine)
    this.aimArrow = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.38, 8), makeMaterial(0xfff0a3))
    this.scene.add(this.aimArrow)
    this.addInput()
    this.resize()
    window.addEventListener('resize', () => this.resize())
    this.event('Wembly is ready. Find the line, then take the shot.')
    requestAnimationFrame(this.frame)
  }

  private setupLighting(): void {
    this.scene.add(new THREE.HemisphereLight(0xffe6bb, 0x385447, 2.2))
    const sun = new THREE.DirectionalLight(0xfff2cf, 3.2)
    sun.position.set(-4, 9, 5)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    this.scene.add(sun)
  }

  private setupLevel(): void {
    const groundGeometry = new THREE.PlaneGeometry(COURSE_WIDTH, COURSE_DEPTH, 44, 34)
    groundGeometry.rotateX(-Math.PI / 2)
    const groundPositions = groundGeometry.attributes.position
    for (let i = 0; i < groundPositions.count; i += 1) {
      const x = groundPositions.getX(i)
      const z = groundPositions.getZ(i)
      groundPositions.setY(i, groundY(x, z))
    }
    groundGeometry.computeVertexNormals()
    this.ground = new THREE.Mesh(groundGeometry, makeMaterial(0x6f9b52))
    this.ground.receiveShadow = true
    this.scene.add(this.ground)

    const borderMaterial = makeMaterial(0x5b3d2e)
    for (const z of [-COURSE_DEPTH / 2, COURSE_DEPTH / 2]) {
      this.scene.add(cylinderBetween(new THREE.Vector3(-COURSE_WIDTH / 2, 0.35, z), new THREE.Vector3(COURSE_WIDTH / 2, 0.35, z), 0.12, borderMaterial))
    }

    createPentagram(this.scene)
    this.gates.push(...defaultGates.map(gate => createGate(this.scene, gate)))
    this.updateGateOrder()
    createStick(this.scene, FINISH, 'FINISH STICK', 0x7c442b)

    const defaults: [ObstacleKind, number, number][] = [['chair', -0.3, 3.1], ['bicycle', 4.1, 4.1], ['crate', 0.8, -1.1], ['rock', 3.9, 1.65]]
    try {
      const saved = localStorage.getItem(layoutKey)
      if (saved !== null) {
        this.replaceLayout(parseLayout(saved))
      } else {
        for (const [kind, x, z] of defaults) this.addObstacle(kind, x, z)
      }
    } catch (error) {
      for (const [kind, x, z] of defaults) this.addObstacle(kind, x, z)
      $('editor-message').textContent = `Saved layout unavailable: ${String(error)}`
    }

    this.character = createGenericCharacter(this.scene)
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 18, 12), makeMaterial(0xd94d46, 0.4))
    this.ball.castShadow = true
    this.scene.add(this.ball)
    this.resetBall()
  }

  private addInput(): void {
    this.addEditorInput()
    window.addEventListener('keydown', event => {
      if (this.editing || (event.code === 'Space' && event.target instanceof HTMLButtonElement)) return
      if (event.code === 'ArrowLeft' || event.code === 'KeyA') this.angle -= event.shiftKey ? 0.01 : 0.045
      if (event.code === 'ArrowRight' || event.code === 'KeyD') this.angle += event.shiftKey ? 0.01 : 0.045
      if (event.code === 'ArrowUp' || event.code === 'KeyW') this.handleHeight = Math.min(MAX_HANDLE_HEIGHT, this.handleHeight + (event.shiftKey ? 0.01 : 0.05))
      if (event.code === 'ArrowDown' || event.code === 'KeyS') this.handleHeight = Math.max(0.05, this.handleHeight - (event.shiftKey ? 0.01 : 0.05))
      if (event.code === 'KeyC') this.cameraMode = (this.cameraMode + 1) % 3
      if (event.code === 'KeyZ') this.cycleWobble()
      if (event.code === 'KeyG') this.cycleGrass()
      if (event.code === 'KeyL' && !this.shotInMotion) this.openLuckshot()
      if (event.code === 'KeyR') this.restart()
      if (event.code === 'Space') {
        event.preventDefault()
        if (!this.shotInMotion && !this.won && !this.luckModal.classList.contains('hidden')) return
        if (!this.shotInMotion && !this.won && !this.charging) {
          this.charging = true
          this.power = 0
          this.event('Charging… release SPACE to strike.')
        }
      }
    })
    window.addEventListener('keyup', event => {
      if (this.editing) return
      if (event.code === 'Space' && this.charging) this.releaseShot()
      if (event.code === 'KeyN' && !this.luckModal.classList.contains('hidden')) this.closeLuckshot(false)
      if (event.code === 'KeyY' && !this.luckModal.classList.contains('hidden')) this.closeLuckshot(true)
    })
    this.canvas.addEventListener('pointerdown', event => {
      if (this.editing || event.button !== 0 || this.shotInMotion || this.won || !this.luckModal.classList.contains('hidden')) return
      this.charging = true
      this.power = 0
      this.event('Charging… release mouse to strike.')
    })
    this.canvas.addEventListener('pointerup', event => {
      if (!this.editing && event.button === 0 && this.charging) this.releaseShot()
    })
    $('luck-yes').addEventListener('click', () => this.closeLuckshot(true))
    $('luck-no').addEventListener('click', () => this.closeLuckshot(false))
    $('restart').addEventListener('click', () => this.restart())
  }

  private cycleWobble(): void {
    const modes: WobbleMode[] = ['Sober', 'Tipsy', 'Party Chaos']
    this.wobbleMode = modes[(modes.indexOf(this.wobbleMode) + 1) % modes.length]
    this.wobble = wobbleBase[this.wobbleMode]
    this.event(`Wobble mode: ${this.wobbleMode}. Fictional status effect only.`)
  }

  private cycleGrass(): void {
    const levels: GrassLevel[] = ['Trimmed', 'Lawn', 'High']
    this.grass = levels[(levels.indexOf(this.grass) + 1) % levels.length]
    this.event(`Grass level: ${this.grass}. ${this.grass === 'High' ? 'Slow roll, big reads.' : 'The lie has changed.'}`)
  }

  private openLuckshot(): void {
    const chance = this.luckChance()
    this.luckChanceEl.textContent = `${chance}%`
    this.d20El.textContent = '—'
    this.d100El.textContent = '—'
    this.resultEl.textContent = 'Optional risk: failure may add sidespin and wobble.'
    this.luckModal.classList.remove('hidden')
  }

  private closeLuckshot(accept: boolean): void {
    this.luckModal.classList.add('hidden')
    this.skillshotArmed = accept
    this.event(accept ? 'Luckshot armed. Fortune likes a brave mallet.' : 'Ordinary shot selected. No hidden tricks.')
  }

  private luckChance(): number {
    let chance = 29
    if (this.handleHeight < 0.3) chance += 4
    if (this.handleHeight > 0.6) chance -= 8
    if (this.grass === 'High') chance -= 4
    if (this.wobbleMode === 'Party Chaos') chance -= 10
    return Math.max(5, Math.min(85, chance))
  }

  private releaseShot(): void {
    if (!this.charging || this.shotInMotion || this.won) return
    this.charging = false
    const luck = this.skillshotArmed
    this.skillshotArmed = false
    this.turns += 1
    this.shotInMotion = true
    this.shotElapsed = 0
    const charge = Math.max(0.08, Math.min(1, this.power))
    const { angle: verticalAngle, horizontal, vertical } = launchComponents(charge, this.handleHeight, grassSpeed[this.grass])
    const direction = new THREE.Vector3(Math.sin(this.angle), 0, Math.cos(this.angle)).normalize()
    this.velocity.set(direction.x * horizontal, vertical, direction.z * horizontal)
    let shotNote = `${Math.round(charge * 100)}% power / ${Math.round(THREE.MathUtils.radToDeg(verticalAngle))}° launch`
    if (luck) shotNote += ` / Luckshot ${this.resolveLuckshot()}`
    this.event(shotNote)
    this.character.rotation.y = this.angle
    this.updateHud()
  }

  private resolveLuckshot(): string {
    const d20 = 1 + Math.floor(Math.random() * 20)
    const d100 = 1 + Math.floor(Math.random() * 100)
    const chance = this.luckChance()
    this.d20El.textContent = String(d20)
    this.d100El.textContent = String(d100)
    let result = ''
    if (d20 === 20) {
      this.velocity.multiplyScalar(1.16)
      result = 'CRITICAL HIT — lucky burst!'
    } else if (d20 === 1) {
      this.velocity.multiplyScalar(0.72)
      this.wobble = Math.min(1, this.wobble + 0.1)
      this.resultEl.textContent = 'CRITICAL FAILURE — soft power, extra wobble.'
      result = 'CRITICAL FAILURE'
    } else if (d100 <= chance) {
      this.velocity.multiplyScalar(1.1)
      result = 'SUCCESS — clean contact'
    } else {
      this.velocity.applyAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 0.35)
      this.wobble = Math.min(1, this.wobble + 0.07)
      result = 'FAILURE — accidental sidespin'
    }
    this.resultEl.textContent = `d20 ${d20} / d100 ${d100} vs ${chance}% — ${result}`
    return result
  }

  private resetBall(): void {
    this.ball.position.set(START.x, groundY(START.x, START.z) + BALL_RADIUS, START.z)
    this.lastBallPosition.copy(this.ball.position)
    this.velocity.set(0, 0, 0)
    this.shotInMotion = false
    this.charging = false
    this.power = 0
    this.skillshotArmed = false
    this.status.classList.remove('win')
    this.currentGate = 0
    this.turns = 0
    this.won = false
    this.gates.forEach(gate => {
      gate.passed = false
      gate.material.color.setHex(0xffc857)
    })
    this.markNextGate()
    this.updateHud()
  }

  private restart(): void {
    for (const { mesh, position } of this.obstacles) mesh.position.set(position.x, groundY(position.x, position.z), position.z)
    this.resetBall()
    this.event('Wembly reset. The bicycle remains sacred.')
    this.luckModal.classList.add('hidden')
  }

  private updatePhysics(dt: number): void {
    if (!this.shotInMotion) return
    this.shotElapsed += dt
    this.lastBallPosition.copy(this.ball.position)
    const onGround = this.ball.position.y <= groundY(this.ball.position.x, this.ball.position.z) + BALL_RADIUS + 0.04 && this.velocity.y <= 0.25
    if (!onGround || this.velocity.y > 0.2) {
      this.velocity.y -= GRAVITY * dt
      this.ball.position.addScaledVector(this.velocity, dt)
      const surface = groundY(this.ball.position.x, this.ball.position.z) + BALL_RADIUS
      if (this.ball.position.y <= surface) {
        this.ball.position.y = surface
        this.velocity.y = Math.abs(this.velocity.y) > 0.75 ? -this.velocity.y * 0.34 : 0
      }
    } else {
      const eps = 0.08
      const dx = (groundY(this.ball.position.x + eps, this.ball.position.z) - groundY(this.ball.position.x - eps, this.ball.position.z)) / (2 * eps)
      const dz = (groundY(this.ball.position.x, this.ball.position.z + eps) - groundY(this.ball.position.x, this.ball.position.z - eps)) / (2 * eps)
      this.velocity.x -= dx * 9.81 * 0.48 * dt
      this.velocity.z -= dz * 9.81 * 0.48 * dt
      this.velocity.multiplyScalar(Math.max(0, 1 - grassFriction[this.grass] * dt * 2.2))
      this.ball.position.addScaledVector(this.velocity, dt)
      this.ball.position.y = groundY(this.ball.position.x, this.ball.position.z) + BALL_RADIUS
    }
    this.ball.rotation.x += this.velocity.z * dt * 2.6
    this.ball.rotation.z -= this.velocity.x * dt * 2.6
    this.resolveBoundaries()
    this.resolveObstacles()
    this.resolveGateProgress()
    if ((this.velocity.length() < 0.12 && Math.abs(this.velocity.y) < 0.12) || (this.shotElapsed > 4 && this.velocity.length() < 1.5)) {
      this.velocity.set(0, 0, 0)
      this.shotInMotion = false
      this.wobble = Math.max(wobbleBase[this.wobbleMode], this.wobble - 0.025)
      this.event(this.currentGate < this.gates.length ? 'Ball settled. Adjust the line for the next gate.' : 'Find the finishing stick for the direct hit.')
    }
  }

  private resolveBoundaries(): void {
    if (Math.abs(this.ball.position.x) > limitX) {
      this.ball.position.x = THREE.MathUtils.clamp(this.ball.position.x, -limitX, limitX)
      this.velocity.x *= -0.55
    }
    if (Math.abs(this.ball.position.z) > limitZ) {
      this.ball.position.z = THREE.MathUtils.clamp(this.ball.position.z, -limitZ, limitZ)
      this.velocity.z *= -0.55
    }
  }

  private collider(obstacle: Obstacle): Collider {
    const { id, kind, mesh, radius, scale } = obstacle
    const yaw = mesh.rotation.y
    return { id, kind, center: mesh.position, radius, axisX: Math.cos(yaw), axisZ: -Math.sin(yaw),
      halfLength: isLog(kind) ? logHalfLength * scale : 0,
      clearance: kind === 'fallen-tree-with-jump' ? jumpClearance * scale : null }
  }

  private resolveObstacles(): void {
    for (const obstacle of this.obstacles) {
      const collider = this.collider(obstacle)
      const offset = contactOffset(this.ball.position, collider)
      const distance = Math.hypot(offset.x, offset.z)
      if (distance < obstacle.radius + BALL_RADIUS) {
        if (collider.clearance !== null && this.ball.position.y >= clearanceY(collider)) continue
        const normal = distance > 0
          ? new THREE.Vector3(offset.x / distance, 0, offset.z / distance)
          : new THREE.Vector3(-this.velocity.x, 0, -this.velocity.z).normalize()
        if (distance === 0 && collider.halfLength) {
          normal.set(-collider.axisZ, 0, collider.axisX)
          if (this.velocity.dot(normal) > 0) normal.negate()
        } else if (normal.lengthSq() === 0) normal.set(1, 0, 0)
        this.ball.position.addScaledVector(normal, collider.radius + BALL_RADIUS - distance + CONTACT_SKIN)
        if (this.velocity.dot(normal) >= 0) continue
        const napMan = obstacle.kind === 'nap-man'
        this.velocity.reflect(normal).multiplyScalar(napMan ? 0.65 : 0.58)
        if (napMan) {
          this.event('Zzz… Nap-Man stayed asleep.')
        } else if (obstacle.kind === 'chair') {
          obstacle.mesh.position.addScaledVector(normal, -0.16)
          obstacle.mesh.position.y = groundY(obstacle.mesh.position.x, obstacle.mesh.position.z)
          this.wobble = Math.min(1, this.wobble + 0.04)
          this.event('CHAIR MOVED — it is allowed to wander.')
        } else if (obstacle.kind === 'bicycle') {
          this.event('BICYCLE RESPECTED — sacred object stays put.')
        } else {
          this.event(`${obstacle.kind.toUpperCase()} BANK — fixed obstacle.`)
        }
      }
    }
  }

  private gateTarget(gate: Gate): Target {
    return { center: gate.center, radius: gate.width * 0.58, label: gate.label }
  }

  private readonly finishTarget: Target = { center: FINISH, radius: 0.72, label: 'Finish stick' }

  private resolveGateProgress(): void {
    const gate = this.gates[this.currentGate]
    if (gate && inTarget(this.ball.position, this.gateTarget(gate))) {
      gate.passed = true
      gate.material.color.setHex(0x71e39a)
      this.currentGate += 1
      this.markNextGate()
      this.wobble = Math.max(wobbleBase[this.wobbleMode], this.wobble - 0.06)
      this.event(`${gate.label} CLEARED — bonus hit earned.`)
    }
    if (this.currentGate >= this.gates.length && inTarget(this.ball.position, this.finishTarget)) {
      this.won = true
      this.shotInMotion = false
      this.velocity.set(0, 0, 0)
      this.event(`WEMBLY COMPLETE in ${this.turns} turns. Direct stick hit!`)
      this.status.textContent = 'COURSE COMPLETE'
      this.status.classList.add('win')
    }
  }

  private markNextGate(): void {
    const gate = this.gates[this.currentGate]
    this.nextGate.visible = Boolean(gate)
    if (gate) this.nextGate.position.set(gate.center.x, groundY(gate.center.x, gate.center.z) + 2.25, gate.center.z)
  }

  private applyPose(obstacle: Obstacle, yaw: number, scale: number): void {
    obstacle.yaw = yaw
    obstacle.scale = scale
    obstacle.radius = obstacleRadii[obstacle.kind] * scale
    obstacle.mesh.rotation.y = THREE.MathUtils.degToRad(yaw)
    obstacle.mesh.scale.setScalar(scale)
  }

  private addObstacle(kind: ObstacleKind, x: number, z: number, { id, yaw = 0, scale = 1 }: Partial<Placement> = {}): void {
    if (id === undefined) {
      let i = 1
      while (this.obstacles.some(obstacle => obstacle.id === `obstacle-${i}`)) i++
      id = `obstacle-${i}`
    }
    const position = new THREE.Vector3(x, 0, z)
    const mesh = kind === 'chair' ? createChair(this.scene, position)
      : kind === 'bicycle' ? createBicycle(this.scene, position)
      : kind === 'nap-man' ? createNapMan(this.scene, position)
      : kind === 'crate' || kind === 'rock' ? createObstacle(this.scene, kind, position)
      : createTree(this.scene, kind, position)
    const obstacle = { id, kind, position, radius: obstacleRadii[kind], mesh, yaw, scale }
    this.applyPose(obstacle, yaw, scale)
    this.obstacles.push(obstacle)
  }

  private removeObstacle(index: number): void {
    const [{ mesh }] = this.obstacles.splice(index, 1)
    mesh.removeFromParent()
    mesh.traverse(child => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose()
        const material = child.material as THREE.Material
        material.dispose()
      } else if (child instanceof THREE.Sprite) {
        child.material.map?.dispose()
        child.material.dispose()
      }
    })
  }

  private updateGateOrder(): void {
    this.gates.forEach(({ label, sign }, index) => {
      const texture = sign.material.map!
      drawSpriteText(texture.image as HTMLCanvasElement, `${index + 1}. ${label}`, '#fff3bd')
      texture.needsUpdate = true
    })
    this.markNextGate()
  }

  private replaceLayout({ obstacles, gates }: ReturnType<typeof parseLayout>): void {
    while (this.obstacles.length) this.removeObstacle(this.obstacles.length - 1)
    for (const item of obstacles) this.addObstacle(item.kind, (item.u - 0.5) * COURSE_WIDTH, (item.v - 0.5) * COURSE_DEPTH, item)
    const ordered = gates.map(({ id, x, z }) => {
      const gate = this.gates.find(gate => gate.id === id)!
      placeGate(gate, x, z)
      return gate
    })
    this.gates.splice(0, this.gates.length, ...ordered)
    this.updateGateOrder()
  }

  private layoutJson(): string {
    const obstacles = this.obstacles.map(obstacle => ({
      id: obstacle.id, kind: obstacle.kind, u: obstacle.position.x / COURSE_WIDTH + 0.5, v: obstacle.position.z / COURSE_DEPTH + 0.5,
      yaw: obstacle.yaw, scale: obstacle.scale, jumpClearance: this.collider(obstacle).clearance ?? undefined,
    }))
    const gates = this.gates.map(({ id, center: { x, z } }) => ({ id, x, z }))
    return JSON.stringify({ format: layoutKey, obstacles, gates }, null, 2)
  }

  private addEditorInput(): void {
    const message = $('editor-message')
    const testPlay = $<HTMLButtonElement>('test-play')
    const route = $('editor-route')
    const checkRoute = () => {
      const result = validateCourse(START, [...this.gates.map(gate => this.gateTarget(gate)), this.finishTarget],
        this.obstacles.map(obstacle => this.collider(obstacle)), limitX, limitZ, groundY)
      const obstacles = result.obstacles.map(({ id, kind }) => `${id} (${kind})`).join(', ')
      const detail = result.segment ? ` ${result.segment}${obstacles ? ` — ${obstacles}` : ""}.` : ""
      const summary = {
        open: 'Rolling route found in the model.',
        blocked: 'Blocked course: a fixed collider covers the entire target. Test Play unavailable.',
        jump: 'Difficult: a sampled jump route works with Trimmed grass; no rolling route found.',
        uncertain: 'Uncertain: no sampled route found. Test Play remains available.',
      }
      route.dataset.route = result.status
      route.textContent = summary[result.status] + detail
      testPlay.disabled = result.status === 'blocked'
      return testPlay.disabled
    }
    const palette = $<HTMLSelectElement>('editor-kind')
    const remove = $<HTMLButtonElement>('editor-remove')
    const placement = $<HTMLFieldSetElement>('editor-fields')
    const clearanceToggle = $<HTMLInputElement>('editor-clearance')
    const poseFields = $<HTMLFieldSetElement>('editor-pose-fields')
    const yawField = $<HTMLInputElement>('editor-yaw'), scaleField = $<HTMLInputElement>('editor-scale')
    const snap = $<HTMLInputElement>('editor-snap')
    const undo = $<HTMLButtonElement>('editor-undo'), redo = $<HTMLButtonElement>('editor-redo')
    const back: string[] = [], forward: string[] = []
    let committed = this.layoutJson()
    let shownClearance = jumpClearance
    const showClearance = () => {
      const obstacle = this.obstacles[this.editorObject.selectedIndex]
      const visible = this.editing && clearanceToggle.checked && obstacle?.kind === 'fallen-tree-with-jump'
      this.clearanceGuide.visible = visible
      const note = $('clearance-note')
      note.hidden = !visible
      if (!visible || !obstacle) return
      this.clearanceGuide.position.copy(obstacle.mesh.position)
      const threshold = this.collider(obstacle).clearance!
      if (threshold === shownClearance) return
      shownClearance = threshold
      const [pole, ring, label] = this.clearanceGuide.children
      pole.scale.y = threshold / jumpClearance
      pole.position.y = threshold / 2
      ring.position.y = threshold
      label.position.y = threshold + 0.3
      const texture = (label as THREE.Sprite).material.map!
      drawSpriteText(texture.image as HTMLCanvasElement, `${threshold} m clearance`, '#84ebff')
      texture.needsUpdate = true
      note.textContent = `Below ${threshold} m: collision. At or above: clears the log.`
    }
    const sync = () => {
      const obstacle = this.obstacles[this.editorObject.selectedIndex]
      poseFields.disabled = placement.disabled = remove.disabled = !obstacle
      showClearance()
      if (!obstacle) { this.editorU.value = this.editorV.value = yawField.value = scaleField.value = ''; return }
      yawField.value = String(obstacle.yaw)
      scaleField.value = String(obstacle.scale)
      const { x, z } = obstacle.position
      this.editorU.value = (x / COURSE_WIDTH + 0.5).toFixed(3)
      this.editorV.value = (z / COURSE_DEPTH + 0.5).toFixed(3)
    }
    const gateSelect = $<HTMLSelectElement>('editor-gate')
    const gateX = $<HTMLInputElement>('editor-gate-x'), gateZ = $<HTMLInputElement>('editor-gate-z')
    const earlier = $<HTMLButtonElement>('editor-gate-earlier'), later = $<HTMLButtonElement>('editor-gate-later')
    const syncGate = () => {
      const index = gateSelect.selectedIndex
      const { x, z } = this.gates[index].center
      gateX.value = String(x)
      gateZ.value = String(z)
      earlier.disabled = index === 0
      later.disabled = index === this.gates.length - 1
    }
    const refreshGates = () => {
      const selected = gateSelect.value
      gateSelect.replaceChildren(...this.gates.map(({ id, label }, index) => new Option(`${index + 1}. ${label}`, id)))
      if (selected) gateSelect.value = selected
      syncGate()
    }
    const refresh = (index = 0) => {
      const totals = new Map<ObstacleKind, number>()
      this.editorObject.replaceChildren(...this.obstacles.map(({ kind, id }) => {
        const count = (totals.get(kind) ?? 0) + 1
        totals.set(kind, count)
        const option = new Option(count === 1 ? kind : `${kind} ${count}`, id)
        option.title = id
        return option
      }))
      this.editorObject.selectedIndex = Math.min(index, this.obstacles.length - 1)
      sync()
      refreshGates()
    }
    const save = (detail: string) => {
      undo.disabled = !back.length
      redo.disabled = !forward.length
      try {
        localStorage.setItem(layoutKey, committed)
        message.textContent = detail + ' Saved locally.'
      } catch {
        message.textContent = detail + ' Browser storage unavailable; export JSON to keep this layout.'
      }
    }
    const commit = (detail: string) => {
      const next = this.layoutJson()
      if (next !== committed) {
        back.push(committed)
        if (back.length > 30) back.shift()
        forward.length = 0
        committed = next
      }
      save(detail)
      checkRoute()
    }
    const restore = (from: string[], to: string[], detail: string) => {
      cancelGesture()
      const next = from.pop()
      if (next === undefined) return
      to.push(committed)
      committed = next
      this.replaceLayout(parseLayout(next))
      refresh(Math.max(0, this.editorObject.selectedIndex))
      save(detail)
      checkRoute()
    }
    clearanceToggle.addEventListener('change', showClearance)
    undo.addEventListener('click', () => restore(back, forward, 'Undid edit.'))
    redo.addEventListener('click', () => restore(forward, back, 'Redid edit.'))
    const snapped = (value: number, extent: number) =>
      THREE.MathUtils.clamp(snap.checked ? Math.round(value * 2) / 2 : value, -extent / 2, extent / 2)
    const moveGate = (gate: Gate, x: number, z: number) => {
      cancelGesture()
      placeGate(gate, snapped(x, limitX * 2), snapped(z, limitZ * 2))
      this.markNextGate()
      syncGate()
      commit(`Moved ${gate.label}.`)
    }
    gateSelect.addEventListener('change', syncGate)
    $('editor-gate-position').addEventListener('submit', event => {
      event.preventDefault()
      const x = gateX.valueAsNumber, z = gateZ.valueAsNumber
      if (range(x, -limitX, limitX) && range(z, -limitZ, limitZ)) moveGate(this.gates[gateSelect.selectedIndex], x, z)
    })
    const reorderGate = (offset: number) => {
      cancelGesture()
      const index = gateSelect.selectedIndex, next = index + offset
      if (next < 0 || next >= this.gates.length) return
      const gate = this.gates[index]
      this.gates[index] = this.gates[next]
      this.gates[next] = gate
      this.updateGateOrder()
      refreshGates()
      if ((offset < 0 ? earlier : later).disabled) (offset < 0 ? later : earlier).focus()
      commit(`${gate.label} is now gate ${next + 1}.`)
    }
    earlier.addEventListener('click', () => reorderGate(-1))
    later.addEventListener('click', () => reorderGate(1))
    const poseObstacle = ({ mesh }: Obstacle, x: number, z: number) => mesh.position.set(x, groundY(x, z), z)
    const moveObstacle = (obstacle: Obstacle, x: number, z: number) => {
      cancelGesture()
      x = snapped(x, COURSE_WIDTH)
      z = snapped(z, COURSE_DEPTH)
      obstacle.position.set(x, 0, z)
      poseObstacle(obstacle, x, z)
      sync()
      commit(`Moved ${obstacle.kind}.`)
    }
    for (const kind of Object.keys(obstacleRadii)) palette.add(new Option(kind))
    const open = $<HTMLButtonElement>('edit-course')
    open.addEventListener('click', () => {
      this.editing = true
      this.restart()
      this.editor.hidden = false
      open.hidden = true
      refresh(Math.max(0, this.editorObject.selectedIndex))
      checkRoute()
      ;(this.obstacles.length ? this.editorObject : palette).focus()
    })
    this.editorObject.addEventListener('change', sync)
    $('editor-placement').addEventListener('submit', event => {
      event.preventDefault()
      const obstacle = this.obstacles[this.editorObject.selectedIndex]
      const u = this.editorU.valueAsNumber, v = this.editorV.valueAsNumber
      if (obstacle && unit(u) && unit(v)) moveObstacle(obstacle, (u - 0.5) * COURSE_WIDTH, (v - 0.5) * COURSE_DEPTH)
    })
    $('editor-pose').addEventListener('submit', event => {
      event.preventDefault()
      const obstacle = this.obstacles[this.editorObject.selectedIndex]
      const yaw = yawField.valueAsNumber, scale = scaleField.valueAsNumber
      if (!obstacle || !range(yaw, -180, 180) || !range(scale, minScale, maxScale)) return
      this.applyPose(obstacle, yaw, scale)
      sync()
      commit(`Transformed ${obstacle.kind}.`)
    })
    const pointRay = (event: MouseEvent) => {
      const bounds = this.canvas.getBoundingClientRect()
      const pointer = new THREE.Vector2((event.clientX - bounds.left) / bounds.width * 2 - 1, 1 - (event.clientY - bounds.top) / bounds.height * 2)
      this.camera.updateMatrixWorld()
      this.placementRay.setFromCamera(pointer, this.camera)
      return this.placementRay
    }
    const fieldHit = (event: MouseEvent) => pointRay(event).intersectObject(this.ground)[0]?.point
    let gesture: { id: number; downX: number; downY: number; start: THREE.Vector3;
      item?: Gate | Obstacle; moved: boolean; preview?: THREE.Vector3 } | undefined
    const previewItem = (item: Gate | Obstacle, x: number, z: number) => {
      if ('center' in item) poseGate(item, x, z)
      else poseObstacle(item, x, z)
    }
    const cancelGesture = () => {
      const active = gesture
      if (!active) return
      gesture = undefined
      if (active.item && active.preview) {
        const origin = 'center' in active.item ? active.item.center : active.item.position
        previewItem(active.item, origin.x, origin.z)
        showClearance()
      }
      if (this.canvas.hasPointerCapture(active.id)) this.canvas.releasePointerCapture(active.id)
    }
    this.canvas.addEventListener('pointerdown', event => {
      if (!this.editing || gesture || !event.isPrimary || event.button !== 0) return
      const start = fieldHit(event)
      if (!start) return
      this.scene.updateMatrixWorld(true)
      const objects = new Map([...this.gates, ...this.obstacles].map(item => [item.mesh as THREE.Object3D, item]))
      let hit: THREE.Object3D | null = this.placementRay.intersectObjects([...objects.keys()], true)[0]?.object ?? null
      while (hit && !objects.has(hit)) hit = hit.parent
      const item = hit ? objects.get(hit) : undefined
      if (item && 'center' in item) { gateSelect.value = item.id; syncGate() }
      else if (item) { this.editorObject.value = item.id; sync() }
      gesture = { id: event.pointerId, downX: event.clientX, downY: event.clientY, start, item, moved: false }
      this.canvas.setPointerCapture(event.pointerId)
    })
    this.canvas.addEventListener('pointermove', event => {
      const active = gesture
      if (!active || active.id !== event.pointerId) return
      if (!active.moved && Math.hypot(event.clientX - active.downX, event.clientY - active.downY) < 4) return
      active.moved = true
      const item = active.item
      const point = item && fieldHit(event)
      if (!item || !point) return
      const gate = 'center' in item
      const origin = gate ? item.center : item.position
      active.preview = point.set(snapped(origin.x + point.x - active.start.x, gate ? limitX * 2 : COURSE_WIDTH), 0,
        snapped(origin.z + point.z - active.start.z, gate ? limitZ * 2 : COURSE_DEPTH))
      previewItem(item, point.x, point.z)
      showClearance()
    })
    this.canvas.addEventListener('pointerup', event => {
      const active = gesture
      if (!active || active.id !== event.pointerId) return
      cancelGesture()
      const { item, preview, moved, start } = active
      if (item && preview) {
        if ('center' in item) moveGate(item, preview.x, preview.z)
        else moveObstacle(item, preview.x, preview.z)
      } else if (!item && !moved) {
        const obstacle = this.obstacles[this.editorObject.selectedIndex]
        if (obstacle) moveObstacle(obstacle, start.x, start.z)
      }
    })
    for (const event of ['pointercancel', 'lostpointercapture'] as const) {
      this.canvas.addEventListener(event, e => { if (gesture?.id === e.pointerId) cancelGesture() })
    }
    this.editorView.addEventListener('change', cancelGesture)
    window.addEventListener('keydown', event => { if (event.key === 'Escape') cancelGesture() })
    const add = (kind: ObstacleKind, x: number, z: number) => {
      cancelGesture()
      if (this.obstacles.length >= maxObstacles) { message.textContent = `Limit: ${maxObstacles} obstacles.`; return }
      this.addObstacle(kind, snapped(x, COURSE_WIDTH), snapped(z, COURSE_DEPTH))
      refresh(this.obstacles.length - 1)
      commit(`Added ${kind}. Click the field to move it.`)
    }
    const addButton = $('editor-add')
    addButton.addEventListener('click', () => add(palette.value as ObstacleKind, 0, 0))
    const dragType = 'application/x-wembly-obstacle'
    addButton.addEventListener('dragstart', event => {
      if (!event.dataTransfer) return
      event.dataTransfer.setData(dragType, palette.value)
      event.dataTransfer.effectAllowed = 'copy'
    })
    this.canvas.addEventListener('dragover', event => {
      if (this.editing && event.dataTransfer?.types.includes(dragType)) event.preventDefault()
    })
    this.canvas.addEventListener('drop', event => {
      if (!this.editing || !event.dataTransfer?.types.includes(dragType)) return
      event.preventDefault()
      const kind = event.dataTransfer.getData(dragType)
      const hit = fieldHit(event)
      if (Object.hasOwn(obstacleRadii, kind) && hit) add(kind as ObstacleKind, hit.x, hit.z)
    })
    remove.addEventListener('click', () => {
      cancelGesture()
      const index = this.editorObject.selectedIndex
      if (index < 0) return
      this.removeObstacle(index)
      refresh(index)
      commit('Removed obstacle.')
    })
    $('editor-export').addEventListener('click', () => {
      const link = document.createElement('a')
      link.download = 'wembly-recovery-layout.json'
      link.href = `data:application/json;charset=utf-8,${encodeURIComponent(this.layoutJson())}`
      link.click()
    })
    const upload = $<HTMLInputElement>('editor-file')
    $('editor-import').addEventListener('click', () => upload.click())
    upload.addEventListener('change', async () => {
      const file = upload.files?.[0]
      upload.value = ''
      if (!file) return
      try {
        if (file.size > 32768) throw new Error('Layout file is too large.')
        const layout = parseLayout(await file.text())
        if (!this.editing) return
        cancelGesture()
        this.replaceLayout(layout)
        refresh()
        commit('Imported layout.')
      } catch (error) {
        message.textContent = `Import rejected: ${String(error)}`
      }
    })
    testPlay.addEventListener('click', () => {
      cancelGesture()
      if (checkRoute()) return
      this.editing = false
      showClearance()
      this.editor.hidden = true
      open.hidden = false
      this.restart()
      this.canvas.focus()
    })
    if (checkRoute()) open.click()
  }

  private updateAim(): void {
    const start = this.ball.position.clone().setY(this.ball.position.y + 0.04)
    const jitter = this.shotInMotion ? 0 : (this.wobbleMode === 'Sober' ? 0 : Math.sin(performance.now() * 0.002) * this.wobble * 0.035)
    const direction = new THREE.Vector3(Math.sin(this.angle + jitter), 0, Math.cos(this.angle + jitter)).normalize()
    const aimLength = 1.8 + this.power * 2.8
    const end = start.clone().add(direction.clone().multiplyScalar(aimLength))
    this.aimLine.geometry.setFromPoints([start, end])
    this.aimArrow.position.copy(end)
    this.aimArrow.position.y = groundY(end.x, end.z) + 0.12
    this.aimArrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction)
    this.aimLine.visible = this.aimArrow.visible = !this.editing && !this.shotInMotion && !this.won
  }

  private updateCamera(): void {
    if (this.editing && this.editorView.value === 'player') {
      this.camera.position.copy(this.ball.position).add(new THREE.Vector3(0, 8.4, 8.8))
      this.camera.lookAt(this.ball.position)
      return
    }
    if (this.editing) {
      const height = Math.max(COURSE_WIDTH / this.camera.aspect, COURSE_DEPTH) * 1.24
      const angled = this.editorView.value === 'angled'
      this.camera.position.set(0, height, angled ? height * 0.55 : 0.01)
      this.camera.lookAt(0, 0, 0)
      return
    }
    const target = this.ball.position.clone()
    const offsets = [new THREE.Vector3(0, 8.4, 8.8), new THREE.Vector3(-6.5, 6.4, 6.5), new THREE.Vector3(0, 12.5, 0.1)]
    const desired = target.clone().add(offsets[this.cameraMode])
    this.camera.position.lerp(desired, 0.075)
    this.camera.lookAt(target.x, target.y - 0.3, target.z)
    if (this.wobbleMode !== 'Sober' && !this.charging) {
      this.camera.position.x += Math.sin(performance.now() * 0.0024) * this.wobble * 0.08
      this.camera.position.z += Math.cos(performance.now() * 0.002) * this.wobble * 0.06
    }
  }

  private updateHud(): void {
    this.turnsEl.textContent = String(this.turns)
    this.gateEl.textContent = this.currentGate < this.gates.length ? `${this.currentGate + 1} / ${this.gates.length}` : 'FINISH'
    this.grassEl.textContent = this.grass
    this.wobbleEl.textContent = `${this.wobbleMode} · ${Math.round(this.wobble * 100)}%`
    this.angleEl.textContent = `${Math.round(THREE.MathUtils.radToDeg(this.angle))}°`
    this.heightEl.textContent = `${this.handleHeight.toFixed(2)} m`
    this.powerFill.style.width = `${this.power * 100}%`
    if (!this.won) this.status.textContent = this.editing ? 'EDITING' : this.shotInMotion ? 'BALL IN PLAY' : this.charging ? 'CHARGING' : 'AIMING'
  }

  private event(message: string): void {
    this.eventEl.textContent = message
  }

  private frame = (): void => {
    const now = performance.now()
    const dt = Math.min(0.033, this.lastTime ? (now - this.lastTime) / 1000 : 0.016)
    this.lastTime = now
    if (this.charging) this.power = (this.power + dt / 1.6) % 2
    if (this.charging && this.power > 1) this.power = 2 - this.power
    this.updatePhysics(dt)
    if (!this.prefersReducedMotion.matches) {
      for (const { kind, mesh } of this.obstacles) {
        if (kind === 'nap-man') mesh.children[0].position.y = 0.24 + 0.025 * Math.sin(now / 580)
      }
    }
    this.updateAim()
    this.updateCamera()
    this.updateHud()
    this.renderer.render(this.scene, this.camera)
    requestAnimationFrame(this.frame)
  }

  private resize(): void {
    const width = window.innerWidth
    const height = window.innerHeight
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }
}

function setUi(): void {
  const ui = $('ui')
  ui.innerHTML = `
    <header class="topbar">
      <div>
        <div class="eyebrow">RECOVERY BUILD / TEST COURSE 01</div>
        <h1>WEMBLY</h1>
      </div>
      <div class="course-actions">
        <div class="status-pill" id="status">AIMING</div>
        <button id="edit-course" type="button" aria-controls="course-editor">EDIT COURSE</button>
      </div>
    </header>
    <main class="hud">
      <section class="card telemetry">
        <div class="card-label">COURSE TELEMETRY</div>
        <div class="telemetry-grid">
          <div><span>GATE</span><strong id="gate">1 / 4</strong></div>
          <div><span>TURNS</span><strong id="turns">0</strong></div>
          <div><span>GRASS</span><strong id="grass">High</strong></div>
          <div><span>WOBBLE</span><strong id="wobble">Tipsy · 28%</strong></div>
        </div>
        <div class="meter-row"><span>POWER</span><div class="meter"><i id="power-fill"></i></div></div>
      </section>
      <section class="card shot-panel">
        <div class="card-label">SHOT READOUT</div>
        <div class="readout"><span>HANDLE HEIGHT</span><b id="height">0.20 m</b></div>
        <div class="readout"><span>HORIZONTAL AIM</span><b id="angle">20°</b></div>
        <div class="event" id="event">Wembly is ready.</div>
      </section>
      <section class="card controls">
        <div class="card-label">CONTROLS</div>
        <p><kbd>← →</kbd> aim <kbd>↑ ↓</kbd> handle height</p>
        <p><kbd>SPACE</kbd> hold/release to strike</p>
        <p><kbd>L</kbd> optional Luckshot · <kbd>Y/N</kbd> accept/decline</p>
        <p><kbd>G</kbd> grass · <kbd>Z</kbd> wobble · <kbd>C</kbd> camera</p>
        <button id="restart">RESET WEMBLY</button>
      </section>
    </main>
    <aside id="course-editor" class="card" aria-labelledby="editor-title" hidden>
      <h2 id="editor-title">Course editor</h2>
      <p>Click an obstacle or gate to select it, or drag it to move. Click empty ground to move the selected obstacle.</p>
      <label>Selected <select id="editor-object"></select></label>
      <form id="editor-placement"><fieldset id="editor-fields" aria-label="Placement coordinates">
        <label>X <input id="editor-u" type="number" min="0" max="1" step="0.001" required></label>
        <label>Z <input id="editor-v" type="number" min="0" max="1" step="0.001" required></label>
        <button type="submit">MOVE OBSTACLE</button>
      </fieldset></form>
      <form id="editor-pose"><fieldset id="editor-pose-fields" aria-label="Rotation and scale">
        <label>Yaw (°) <input id="editor-yaw" type="number" min="-180" max="180" step="any" required></label>
        <label>Scale <input id="editor-scale" type="number" min="${minScale}" max="${maxScale}" step="any" required></label>
        <button type="submit">APPLY ROTATION AND SCALE</button>
      </fieldset></form>
      <label>Snap position (0.5 m) <input id="editor-snap" type="checkbox"></label>
      <button id="editor-remove" type="button">REMOVE SELECTED</button>
      <label>Palette <select id="editor-kind"></select></label>
      <button id="editor-add" type="button" draggable="true">ADD OBSTACLE</button>
      <label>View <select id="editor-view"><option value="top">Top-down</option><option value="angled">Angled</option><option value="player">Player</option></select></label>
      <label><span>Jump clearance</span> <input id="editor-clearance" type="checkbox" checked></label>
      <p id="clearance-note" hidden>Below ${jumpClearance.toFixed(2)} m: collision. At or above: clears the log.</p>
      <details id="editor-gates">
        <summary>Edit gates</summary>
        <label>Gate <select id="editor-gate"></select></label>
        <form id="editor-gate-position">
          <label>X (m) <input id="editor-gate-x" type="number" min="${-limitX}" max="${limitX}" step="any" required></label>
          <label>Z (m) <input id="editor-gate-z" type="number" min="${-limitZ}" max="${limitZ}" step="any" required></label>
          <button type="submit">MOVE GATE</button>
        </form>
        <div class="editor-files">
          <button id="editor-gate-earlier" type="button">MOVE EARLIER</button>
          <button id="editor-gate-later" type="button">MOVE LATER</button>
        </div>
      </details>
      <div class="editor-files"><button id="editor-undo" type="button" disabled>UNDO</button><button id="editor-redo" type="button" disabled>REDO</button></div>
      <div class="editor-files">
        <button id="editor-export" type="button">EXPORT JSON</button>
        <button id="editor-import" type="button">IMPORT JSON</button>
        <input id="editor-file" type="file" accept=".json,application/json" hidden>
      </div>
      <p id="editor-message" role="status"></p>
      <p id="editor-route" role="status"></p>
      <p>Bounded geometry check, not a shot guarantee. Narrow gaps and unsampled shots may be missed. JSON is an editable draft.</p>
      <button id="test-play" type="button">TEST PLAY</button>
    </aside>
    <footer class="legend"><span class="dot gold"></span> gates <span class="dot red"></span> ball <span class="dot blue"></span> sacred bicycle <span class="dot coral"></span> movable chair</footer>
    <div id="luck-modal" class="modal hidden">
      <div class="modal-card">
        <div class="eyebrow">OPTIONAL RISK / D&amp;D FLAVOR</div>
        <h2>Try a LUCKSHOT?</h2>
        <div class="chance" id="luck-chance">29%</div>
        <p>Failure may create accidental sidespin and extra wobble. Natural 20 = critical hit. Natural 1 = critical failure.</p>
        <div class="dice"><span>d20 <b id="d20">—</b></span><span>d100 <b id="d100">—</b></span></div>
        <div class="luck-result" id="luck-result">Optional risk: failure may add sidespin and wobble.</div>
        <div class="modal-actions"><button id="luck-no">N / ORDINARY</button><button class="primary" id="luck-yes">Y / TRY LUCK</button></div>
      </div>
    </div>
  `
}

setUi()
new WemblyGame($('game'))
