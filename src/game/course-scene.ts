import * as THREE from 'three'
import { elevationAt, type CourseDocument, type CourseObject, type ObjectType, worldFromNormalized } from './course'

export type ViewMode = 'top' | 'angled' | 'player'

const COLORS: Record<ObjectType, string> = {
  gate: '#f7c948', chair: '#ff7a59', bicycle: '#8fe3cf', crate: '#b9794b', rock: '#7f8794', 'nap-man': '#ef9ad6', 'fallen-tree': '#8b5e34', 'fallen-tree-with-jump': '#c88942', 'big-tree': '#2f855a', 'small-tree': '#68b984',
}

function mat(color: string, roughness = 0.7): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.05 })
}

function markObject(root: THREE.Object3D, object: CourseObject): void {
  root.userData.objectId = object.id
  root.traverse(child => { child.userData.objectId = object.id })
}

export class CourseScene {
  readonly scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(52, 1, 0.1, 500)
  readonly topCamera = new THREE.OrthographicCamera(-60, 60, 40, -40, 0.1, 500)
  readonly angledCamera = new THREE.PerspectiveCamera(48, 1, 0.1, 500)
  readonly playerCamera = new THREE.PerspectiveCamera(62, 1, 0.1, 500)
  readonly objects = new THREE.Group()
  readonly terrain = new THREE.Group()
  readonly forces = new THREE.Group()
  private readonly arrowData: Array<{ arrow: THREE.ArrowHelper; x: number; z: number; phase: number }> = []
  private readonly selection = new THREE.BoxHelper(undefined as unknown as THREE.Object3D, '#fff4a8')
  private course: CourseDocument
  private viewMode: ViewMode = 'angled'
  private showForces = true
  private testMode = false
  private elapsed = 0
  private selectedId: string | null = null
  private testBall?: THREE.Mesh
  private fieldFocus = new THREE.Vector3(0, 0, 0)

  constructor(course: CourseDocument) {
    this.course = course
    this.scene.background = new THREE.Color('#0f172a')
    this.scene.fog = new THREE.Fog('#0f172a', 130, 260)
    this.scene.add(new THREE.HemisphereLight('#e3f2ff', '#3e2943', 1.5))
    const sun = new THREE.DirectionalLight('#fff0c2', 2.4)
    sun.position.set(-40, 90, 35)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.camera.left = -80; sun.shadow.camera.right = 80; sun.shadow.camera.top = 60; sun.shadow.camera.bottom = -60
    this.scene.add(sun)
    this.scene.add(this.terrain, this.objects, this.forces)
    this.selection.visible = false
    this.scene.add(this.selection)
    this.buildField()
    this.buildArrows()
    this.rebuildObjects(course)
    this.configureCameras()
  }

  get activeCamera(): THREE.Camera {
    return this.viewMode === 'top' ? this.topCamera : this.viewMode === 'player' ? this.playerCamera : this.angledCamera
  }
  get currentView(): ViewMode { return this.viewMode }
  get isTestMode(): boolean { return this.testMode }
  get selected(): string | null { return this.selectedId }

  setCourse(course: CourseDocument): void {
    this.course = course
    this.buildField()
    this.rebuildObjects(course)
    this.setSelected(this.selectedId)
  }

  setView(mode: ViewMode): void {
    this.viewMode = mode
    this.configureCameras()
  }

  setShowForces(value: boolean): void { this.showForces = value; this.forces.visible = value }
  setTestMode(value: boolean): void {
    this.testMode = value
    this.forces.visible = this.showForces
    if (value && !this.testBall) {
      this.testBall = new THREE.Mesh(new THREE.SphereGeometry(0.56, 24, 16), mat('#fff1a8', 0.25))
      this.testBall.castShadow = true
      this.scene.add(this.testBall)
    }
    if (!value && this.testBall) { this.scene.remove(this.testBall); this.testBall = undefined }
  }

  setSelected(id: string | null): void {
    this.selectedId = id
    const root = id ? this.objects.getObjectByName(id) : undefined
    this.selection.visible = !!root
    if (root) this.selection.setFromObject(root)
  }

  pick(raycaster: THREE.Raycaster): string | null {
    const hits = raycaster.intersectObjects(this.objects.children, true)
    return hits.find(hit => typeof hit.object.userData.objectId === 'string')?.object.userData.objectId ?? null
  }

  groundPoint(raycaster: THREE.Raycaster): THREE.Vector3 | null {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    const point = new THREE.Vector3()
    return raycaster.ray.intersectPlane(plane, point) ? point : null
  }

  update(dt: number): void {
    this.elapsed += dt
    for (const item of this.arrowData) {
      const phase = this.elapsed * 1.2 + item.phase
      const trueDirection = new THREE.Vector3(Math.sin(item.x * 4), 0, Math.cos(item.z * 4)).normalize()
      const noisy = new THREE.Vector3(Math.sin(phase * 1.7 + item.x * 10) * 0.8, 0, Math.cos(phase * 1.3 + item.z * 8) * 0.8)
      const direction = this.testMode ? trueDirection : new THREE.Vector3(trueDirection.x + noisy.x, 0, trueDirection.z + noisy.z).normalize()
      item.arrow.setDirection(direction)
      item.arrow.setLength(this.testMode ? 3.5 : 2.1 + Math.sin(phase) * 0.25, 0.48, 0.25)
    }
    const nap = this.course.objects.find(object => object.type === 'nap-man')
    if (nap) {
      const mesh = this.objects.getObjectByName(nap.id)
      if (mesh) {
        const breath = 1 + Math.sin(this.elapsed * 2.1) * 0.025
        mesh.scale.set(nap.transform.scale * breath, nap.transform.scale, nap.transform.scale * breath)
        const snore = mesh.getObjectByName('snore')
        if (snore) snore.scale.setScalar(1 + (Math.sin(this.elapsed * 1.4) + 1) * 0.12)
      }
    }
    if (this.testBall) {
      const t = (this.elapsed * 0.09) % 1
      this.testBall.position.set((t - 0.5) * this.course.bounds.width * 0.78, 1.05, Math.sin(t * Math.PI * 2) * 12)
    }
    if (this.selectedId) {
      const root = this.objects.getObjectByName(this.selectedId)
      if (root) this.selection.setFromObject(root)
    }
    this.updateCameraFollow()
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect; this.camera.updateProjectionMatrix()
    this.angledCamera.aspect = aspect; this.angledCamera.updateProjectionMatrix()
    this.playerCamera.aspect = aspect; this.playerCamera.updateProjectionMatrix()
    const halfHeight = this.course.bounds.depth * 0.54
    this.topCamera.left = -halfHeight * aspect; this.topCamera.right = halfHeight * aspect; this.topCamera.top = halfHeight; this.topCamera.bottom = -halfHeight; this.topCamera.updateProjectionMatrix()
  }

  private buildField(): void {
    while (this.terrain.children.length) this.terrain.remove(this.terrain.children[0])
    const width = this.course.bounds.width
    const depth = this.course.bounds.depth
    const cols = 24; const rows = 16
    const tileW = width / cols; const tileD = depth / rows
    for (let ix = 0; ix < cols; ix += 1) {
      for (let iz = 0; iz < rows; iz += 1) {
        const nx = (ix + 0.5) / cols; const nz = (iz + 0.5) / rows
        const elevation = elevationAt({ x: nx, z: nz }, this.course.seed, this.course.grassHeight)
        const height = 0.65 + Math.max(0, elevation + 0.8) * 0.5
        const tile = new THREE.Mesh(new THREE.BoxGeometry(tileW + 0.08, height, tileD + 0.08), mat((ix + iz) % 2 === 0 ? '#4eaa67' : '#459d5e'))
        tile.position.set((nx - 0.5) * width, elevation - height / 2, (nz - 0.5) * depth)
        tile.receiveShadow = true
        this.terrain.add(tile)
      }
    }
    const valleyShape = new THREE.Shape()
    const cx = (this.course.valley.x - 0.5) * width; const cz = (this.course.valley.z - 0.5) * depth
    const rx = this.course.valley.width * width * 0.5; const rz = this.course.valley.depth * depth * 0.5
    for (let i = 0; i <= 48; i += 1) {
      const a = (i / 48) * Math.PI * 2
      const x = cx + Math.cos(a) * rx; const y = cz + Math.sin(a) * rz
      if (i === 0) valleyShape.moveTo(x, y); else valleyShape.lineTo(x, y)
    }
    const valley = new THREE.Mesh(new THREE.ShapeGeometry(valleyShape), mat('#24546a', 0.85))
    valley.rotation.x = -Math.PI / 2; valley.position.y = -0.76; valley.receiveShadow = true
    this.terrain.add(valley)
    const rim = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 49 }, (_, i) => {
      const a = (i / 48) * Math.PI * 2
      return new THREE.Vector3(cx + Math.cos(a) * rx, -0.03, cz + Math.sin(a) * rz)
    })), new THREE.LineBasicMaterial({ color: '#7ed6bd', transparent: true, opacity: 0.7 }))
    this.terrain.add(rim)
    const boundary = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(width, 0.1, depth)), new THREE.LineBasicMaterial({ color: '#f4d35e', transparent: true, opacity: 0.75 }))
    boundary.position.y = 0.04
    this.terrain.add(boundary)
  }

  private buildArrows(): void {
    while (this.forces.children.length) this.forces.remove(this.forces.children[0])
    this.arrowData.length = 0
    for (let ix = 1; ix < 9; ix += 1) for (let iz = 1; iz < 6; iz += 1) {
      const x = ix / 10; const z = iz / 7
      const origin = new THREE.Vector3((x - 0.5) * this.course.bounds.width, 0.8, (z - 0.5) * this.course.bounds.depth)
      const arrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), origin, 2, '#ffdd74', 0.42, 0.22)
      this.forces.add(arrow)
      this.arrowData.push({ arrow, x, z, phase: ix * 1.71 + iz * 0.83 })
    }
  }

  private rebuildObjects(course: CourseDocument): void {
    while (this.objects.children.length) this.objects.remove(this.objects.children[0])
    for (const object of course.objects) {
      const root = this.makeObject(object)
      root.name = object.id
      markObject(root, object)
      const position = worldFromNormalized(object.transform, course.bounds)
      root.position.set(position.x, position.y + 0.15, position.z)
      root.rotation.y = object.transform.rotationY
      root.scale.setScalar(object.transform.scale)
      root.castShadow = true
      this.objects.add(root)
    }
  }

  private makeObject(object: CourseObject): THREE.Group {
    const root = new THREE.Group()
    const color = COLORS[object.type]
    if (object.type === 'gate') {
      const material = mat(color, 0.4)
      for (const x of [-1.35, 1.35]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 2.8, 10), material); post.position.set(x, 1.4, 0); root.add(post) }
      const crossbar = new THREE.Mesh(new THREE.BoxGeometry(3, 0.18, 0.22), material); crossbar.position.y = 2.7; root.add(crossbar)
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.16, 0.25), mat('#fff7da', 0.4)); stripe.position.set(0, 1.55, 0); root.add(stripe)
    } else if (object.type === 'chair') {
      const material = mat(color); const dark = mat('#613b3a')
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.18, 1.8), material); seat.position.y = 1.05; root.add(seat)
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.7, 0.18), material); back.position.set(0, 1.75, 0.8); root.add(back)
      for (const x of [-0.68, 0.68]) for (const z of [-0.62, 0.62]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 1.05, 8), dark); leg.position.set(x, 0.52, z); root.add(leg) }
    } else if (object.type === 'bicycle') {
      const metal = mat(color, 0.25); const wheel = new THREE.MeshStandardMaterial({ color: '#d9f3ec', metalness: 0.6, roughness: 0.35 })
      for (const x of [-0.9, 0.9]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.07, 10, 24), wheel); ring.rotation.y = Math.PI / 2; ring.position.set(x, 0.7, 0); root.add(ring) }
      const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.CylinderGeometry(0.03, 0.03, 1, 5)), new THREE.LineBasicMaterial({ color })); frame.rotation.z = Math.PI / 2; frame.position.y = 0.7; root.add(frame)
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.85, 0.12), metal); handle.position.set(0.95, 1.42, 0); root.add(handle)
    } else if (object.type === 'crate') {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.7, 1.7), mat(color)); root.add(box)
      const slat = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.12, 0.12), mat('#f3c37c')); slat.position.y = 0.45; root.add(slat)
      const slat2 = slat.clone(); slat2.rotation.y = Math.PI / 2; root.add(slat2)
    } else if (object.type === 'rock') {
      const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1, 1), mat(color)); rock.scale.set(1.2, 0.72, 0.9); rock.position.y = 0.65; rock.rotation.set(0.2, 0.5, 0.1); root.add(rock)
    } else if (object.type === 'fallen-tree' || object.type === 'fallen-tree-with-jump') {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 6.2, 12), mat(color)); log.rotation.z = Math.PI / 2; log.position.y = 0.62; root.add(log)
      for (const x of [-2.4, 0, 2.4]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.06, 8, 16), mat('#e7b86b')); ring.rotation.y = Math.PI / 2; ring.position.set(x, 0.62, 0); root.add(ring) }
      if (object.type === 'fallen-tree-with-jump') { const arc = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.035, 6, 32, Math.PI), new THREE.MeshBasicMaterial({ color: '#fff1a8' })); arc.rotation.z = Math.PI / 2; arc.position.y = 2.2; root.add(arc) }
    } else if (object.type === 'big-tree' || object.type === 'small-tree') {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(object.type === 'big-tree' ? 0.75 : 0.42, object.type === 'big-tree' ? 1.05 : 0.58, object.type === 'big-tree' ? 5.5 : 3.2, 10), mat('#76502f')); trunk.position.y = object.type === 'big-tree' ? 2.75 : 1.6; root.add(trunk)
      const canopy = new THREE.Mesh(new THREE.SphereGeometry(object.type === 'big-tree' ? 3.7 : 2.1, 16, 12), mat(color)); canopy.position.y = object.type === 'big-tree' ? 6.2 : 3.8; root.add(canopy)
    } else {
      const blanket = mat(color); const skin = mat('#f2c8a4'); const head = new THREE.Mesh(new THREE.SphereGeometry(0.42, 18, 12), skin); head.position.set(1.1, 0.65, 0); root.add(head)
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 1.3, 8, 16), blanket); body.rotation.z = Math.PI / 2; body.position.set(0, 0.55, 0); root.add(body)
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.8, 6, 10), skin); arm.rotation.z = Math.PI / 2; arm.position.set(0.6, 0.74, -0.42); root.add(arm)
      const zzz = new THREE.Group(); zzz.name = 'snore'; const zmat = new THREE.MeshBasicMaterial({ color: '#c6f7ff', transparent: true, opacity: 0.84 }); for (const [i, size] of [0.16, 0.24, 0.32].entries()) { const z = new THREE.Mesh(new THREE.TorusGeometry(size, 0.035, 6, 12, Math.PI * 1.5), zmat); z.position.set(1.5 + i * 0.32, 1.2 + i * 0.28, 0); z.rotation.x = Math.PI / 2; zzz.add(z) } root.add(zzz)
    }
    return root
  }

  private configureCameras(): void {
    const width = this.course.bounds.width; const depth = this.course.bounds.depth
    this.topCamera.position.set(0, 115, 0); this.topCamera.lookAt(0, 0, 0)
    this.angledCamera.position.set(width * 0.62, depth * 0.85, depth * 0.86); this.angledCamera.lookAt(0, 0, 0)
    this.playerCamera.position.set(0, 8, depth * 0.5); this.playerCamera.lookAt(0, 2, 0)
    this.camera = this.viewMode === 'top' ? this.topCamera as unknown as THREE.PerspectiveCamera : this.viewMode === 'player' ? this.playerCamera : this.angledCamera
  }

  private updateCameraFollow(): void {
    if (this.viewMode !== 'player') return
    const target = this.testBall?.position ?? this.fieldFocus
    this.playerCamera.position.lerp(new THREE.Vector3(target.x, target.y + 8, target.z + 18), 0.04)
    this.playerCamera.lookAt(target.x, target.y + 1, target.z)
  }
}
