import * as THREE from 'three'
import { Renderer } from '../engine/renderer'
import { applyFrustration, abilityStatus, consumeAbilityBooster, createAbilityState, createWrestlingState, disqualifyWrestlers, shouldTriggerWrestling, triggerWrestling, applyWaitVote, type AbilityState, type WrestlingState } from './character-rules'
import { cloneCourse, createCourseObject, createDefaultCourse, elevationAt, importCourse, normalizedFromWorld, parseCourse, serializeCourse, snapTransform, validateTreeRoutes, OBJECT_TYPES, type CourseDocument, type CourseObject, type ObjectType } from './course'
import { CourseScene, type ViewMode } from './course-scene'

const SAVE_KEY = 'wembly.course.v2'
const PALETTE_LABEL: Record<ObjectType, string> = { gate: 'Gate', chair: 'Chair', bicycle: 'Sacred bicycle', crate: 'Crate', rock: 'Rock', 'nap-man': 'Nap-Man', 'fallen-tree': 'Fallen tree', 'fallen-tree-with-jump': 'Fallen tree + jump', 'big-tree': 'Big tree', 'small-tree': 'Small tree' }

type Tool = 'move' | 'rotate' | 'scale'

function esc(value: unknown): string { return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char] ?? char)) }

class History {
  private past: string[] = []
  private future: string[] = []
  constructor(private current: CourseDocument) {}
  snapshot(): void { this.past.push(JSON.stringify(this.current)); if (this.past.length > 60) this.past.shift(); this.future = [] }
  undo(): CourseDocument | null { const previous = this.past.pop(); if (!previous) return null; this.future.push(JSON.stringify(this.current)); this.current = parseCourse(previous); return cloneCourse(this.current) }
  redo(): CourseDocument | null { const next = this.future.pop(); if (!next) return null; this.past.push(JSON.stringify(this.current)); this.current = parseCourse(next); return cloneCourse(this.current) }
}

export class WemblyEditor {
  private readonly root: HTMLElement
  private readonly canvas: HTMLCanvasElement
  private readonly renderer: Renderer
  private readonly scene: CourseScene
  private course = createDefaultCourse()
  private history = new History(this.course)
  private selectedId: string | null = null
  private tool: Tool = 'move'
  private gridStep = 0.05
  private dragging = false
  private dragStart = { x: 0, y: 0 }
  private raycaster = new THREE.Raycaster()
  private pointer = new THREE.Vector2()
  private lastFrame = performance.now()
  private showForces = true
  private testMode = false
  private cameraFollow = false
  private ability: AbilityState = createAbilityState()
  private wrestling: WrestlingState = createWrestlingState()
  private simulatedFrustration = false
  private toastTimer?: number

  constructor() {
    this.root = document.getElementById('ui')!
    this.canvas = document.getElementById('game') as HTMLCanvasElement
    try {
      const raw = localStorage.getItem(SAVE_KEY)
      if (raw) this.course = parseCourse(raw)
    } catch { /* private browsing keeps the deterministic default */ }
    this.history = new History(this.course)
    this.renderer = new Renderer(this.canvas, 'high')
    this.scene = new CourseScene(this.course)
    this.bind()
    this.renderUI()
    this.resize()
    requestAnimationFrame(this.frame)
  }

  private bind(): void {
    window.addEventListener('resize', this.resize)
    this.canvas.addEventListener('pointerdown', this.pointerDown)
    this.canvas.addEventListener('pointermove', this.pointerMove)
    this.canvas.addEventListener('pointerup', this.pointerUp)
    this.canvas.addEventListener('pointerleave', this.pointerUp)
    this.canvas.addEventListener('dragover', event => event.preventDefault())
    this.canvas.addEventListener('drop', this.dropPalette)
    this.root.addEventListener('dragstart', event => {
      const target = (event.target as HTMLElement).closest<HTMLElement>('[data-palette]')
      const type = target?.dataset.palette
      if (type) event.dataTransfer?.setData('text/object-type', type)
    })
    this.root.addEventListener('click', this.clickUI)
    this.root.addEventListener('input', this.inputUI)
    this.root.addEventListener('change', this.changeUI)
    window.addEventListener('keydown', event => {
      if ((event.target as HTMLElement)?.matches?.('input, textarea')) return
      if (event.key.toLowerCase() === 'z' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); this.undo() }
      if (event.key.toLowerCase() === 'y' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); this.redo() }
      if (event.key === 'Delete' && this.selectedId) this.deleteSelected()
      if (event.key === '1') this.setView('angled')
      if (event.key === '2') this.setView('top')
      if (event.key === '3') this.setView('player')
    })
  }

  private frame = (now: number): void => {
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000); this.lastFrame = now
    this.scene.update(dt)
    this.renderer.render(this.scene.scene, this.scene.activeCamera as THREE.PerspectiveCamera)
    requestAnimationFrame(this.frame)
  }

  private resize = (): void => {
    this.renderer.resize()
    const width = this.canvas.clientWidth || window.innerWidth; const height = this.canvas.clientHeight || window.innerHeight
    this.scene.resize(width / Math.max(1, height))
  }

  private pointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || this.testMode) return
    this.setPointer(event)
    const picked = this.scene.pick(this.raycaster)
    if (picked) {
      this.select(picked)
      const object = this.getSelected()
      if (object && !object.locked) {
        this.history.snapshot()
        this.dragging = true; this.dragStart = { x: event.clientX, y: event.clientY }; this.canvas.setPointerCapture(event.pointerId)
      }
    }
  }

  private pointerMove = (event: PointerEvent): void => {
    if (!this.dragging || !this.selectedId) return
    const object = this.getSelected(); if (!object || object.locked) return
    const dx = event.clientX - this.dragStart.x; const dy = event.clientY - this.dragStart.y
    if (this.tool === 'rotate') object.transform.rotationY += dx * 0.012
    else if (this.tool === 'scale') object.transform.scale = Math.min(3, Math.max(0.35, object.transform.scale + dy * -0.008))
    else {
      this.setPointer(event)
      const point = this.scene.groundPoint(this.raycaster)
      if (point) {
        const next = normalizedFromWorld(point, this.course.bounds)
        object.transform = { ...object.transform, ...snapTransform(next, this.gridStep), rotationY: object.transform.rotationY, scale: object.transform.scale }
      }
    }
    this.scene.setCourse(this.course); this.scene.setSelected(this.selectedId); this.renderInspector()
  }

  private pointerUp = (): void => { this.dragging = false }

  private dropPalette = (event: DragEvent): void => {
    event.preventDefault()
    const type = event.dataTransfer?.getData('text/object-type') as ObjectType
    if (!OBJECT_TYPES.includes(type)) return
    this.setPointer(event)
    const point = this.scene.groundPoint(this.raycaster)
    this.addObject(type, point ? normalizedFromWorld(point, this.course.bounds) : undefined)
  }

  private setPointer(event: PointerEvent | DragEvent): void {
    const rect = this.canvas.getBoundingClientRect()
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.pointer, this.scene.activeCamera)
  }

  private clickUI = (event: MouseEvent): void => {
    const target = event.target as HTMLElement
    const action = target.closest<HTMLElement>('[data-action]')?.dataset.action
    const type = target.closest<HTMLElement>('[data-palette]')?.dataset.palette as ObjectType | undefined
    if (type) { this.addObject(type); return }
    if (!action) return
    if (action.startsWith('view:')) this.setView(action.slice(5) as ViewMode)
    else if (action.startsWith('tool:')) { this.tool = action.slice(5) as Tool; this.renderUI() }
    else if (action === 'undo') this.undo()
    else if (action === 'redo') this.redo()
    else if (action === 'delete') this.deleteSelected()
    else if (action === 'duplicate') this.duplicateSelected()
    else if (action === 'save') this.saveCourse()
    else if (action === 'load') this.root.querySelector<HTMLInputElement>('#course-file')?.click()
    else if (action === 'export') this.exportCourse()
    else if (action === 'test') this.toggleTestMode()
    else if (action === 'force') { this.showForces = !this.showForces; this.scene.setShowForces(this.showForces); this.renderUI() }
    else if (action === 'camera-follow') { this.cameraFollow = !this.cameraFollow; if (this.cameraFollow) this.scene.setView('player'); this.renderUI() }
    else if (action === 'frustration') { this.simulatedFrustration = !this.simulatedFrustration; this.ability = applyFrustration(this.ability, this.simulatedFrustration); this.renderUI() }
    else if (action.startsWith('booster:')) { this.ability = consumeAbilityBooster(this.ability, action.slice(8) as keyof AbilityState['consumables']); this.renderUI(); if (this.ability.excessTriggered) this.toast('PSYKOOSIT TULILLE WITH HENA AND KIMI!') }
    else if (action === 'wrestle-demo') this.demoWrestling()
    else if (action === 'vote-wait') { this.wrestling = applyWaitVote(this.wrestling, [{ playerId: 'ukko', wait: false, isWrestler: true }, { playerId: 'hippy', wait: false, isWrestler: true }, { playerId: 'p1', wait: true }, { playerId: 'p2', wait: true }, { playerId: 'p3', wait: true }]); this.renderUI() }
    else if (action.startsWith('gate:')) this.moveGate(action.slice(5), target.dataset.direction === 'up' ? -1 : 1)
    else if (action === 'reset') { this.course = createDefaultCourse(); this.history = new History(this.course); this.selectedId = null; this.scene.setCourse(this.course); this.renderUI() }
  }

  private inputUI = (event: Event): void => {
    const target = event.target as HTMLInputElement
    if (target.dataset.field === 'grass') { this.mutate(() => { this.course.grassHeight = Number(target.value) / 100; this.course.objects.forEach(object => { object.transform.y = elevationAt(object.transform, this.course.seed, this.course.grassHeight) }) }) }
    if (target.dataset.field === 'seed') this.mutate(() => { this.course.seed = Math.floor(Number(target.value) || 0) })
    if (target.dataset.object && this.selectedId) this.mutate(() => this.updateObjectFromInput(target))
    if (target.dataset.grid) { this.gridStep = Number(target.value); this.renderUI() }
  }

  private changeUI = (event: Event): void => {
    const target = event.target as HTMLInputElement
    if (target.id === 'course-file' && target.files?.[0]) {
      const reader = new FileReader(); reader.onload = () => {
        try {
          this.course = importCourse(String(reader.result)); this.history = new History(this.course); this.selectedId = null; this.scene.setCourse(this.course); this.renderUI()
        } catch (error) {
          this.toast(`Import failed: ${error instanceof Error ? error.message : 'malformed course file'}`)
        }
        target.value = ''
      }; reader.readAsText(target.files[0])
    }
    if (target.dataset.lock && this.selectedId) this.mutate(() => { const object = this.getSelected(); if (object) object.locked = target.checked || object.type === 'nap-man' })
  }

  private updateObjectFromInput(target: HTMLInputElement): void {
    const object = this.getSelected(); if (!object || object.locked) return
    const field = target.dataset.object
    if (field === 'label') object.label = target.value.slice(0, 64)
    if (field === 'x') object.transform.x = Number(target.value)
    if (field === 'y') object.transform.y = Number(target.value)
    if (field === 'z') object.transform.z = Number(target.value)
    if (field === 'rotationY') object.transform.rotationY = Number(target.value)
    if (field === 'scale') object.transform.scale = Number(target.value)
  }

  private mutate(mutator: () => void): void { this.history.snapshot(); mutator(); this.scene.setCourse(this.course); this.scene.setSelected(this.selectedId); this.renderUI() }

  private addObject(type: ObjectType, normalized?: { x: number; y: number; z: number; rotationY: number; scale: number }): void {
    const count = this.course.objects.filter(object => object.type === type).length
    const fallback = createCourseObject(type, count, normalized ? { x: normalized.x, z: normalized.z } : undefined, this.course.seed)
    if (normalized) fallback.transform = { ...fallback.transform, ...snapTransform(normalized, this.gridStep) }
    this.mutate(() => { this.course.objects.push(fallback); if (type === 'gate') this.course.orderedGates.push(fallback.id) })
    this.select(fallback.id)
    this.toast(`${PALETTE_LABEL[type]} added`)
  }

  private select(id: string | null): void { this.selectedId = id; this.scene.setSelected(id); this.renderUI() }
  private getSelected(): CourseObject | undefined { return this.course.objects.find(object => object.id === this.selectedId) }

  private deleteSelected(): void {
    const object = this.getSelected(); if (!object || object.locked) return
    this.mutate(() => { this.course.objects = this.course.objects.filter(item => item.id !== object.id); this.course.orderedGates = this.course.orderedGates.filter(id => id !== object.id); this.selectedId = null })
  }

  private duplicateSelected(): void {
    const object = this.getSelected(); if (!object) return
    const copy = JSON.parse(JSON.stringify(object)) as CourseObject
    copy.id = `${copy.type}-${Date.now()}`; copy.label = `${copy.label} copy`; copy.locked = false; copy.transform.x = Math.min(0.95, copy.transform.x + 0.04); copy.transform.z = Math.min(0.95, copy.transform.z + 0.04)
    this.mutate(() => { this.course.objects.push(copy); if (copy.type === 'gate') this.course.orderedGates.push(copy.id) }); this.select(copy.id)
  }

  private moveGate(id: string, delta: number): void {
    const index = this.course.orderedGates.indexOf(id); const next = index + delta
    if (index < 0 || next < 0 || next >= this.course.orderedGates.length) return
    this.mutate(() => { const order = [...this.course.orderedGates]; [order[index], order[next]] = [order[next], order[index]]; this.course.orderedGates = order })
  }

  private undo(): void { const next = this.history.undo(); if (!next) return; this.course = next; this.scene.setCourse(this.course); this.renderUI() }
  private redo(): void { const next = this.history.redo(); if (!next) return; this.course = next; this.scene.setCourse(this.course); this.renderUI() }
  private setView(view: ViewMode): void { this.scene.setView(view); this.renderUI() }
  private toggleTestMode(): void { if (!this.testMode && !validateTreeRoutes(this.course).playable) { this.toast('Test Play blocked · open a viable route first'); return } this.testMode = !this.testMode; this.scene.setTestMode(this.testMode); this.renderUI(); this.toast(this.testMode ? 'TEST PLAY · true field forces revealed' : 'Editor mode · forces intentionally noisy') }

  private saveCourse(): void { const route = validateTreeRoutes(this.course); if (!route.playable) { this.toast(`Cannot save blocked route · ${route.blockers.map(item => item.id).join(', ')}`); return } try { localStorage.setItem(SAVE_KEY, serializeCourse(this.course)); this.toast('Wembly course saved locally') } catch { this.toast('Local save unavailable') } }
  private exportCourse(): void { const blob = new Blob([serializeCourse(this.course)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'wembly-course.json'; anchor.click(); URL.revokeObjectURL(url); this.toast('JSON exported') }
  private demoWrestling(): void {
    const rarePair = shouldTriggerWrestling({ ukkoIsPlayer: true, hippyIsPlayer: true, hippyWateringNearby: false, rareRoll: 0.001 })
    if (!rarePair) return
    this.wrestling = triggerWrestling(this.wrestling, performance.now() / 1000, 'dual-player')
    this.wrestling = disqualifyWrestlers(this.wrestling, ['Ukko', 'Garden Hippy'])
    this.renderUI(); this.toast('Rare wrestling event started · both disqualified')
  }
  private toast(text: string): void { const el = this.root.querySelector<HTMLElement>('#toast')!; el.textContent = text; el.classList.add('is-visible'); window.clearTimeout(this.toastTimer); this.toastTimer = window.setTimeout(() => el.classList.remove('is-visible'), 2600) }

  private renderUI(): void {
    this.root.innerHTML = `
      <div class="editor-shell">
        <header class="topbar">
          <div class="brand"><span class="brand-mark">◆</span><div><strong>WEMBLY</strong><small>FIELD FORCES / COURSE EDITOR</small></div></div>
          <div class="top-actions"><button class="ui-btn" data-action="undo" title="Undo">↶ <span>Undo</span></button><button class="ui-btn" data-action="redo" title="Redo">↷ <span>Redo</span></button><button class="ui-btn accent" data-action="test">${this.testMode ? '■ Stop test' : '▶ Test play'}</button><button class="ui-btn" data-action="save">Save</button><button class="ui-btn" data-action="load">Load JSON</button><button class="ui-btn" data-action="export">Export JSON</button></div>
        </header>
        <aside class="palette panel"><div class="panel-kicker">01 / PALETTE</div><h2>Drop into field</h2><p class="muted">Drag an object onto the arena or click to place it at center.</p><div class="palette-grid">${OBJECT_TYPES.map(type => `<button draggable="true" class="palette-card palette-${type}" data-palette="${type}"><span class="palette-icon">${type === 'bicycle' ? '♢' : type === 'nap-man' ? '☾' : type === 'gate' ? '∩' : type === 'chair' ? '⌂' : type === 'crate' ? '▣' : '●'}</span><span>${PALETTE_LABEL[type]}</span><small>${type === 'nap-man' ? 'fixed / soft deflect' : 'editable prop'}</small></button>`).join('')}</div><div class="palette-foot">PLACE · EDIT · PLAY</div></aside>
        <section class="viewport-panel"><div class="viewport-chip"><span class="live-dot"></span>${this.testMode ? 'TEST PLAY / TRUE FORCES' : 'EDITOR / NOISY FORCE PREVIEW'}</div><div class="viewport-help">Click to select · drag to move · <kbd>1</kbd> angled <kbd>2</kbd> top <kbd>3</kbd> player</div></section>
        <aside class="inspector panel"><div class="panel-kicker">02 / INSPECTOR</div>${this.renderInspector()}</aside>
        <footer class="bottombar"><div class="status-group"><span class="status-pill">${this.course.objects.length} objects</span><span class="status-pill">${this.course.orderedGates.length} ordered gates</span><span class="status-pill valley-pill">◆ fixed Wembly valley</span></div><div class="view-tabs">${(['angled', 'top', 'player'] as ViewMode[]).map(view => `<button class="view-tab ${this.scene.currentView === view ? 'active' : ''}" data-action="view:${view}">${view === 'angled' ? '⌁ Angled' : view === 'top' ? '⊞ Top-down' : '◉ Player'}</button>`).join('')}</div></footer>
        <div id="toast" class="toast"></div>
        <input id="course-file" type="file" accept="application/json" hidden />
      </div>`
  }

  private renderInspector(): string {
    const object = this.getSelected()
    const gateRows = this.course.orderedGates.map((id, index) => `<div class="gate-row ${id === this.selectedId ? 'selected' : ''}"><button class="gate-select" data-action="gate:${id}"><span class="gate-num">${index + 1}</span>${esc(this.course.objects.find(item => item.id === id)?.label ?? id)}</button><span><button class="tiny-btn" data-action="gate:${id}" data-direction="up">↑</button><button class="tiny-btn" data-action="gate:${id}" data-direction="down">↓</button></span></div>`).join('')
    return `<div class="inspector-scroll"><section class="control-section terrain-section"><div class="section-title">Field controls <span>seeded / normalized</span></div><label class="range-row"><span>Grass height <b>${Math.round(this.course.grassHeight * 100)}%</b></span><input data-field="grass" type="range" min="0" max="100" value="${Math.round(this.course.grassHeight * 100)}" /></label><label class="field-row"><span>Elevation seed</span><input data-field="seed" type="number" value="${this.course.seed}" /></label><div class="toggle-row"><button class="toggle ${this.showForces ? 'on' : ''}" data-action="force"><i></i> SHOW FIELD FORCES</button><small>${this.testMode ? 'true terrain vectors' : 'deliberately noisy preview'}</small></div><div class="toggle-row"><button class="toggle ${this.cameraFollow ? 'on' : ''}" data-action="camera-follow"><i></i> local camera follow</button><small>${this.cameraFollow ? 'simulated signal on' : 'opt-in / off'}</small></div></section><section class="control-section"><div class="section-title">Transform tool</div><div class="tool-row">${(['move', 'rotate', 'scale'] as Tool[]).map(tool => `<button class="tool-btn ${this.tool === tool ? 'active' : ''}" data-action="tool:${tool}">${tool === 'move' ? '✥ Move' : tool === 'rotate' ? '⟳ Rotate' : '⤢ Scale'}</button>`).join('')}</div><label class="range-row"><span>Grid snap <b>${Math.round(this.gridStep * 100)}%</b></span><input data-grid="true" type="range" min="0.01" max="0.2" step="0.01" value="${this.gridStep}" /></label></section>${object ? this.renderObjectInspector(object) : `<section class="empty-inspector"><div class="empty-orb">+</div><strong>Select an object</strong><p>Choose a prop in the viewport or add one from the palette to edit its properties without code.</p></section>`}<section class="control-section gates-section"><div class="section-title">Gate order <span>${this.course.orderedGates.length} gates</span></div>${gateRows || '<p class="muted">Add a gate to start the route.</p>'}</section><section class="control-section character-section"><div class="section-title">Character lab <span>local demo</span></div><div class="ability-readout"><b>${abilityStatus(this.ability)}</b><small>Ukko · grass-aware modifier · bounded</small></div><div class="booster-row">${(['beet', 'buddhacigs', 'bakingSoda'] as const).map(kind => `<button class="booster" data-action="booster:${kind}">${kind === 'bakingSoda' ? 'baking soda' : kind} <small>${this.ability.consumables[kind]}</small></button>`).join('')}</div><button class="wide-action" data-action="frustration">${this.simulatedFrustration ? 'Frustration signal: ON' : 'Simulate frustration (opt-in)'}</button><div class="wrestle-card ${this.wrestling.active ? 'active' : ''}"><strong>Garden Hippy × Ukko</strong><span>${this.wrestling.active ? 'Long-running comedic wrestling · both disqualified' : 'Rare event monitor is idle'}</span><button class="wide-action" data-action="wrestle-demo">Demo rare event</button>${this.wrestling.active ? `<button class="wide-action" data-action="vote-wait">Other players vote to wait</button><small>${this.wrestling.paused ? '70% threshold met · group paused' : 'continuing without wrestlers'}</small>` : ''}</div></section></div>`
  }

  private renderObjectInspector(object: CourseObject): string {
    const t = object.transform
    return `<section class="control-section object-section"><div class="selected-heading"><div><div class="section-title">Selected object</div><h3>${esc(object.label)}</h3><small>${PALETTE_LABEL[object.type]} · ${object.id}</small></div><button class="icon-btn" data-action="duplicate" title="Duplicate">⧉</button></div><label class="field-row"><span>Label</span><input data-object="label" value="${esc(object.label)}" ${object.locked ? 'disabled' : ''} /></label><div class="transform-grid"><label><span>X</span><input data-object="x" type="number" min="0" max="1" step="0.01" value="${t.x.toFixed(2)}" ${object.locked ? 'disabled' : ''} /></label><label><span>Y</span><input data-object="y" type="number" step="0.1" value="${t.y.toFixed(2)}" ${object.locked ? 'disabled' : ''} /></label><label><span>Z</span><input data-object="z" type="number" min="0" max="1" step="0.01" value="${t.z.toFixed(2)}" ${object.locked ? 'disabled' : ''} /></label><label><span>Rot Y</span><input data-object="rotationY" type="number" step="0.1" value="${t.rotationY.toFixed(2)}" ${object.locked ? 'disabled' : ''} /></label><label><span>Scale</span><input data-object="scale" type="number" min="0.35" max="3" step="0.05" value="${t.scale.toFixed(2)}" ${object.locked ? 'disabled' : ''} /></label></div><label class="lock-row"><input data-lock="true" type="checkbox" ${object.locked ? 'checked' : ''} ${object.type === 'nap-man' ? 'disabled' : ''} /><span>${object.locked ? 'Locked / fixed' : 'Lock object'}</span></label><div class="property-list">${Object.entries(object.properties).map(([key, value]) => `<span><b>${esc(key)}</b><em>${esc(value)}</em></span>`).join('')}</div><button class="danger-action" data-action="delete" ${object.locked ? 'disabled' : ''}>Delete object</button></section>`
  }
}
