/**
 * Wembly level editor viewport (spec §1 Build mode).
 *
 * Owns the 3-D scene (ground, course objects, start/finish, selection gizmos,
 * field-force overlay), all pointer/keyboard interaction, and the mode-aware
 * camera. Document mutations go through `apply()` so undo/redo history, scene
 * rebuilds and the DOM panel stay in lockstep; drags take a lightweight path
 * (one undo snapshot up front, transform-only updates) for smooth interaction.
 */

import * as THREE from 'three'
import { GameLoop } from '../engine/loop'
import { CameraRig } from '../engine/camera'
import {
  createGround,
  createObjectMesh,
  createPentagram,
  createStick,
  makeMaterial,
  makeTextSprite,
  objectRadius,
} from '../game/render'
import {
  FINISH_NORM,
  START_NORM,
  gatesInOrder,
  groundY,
  toNormalizedX,
  toNormalizedZ,
  toWorld,
  zoneRadius,
  zoneStrength,
} from '../game/world'
import type { CourseObjectType, WemblyCourse } from '../game/world'
import {
  DRAFT_KEY,
  PALETTE,
  addObject,
  beginEdit,
  createEditor,
  deleteObject,
  exportCourse,
  nudge,
  redo,
  rotate,
  scaleBy,
  select,
  setCameraMode,
  setSnap,
  touchesTerrain,
  undo,
  updateCourse,
  updateTransform,
} from './model'
import type { EditorState, EditorCameraMode } from './model'
import { buildFieldCells, forceArrowLength, trueForceAt, visibleArrowLength, visibleDirection, visibleOpacity } from './forces'
import type { FieldCell } from './forces'
import { EditorPanel } from './panel'
import type { EditorHost } from './panel'
import { validateRoute } from './validateRoute'
import { createJumpIndicator, isJumpObject, jumpOverlayVisible, jumpThreshold, jumpThresholdLabel } from './jumpOverlay'
import { buildShareUrl } from '../game/share'

const ANGLED_FOCUS = new THREE.Vector3(0, 0, 0)
const UP = new THREE.Vector3(0, 1, 0)
const DRAG_THRESHOLD = 3

type DragState =
  | { kind: 'move'; id: string; offset: THREE.Vector3; planeY: number; startX: number; startY: number; started: boolean }
  | {
      kind: 'rotate'
      id: string
      center: THREE.Vector3
      angle0: number
      rot0: number
      startX: number
      startY: number
      started: boolean
    }
  | {
      kind: 'scale'
      id: string
      center: THREE.Vector3
      dist0: number
      scale0: number
      startX: number
      startY: number
      started: boolean
    }
  | { kind: 'brush'; start: THREE.Vector3; startX: number; startY: number; started: boolean }

export class LevelEditor implements EditorHost {
  state: EditorState

  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(52, 1, 0.1, 500)
  private readonly renderer: THREE.WebGLRenderer
  private readonly loop: GameLoop
  private readonly angledRig = new CameraRig()
  private readonly playerRig = new CameraRig()
  private readonly canvas: HTMLCanvasElement

  private ground!: THREE.Mesh
  private readonly decoGroups: THREE.Object3D[] = []
  private readonly objectGroups = new Map<string, THREE.Group>()

  private readonly gizmoRoot = new THREE.Group()
  private selBox: THREE.BoxHelper | null = null
  private gizmoScale = -1

  private readonly jumpRoot = new THREE.Group()
  private readonly jumpIndicator = createJumpIndicator()

  private readonly visibleRoot = new THREE.Group()
  private readonly trueRoot = new THREE.Group()
  private cells: FieldCell[] = []
  private cellTrue: { x: number; z: number }[] = []
  private visibleArrows: THREE.ArrowHelper[] = []
  private trueArrows: THREE.ArrowHelper[] = []

  private readonly raycaster = new THREE.Raycaster()
  private readonly ndc = new THREE.Vector2()
  private readonly plane = new THREE.Plane()
  private readonly tmpDir = new THREE.Vector3()
  private readonly tmpA = new THREE.Vector3()
  private readonly tmpB = new THREE.Vector3()

  private drag: DragState | null = null
  private dragActive = false
  private dragTouchedTerrain = false
  private camDragging = false
  private camDragMode: 'orbit' | 'strafe' = 'orbit'
  private lastPointer = { x: 0, y: 0 }

  private armedType: CourseObjectType | null = null
  private brushMode: 'none' | 'valley' = 'none'
  private topFocus = new THREE.Vector3(0, 0, 0)
  private topHeight = 95
  private time = 0

  private panel!: EditorPanel

  constructor(canvas: HTMLCanvasElement, doc: WemblyCourse) {
    this.canvas = canvas
    this.state = createEditor(doc)
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.15
    this.scene.background = new THREE.Color(0xcfb083)
    this.scene.fog = new THREE.Fog(0xcfb083, 260, 520)
    this.scene.add(this.gizmoRoot, this.visibleRoot, this.trueRoot, this.jumpRoot)
    this.jumpRoot.add(this.jumpIndicator.group)

    this.setupLighting()
    this.rebuildAll()
    this.refreshSelection()
    this.angledRig.reset(doc.bounds.width * 0.5)

    this.addInput()
    this.resize()
    window.addEventListener('resize', () => this.resize())

    this.panel = new EditorPanel(this, document.getElementById('ui') ?? document.body)
    this.loop = new GameLoop({ step: () => {}, render: (_alpha, delta) => this.frame(delta) })
    this.loop.start()
    this.log(`Course editor ready — ${doc.objects.length} objects. Arm a palette item or select an object.`)
    // Automation/debug handle (used by smoke tests; harmless in production).
    ;(window as unknown as { __wemblyEditor?: LevelEditor }).__wemblyEditor = this
  }

  private capturePointer(pointerId: number): void {
    try {
      this.canvas.setPointerCapture(pointerId)
    } catch {
      /* synthetic events have no active pointer — dragging still works */
    }
  }

  // --- EditorHost ------------------------------------------------------------

  apply(mutator: (state: EditorState) => EditorState): void {
    const before = this.state
    const after = mutator(before)
    if (after === before) {
      this.panel.sync()
      return
    }
    const terrainChanged = touchesTerrain(before.doc, after.doc)
    const objectsChanged = before.doc.objects !== after.doc.objects
    const cameraChanged = before.cameraMode !== after.cameraMode
    this.state = after
    if (cameraChanged) this.configureCameraMode(after.cameraMode)

    if (this.dragActive) {
      // Live-drag path: no DOM rebuilds, no mesh recreation.
      if (terrainChanged) {
        this.rebuildGround()
        this.dragTouchedTerrain = true
      }
      if (objectsChanged) this.repositionBuilt()
      return
    }

    if (terrainChanged) {
      this.rebuildAll()
      this.refreshSelection()
    } else if (objectsChanged) {
      if (this.structureChanged(before.doc, after.doc)) {
        this.rebuildObjects()
        this.refreshSelection()
      } else {
        this.repositionBuilt()
      }
    } else {
      this.refreshSelection()
    }
    this.panel.sync()
  }

  armed(): CourseObjectType | null {
    return this.armedType
  }

  arm(type: CourseObjectType | null): void {
    this.armedType = type
    this.updateCursor()
  }

  brush(): 'none' | 'valley' {
    return this.brushMode
  }

  setBrush(brush: 'none' | 'valley'): void {
    this.brushMode = brush
    this.updateCursor()
  }

  shareLink(): string {
    return buildShareUrl(this.state.doc, window.location)
  }

  saveCourse(): void {
    const json = exportCourse(this.state)
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${slugify(this.state.doc.name)}.json`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
    this.log(`Saved ${anchor.download} — ${this.state.doc.objects.length} objects, seed ${this.state.doc.seed}.`)
  }

  testPlay(): void {
    // B6/B9: a course with no legal route is not launchable — refuse with a
    // precise reason instead of letting players hit an unwinnable layout.
    const route = validateRoute(this.state.doc)
    if (route.status === 'blocked') {
      this.log(
        `Test Play refused — no viable route${
          route.blocking.length ? ` (blocked by ${route.blocking.map(b => b.label).join(', ')})` : ' (broken terrain)'
        }.`,
      )
      this.setStatus('ROUTE BLOCKED — clear the path first')
      return
    }
    try {
      sessionStorage.setItem(DRAFT_KEY, exportCourse(this.state))
    } catch {
      this.log('Could not store the draft — sessionStorage unavailable.')
      return
    }
    this.log('Test Play — launching Wembly with this course…')
    window.location.search = '?mode=play'
  }

  revert(): void {
    if (!window.confirm('Discard your edited draft and reload the bundled Wembly course?')) return
    try {
      sessionStorage.removeItem(DRAFT_KEY)
    } catch {
      /* nothing to clear */
    }
    window.location.reload()
  }

  log(message: string): void {
    this.panel.log(message)
  }

  setStatus(text: string): void {
    this.panel.setStatus(text)
  }

  /** Read-only snapshot for smoke tests (B7) — no scene mutation. */
  debugState(): {
    selectedId: string | null
    jumpOverlayOn: boolean
    overlayVisible: boolean
    jump: { threshold: number | null; label: string } | null
  } {
    const id = this.state.selectedId
    const found = id ? this.state.doc.objects.find(o => o.id === id) : undefined
    const obj = found && isJumpObject(found) ? found : null
    return {
      selectedId: id,
      jumpOverlayOn: this.state.jumpOverlay,
      overlayVisible: this.jumpRoot.visible,
      jump: obj ? { threshold: jumpThreshold(obj), label: jumpThresholdLabel(obj) } : null,
    }
  }

  // --- scene building --------------------------------------------------------

  private setupLighting(): void {
    this.scene.add(new THREE.HemisphereLight(0xffe6bb, 0x385447, 2.2))
    const sun = new THREE.DirectionalLight(0xfff2cf, 3.2)
    sun.position.set(-20, 45, 25)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    this.scene.add(sun)
  }

  private rebuildAll(): void {
    this.rebuildGround()
    this.rebuildDecor()
    this.rebuildObjects()
    this.rebuildForces()
  }

  private rebuildGround(): void {
    if (this.ground) this.disposeTree(this.ground)
    this.ground = createGround(this.scene, this.state.doc)
  }

  private rebuildDecor(): void {
    for (const group of this.decoGroups) this.disposeTree(group)
    this.decoGroups.length = 0
    const doc = this.state.doc
    const start = toWorld(START_NORM.x, START_NORM.z, doc)
    const finish = toWorld(FINISH_NORM.x, FINISH_NORM.z, doc)
    this.decoGroups.push(createPentagram(this.scene, start.x, start.z, doc))
    this.decoGroups.push(createStick(this.scene, finish.x, finish.z, 'FINISH STICK', doc))
  }

  private rebuildObjects(): void {
    for (const group of this.objectGroups.values()) this.disposeTree(group)
    this.objectGroups.clear()
    const doc = this.state.doc
    for (const obj of doc.objects) {
      // slope-zone gets an editor-only translucent stamp; every other type
      // comes from the shared mesh registry in render.ts.
      const group = obj.type === 'slope-zone' ? this.createSlopeZone(obj) : createObjectMesh(this.scene, obj, doc)
      if (!group) continue
      group.userData.objectId = obj.id
      this.objectGroups.set(obj.id, group)
    }
  }

  /** Editor-only visual for a slope zone: translucent stamped disc + label. */
  private createSlopeZone(obj: Parameters<typeof objectRadius>[0]): THREE.Group {
    const doc = this.state.doc
    const group = new THREE.Group()
    const radius = zoneRadius(obj)
    const strength = zoneStrength(obj)
    const color = strength >= 0 ? 0xffb86b : 0x7ec8ff
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 44),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    )
    disc.rotation.x = -Math.PI / 2
    group.add(disc)
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.1, radius - 0.14), radius, 44),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }),
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.02
    group.add(ring)
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), makeMaterial(color))
    hub.position.y = 0.35
    group.add(hub)
    const label = makeTextSprite(`SLOPE ${strength >= 0 ? '+' : ''}${strength.toFixed(2)} m`, '#ffe2b0')
    label.position.set(0, 1.4, 0)
    label.scale.set(2.9, 0.72, 1)
    group.add(label)
    const wx = (obj.transform.x - 0.5) * doc.bounds.width
    const wz = (obj.transform.z - 0.5) * doc.bounds.depth
    group.position.set(wx, groundY(wx, wz, doc) + 0.06, wz)
    group.rotation.y = obj.transform.rotationY
    group.scale.setScalar(obj.transform.scale || 1)
    this.scene.add(group)
    return group
  }

  /** Move existing groups to their doc transforms (cheap — no reallocation). */
  private repositionBuilt(): void {
    const doc = this.state.doc
    const byId = new Map(doc.objects.map(o => [o.id, o]))
    for (const [id, group] of this.objectGroups) {
      const obj = byId.get(id)
      if (!obj) continue
      const wx = (obj.transform.x - 0.5) * doc.bounds.width
      const wz = (obj.transform.z - 0.5) * doc.bounds.depth
      group.position.set(wx, groundY(wx, wz, doc), wz)
      group.rotation.y = obj.transform.rotationY
      group.scale.setScalar(obj.transform.scale || 1)
    }
  }

  /** True when object identity/shape changed (not just a transform tweak). */
  private structureChanged(a: WemblyCourse, b: WemblyCourse): boolean {
    if (a.objects.length !== b.objects.length) return true
    for (let i = 0; i < a.objects.length; i += 1) {
      const x = a.objects[i]
      const y = b.objects[i]
      if (x === y) continue
      if (x.id !== y.id || x.type !== y.type || x.label !== y.label || x.locked !== y.locked || x.properties !== y.properties) {
        return true
      }
    }
    return false
  }

  // --- field-force overlay ---------------------------------------------------

  private rebuildForces(): void {
    this.clearChildren(this.visibleRoot)
    this.clearChildren(this.trueRoot)
    const doc = this.state.doc
    this.cells = buildFieldCells(doc, 10)
    this.cellTrue = this.cells.map(cell => {
      const force = trueForceAt(doc, cell.wx, cell.wz)
      return { x: force.dx, z: force.dz }
    })
    this.visibleArrows = []
    this.trueArrows = []
    for (const cell of this.cells) {
      const y = groundY(cell.wx, cell.wz, doc) + 0.55
      const origin = new THREE.Vector3(cell.wx, y, cell.wz)
      const visible = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), origin, 1, 0xffd97a, 0.3, 0.18)
      const hidden = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), origin, 1, 0xff6b5e, 0.3, 0.18)
      for (const arrow of [visible, hidden]) {
        const lineMat = arrow.line.material as THREE.LineBasicMaterial
        lineMat.transparent = true
        const coneMat = arrow.cone.material as THREE.MeshBasicMaterial
        coneMat.transparent = true
      }
      this.visibleRoot.add(visible)
      this.trueRoot.add(hidden)
      this.visibleArrows.push(visible)
      this.trueArrows.push(hidden)
    }
    const label = makeTextSprite(`TRUE STATIC FORCES · SEED ${doc.seed}`, '#ff8f6b')
    label.position.set(0, groundY(0, 0, doc) + 5.5, 0)
    label.scale.set(7, 1.75, 1)
    this.trueRoot.add(label)
  }

  private updateForces(): void {
    const { forcesVisible, testReveal, doc } = this.state
    this.visibleRoot.visible = forcesVisible
    this.trueRoot.visible = testReveal
    if (forcesVisible) {
      for (let i = 0; i < this.cells.length; i += 1) {
        const cell = this.cells[i]
        const arrow = this.visibleArrows[i]
        const length = visibleArrowLength(2.4, this.time, cell.phase, cell.cellSeed)
        const dir = visibleDirection(this.cellTrue[i], cell.cellSeed, this.time)
        this.tmpDir.set(dir.x, 0, dir.z)
        arrow.setDirection(this.tmpDir)
        arrow.setLength(length, Math.min(0.42, length * 0.42), Math.min(0.26, length * 0.3))
        const opacity = visibleOpacity(this.time, cell.phase)
        ;(arrow.line.material as THREE.LineBasicMaterial).opacity = opacity
        ;(arrow.cone.material as THREE.MeshBasicMaterial).opacity = opacity
      }
    }
    if (testReveal) {
      for (let i = 0; i < this.cells.length; i += 1) {
        const cell = this.cells[i]
        const arrow = this.trueArrows[i]
        const force = trueForceAt(doc, cell.wx, cell.wz)
        arrow.visible = force.slope > 1e-4
        if (!arrow.visible) continue
        const length = forceArrowLength(force.slope)
        this.tmpDir.set(force.dx, 0, force.dz)
        arrow.setDirection(this.tmpDir)
        arrow.setLength(length, Math.min(0.4, length * 0.4), Math.min(0.24, length * 0.3))
      }
    }
  }

  // --- selection + gizmos ----------------------------------------------------

  private refreshSelection(): void {
    if (this.selBox) {
      this.disposeTree(this.selBox)
      this.selBox = null
    }
    const id = this.state.selectedId
    const group = id ? this.objectGroups.get(id) : undefined
    if (id && group) {
      this.selBox = new THREE.BoxHelper(group, 0x8be8af)
      this.scene.add(this.selBox)
      this.buildGizmos(id)
    } else {
      this.clearChildren(this.gizmoRoot)
      this.gizmoScale = -1
    }
  }

  private buildGizmos(id: string): void {
    this.clearChildren(this.gizmoRoot)
    const obj = this.state.doc.objects.find(o => o.id === id)
    const group = this.objectGroups.get(id)
    this.gizmoScale = group ? group.scale.x : -1
    if (!obj || !group) return

    const collisionRadius =
      obj.type === 'slope-zone' ? zoneRadius(obj) * (obj.transform.scale || 1) : objectRadius(obj) * (obj.transform.scale || 1)

    if (!obj.locked) {
      const ringRadius = collisionRadius + 0.55
      const ring = new THREE.Mesh(new THREE.RingGeometry(ringRadius - 0.1, ringRadius + 0.1, 52), gizmoMaterial(0xffd35c))
      ring.rotation.x = -Math.PI / 2
      ring.position.y = 0.09
      ring.userData.gizmo = 'rotate'
      this.gizmoRoot.add(ring)
      const handle = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), gizmoMaterial(0x8be8af))
      handle.position.set(ringRadius, 0.12, 0)
      handle.userData.gizmo = 'scale'
      this.gizmoRoot.add(handle)
    }

    const bounds = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.05, collisionRadius - 0.05), collisionRadius, 48),
      gizmoMaterial(0xff6b5e),
    )
    bounds.rotation.x = -Math.PI / 2
    bounds.position.y = 0.05
    bounds.userData.collision = true
    bounds.visible = this.state.testReveal
    this.gizmoRoot.add(bounds)
  }

  private updateGizmos(): void {
    const id = this.state.selectedId
    const group = id ? this.objectGroups.get(id) : undefined
    if (!group) {
      this.gizmoRoot.visible = false
      return
    }
    this.gizmoRoot.visible = true
    this.gizmoRoot.position.copy(group.position)
    if (id && this.gizmoScale !== group.scale.x) this.buildGizmos(id)
    const bounds = this.gizmoRoot.children.find(child => child.userData.collision === true)
    if (bounds) bounds.visible = this.state.testReveal
  }

  // --- jump-clearance overlay (B7) ------------------------------------------

  /** Show/refresh the clearance threshold for the selected jump log (if any). */
  private updateJumpOverlay(): void {
    const id = this.state.selectedId
    const found = id ? this.state.doc.objects.find(o => o.id === id) : undefined
    const obj = found && jumpOverlayVisible(found, this.state.jumpOverlay) ? found : null
    const group = id ? this.objectGroups.get(id) : undefined
    if (!obj || !group) {
      this.jumpRoot.visible = false
      return
    }
    this.jumpRoot.visible = true
    this.jumpRoot.position.copy(group.position)
    this.jumpRoot.rotation.y = group.rotation.y
    // World units: the column must show the physics threshold (raw × scale).
    this.jumpIndicator.group.position.set(0, 0, 0.55 * (obj.transform.scale || 1))
    this.jumpIndicator.setThreshold(jumpThreshold(obj), jumpThresholdLabel(obj))
  }

  // --- camera ----------------------------------------------------------------

  private configureCameraMode(mode: EditorCameraMode): void {
    if (mode === 'top') {
      this.camera.up.set(0, 0, -1)
      return
    }
    this.camera.up.set(0, 1, 0)
    if (mode === 'player') {
      const doc = this.state.doc
      const start = toWorld(START_NORM.x, START_NORM.z, doc)
      this.playerRig.reset(9)
      this.playerRig.elevation = 0.33
      const gates = gatesInOrder(doc)
      if (gates.length > 0) {
        const target = toWorld(gates[0].transform.x, gates[0].transform.z, doc)
        const dx = target.x - start.x
        const dz = target.z - start.z
        const length = Math.hypot(dx, dz) || 1
        this.playerRig.azimuth = Math.atan2(-dx / length, -dz / length)
      }
    }
  }

  private updateCamera(): void {
    const mode = this.state.cameraMode
    if (mode === 'top') {
      this.camera.up.set(0, 0, -1)
      this.camera.position.set(this.topFocus.x, this.topHeight, this.topFocus.z)
      this.camera.lookAt(this.topFocus.x, 0, this.topFocus.z)
      return
    }
    this.camera.up.set(0, 1, 0)
    const rig = mode === 'angled' ? this.angledRig : this.playerRig
    const target =
      mode === 'angled'
        ? ANGLED_FOCUS
        : this.tmpA.set(toWorld(START_NORM.x, START_NORM.z, this.state.doc).x, 0, toWorld(START_NORM.x, START_NORM.z, this.state.doc).z)
    this.camera.position.copy(rig.position(target))
    this.camera.lookAt(rig.focus(target))
  }

  // --- picking ---------------------------------------------------------------

  private setNdc(event: MouseEvent): void {
    const rect = this.canvas.getBoundingClientRect()
    this.ndc.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    )
  }

  private pickGround(): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.ndc, this.camera)
    const hits = this.raycaster.intersectObject(this.ground, false)
    return hits.length > 0 ? hits[0].point.clone() : null
  }

  private pickOnPlane(planeY: number): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.ndc, this.camera)
    this.plane.set(UP, -planeY)
    const point = new THREE.Vector3()
    return this.raycaster.ray.intersectPlane(this.plane, point) ? point : null
  }

  private pickObject(): string | null {
    this.raycaster.setFromCamera(this.ndc, this.camera)
    const hits = this.raycaster.intersectObjects([...this.objectGroups.values()], true)
    for (const hit of hits) {
      let node: THREE.Object3D | null = hit.object
      while (node) {
        if (node.userData.objectId) return String(node.userData.objectId)
        node = node.parent
      }
    }
    return null
  }

  private pickGizmo(): 'rotate' | 'scale' | null {
    this.raycaster.setFromCamera(this.ndc, this.camera)
    const hits = this.raycaster.intersectObjects(this.gizmoRoot.children, true)
    for (const hit of hits) {
      const kind = hit.object.userData.gizmo
      if (kind === 'rotate' || kind === 'scale') return kind
    }
    return null
  }

  // --- input -----------------------------------------------------------------

  private addInput(): void {
    this.canvas.addEventListener('pointerdown', this.onPointerDown)
    this.canvas.addEventListener('pointermove', this.onPointerMove)
    this.canvas.addEventListener('pointerup', this.onPointerEnd)
    this.canvas.addEventListener('pointercancel', this.onPointerEnd)
    this.canvas.addEventListener('contextmenu', event => event.preventDefault())
    this.canvas.addEventListener(
      'wheel',
      event => {
        event.preventDefault()
        if (this.state.cameraMode === 'top') {
          const factor = event.deltaY < 0 ? 0.9 : 1 / 0.9
          this.topHeight = THREE.MathUtils.clamp(this.topHeight * factor, 18, 420)
        } else {
          const rig = this.state.cameraMode === 'angled' ? this.angledRig : this.playerRig
          rig.zoom(event.deltaY < 0 ? 1 : -1)
        }
      },
      { passive: false },
    )
    // Drag-and-drop from the palette.
    this.canvas.addEventListener('dragover', event => {
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    })
    this.canvas.addEventListener('drop', event => {
      event.preventDefault()
      const type = (event.dataTransfer?.getData('text/wembly-type') || event.dataTransfer?.getData('text/plain')) as CourseObjectType
      if (!PALETTE.includes(type)) return
      this.setNdc(event)
      const point = this.pickGround()
      if (!point) return
      this.arm(null)
      this.apply(state => addObject(state, type, point.x, point.z))
      this.log(`Placed ${type} — ${this.state.doc.objects.length} objects on the course.`)
    })
    window.addEventListener('keydown', this.onKeyDown)
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button === 2 || event.button === 1) {
      this.camDragging = true
      this.camDragMode = event.button === 2 && !event.shiftKey ? 'orbit' : 'strafe'
      this.lastPointer = { x: event.clientX, y: event.clientY }
      this.capturePointer(event.pointerId)
      return
    }
    if (event.button !== 0) return
    this.setNdc(event)

    if (this.armedType) {
      const point = this.pickGround()
      if (point) {
        const type = this.armedType
        this.arm(null)
        this.apply(state => addObject(state, type, point.x, point.z))
        this.log(`Placed ${type} — ${this.state.doc.objects.length} objects on the course.`)
        this.panel.sync()
      }
      return
    }

    if (this.brushMode === 'valley') {
      const point = this.pickGround()
      if (point) {
        this.drag = { kind: 'brush', start: point, startX: event.clientX, startY: event.clientY, started: false }
        this.capturePointer(event.pointerId)
      }
      return
    }

    const gizmo = this.pickGizmo()
    if (gizmo && this.state.selectedId) {
      const id = this.state.selectedId
      const obj = this.state.doc.objects.find(o => o.id === id)
      const group = this.objectGroups.get(id)
      if (obj && group && !obj.locked) {
        const center = group.position.clone()
        const point = this.pickOnPlane(center.y)
        if (point) {
          if (gizmo === 'rotate') {
            this.drag = {
              kind: 'rotate',
              id,
              center,
              angle0: Math.atan2(point.z - center.z, point.x - center.x),
              rot0: obj.transform.rotationY,
              startX: event.clientX,
              startY: event.clientY,
              started: false,
            }
          } else {
            this.drag = {
              kind: 'scale',
              id,
              center,
              dist0: Math.max(0.5, Math.hypot(point.x - center.x, point.z - center.z)),
              scale0: obj.transform.scale,
              startX: event.clientX,
              startY: event.clientY,
              started: false,
            }
          }
          this.capturePointer(event.pointerId)
        }
      }
      return
    }

    const id = this.pickObject()
    if (id) {
      this.apply(state => select(state, id))
      const obj = this.state.doc.objects.find(o => o.id === id)
      const group = this.objectGroups.get(id)
      if (obj && group && !obj.locked) {
        const planeY = group.position.y
        const point = this.pickOnPlane(planeY)
        if (point) {
          this.drag = {
            kind: 'move',
            id,
            offset: new THREE.Vector3().subVectors(group.position, point),
            planeY,
            startX: event.clientX,
            startY: event.clientY,
            started: false,
          }
          this.capturePointer(event.pointerId)
        }
      }
      return
    }

    if (this.state.selectedId) {
      this.apply(state => select(state, null))
      this.log('Selection cleared.')
    }
  }

  private onPointerMove = (event: PointerEvent): void => {
    if (this.camDragging) {
      const dx = event.clientX - this.lastPointer.x
      const dy = event.clientY - this.lastPointer.y
      this.lastPointer = { x: event.clientX, y: event.clientY }
      if (this.state.cameraMode === 'top') {
        const right = this.tmpA.setFromMatrixColumn(this.camera.matrixWorld, 0)
        const up = this.tmpB.setFromMatrixColumn(this.camera.matrixWorld, 1)
        const factor = this.topHeight * 0.0022
        this.topFocus.addScaledVector(right, -dx * factor).addScaledVector(up, dy * factor)
        const limitX = this.state.doc.bounds.width
        const limitZ = this.state.doc.bounds.depth
        this.topFocus.x = THREE.MathUtils.clamp(this.topFocus.x, -limitX, limitX)
        this.topFocus.z = THREE.MathUtils.clamp(this.topFocus.z, -limitZ, limitZ)
      } else {
        const rig = this.state.cameraMode === 'angled' ? this.angledRig : this.playerRig
        if (this.camDragMode === 'orbit') rig.orbit(-dx * 0.005, dy * 0.005)
        else rig.strafe(-dx * 0.02, dy * 0.02)
      }
      return
    }

    this.setNdc(event)
    const drag = this.drag
    if (!drag) {
      const point = this.pickGround()
      if (point) this.setStatus(`x ${point.x.toFixed(1)} m   z ${point.z.toFixed(1)} m`)
      return
    }

    if (!drag.started) {
      if (Math.abs(event.clientX - drag.startX) < DRAG_THRESHOLD && Math.abs(event.clientY - drag.startY) < DRAG_THRESHOLD) {
        return
      }
      // One snapshot per gesture: live updates below skip history.
      this.state = beginEdit(this.state)
      drag.started = true
      this.dragActive = true
      this.dragTouchedTerrain = false
    }

    switch (drag.kind) {
      case 'move': {
        const point = this.pickOnPlane(drag.planeY)
        if (!point) return
        const world = point.add(drag.offset)
        this.apply(state => updateTransform(state, drag.id, { x: world.x, z: world.z }, false))
        break
      }
      case 'rotate': {
        const point = this.pickOnPlane(drag.center.y)
        if (!point) return
        const angle = Math.atan2(point.z - drag.center.z, point.x - drag.center.x)
        this.apply(state => updateTransform(state, drag.id, { rotationY: drag.rot0 + (angle - drag.angle0) }, false))
        break
      }
      case 'scale': {
        const point = this.pickOnPlane(drag.center.y)
        if (!point) return
        const distance = Math.max(0.1, Math.hypot(point.x - drag.center.x, point.z - drag.center.z))
        this.apply(state => updateTransform(state, drag.id, { scale: drag.scale0 * (distance / drag.dist0) }, false))
        break
      }
      case 'brush': {
        const point = this.pickGround()
        if (!point) return
        const doc = this.state.doc
        const distance = Math.hypot(point.x - drag.start.x, point.z - drag.start.z)
        const width = Math.max(0.05, (distance * 2) / doc.bounds.width)
        const depth = Math.max(0.05, (distance * 2) / doc.bounds.depth)
        this.apply(state =>
          updateCourse(
            state,
            {
              valley: {
                x: toNormalizedX(point.x, doc),
                z: toNormalizedZ(point.z, doc),
                width: Math.min(2, width),
                depth: Math.min(2, depth),
              },
            },
            false,
          ),
        )
        break
      }
      default:
        break
    }
  }

  private onPointerEnd = (event: PointerEvent): void => {
    if (this.camDragging) {
      this.camDragging = false
      try {
        this.canvas.releasePointerCapture(event.pointerId)
      } catch {
        /* capture already released */
      }
    }
    const drag = this.drag
    if (!drag) return
    this.drag = null
    try {
      this.canvas.releasePointerCapture(event.pointerId)
    } catch {
      /* capture already released */
    }
    if (!drag.started) return
    this.dragActive = false
    if (this.dragTouchedTerrain) {
      this.rebuildAll()
      this.refreshSelection()
      this.dragTouchedTerrain = false
    } else {
      this.refreshSelection()
    }
    this.panel.sync()
    if (drag.kind === 'brush') this.log('Valley repositioned — terrain regenerated from the fixed valley + seed.')
    else if (drag.kind === 'move') this.log(`Moved ${drag.id}.`)
    else if (drag.kind === 'rotate') this.log(`Rotated ${drag.id}.`)
    else if (drag.kind === 'scale') this.log(`Scaled ${drag.id}.`)
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null
    const tag = target?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

    const mod = event.ctrlKey || event.metaKey
    if (mod && event.code === 'KeyZ') {
      event.preventDefault()
      this.apply(state => (event.shiftKey ? redo(state) : undo(state)))
      return
    }
    if (mod && event.code === 'KeyY') {
      event.preventDefault()
      this.apply(redo)
      return
    }
    if (mod) return

    const id = this.state.selectedId
    const step = event.shiftKey ? 1 : this.state.snap ? this.state.grid : 2
    let handled = true
    switch (event.key) {
      case 'ArrowLeft':
        if (id) this.apply(state => nudge(state, id, -step, 0))
        break
      case 'ArrowRight':
        if (id) this.apply(state => nudge(state, id, step, 0))
        break
      case 'ArrowUp':
        if (id) this.apply(state => nudge(state, id, 0, -step))
        break
      case 'ArrowDown':
        if (id) this.apply(state => nudge(state, id, 0, step))
        break
      case 'q':
      case 'Q':
        if (id) this.apply(state => rotate(state, id, -Math.PI / 12))
        break
      case 'e':
      case 'E':
        if (id) this.apply(state => rotate(state, id, Math.PI / 12))
        break
      case '[':
        if (id) this.apply(state => scaleBy(state, id, 0.9))
        break
      case ']':
        if (id) this.apply(state => scaleBy(state, id, 1.1))
        break
      case 'Delete':
      case 'Backspace':
        if (id) {
          this.apply(state => deleteObject(state, id))
          this.log(`Deleted ${id}.`)
        }
        break
      case 'Escape':
        this.arm(null)
        this.setBrush('none')
        this.panel.sync()
        if (this.state.selectedId) this.apply(state => select(state, null))
        break
      case '1':
        this.apply(state => setCameraMode(state, 'angled'))
        break
      case '2':
        this.apply(state => setCameraMode(state, 'top'))
        break
      case '3':
        this.apply(state => setCameraMode(state, 'player'))
        break
      case 'x':
      case 'X':
        this.apply(state => setSnap(state, !state.snap))
        this.log(`Grid snap ${this.state.snap ? 'ON' : 'OFF'}.`)
        break
      default:
        handled = false
        break
    }
    if (handled) event.preventDefault()
  }

  private updateCursor(): void {
    this.canvas.style.cursor = this.armedType || this.brushMode !== 'none' ? 'crosshair' : ''
  }

  // --- lifecycle -------------------------------------------------------------

  private frame(delta: number): void {
    this.time += delta
    this.updateCamera()
    if (this.selBox) this.selBox.update()
    this.updateGizmos()
    this.updateJumpOverlay()
    this.updateForces()
    this.renderer.render(this.scene, this.camera)
  }

  private resize(): void {
    const width = window.innerWidth
    const height = window.innerHeight
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  private disposeTree(root: THREE.Object3D): void {
    root.removeFromParent()
    root.traverse(child => {
      const mesh = child as THREE.Mesh
      if (mesh.geometry) mesh.geometry.dispose()
      const material = mesh.material
      if (material) {
        if (Array.isArray(material)) {
          for (const entry of material) {
            ;(entry as THREE.MeshBasicMaterial).map?.dispose()
            entry.dispose()
          }
        } else {
          ;(material as THREE.MeshBasicMaterial).map?.dispose()
          material.dispose()
        }
      }
    })
  }

  private clearChildren(root: THREE.Object3D): void {
    while (root.children.length > 0) this.disposeTree(root.children[0])
  }
}

function gizmoMaterial(color: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.92,
    depthTest: false,
    side: THREE.DoubleSide,
  })
}

function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || 'wembly-course'
}
