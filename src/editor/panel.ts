/**
 * Editor chrome: top toolbar, obstacle palette, terrain brush, selected-object /
 * course inspector, gate-order panel, status bar, export modal.
 *
 * All document mutations go through `host.apply(mutator)` so undo/redo, 3-D
 * rebuilds and this panel's re-render stay in lockstep. The host owns the
 * 3-D viewport; this file owns only DOM.
 */

import type { CourseObjectType } from '../game/world'
import { COURSE_EVENTS } from '../game/parkEvents'
import { OBJECT_SPECS, PALETTE as REGISTRY_PALETTE } from '../game/objectTypes'
import type { EditorState, EditorCameraMode } from './model'
import { validateRoute } from './validateRoute'
import type { RouteStatus, RouteValidation } from './validateRoute'
import {
  deleteObject,
  importCourse,
  redo,
  reorderGate,
  select,
  setCameraMode,
  setForcesVisible,
  setJumpOverlay,
  setSnap,
  setTestReveal,
  undo,
  updateCourse,
  updateLabel,
  updateProperties,
  updateTransform,
} from './model'
import { jumpThresholdLabel } from './jumpOverlay'

export interface EditorHost {
  readonly state: EditorState
  apply(mutator: (state: EditorState) => EditorState): void
  armed(): CourseObjectType | null
  arm(type: CourseObjectType | null): void
  brush(): 'none' | 'valley'
  setBrush(brush: 'none' | 'valley'): void
  saveCourse(): void
  shareLink(): string
  testPlay(): void
  revert(): void
  log(message: string): void
  setStatus(text: string): void
}

const CAMERAS: { mode: EditorCameraMode; label: string; key: string }[] = [
  { mode: 'angled', label: 'ANGLED', key: '1' },
  { mode: 'top', label: 'TOP', key: '2' },
  { mode: 'player', label: 'PLAYER', key: '3' },
]

const GRIDS = [0.5, 1, 2, 4, 8]

// Palette + inspector fields come from the registry, so new object types show
// up in the palette with their own hint and numeric fields without edits here.
const PALETTE = REGISTRY_PALETTE

const esc = (value: unknown): string =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const num = (value: string, fallback = 0): number => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

const round = (value: number, digits = 2): number => Number(value.toFixed(digits))

export class EditorPanel {
  private readonly root: HTMLDivElement
  private readonly inspector: HTMLElement
  private readonly logList: HTMLElement
  private readonly statusPos: HTMLElement
  private readonly fileInput: HTMLInputElement
  private readonly exportModal: HTMLElement
  private readonly exportText: HTMLTextAreaElement
  private readonly shareInput: HTMLInputElement
  private readonly messages: string[] = []
  private lastLog = ''

  private copyText(text: string, okMessage: string, failMessage: string): void {
    const clipboard = navigator.clipboard
    if (!clipboard?.writeText) {
      this.host.log(failMessage)
      return
    }
    clipboard.writeText(text).then(() => this.host.log(okMessage), () => this.host.log(failMessage))
  }

  constructor(private readonly host: EditorHost, container: HTMLElement) {
    this.root = document.createElement('div')
    this.root.id = 'editor'
    this.root.innerHTML = `
      <header class="ed-top">
        <div class="ed-brand"><span class="eyebrow">WEMBLY</span><b>COURSE EDITOR</b></div>
        <div class="ed-group">
          <span class="ed-label">CAMERA</span>
          ${CAMERAS.map(c => `<button data-act="cam" data-mode="${c.mode}">${c.label} <kbd>${c.key}</kbd></button>`).join('')}
        </div>
        <div class="ed-group">
          <button data-act="snap" id="ed-snap">SNAP: ON</button>
          <select class="ed-select" data-act="grid" aria-label="Grid size">
            ${GRIDS.map(g => `<option value="${g}">GRID ${g}m</option>`).join('')}
          </select>
        </div>
        <div class="ed-group">
          <button data-act="undo">UNDO <kbd>^Z</kbd></button>
          <button data-act="redo">REDO</button>
        </div>
        <div class="ed-group">
          <button data-act="forces" id="ed-forces">SHOW FIELD FORCES</button>
          <button data-act="jump" id="ed-jump">JUMP GUIDE: ON</button>
          <button data-act="reveal" id="ed-reveal">TEST: TRUE FORCES</button>
        </div>
        <div class="ed-group ed-right">
          <button class="ed-primary" data-act="play">TEST PLAY ▶</button>
          <button data-act="save">SAVE</button>
          <button data-act="load">LOAD</button>
          <button data-act="export">EXPORT JSON</button>
          <button data-act="revert">REVERT</button>
        </div>
      </header>

      <aside class="ed-palette">
        <div class="ed-label">PALETTE — click to arm, or drag onto the field</div>
        <div class="ed-items">
          ${PALETTE.map(
            type =>
              `<button class="ed-item" data-arm="${type}" draggable="true"><b>${typeLabel(type)}</b><span>${typeHint(type)}</span></button>`,
          ).join('')}
        </div>
        <div class="ed-label">TERRAIN BRUSH</div>
        <button data-act="brush-valley" id="ed-brush">VALLEY BRUSH — drag on the field</button>
        <div class="ed-help">
          <p><kbd>drag object</kbd> move · <kbd>ring</kbd> rotate · <kbd>knob</kbd> scale</p>
          <p><kbd>arrows</kbd> nudge · <kbd>Q/E</kbd> rotate · <kbd>[ ]</kbd> scale</p>
          <p><kbd>Del</kbd> delete · <kbd>Esc</kbd> deselect · <kbd>X</kbd> snap</p>
          <p><kbd>1/2/3</kbd> camera · <kbd>RMB</kbd> orbit/pan · <kbd>wheel</kbd> zoom</p>
          <p><kbd>^Z / ^Y</kbd> undo / redo</p>
        </div>
      </aside>

      <aside class="ed-inspector" id="ed-inspector">
        <div class="ed-route open" id="ed-route"></div>
        <div id="ed-route-body"></div>
      </aside>

      <footer class="ed-status">
        <div class="ed-log" id="ed-log"></div>
        <div class="ed-pos" id="ed-pos"></div>
      </footer>

      <div class="ed-export hidden" id="ed-export">
        <div class="ed-export-card">
          <div class="ed-label">EXPORTED COURSE JSON (wembly-course.json format)</div>
          <textarea id="ed-export-text" readonly spellcheck="false"></textarea>
          <input id="ed-share-url" class="ed-share-url" type="text" readonly spellcheck="false" placeholder="Share link appears here" aria-label="Course share link" />
          <div class="ed-export-actions">
            <button data-act="copy-export">COPY TO CLIPBOARD</button>
            <button data-act="share-link">COPY SHARE LINK</button>
            <button data-act="save-export">DOWNLOAD</button>
            <button data-act="close-export">CLOSE</button>
          </div>
        </div>
      </div>

      <input type="file" id="ed-file" accept=".json,application/json" hidden />
    `
    container.appendChild(this.root)
    this.inspector = this.root.querySelector('#ed-route-body') as HTMLElement
    this.logList = this.root.querySelector('#ed-log') as HTMLElement
    this.statusPos = this.root.querySelector('#ed-pos') as HTMLElement
    this.fileInput = this.root.querySelector('#ed-file') as HTMLInputElement
    this.exportModal = this.root.querySelector('#ed-export') as HTMLElement
    this.exportText = this.root.querySelector('#ed-export-text') as HTMLTextAreaElement
    this.shareInput = this.root.querySelector('#ed-share-url') as HTMLInputElement

    this.root.addEventListener('click', event => this.onClick(event))
    this.root.addEventListener('change', event => this.onChange(event))
    this.fileInput.addEventListener('change', () => this.readFile())
    this.root.querySelectorAll<HTMLElement>('.ed-item').forEach(item => {
      item.addEventListener('dragstart', event => {
        const type = item.dataset.arm as CourseObjectType
        event.dataTransfer?.setData('text/plain', type)
        event.dataTransfer?.setData('text/wembly-type', type)
        host.arm(type)
        this.sync()
      })
    })
    this.sync()
  }

  sync(): void {
    const state = this.host.state

    this.root.querySelectorAll<HTMLButtonElement>('[data-act="cam"]').forEach(button => {
      button.classList.toggle('active', button.dataset.mode === state.cameraMode)
    })
    const snap = this.root.querySelector('#ed-snap') as HTMLButtonElement
    snap.textContent = state.snap ? 'SNAP: ON' : 'SNAP: OFF'
    snap.classList.toggle('active', state.snap)
    const gridSelect = this.root.querySelector('[data-act="grid"]') as HTMLSelectElement
    if (!GRIDS.includes(state.grid)) gridSelect.value = ''
    else gridSelect.value = String(state.grid)
    const undoBtn = this.root.querySelector<HTMLButtonElement>('[data-act="undo"]')!
    const redoBtn = this.root.querySelector<HTMLButtonElement>('[data-act="redo"]')!
    undoBtn.disabled = state.undoStack.length === 0
    redoBtn.disabled = state.redoStack.length === 0
    const forcesBtn = this.root.querySelector('#ed-forces') as HTMLButtonElement
    forcesBtn.classList.toggle('active', state.forcesVisible)
    forcesBtn.textContent = state.forcesVisible ? 'SHOW FIELD FORCES: ON' : 'SHOW FIELD FORCES: OFF'
    const jumpBtn = this.root.querySelector('#ed-jump') as HTMLButtonElement
    jumpBtn.classList.toggle('active', state.jumpOverlay)
    jumpBtn.textContent = state.jumpOverlay ? 'JUMP GUIDE: ON' : 'JUMP GUIDE: OFF'
    const revealBtn = this.root.querySelector('#ed-reveal') as HTMLButtonElement
    revealBtn.classList.toggle('active', state.testReveal)
    revealBtn.textContent = state.testReveal ? 'TRUE FORCES: REVEALED' : 'TEST: TRUE FORCES'
    const brushBtn = this.root.querySelector('#ed-brush') as HTMLButtonElement
    brushBtn.classList.toggle('active', this.host.brush() === 'valley')
    this.root.querySelectorAll<HTMLButtonElement>('[data-arm]').forEach(button => {
      button.classList.toggle('active', button.dataset.arm === this.host.armed())
    })

    // Route validation (B6/B9): re-run on every non-drag mutation, drag end and
    // undo/redo — all of them funnel through sync() — so the card never goes stale.
    const route = validateRoute(state.doc)
    const routeCard = this.root.querySelector('#ed-route') as HTMLElement
    routeCard.className = `ed-route ${route.status}`
    routeCard.innerHTML = this.renderRoute(route)

    // Preserve typing focus across the inspector rebuild.
    const active = document.activeElement as HTMLElement | null
    const focusOp = active?.dataset?.op ?? null
    const focusStart = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active.selectionStart : null
    this.inspector.innerHTML = this.renderInspector(state)
    if (focusOp) {
      const restored = this.inspector.querySelector<HTMLElement>(`[data-op="${focusOp}"]`)
      if (restored) {
        restored.focus()
        if (focusStart !== null && (restored instanceof HTMLInputElement || restored instanceof HTMLTextAreaElement)) {
          try {
            restored.setSelectionRange(focusStart, focusStart)
          } catch {
            /* number inputs throw on setSelectionRange — focus alone is fine */
          }
        }
      }
    }
  }

  log(message: string): void {
    if (message === this.lastLog) return
    this.lastLog = message
    this.messages.unshift(message)
    if (this.messages.length > 5) this.messages.pop()
    this.logList.innerHTML = this.messages.map(m => `<div>${esc(m)}</div>`).join('')
  }

  setStatus(text: string): void {
    this.statusPos.textContent = text
  }

  // --- rendering -------------------------------------------------------------

  private renderInspector(state: EditorState): string {
    const object = state.doc.objects.find(o => o.id === state.selectedId)
    return object
      ? this.renderObjectInspector(state, object.id)
      : this.renderCourseInspector(state) + this.renderGateOrder(state)
  }

  private renderObjectInspector(state: EditorState, id: string): string {
    const doc = state.doc
    const object = doc.objects.find(o => o.id === id)
    if (!object) return ''
    const wx = (object.transform.x - 0.5) * doc.bounds.width
    const wz = (object.transform.z - 0.5) * doc.bounds.depth
    const rotationDeg = round((object.transform.rotationY * 180) / Math.PI, 1)
    const gateIndex = doc.orderedGates.indexOf(object.id)
    const fields = OBJECT_SPECS[object.type].fields

    return `
      <div class="ed-label">SELECTED OBJECT</div>
      <div class="ed-obj-head">
        <span class="ed-chip">${esc(object.type)}</span>
        ${object.locked ? '<span class="ed-chip locked">LOCKED</span>' : ''}
      </div>
      <label class="ed-field"><span>LABEL</span>
        <input data-op="label" value="${esc(object.label)}" ${object.locked ? 'disabled' : ''} />
      </label>
      <div class="ed-row">
        <label class="ed-field"><span>X (m)</span>
          <input type="number" step="0.5" data-op="pos-x" value="${round(wx)}" ${object.locked ? 'disabled' : ''} />
        </label>
        <label class="ed-field"><span>Z (m)</span>
          <input type="number" step="0.5" data-op="pos-z" value="${round(wz)}" ${object.locked ? 'disabled' : ''} />
        </label>
      </div>
      <div class="ed-row">
        <label class="ed-field"><span>ROTATION °</span>
          <input type="number" step="15" data-op="rot-deg" value="${rotationDeg}" ${object.locked ? 'disabled' : ''} />
        </label>
        <label class="ed-field"><span>SCALE</span>
          <input type="number" step="0.1" min="0.3" max="3" data-op="scale" value="${round(object.transform.scale)}" ${object.locked ? 'disabled' : ''} />
        </label>
      </div>
      ${object.type === 'big-tree' ? `<label class="ed-field"><span>COURSE EVENT</span>
        <select data-op="wrestling-event" ${object.locked ? 'disabled' : ''}>
          ${COURSE_EVENTS.map(([value, label]) =>
            `<option value="${value}" ${(object.properties.wrestlingEvent ?? 'auto') === value ? 'selected' : ''}>${label}</option>`).join('')}
        </select></label>
        <div class="ed-note">Goose and yoga events trigger once per game when a shot settles within 7 m. The first wrestling tree uses the usual random roll.</div>` : ''}
      ${
        fields.length
          ? `<div class="ed-label">PROPERTIES</div>
             <div class="ed-row">
               ${fields
                 .map(
                   field => `<label class="ed-field"><span>${field.label}</span>
                 <input type="number" step="${field.step}" data-op="prop" data-key="${field.key}" value="${
                   esc(object.properties[field.key] ?? '')
                 }" ${object.locked ? 'disabled' : ''} /></label>`,
                 )
                 .join('')}
             </div>`
          : ''
      }
      ${
        object.type === 'fallen-tree-with-jump'
          ? `<div class="ed-note">JUMP CLEARANCE — the ball clears this trunk only when its bottom reaches <b>${jumpThresholdLabel(
              object,
            )}</b> (the threshold the overlay shows in 3-D; same math as Test Play physics — below it the ball collides).</div>`
          : ''
      }
      ${
        object.type === 'gate'
          ? `<div class="ed-note">${gateIndex >= 0 ? `Circuit order: gate ${gateIndex + 1} of ${doc.orderedGates.filter(g => doc.objects.some(o => o.id === g)).length}` : 'Not yet in the circuit order.'}</div>`
          : ''
      }
      <label class="ed-field ed-check"><span>LOCKED (immovable)</span>
        <input type="checkbox" data-op="locked" ${object.locked ? 'checked' : ''} />
      </label>
      <div class="ed-label">ADVANCED (raw JSON)</div>
      <textarea class="ed-json" data-op="props-json" rows="4" spellcheck="false">${esc(
        JSON.stringify(object.properties, null, 2),
      )}</textarea>
      <button data-act="apply-json">APPLY JSON</button>
      <button class="ed-danger" data-act="delete">DELETE OBJECT <kbd>Del</kbd></button>
      <div class="ed-note">Click empty ground to deselect. Objects sit on the terrain.</div>
      <div class="ed-label">GATE ORDER</div>
      ${this.renderGateOrder(state)}
    `
  }

  private renderCourseInspector(state: EditorState): string {
    const doc = state.doc
    return `
      <div class="ed-label">COURSE — nothing selected</div>
      <label class="ed-field"><span>NAME</span>
        <input data-op="course-name" value="${esc(doc.name)}" />
      </label>
      <div class="ed-row">
        <label class="ed-field"><span>SEED</span>
          <input type="number" step="1" data-op="course-seed" value="${doc.seed}" />
        </label>
        <button class="ed-inline" data-act="reroll">REROLL</button>
      </div>
      <label class="ed-field"><span>GRASS HEIGHT</span>
        <input type="number" step="0.05" min="0" max="2" data-op="course-grass" value="${round(doc.grassHeight)}" />
      </label>
      <div class="ed-label">FIELD BOUNDS (normalized layout preserved)</div>
      <div class="ed-row">
        <label class="ed-field"><span>WIDTH</span>
          <input type="number" step="5" min="40" max="400" data-op="bounds-w" value="${doc.bounds.width}" />
        </label>
        <label class="ed-field"><span>DEPTH</span>
          <input type="number" step="5" min="40" max="400" data-op="bounds-d" value="${doc.bounds.depth}" />
        </label>
      </div>
      <div class="ed-row">
        <button class="ed-inline" data-act="preset-spec">PRESET 80×120 (spec)</button>
        <button class="ed-inline" data-act="preset-current">PRESET 120×80</button>
      </div>
      <div class="ed-label">WEMBLY VALLEY (always present)</div>
      <div class="ed-row">
        <label class="ed-field"><span>CENTER X</span>
          <input type="number" step="0.01" min="0" max="1" data-op="valley-x" value="${round(doc.valley.x, 3)}" />
        </label>
        <label class="ed-field"><span>CENTER Z</span>
          <input type="number" step="0.01" min="0" max="1" data-op="valley-z" value="${round(doc.valley.z, 3)}" />
        </label>
      </div>
      <div class="ed-row">
        <label class="ed-field"><span>WIDTH</span>
          <input type="number" step="0.05" min="0.05" max="2" data-op="valley-w" value="${round(doc.valley.width, 3)}" />
        </label>
        <label class="ed-field"><span>DEPTH</span>
          <input type="number" step="0.05" min="0.05" max="2" data-op="valley-d" value="${round(doc.valley.depth, 3)}" />
        </label>
      </div>
      <div class="ed-note">Valley is fixed in every Wembly seed. Use the valley brush to drag it around, or the seed to regenerate the seeded elevation field.</div>
      <div class="ed-stats">${countRow(doc.objects)}</div>
      <div class="ed-note">Select an object in the viewport to edit its transform and properties.</div>
    `
  }

  private renderGateOrder(state: EditorState): string {
    const doc = state.doc
    const gates = doc.objects.filter(o => o.type === 'gate')
    const ordered = doc.orderedGates.filter(id => gates.some(g => g.id === id))
    for (const gate of gates) if (!ordered.includes(gate.id)) ordered.push(gate.id)
    if (ordered.length === 0) return '<div class="ed-note">No gates placed yet — add one from the palette.</div>'
    return `
      <ol class="ed-gates">
        ${ordered
          .map((id, index) => {
            const gate = gates.find(g => g.id === id)!
            const selected = id === state.selectedId
            return `<li class="${selected ? 'active' : ''}">
              <button class="ed-gate-pick" data-act="pick-gate" data-id="${esc(id)}">#${index + 1} ${esc(gate.label)}</button>
              <span class="ed-gate-moves">
                <button data-act="gate-up" data-id="${esc(id)}" ${index === 0 ? 'disabled' : ''}>▲</button>
                <button data-act="gate-down" data-id="${esc(id)}" ${index === ordered.length - 1 ? 'disabled' : ''}>▼</button>
              </span>
            </li>`
          })
          .join('')}
      </ol>
    `
  }

  /** Route status card (B6/B9): worst verdict, per-leg detail, blocking objects. */
  private renderRoute(route: RouteValidation): string {
    const counts: Record<RouteStatus, number> = { open: 0, difficult: 0, blocked: 0 }
    for (const segment of route.segments) counts[segment.status] += 1
    const total = route.segments.length

    const headline =
      route.status === 'open'
        ? `● ROUTE OPEN — ${counts.open}/${total} legs reachable`
        : route.status === 'difficult'
          ? `▲ ROUTE DIFFICULT — rolling route closed, jumps get through`
          : `✕ ROUTE BLOCKED — ${
              route.blocking.length ? route.blocking.map(b => b.label).join(', ') : 'no viable route (terrain)'
            }`

    const detail = route.segments
      .filter(segment => segment.status !== 'open')
      .map(segment => {
        const leg = `${esc(segment.from)} → ${esc(segment.to)}`
        if (segment.status === 'blocked') {
          return `<li>${leg}: ${
            segment.unjumpable.length
              ? `blocked by ${segment.unjumpable.map(b => esc(b.label)).join(', ')}`
              : 'no viable path'
          }</li>`
        }
        return `<li>${leg}: ${
          segment.jumpCleared.length
            ? `jump-only over ${segment.jumpCleared.map(b => esc(b.label)).join(', ')}`
            : 'jump route required (upstream)'
        }</li>`
      })
      .join('')

    return `
      <div class="ed-label">COURSE ROUTE</div>
      <div class="ed-route-badge">${headline}</div>
      ${detail ? `<ul>${detail}</ul>` : ''}
      ${
        route.status === 'blocked'
          ? '<div class="ed-note">Test Play is disabled until a route exists (move or delete the blocking objects). Editing stays available.</div>'
          : route.status === 'difficult'
            ? '<div class="ed-note">No rolling route: gates are only reachable by jumping at/above the log clearance.</div>'
            : ''
      }
    `
  }

  // --- interaction -----------------------------------------------------------

  private onClick(event: MouseEvent): void {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-act], [data-arm]')
    if (!target) return
    const arm = target.dataset.arm
    if (arm) {
      this.host.arm(this.host.armed() === arm ? null : (arm as CourseObjectType))
      this.sync()
      return
    }
    const act = target.dataset.act
    const state = this.host.state
    switch (act) {
      case 'cam':
        this.host.apply(s => setCameraMode(s, target.dataset.mode as EditorCameraMode))
        break
      case 'snap':
        this.host.apply(s => setSnap(s, !s.snap))
        this.host.log(`Grid snap ${state.snap ? 'OFF' : 'ON'}.`)
        break
      case 'undo':
        if (state.undoStack.length > 0) this.host.apply(undo)
        break
      case 'redo':
        if (state.redoStack.length > 0) this.host.apply(redo)
        break
      case 'forces': {
        const on = !state.forcesVisible
        this.host.apply(s => setForcesVisible(s, on))
        this.host.log(on ? 'Field forces overlay ON — animated, approximate hints.' : 'Field forces overlay OFF.')
        break
      }
      case 'jump': {
        const on = !state.jumpOverlay
        this.host.apply(s => setJumpOverlay(s, on))
        this.host.log(
          on ? 'Jump guide ON — clearance threshold shown for the selected jump log.' : 'Jump guide OFF.',
        )
        break
      }
      case 'reveal': {
        const on = !state.testReveal
        this.host.apply(s => setTestReveal(s, on))
        this.host.log(
          on
            ? `TEST MODE — true static forces + seed ${state.doc.seed} revealed (editor only).`
            : 'True-force reveal OFF.',
        )
        break
      }
      case 'brush-valley':
        this.host.setBrush(this.host.brush() === 'valley' ? 'none' : 'valley')
        this.host.log(
          this.host.brush() === 'valley'
            ? 'Valley brush armed — drag on the field to move and resize the valley.'
            : 'Valley brush off.',
        )
        this.sync()
        break
      case 'play': {
        const route = validateRoute(state.doc)
        if (route.status === 'blocked') {
          this.host.log(
            `TEST PLAY BLOCKED — ${
              route.blocking.length
                ? `no viable route (blocked by ${route.blocking.map(b => b.label).join(', ')})`
                : 'no viable route (broken terrain)'
            }. Move or delete those objects.`,
          )
          this.host.setStatus('ROUTE BLOCKED — clear the path first')
          break
        }
        if (route.status === 'difficult') this.host.log('Route is DIFFICULT — gates are reachable only by jumping. Good luck.')
        this.host.testPlay()
        break
      }
      case 'save':
        this.host.saveCourse()
        break
      case 'load':
        this.fileInput.click()
        break
      case 'export':
        this.exportText.value = this.host.state.doc ? JSON.stringify(state.doc, null, 2) : ''
        this.shareInput.value = ''
        this.exportModal.classList.remove('hidden')
        break
      case 'copy-export':
        this.copyText(this.exportText.value, 'Course JSON copied to clipboard.', 'Clipboard blocked — select the text and copy manually.')
        break
      case 'share-link': {
        const url = this.host.shareLink()
        this.shareInput.value = url
        this.shareInput.select()
        this.copyText(url, 'Share link copied — anyone with the link opens this course.', 'Clipboard blocked — copy the share link from the box.')
        break
      }
      case 'save-export':
        this.host.saveCourse()
        break
      case 'close-export':
        this.exportModal.classList.add('hidden')
        break
      case 'revert':
        this.host.revert()
        break
      case 'reroll':
        this.host.apply(s => updateCourse(s, { seed: Math.floor(Math.random() * 900000) + 1000 }))
        this.host.log(`Seed rerolled — new generated elevations (seed ${this.host.state.doc.seed}).`)
        break
      case 'preset-spec':
        this.host.apply(s => updateCourse(s, { bounds: { width: 80, depth: 120 } }))
        this.host.log('Field set to spec preset 80 × 120 — positions kept normalized.')
        break
      case 'preset-current':
        this.host.apply(s => updateCourse(s, { bounds: { width: 120, depth: 80 } }))
        this.host.log('Field set to 120 × 80.')
        break
      case 'delete':
        if (state.selectedId) {
          const id = state.selectedId
          this.host.apply(s => deleteObject(s, id))
          this.host.log(`Deleted ${id}.`)
        }
        break
      case 'apply-json': {
        const area = this.inspector.querySelector<HTMLTextAreaElement>('[data-op="props-json"]')
        if (!area || !state.selectedId) break
        const id = state.selectedId
        try {
          const parsed: unknown = JSON.parse(area.value)
          if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('not an object')
          this.host.apply(s => updateProperties(s, id, parsed as Record<string, unknown>))
          this.host.log('Properties updated.')
        } catch {
          this.host.log('Invalid JSON — properties unchanged.')
        }
        break
      }
      case 'pick-gate':
        this.host.apply(s => select(s, target.dataset.id ?? null))
        break
      case 'gate-up':
        this.host.apply(s => reorderGate(s, target.dataset.id ?? '', -1))
        break
      case 'gate-down':
        this.host.apply(s => reorderGate(s, target.dataset.id ?? '', 1))
        break
      default:
        break
    }
  }

  private onChange(event: Event): void {
    const input = event.target as HTMLInputElement | HTMLSelectElement
    const state = this.host.state
    const selectedId = state.selectedId

    if (input instanceof HTMLSelectElement && input.dataset.act === 'grid') {
      const grid = num(input.value, state.grid)
      this.host.apply(s => ({ ...s, grid }))
      return
    }

    const op = input.dataset.op
    if (!op) return
    const value = input instanceof HTMLInputElement && input.type === 'checkbox' ? input.checked : input.value
    const id = selectedId

    const mutate = (fn: (s: EditorState) => EditorState): void => this.host.apply(fn)

    switch (op) {
      case 'wrestling-event':
        if (id && state.doc.objects.some(o => o.id === id && o.type === 'big-tree' && !o.locked) &&
          COURSE_EVENTS.some(([key]) => key === value)) {
          mutate(s => updateProperties(s, id, { wrestlingEvent: value }))
        }
        break
      case 'label':
        if (id) mutate(s => updateLabel(s, id, String(value)))
        break
      case 'pos-x':
        if (id) mutate(s => updateTransform(s, id, { x: num(String(value)) }))
        break
      case 'pos-z':
        if (id) mutate(s => updateTransform(s, id, { z: num(String(value)) }))
        break
      case 'rot-deg':
        if (id) mutate(s => updateTransform(s, id, { rotationY: (num(String(value)) * Math.PI) / 180 }))
        break
      case 'scale':
        if (id) mutate(s => updateTransform(s, id, { scale: num(String(value), 1) }))
        break
      case 'locked':
        if (id) {
          const locked = Boolean(value)
          mutate(s => ({
            ...s,
            doc: {
              ...s.doc,
              objects: s.doc.objects.map(o => (o.id === id ? { ...o, locked } : o)),
            },
            undoStack: [...s.undoStack, JSON.stringify(s.doc)],
            redoStack: [],
          }))
        }
        break
      case 'prop':
        if (id) {
          const key = (input as HTMLInputElement).dataset.key
          if (key) {
            const typed = typeof value === 'string' && value !== '' && Number.isFinite(Number(value)) ? Number(value) : value
            mutate(s => updateProperties(s, id, { [key]: typed }))
          }
        }
        break
      case 'course-name':
        mutate(s => updateCourse(s, { name: String(value) }))
        break
      case 'course-seed':
        mutate(s => updateCourse(s, { seed: num(String(value), s.doc.seed) }))
        break
      case 'course-grass':
        mutate(s => updateCourse(s, { grassHeight: num(String(value), s.doc.grassHeight) }))
        break
      case 'bounds-w':
        mutate(s => updateCourse(s, { bounds: { width: num(String(value), s.doc.bounds.width), depth: s.doc.bounds.depth } }))
        break
      case 'bounds-d':
        mutate(s => updateCourse(s, { bounds: { width: s.doc.bounds.width, depth: num(String(value), s.doc.bounds.depth) } }))
        break
      case 'valley-x':
        mutate(s => updateCourse(s, { valley: { ...s.doc.valley, x: num(String(value), s.doc.valley.x) } }))
        break
      case 'valley-z':
        mutate(s => updateCourse(s, { valley: { ...s.doc.valley, z: num(String(value), s.doc.valley.z) } }))
        break
      case 'valley-w':
        mutate(s => updateCourse(s, { valley: { ...s.doc.valley, width: num(String(value), s.doc.valley.width) } }))
        break
      case 'valley-d':
        mutate(s => updateCourse(s, { valley: { ...s.doc.valley, depth: num(String(value), s.doc.valley.depth) } }))
        break
      default:
        break
    }
  }

  private readFile(): void {
    const file = this.fileInput.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const text = String(reader.result)
        this.host.apply(s => importCourse(s, text))
        this.host.log(`Loaded ${file.name} — ${this.host.state.doc.objects.length} objects.`)
      } catch (error) {
        this.host.log(`Import failed: ${error instanceof Error ? error.message : 'malformed JSON'}`)
      }
      this.fileInput.value = ''
    }
    reader.onerror = () => {
      this.host.log('Could not read the selected file.')
      this.fileInput.value = ''
    }
    reader.readAsText(file)
  }
}

function typeLabel(type: CourseObjectType): string {
  // Replace every hyphen so multi-segment ids ('fallen-tree-with-jump') read cleanly.
  return type.split('-').join(' ').toUpperCase()
}

function typeHint(type: CourseObjectType): string {
  return OBJECT_SPECS[type].hint
}

function countRow(objects: { type: CourseObjectType }[]): string {
  const counts = new Map<CourseObjectType, number>()
  for (const object of objects) counts.set(object.type, (counts.get(object.type) ?? 0) + 1)
  return [...counts.entries()]
    .map(([type, count]) => `<span class="ed-chip">${esc(typeLabel(type))} ×${count}</span>`)
    .join('')
}
