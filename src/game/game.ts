import * as THREE from 'three'
import { breakMallet, MALLET_STATS, malletAvailable, malletBreakRisk, readMalletKit, repairMallet, saveMalletKit, type MalletKit } from './mallets'
import { trickshotPoints, trickshotStandings, type Strike } from './trickshots'
import { gooseGrass, parkEventScenery, type ParkEvent } from './parkEvents'
import { GameLoop } from '../engine/loop'
import { CameraRig } from '../engine/camera'
import {
  CONFIG,
  GRASS_LEVELS,
  TAMPER,
  WOBBLE_MODES,
  clampTamper,
  grassFriction,
  launchAngleRad,
  tamperSpread,
  wobbleBase,
} from './config'
import type { GrassLevel, WobbleMode } from './config'
import { computeLaunch } from './shotLaunch'
import {
  createBall,
  createCharacter,
  createCoach,
  createGate,
  createGround,
  createNextGateMarker,
  createObjectMesh,
  createPentagram,
  createStick,
  makeMaterial,
  makeTextSprite,
  objectRadius,
} from './render'
import {
  STRIKER_APPROACH_SPEED,
  previewSpeed,
  strikerPosition,
  trajectoryPoints,
} from './aim'
import {
  DEFAULT_HITTING_STYLE,
  HITTING_STYLE_IDS,
  hittingStyle,
  nextHittingStyle,
  styleChargeWindup,
  styleHand,
  styleLateralRoll,
  styleStance,
  styleSwingRotation,
  styleTiming,
} from './hittingStyles'
import type { HittingStyle } from './hittingStyles'
import { FINISH_NORM, START_NORM, gatesInOrder, groundY, toWorld } from './world'
import type { WemblyCourse } from './world'
import { OBJECT_SPECS } from './objectTypes'
import { resolveObstacle } from './collide'
import { ACTIVE_PLAYER_ID, ROSTER, clubIdentity, cssColor, playerColor } from './club'
import type { ClubIdentity } from './club'
import {
  colourBlindOn,
  colourMode,
  colourModeLabel,
  motionLabel,
  reducedMotionOn,
  setColourBlind,
  setReducedMotion,
} from './accessibility'
import type { ColourMode } from './accessibility'
import {
  addHighlight,
  cloneReplay,
  decodeReplayCode,
  encodeReplayCode,
  makeReplay,
  readHighlights,
  removeHighlight,
  replayAvailable,
  replayMatchesLive,
  writeHighlights,
} from './replay'
import type { Highlight, ShotReplay } from './replay'
import { captureUndoState, restoreUndoState, takeUndo, undoAvailable } from './undo'
import type { UndoFlags, UndoState } from './undo'
import { KEY_ACTIONS, actionFor, actionLabel, bindKey, boundKey, keyLabel, keyMap, resetKeys } from './keymap'
import type { KeyAction, KeyMap } from './keymap'

export { captureUndoState, restoreUndoState, takeUndo, undoAvailable } from './undo'
export type { UndoBallState, UndoFlags, UndoObstacleState, UndoState } from './undo'
import { FrameWindow, checkFrameBudget, LOW_END_PROFILE, PERF_BUDGET } from './perfBudget'
import { characterLuckChance, earnedCurrency, isInGrassArea } from './characterRules'
import { MMA_MIKE_ID, MMA_MIKE_PROFILE, airKaratePose, entranceTrack } from './mmaMike'
import {
  TOUCHING,
  TOUCHING_CHOICES,
  cradleStrike,
  nextTurn,
  pickTouchingChoice,
  resolveBallCollision,
  snapPositionToTouch,
  touchingPartner,
} from './touching'
import {
  WRESTLING,
  advanceRound,
  blocksPlay,
  crowdAwake,
  crowdLine,
  describeWrestling,
  eligibleOthersFromRoster,
  isDisqualified,
  isWrestler,
  nearBigTree,
  roundSummary,
  startWrestling,
  wrestlerNames,
  wrestlingTriggers,
} from './wrestling'
import type { WrestlingEvent, WrestlingVariant } from './wrestling'
import { beatAt, cameraFor } from '../wrestling-spectacle/variants'
import {
  STAGE_FADE_SECONDS,
  STAGE_INTRO_END,
  STAGE_MOVES,
  STAGE_TREE_OFFSET,
  WRESTLING_SPECTACLE_ID,
  createWrestlingStage,
} from './wrestlingStage'
import type { WrestlingStage } from './wrestlingStage'
import { playSound, soundOn, toggleSound } from './sound'
import {
  TUTORIAL_STEPS,
  clampTutorialStep,
  markTutorialSeen,
  nextTutorialStep,
  readTutorialSeen,
  tutorialContent,
  tutorialStepAt,
} from './tutorial'
import { chargeHint, partyHint, replayHint, styleHint, touchControlsShown, undoHint } from './hints'
import { SOLO_RUN_VERSION, clearSoloRun, isResumable, readSoloRun, writeSoloRun } from './resume'
import type { SoloRun } from './resume'

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

/** Pick prompt text for the round-end banner, from the finisher table. */
const FINISHER_CHOICES = STAGE_MOVES.map((move, index) => `${index + 1} ${move.name}`).join(' · ')

/** Base currency reward for clearing a gate (Ukko's multiplier can change it). */
const GATE_PIUHA_REWARD = 4

/** Structured game events pushed to subscribers (account progress sync). */
export interface GameEvent {
  type: 'settle' | 'win' | 'restart'
  turns: number
  gatesCleared: number
  gatesTotal: number
  won: boolean
  style: string
  /** Piuha earned since the previous event (character multipliers applied). */
  earnedPiuha: number
}

type RuntimeGate = {
  id: string
  label: string
  width: number
  center: THREE.Vector3
  passed: boolean
  material: THREE.MeshStandardMaterial
}

type RuntimeObstacle = {
  id: string
  kind: string
  position: THREE.Vector3
  radius: number
  mesh: THREE.Group
  sacred: boolean
  movable: boolean
  moved: boolean
  /** Jump-clearance threshold in metres (from serialized properties), or null. */
  clearance: number | null
}

/** One player's ball on the course (hot-seat party: one ball per roster player). */
type RuntimeBall = {
  playerId: string
  hits: number
  size: number
  weight: number
  eliminated: boolean
  mesh: THREE.Mesh
  velocity: THREE.Vector3
  /** True when this player is in the current party (party size 1..roster size). */
  playing: boolean
  /** Gates passed by this ball. */
  cleared: number
  finished: boolean
  /** Turns this player still sits out for urgent medicating. */
  sitOut: number
  /** True while physics is moving this ball (shot, knock-on or cradle blast). */
  moving: boolean
}

const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export class WemblyGame {
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(52, 1, 0.1, 400)
  private readonly renderer: THREE.WebGLRenderer
  private readonly loop: GameLoop
  private readonly course: WemblyCourse

  /** Ball of the player whose turn it is (alias of the active player's ball mesh). */
  private ball!: THREE.Mesh
  /** Striker actor of the player whose turn it is (alias of their roster actor). */
  private character!: THREE.Group
  private mallet: THREE.Group | null = null
  /** One actor per roster player; the active player's actor is the striker, others wait on the bench. */
  private readonly actors = new Map<string, THREE.Group>()
  /** One ball per roster player; every ball touches obstacles, gates and the other balls. */
  private readonly balls: RuntimeBall[] = []
  private activeIndex = 0
  /** Party size 1..roster size: the first N roster players play. Default 1 = solo game. */
  private partySize = 1
  /** True while the title screen covers the game; game keys are ignored. */
  menuOpen = true
  /** Identity (colours + name) of the player whose club is out on the course. */
  private identity: ClubIdentity = clubIdentity()
  private readonly aimLine: THREE.Line
  private readonly aimArrow: THREE.Mesh
  private readonly vectorGroup = new THREE.Group()
  private readonly launchLine: THREE.Line
  private readonly launchArrow: THREE.Mesh
  private readonly trajectoryLine: THREE.Line
  private elevLabel: THREE.Sprite | null = null
  private elevLabelDeg = -999
  private readonly gates: RuntimeGate[] = []
  private readonly obstacles: RuntimeObstacle[] = []
  /** Immovable big-tree landmark used by the wrestling event (B8). */
  private bigTree: RuntimeObstacle | null = null
  private wrestlingVariant: WrestlingVariant | null = null
  private readonly parkEvents = new Map<string, { kind: ParkEvent; x: number; z: number; fired?: boolean; scenery?: THREE.Group }>()
  private readonly parkStatus = $('park-event-status')
  private grassBeforeGeese: GrassLevel | null = null
  private readonly start = new THREE.Vector3()
  private readonly finish = new THREE.Vector3()

  private readonly status = $('status')
  private readonly turnsEl = $('turns')
  private readonly gateEl = $('gate')
  private readonly grassEl = $('grass')
  private readonly wobbleEl = $('wobble')
  private readonly angleEl = $('angle')
  private readonly heightEl = $('height')
  private readonly powerFill = $('power-fill')
  private readonly tamperFill = $('tamper-fill')
  private readonly tamperCount = $('tamper-count')
  private readonly eventEl = $('event')
  private readonly luckModal = $('luck-modal')
  private readonly luckChanceEl = $('luck-chance')
  private readonly d20El = $('d20')
  private readonly d100El = $('d100')
  private readonly resultEl = $('luck-result')
  private readonly launchEl = $('launch')
  private readonly vectorsBtn = $('vectors-toggle')
  private readonly nameplate = $('nameplate')
  private readonly playerNameEl = $('player-name')
  private readonly portraitEl = $('portrait')
  private readonly wrestlingEl = $('wrestling')
  private readonly wrestlingVariantEl = $('wrestling-variant')
  private readonly wrestlingDqEl = $('wrestling-dq')
  private readonly wrestlingVoteEl = $('wrestling-vote')
  private readonly wrestlingRoundEl = $('wrestling-round')
  private readonly wrestlingOutcomeEl = $('wrestling-outcome')
  private readonly wrestlingMoveEl = $('wrestling-move')
  private readonly styleNameEl = $('style-name')
  private readonly styleHintEl = $('style-hint')
  private readonly stylePoseEl = $('style-pose')
  private readonly stylePreview = $('style-preview')
  private readonly styleBtn = $('style-cycle')
  private readonly partyBtn = $('party-cycle')
  private readonly menuPartyBtn = $('menu-party')
  private readonly menuColoursBtn = $('menu-colours')
  private readonly menuMotionBtn = $('menu-motion')
  private readonly keybindModal = $('keybind-modal')
  private readonly keybindListEl = $('keybind-list')
  private readonly keybindMsgEl = $('keybind-msg')
  private readonly keybindReset = $('keybind-reset')
  private readonly keybindClose = $('keybind-close')
  private readonly highlightsModal = $('highlights-modal')
  private readonly highlightListEl = $('highlight-list')
  private readonly highlightMsgEl = $('highlight-msg')
  private readonly replayCodeEl = $('replay-code') as HTMLTextAreaElement
  private readonly highlightLoadBtn = $('highlight-load')
  private readonly highlightsClose = $('highlights-close')
  private readonly scoreboardEl = $('scoreboard')
  private readonly scoreRowsEl = $('score-rows')
  private readonly controlsToggle = $('controls-toggle')
  private readonly controlsKeys = $('controls-keys')
  private readonly handoffEl = $('handoff')
  private readonly handoffNameEl = $('handoff-name')
  private readonly handoffStart = $('handoff-start')
  private readonly undoBtn = $('undo-shot') as HTMLButtonElement | null
  private readonly replayBtn = $('replay-shot') as HTMLButtonElement | null
  private readonly saveHighlightBtn = $('save-highlight') as HTMLButtonElement | null
  private readonly openHighlightsBtn = $('open-highlights') as HTMLButtonElement | null
  private readonly tutorialEl = $('tutorial')
  private readonly tutorialCountEl = $('tutorial-count')
  private readonly tutorialTitleEl = $('tutorial-title')
  private readonly tutorialBodyEl = $('tutorial-body')
  private readonly tutorialKeysEl = $('tutorial-keys')
  private readonly tutorialSkip = $('tutorial-skip')
  private readonly tutorialNext = $('tutorial-next')
  private readonly tutorialBtn = $('open-tutorial')
  private readonly soundBtn = $('sound-toggle')
  private readonly continueBtn = $('continue-run') as HTMLButtonElement | null
  /** Saved solo run offered after a reload (F7); null when none waits. */
  private savedRun: SoloRun | null = null
  /** True while the first-run tutorial overlay is open (blocks shots). */
  private tutorialOpen = false
  private tutorialStep = 0
  /** Throttle repeated ball-contact sounds inside one touch. */
  private lastContactSoundAt = -1
  /** Player id shown on the pass-the-device prompt (null when it is hidden). */
  private handoff: string | null = null
  /** Snapshot of the state right before the last shot was struck (F2 undo). */
  private undoSnapshot: UndoState | null = null
  /** Record of the last struck shot, for instant replay (F11). */
  private lastReplay: ShotReplay | null = null
  /** Saved shot highlights for the library (F11). */
  private highlights: Highlight[] = readHighlights()
  private scoreSig = ''
  private controlsOpen = false
  /** Action waiting for its new key while the key panel captures a press. */
  private captureAction: KeyAction | null = null
  /** F9: recent frame intervals (ms) and the time of the last counted frame. */
  private readonly frameWindow = new FrameWindow()
  private lastFrameAt = 0

  private angle = 0.35
  private handleHeight = 0.2
  private power = 0
  private chargeSource: 'keyboard' | 'canvas' | 'button' | null = null
  private chargeHeld = 0
  private readonly kits = new Map<string, MalletKit>()
  private readonly malletSelect = $<HTMLSelectElement>('mallet-select')
  private readonly malletRepair = $<HTMLButtonElement>('mallet-repair')
  private readonly malletStatus = $('mallet-status')
  private readonly malletRisk = $('mallet-risk')
  private kitFor(playerId: string): MalletKit {
    let kit = this.kits.get(playerId)
    if (!kit) {
      kit = readMalletKit(playerId)
      this.kits.set(playerId, kit)
    }
    return kit
  }

  private setKit(playerId: string, kit: MalletKit): void {
    this.kits.set(playerId, kit)
    saveMalletKit(playerId, kit)
  }
  private get charging(): boolean { return this.chargeSource !== null }
  private shotInMotion = false
  private striking = false
  private strikeTime = 0
  private lastWindup = 0
  private pendingVelocity: THREE.Vector3 | null = null
  private pendingNote = ''
  private vectorsOn = true
  private turns = 0
  /** Piuha earned in the current run (saved in the solo run, reset on restart). */
  private piuha = 0
  /** Piuha earned since the last game event (reported to the progress sync). */
  private pendingPiuha = 0
  private grass: GrassLevel = 'High'
  private wobbleMode: WobbleMode = 'Tipsy'
  private wobble = wobbleBase.Tipsy
  private skillshotArmed = false
  private readonly luckshotBtn = $<HTMLButtonElement>('open-luckshot')
  private readonly rig = new CameraRig()
  private nextMarker!: { group: THREE.Group; cone: THREE.Mesh; label: THREE.Sprite }
  private defaultCamDistance = 40
  private tamper = 0
  private camDragging = false
  private camDragMode: 'orbit' | 'strafe' = 'orbit'
  private readonly lastPointer = new THREE.Vector2()
  private won = false
  private winnerId: string | null = null
  /** What is being resolved: a normal shot or a Newton's cradle action. */
  private strokeKind: 'shot' | 'cradle' = 'shot'
  private strokeStart: { gates: number; x: number; z: number; luck: boolean } | null = null
  private equalContact: { partnerId: string; gates: number } | null = null
  private readonly spentContactGates = new Map<string, number>()
  private bonusStrikes = 0
  private consorta: number[] | null = null
  private lavaLosses: string[] = []
  private tuesday = false
  private readonly tuesdayStrikes: Strike[] = []
  private readonly tuesdayWins = new Map<string, number>()
  private strikeBoardSig = ''
  /** Pending Balls Touching choice (set when a shot settles touching an equal-gates ball). */
  private touchingChoice: { shooterId: string; partnerId: string; gates: number } | null = null

  /** Gates passed by the active player's ball. */
  private get currentGate(): number {
    return this.balls[this.activeIndex]?.cleared ?? 0
  }

  /** Runtime ball of the player whose turn it is. */
  private get activeBall(): RuntimeBall {
    return this.balls[this.activeIndex]
  }

  /** Observer hook for the account/sync layer — see src/account.ts. */
  private readonly gameEventListeners = new Set<(event: GameEvent) => void>()

  /** Subscribe to structured game events (settle/win/restart). Returns unsubscribe. */
  onGameEvent(listener: (event: GameEvent) => void): () => void {
    this.gameEventListeners.add(listener)
    return () => {
      this.gameEventListeners.delete(listener)
    }
  }

  private emitGameEvent(type: GameEvent['type']): void {
    const snapshot: GameEvent = {
      type,
      turns: this.turns,
      gatesCleared: this.currentGate,
      gatesTotal: this.gates.length,
      won: this.won,
      style: this.style.id,
      earnedPiuha: this.pendingPiuha,
    }
    this.pendingPiuha = 0
    for (const listener of this.gameEventListeners) listener(snapshot)
  }
  private shotElapsed = 0
  /** Selected hitting style (B10); pure data drives pose, swing and modifiers. */
  private style: HittingStyle = hittingStyle(DEFAULT_HITTING_STYLE)
  /** Per-strike timing captured at release so a mid-swing style switch can't glitch. */
  private strikeDuration = styleTiming(hittingStyle(DEFAULT_HITTING_STYLE)).duration
  private strikeContactDelay = styleTiming(hittingStyle(DEFAULT_HITTING_STYLE)).contactDelay
  /** Wrestling-at-the-Big-Tree event (B8); null when no event runs. */
  private wrestling: WrestlingEvent | null = null
  /** Current round number (starts at 1; ticks when a shot settles). */
  private round = 1
  /** Seconds the current blocked (waiting/DQ) round has been parked. */
  private blockedWait = 0
  private landmark: THREE.Sprite | null = null
  private readonly wrestlerDqMarks = new Map<string, THREE.Sprite>()
  /** MMA-Mike's corner coach on the bench sideline (scenery only, no gameplay). */
  private coach: THREE.Group | null = null
  /** Seconds fed to MMA-Mike's air-karate pose. */
  private karateTime = 0
  /** In-world stage that plays the SmackDown Finishers spectacle (B8). */
  private wrestlingStage: WrestlingStage | null = null
  private wrestlingTime = 0
  /** Timeline time where the current show clip ends and holds. */
  private wrestlingStopAt = STAGE_INTRO_END
  /** Index of the finisher the player picked (0-based, -1 = none yet). */
  private wrestlingPick = -1
  /** True after a round end, while the player picks the finisher to play. */
  private wrestlingAwaitingPick = false
  /** True while the final finisher plays; the stage fades out when it ends. */
  private wrestlingEnding = false
  /** Stage opacity 1..0 while fading out after the final finisher. */
  private wrestlingFade = 1
  private wrestlingMoveText = ''
  /** Stage camera follows the show; K turns it off so the player aims with their own camera. */
  private wrestlingCamOn = true
  /** 0..1 blend from the player camera to the stage camera at event start. */
  private wrestlingCamBlend = 0
  private readonly camShotPos = new THREE.Vector3()
  private readonly camShotTarget = new THREE.Vector3()
  private readonly camFromPos = new THREE.Vector3()
  private readonly camFromTarget = new THREE.Vector3()
  private readonly camLook = new THREE.Vector3()

  constructor(canvas: HTMLCanvasElement, course: WemblyCourse) {
    this.course = course
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.15
    this.scene.background = new THREE.Color(0xd7a26e)

    this.setupLighting()
    this.setupLevel()
    this.nextMarker = createNextGateMarker(this.scene)
    this.defaultCamDistance = this.course.bounds.width * 0.42
    this.rig.reset(this.defaultCamDistance)

    const aimMaterial = new THREE.LineBasicMaterial({ color: 0xfff0a3, transparent: true, opacity: 0.78 })
    this.aimLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), aimMaterial)
    this.scene.add(this.aimLine)
    this.aimArrow = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.42, 8), makeMaterial(0xfff0a3))
    this.scene.add(this.aimArrow)

    // Elevation-vector overlay: launch vector (mint) + ballistic preview arc (dashed)
    // + a degree label. Toggled with V / the HUD button.
    this.launchLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0x8be8af, transparent: true, opacity: 0.95 }),
    )
    this.vectorGroup.add(this.launchLine)
    this.launchArrow = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.5, 10), makeMaterial(0x8be8af))
    this.vectorGroup.add(this.launchArrow)
    // Pre-size the trajectory buffer to the arc's max point count (steps + 1) so
    // per-frame setFromPoints reuses it instead of warning about a 2-point buffer.
    const trajectoryCapacity = 35
    const trajectoryPoints0 = Array.from({ length: trajectoryCapacity }, () => new THREE.Vector3())
    this.trajectoryLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(trajectoryPoints0),
      new THREE.LineDashedMaterial({ color: 0xfff0a3, transparent: true, opacity: 0.6, dashSize: 0.34, gapSize: 0.24 }),
    )
    this.vectorGroup.add(this.trajectoryLine)
    this.scene.add(this.vectorGroup)

    this.addInput()
    this.resize()
    window.addEventListener('resize', () => this.resize())

    this.loop = new GameLoop({ step: step => this.step(step), render: (_alpha, delta) => this.renderFrame(delta) })
    this.event('Wembly is ready. Find the line, then take the shot.')
    this.loop.start()
    this.initResume()
    this.syncSoundButton()
    this.syncAccessibilityButtons()
    this.syncKeyLabels()
    // Debug handle for browser smoke tests (read-only snapshots via debugState).
    ;(window as unknown as { __wembly?: WemblyGame }).__wembly = this
  }

  private setupLighting(): void {
    this.scene.add(new THREE.HemisphereLight(0xffe6bb, 0x385447, 2.2))
    const sun = new THREE.DirectionalLight(0xfff2cf, 3.2)
    sun.position.set(-20, 45, 25)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    this.scene.add(sun)
  }

  private setupLevel(): void {
    const { course } = this
    const island = new THREE.Shape()
    const w = course.bounds.width / 2, d = course.bounds.depth / 2
    island.moveTo(-195, -195); island.lineTo(195, -195); island.lineTo(195, 195); island.lineTo(-195, 195); island.closePath()
    const hole = new THREE.Path()
    hole.moveTo(-w, -d); hole.lineTo(-w, d); hole.lineTo(w, d); hole.lineTo(w, -d); hole.closePath()
    island.holes.push(hole)
    const ring = new THREE.Mesh(new THREE.ShapeGeometry(island), new THREE.MeshBasicMaterial({ color: 0xe74910 }))
    ring.name = 'island-lava'
    ring.rotation.x = -Math.PI / 2
    ring.position.y = -0.15
    this.scene.add(ring)
    createGround(this.scene, course)

    const startWorld = toWorld(START_NORM.x, START_NORM.z, course)
    const finishWorld = toWorld(FINISH_NORM.x, FINISH_NORM.z, course)
    this.start.set(startWorld.x, 0, startWorld.z)
    this.finish.set(finishWorld.x, 0, finishWorld.z)
    createPentagram(this.scene, this.start.x, this.start.z, course)
    createStick(this.scene, this.finish.x, this.finish.z, 'FINISH STICK', course)

    for (const gateObj of gatesInOrder(course)) {
      const group = createGate(this.scene, gateObj, course)
      const width = ((gateObj.properties.width as number) || 3.2) * (gateObj.transform.scale || 1)
      this.gates.push({
        id: gateObj.id,
        label: gateObj.label,
        width,
        center: new THREE.Vector3(group.position.x, 0, group.position.z),
        passed: false,
        material: group.userData.material as THREE.MeshStandardMaterial,
      })
    }

    for (const obj of course.objects) {
      if (obj.type === 'gate' || obj.type === 'slope-zone') continue
      const mesh = createObjectMesh(this.scene, obj, course)
      if (!mesh) continue
      const spec = OBJECT_SPECS[obj.type]
      const rawClearance = obj.properties.jumpClearance
      this.obstacles.push({
        id: obj.id,
        kind: obj.type,
        position: mesh.position.clone(),
        radius: objectRadius(obj) * (obj.transform.scale || 1),
        mesh,
        sacred: spec.sacred || obj.properties.sacred === true,
        movable: spec.movable,
        moved: false,
        clearance:
          spec.jumpable && typeof rawClearance === 'number' && Number.isFinite(rawClearance) && rawClearance > 0
            ? rawClearance * (obj.transform.scale || 1)
            : null,
      })
    }
    for (const obj of course.objects) {
      const kind = obj.properties.wrestlingEvent
      if (obj.type === 'big-tree' && (kind === 'geese' || kind === 'yoga')) {
        this.parkEvents.set(obj.id, { kind, ...toWorld(obj.transform.x, obj.transform.z, course) })
      }
    }
    const eventTree = course.objects.find(o => o.type === 'big-tree' && o.properties.wrestlingEvent !== 'off' && !this.parkEvents.has(o.id))
    this.bigTree = this.obstacles.find(o => o.id === eventTree?.id) ?? null
    const event = eventTree?.properties.wrestlingEvent
    this.wrestlingVariant = event === 'players' || event === 'watering' ? event : null
    this.setupWrestlingStage()

    // Hot-seat party: every roster player gets an actor on the bench and a
    // ball on the course; the active player's actor steps out as the striker.
    this.identity = clubIdentity(ACTIVE_PLAYER_ID, colourMode())
    this.createRosterActors()
    this.setupPartyBalls()
    this.resetBall()
  }

  /** One actor per roster player, waiting on the bench with club stowed (B5). */
  private createRosterActors(): void {
    const bench = { x: this.start.x - 3.6, z: this.start.z + 2.4 }
    for (const [slot, player] of ROSTER.entries()) {
      const px = bench.x - (slot % 2) * 1.4
      const pz = bench.z + Math.floor(slot / 2) * 1.7
      const actor = createCharacter(this.scene, px, pz, this.course, clubIdentity(player.id, colourMode()))
      actor.userData.setClubVisible(false)
      actor.userData.bench = { x: px, z: pz }
      // Face the course so the group reads as players waiting their turn.
      actor.rotation.y = Math.atan2(this.start.x - px, this.start.z - pz)
      this.actors.set(player.id, actor)
      // MMA-Mike's coach waits beside his bench spot with a towel (scenery only).
      if (player.id === MMA_MIKE_ID) {
        this.coach = createCoach(
          this.scene,
          px + MMA_MIKE_PROFILE.coach.offsetX,
          pz + MMA_MIKE_PROFILE.coach.offsetZ,
          this.course,
        )
      }
      // DQ markers over the wrestlers (B8): visible while the current round disqualifies them.
      if (!isWrestler(player.id)) continue
      const mark = makeTextSprite('DQ', '#ff9a90')
      mark.scale.set(1.05, 0.3, 1)
      mark.position.y = 2.45
      mark.visible = false
      actor.add(mark)
      this.wrestlerDqMarks.set(player.id, mark)
    }
  }

  /** Starting spot for each player's ball: the active player on START, others just behind. */
  private startSpot(index: number): { x: number; z: number } {
    if (index === 0) return { x: this.start.x, z: this.start.z }
    // Queue behind the opening aim line, clear of the start area and the tree.
    const dir = { x: Math.sin(0.35), z: Math.cos(0.35) }
    const right = { x: dir.z, z: -dir.x }
    const row = Math.floor((index - 1) / 2)
    const side = (index - 1) % 2 === 0 ? 1 : -1
    const behind = 2.6 + row * 0.9
    const lateral = side * (0.35 + row * 0.1)
    return {
      x: this.start.x - dir.x * behind + right.x * lateral,
      z: this.start.z - dir.z * behind + right.z * lateral,
    }
  }

  /** One colour-coded ball per roster player on the course. */
  private setupPartyBalls(): void {
    const radius = CONFIG.player.ballRadius
    for (const [index, player] of ROSTER.entries()) {
      const spot = this.startSpot(index)
      const mesh = createBall(this.scene, spot.x, spot.z, radius, this.course, playerColor(player.id, colourMode()))
      const playing = index < this.partySize
      mesh.visible = playing
      this.balls.push({
        playerId: player.id,
        hits: 0, size: 3, weight: 3, eliminated: false,
        mesh,
        velocity: new THREE.Vector3(),
        playing,
        cleared: 0,
        finished: false,
        sitOut: 0,
        moving: false,
      })
    }
  }

  private ballRadius(ball: RuntimeBall): number {
    return CONFIG.player.ballRadius * (.7 + ball.size * .1)
  }

  private syncBallSize(ball: RuntimeBall): void {
    ball.mesh.scale.setScalar(this.ballRadius(ball) / CONFIG.player.ballRadius)
    const p = ball.mesh.position
    p.y = groundY(p.x, p.z, this.course) + this.ballRadius(ball)
  }

  private playerName(playerId: string): string {
    return ROSTER.find(p => p.id === playerId)?.name ?? playerId
  }

  /** Gate glow for the active player's progress. */
  private syncGates(): void {
    const cleared = this.currentGate
    this.gates.forEach((gate, index) => {
      gate.passed = index < cleared
      gate.material.color.setHex(index < cleared ? 0x71e39a : 0xffc857)
    })
  }

  /** Hand the course to the player at `index`: actor, club, nameplate, gates, striker. */
  private applyActivePlayer(index: number): void {
    const previousId = this.identity.playerId
    const ball = this.balls[index]
    if (!ball) return
    this.activeIndex = index
    this.ball = ball.mesh
    const actor = this.actors.get(ball.playerId)
    if (!actor) return
    if (previousId !== ball.playerId) {
      const previousActor = this.actors.get(previousId)
      if (previousActor && previousActor !== actor) {
        previousActor.userData.setClubVisible(false)
        const home = previousActor.userData.bench as { x: number; z: number } | undefined
        if (home) {
          previousActor.position.set(home.x, groundY(home.x, home.z, this.course), home.z)
          previousActor.rotation.y = Math.atan2(this.start.x - home.x, this.start.z - home.z)
        }
      }
    }
    this.character = actor
    this.mallet = (actor.userData.mallet as THREE.Group) ?? null
    this.identity = clubIdentity(ball.playerId, colourMode())
    actor.userData.setClubVisible(true)
    this.applyStylePose()
    this.wireNameplate()
    this.syncGates()
    // Place the striker beside their ball immediately so the frame reads right.
    const stand = strikerPosition(ball.mesh.position.x, ball.mesh.position.z, this.angle, styleStance(this.style))
    actor.position.set(stand.x, groundY(stand.x, stand.z, this.course), stand.z)
    actor.rotation.y = this.angle
    this.renderWrestling()
    this.updateHud()
  }

  /** Event line for a new turn; MMA-Mike adds his round's entrance track. */
  private turnLine(): string {
    const name = this.identity.playerName
    if (this.identity.playerId !== MMA_MIKE_ID) return `${name}'s turn.`
    const track = entranceTrack(this.round)
    return `${name}'s turn. Entrance music: "${track.title}" — ${track.artist}.`
  }

  /** Party mode: block play behind a short pass-the-device prompt for this player. */
  private showHandoff(playerId: string): void {
    if (this.partySize <= 1 || this.won) {
      this.hideHandoff()
      return
    }
    const identity = clubIdentity(playerId, colourMode())
    this.handoff = playerId
    this.handoffNameEl.textContent = identity.playerName
    this.handoffEl.style.setProperty('--player', identity.cssColor)
    this.handoffEl.classList.remove('hidden')
    playSound('handoff')
    this.updateHud()
  }

  private hideHandoff(): void {
    if (this.handoff === null) {
      this.handoffEl.classList.add('hidden')
      return
    }
    this.handoff = null
    this.handoffEl.classList.add('hidden')
    this.updateHud()
  }

  private dismissHandoff(): void {
    if (this.handoff === null) return
    this.hideHandoff()
  }

  /** Nameplate shows the active player's name + portrait in their club colour. */
  private wireNameplate(): void {
    this.playerNameEl.textContent = this.identity.playerName
    this.portraitEl.textContent = this.identity.initial
    this.nameplate.style.setProperty('--player', this.identity.cssColor)
    this.nameplate.title = `Club colours: ${this.identity.cssColor}`
    // The style pose illustration is tinted with the same identity colour (B10).
    this.stylePreview.style.setProperty('--player', this.identity.cssColor)
  }

  /** Read-only snapshot for smoke tests / debugging (B5 club, B8 wrestling). */
  debugState(): {
    activePlayerId: string
    clubShown: boolean
    clubColors: { grip: number; accent: number; marker: number } | null
    stowed: { playerId: string; clubShown: boolean }[]
    round: number
    bigTree: { id: string; x: number; z: number } | null
    landmarkVisible: boolean
    wrestling: {
      variant: string
      treeId: string
      round: number
      roundsRemaining: number
      disqualified: string[]
      vote: { wait: number; continue: number; passed: boolean }
      eligibleOthers: string[]
      ended: boolean
      outcome: string
      blocksPlay: boolean
    } | null
    spectacle: { version: string; time: number; beat: string; visible: boolean; cameraOn: boolean; cameraActive: boolean; finisher: number; move: string | null; awaitingPick: boolean; crowdAwake: boolean; ending: boolean; fade: number } | null
    hittingStyle: { id: string; label: string; speedMul: number; extraSpreadRad: number; mirrored: boolean }
    ball: { x: number; z: number }
    aimAngle: number
    turns: number
    menuOpen: boolean
    gates: { cleared: number; total: number }
    won: boolean
    winnerId: string | null
    party: {
      size: number
      activePlayerId: string
      players: { playerId: string; name: string; x: number; z: number; cleared: number; finished: boolean; sitOut: number; color: number; cssColor: string }[]
    }
    accessibility: { colourMode: ColourMode; colourBlind: boolean; reducedMotion: boolean }
    keymap: KeyMap
    charging: boolean
    chargeSource: string | null
    camera: { x: number; y: number; z: number }
    touching: {
      rule: string
      awaiting: boolean
      partnerId: string | null
      partnerName: string | null
      gates: number
      choices: string[]
    }
    handoff: { playerId: string; name: string; cssColor: string } | null
    canUndo: boolean
    tutorial: { open: boolean; step: number; seen: boolean }
    soundOn: boolean
    resume: { available: boolean; turns: number | null }
    mmaMike: { entranceTrack: string; karateMove: string | null; hopping: boolean; coach: boolean } | null
  } {
    const club = this.character.userData.club as
      | { grip: THREE.Mesh; accent: THREE.Mesh; marker: THREE.Mesh }
      | undefined
    const w = this.wrestling
    const mike = this.actors.get(MMA_MIKE_ID)
    const mikePose = mike && mike !== this.character ? airKaratePose(this.karateTime) : null
    const track = entranceTrack(this.round)
    return {
      activePlayerId: this.character.userData.playerId as string,
      clubShown: this.mallet ? this.mallet.visible : false,
      hittingStyle: {
        id: this.style.id,
        label: this.style.label,
        speedMul: this.style.physics.speedMul,
        extraSpreadRad: this.style.physics.extraSpreadRad,
        mirrored: this.style.mirrored,
      },
      ball: { x: this.ball.position.x, z: this.ball.position.z },
      aimAngle: this.angle,
      turns: this.turns,
      menuOpen: this.menuOpen,
      gates: { cleared: this.currentGate, total: this.gates.length },
      won: this.won,
      winnerId: this.winnerId,
      party: {
        size: this.partySize,
        activePlayerId: this.identity.playerId,
        players: this.balls.filter(ball => ball.playing).map(ball => {
          const color = (ball.mesh.material as THREE.MeshStandardMaterial).color.getHex()
          return {
            playerId: ball.playerId,
            name: this.playerName(ball.playerId),
            x: ball.mesh.position.x,
            z: ball.mesh.position.z,
            cleared: ball.cleared,
            finished: ball.finished,
            sitOut: ball.sitOut,
            color,
            cssColor: cssColor(color),
          }
        }),
      },
      accessibility: {
        colourMode: colourMode(),
        colourBlind: colourBlindOn(),
        reducedMotion: reducedMotionOn(),
      },
      keymap: keyMap(),
      charging: this.charging,
      chargeSource: this.chargeSource,
      camera: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
      touching: {
        rule: TOUCHING.ruleName,
        awaiting: this.touchingChoice !== null,
        partnerId: this.touchingChoice?.partnerId ?? null,
        partnerName: this.touchingChoice ? this.playerName(this.touchingChoice.partnerId) : null,
        gates: this.touchingChoice?.gates ?? 0,
        choices: [...TOUCHING_CHOICES],
      },
      handoff: this.handoff
        ? (() => {
            const id = clubIdentity(this.handoff, colourMode())
            return { playerId: this.handoff, name: id.playerName, cssColor: id.cssColor }
          })()
        : null,
      canUndo: this.canUndo(),
      tutorial: { open: this.tutorialOpen, step: this.tutorialStep, seen: readTutorialSeen() },
      soundOn: soundOn(),
      resume: { available: this.savedRun !== null, turns: this.savedRun?.turns ?? null },
      mmaMike: mike
        ? {
            entranceTrack: `${track.title} — ${track.artist}`,
            karateMove: mikePose?.move ?? null,
            hopping: Boolean(mikePose && mikePose.hop > 0.01),
            coach: this.coach !== null,
          }
        : null,
      clubColors: club
        ? {
            grip: (club.grip.material as THREE.MeshStandardMaterial).color.getHex(),
            accent: (club.accent.material as THREE.MeshStandardMaterial).color.getHex(),
            marker: (club.marker.material as THREE.MeshStandardMaterial).color.getHex(),
          }
        : null,
      stowed: ROSTER.filter(player => player.id !== this.identity.playerId)
        .map(player => this.actors.get(player.id))
        .filter((actor): actor is THREE.Group => Boolean(actor))
        .map(actor => ({
          playerId: actor.userData.playerId as string,
          clubShown: ((actor.userData.mallet as THREE.Group) ?? { visible: false }).visible,
        })),
      round: this.round,
      bigTree: this.bigTree
        ? { id: this.bigTree.id, x: this.bigTree.mesh.position.x, z: this.bigTree.mesh.position.z }
        : null,
      landmarkVisible: this.landmark?.visible ?? false,
      wrestling: w
        ? {
            variant: w.variant,
            treeId: w.treeId,
            round: w.round,
            roundsRemaining: w.roundsRemaining,
            disqualified: [...w.disqualified],
            vote: { wait: w.voteWait, continue: w.voteContinue, passed: w.waitPassed },
            eligibleOthers: [...w.eligibleOthers],
            ended: w.ended,
            outcome: w.outcome,
            blocksPlay: this.isPlayBlocked(),
          }
        : null,
      spectacle: this.wrestlingStage
        ? {
            version: this.wrestlingStage.version.id,
            time: this.wrestlingTime,
            beat: beatAt(this.wrestlingStage.version, this.wrestlingTime),
            visible: this.wrestlingStage.group.visible,
            cameraOn: this.wrestlingCamOn,
            cameraActive: this.wrestlingStage.group.visible && this.wrestlingCamOn && !reducedMotionOn(),
            finisher: this.wrestlingPick + 1,
            move: STAGE_MOVES[this.wrestlingPick]?.id ?? null,
            awaitingPick: this.wrestlingAwaitingPick,
            crowdAwake: this.wrestling ? crowdAwake(this.wrestling) : false,
            ending: this.wrestlingEnding,
            fade: this.wrestlingStage.group.visible ? this.wrestlingFade : 0,
          }
        : null,
    }
  }

  /** Test hooks (B10): select a hitting style by id through the real code
   *  path (pose + HUD update), or cycle like the H key does. */
  readonly debugHittingStyle = {
    set: (id: string): string => {
      this.style = hittingStyle(id)
      this.applyStylePose()
      this.updateHud()
      return this.style.id
    },
    cycle: (): string => {
      this.style = nextHittingStyle(this.style.id)
      this.applyStylePose()
      this.updateHud()
      return this.style.id
    },
    list: (): string[] => [...HITTING_STYLE_IDS],
    /** Current mallet pivot in the character frame (mirrored styles flip x). */
    malletPosition: (): { x: number; y: number; z: number } | null =>
      this.mallet ? { x: this.mallet.position.x, y: this.mallet.position.y, z: this.mallet.position.z } : null,
  }

  /** Test hooks (B8): inject the event with forced rolls, then step rounds
   *  deterministically. `attempt(variant, force)` forces the trigger roll
   *  (0 = fire, 1 = prove the no-trigger path) through the real code path. */
  readonly debugWrestling = {
    attempt: (variant: WrestlingVariant, force: boolean, waitRolls?: number[]): boolean => {
      if (this.wrestling || !this.bigTree) return false
      if (!wrestlingTriggers(true, force ? 0 : 1)) return false
      return this.triggerWrestling(variant, waitRolls)
    },
    advanceRound: (): void => {
      if (!this.wrestling || this.wrestling.ended) return
      this.round += 1
      this.wrestling = advanceRound(this.wrestling, this.round)
      this.afterWrestlingRound()
    },
  }

  /** Test hooks for the hot-seat party and the Balls Touching rule. */
  readonly debugParty = {
    /** Pick the party size 1..roster size through the real code path (resets the course). */
    setSize: (size: number): number => {
      if (this.shotInMotion || this.striking || this.touchingChoice) return this.partySize
      this.setPartySize(size)
      return this.partySize
    },
    /** Give the turn to a named party player (between shots only). */
    setActive: (playerId: string): boolean => {
      if (this.shotInMotion || this.striking || this.touchingChoice || this.won) return false
      const index = this.balls.findIndex(ball => ball.playerId === playerId)
      if (index < 0 || index >= this.partySize || this.balls[index].finished) return false
      this.hideHandoff()
      this.undoSnapshot = null
      this.lastReplay = null
      this.applyActivePlayer(index)
      return true
    },
    /** Start one ball moving through the real physics loop (ball-contact tests). */
    kick: (playerId: string, vx: number, vz: number): boolean => {
      if (this.shotInMotion || this.striking || this.won || this.touchingChoice) return false
      this.undoSnapshot = null
      this.lastReplay = null
      const ball = this.balls.find(b => b.playerId === playerId && b.playing)
      if (!ball) return false
      ball.velocity.set(vx, 0, vz)
      ball.moving = true
      this.shotInMotion = true
      this.shotElapsed = 0
      this.strokeKind = 'cradle'
      return true
    },
    /** End the game through the real finish path (win-state tests). */
    finish: (): boolean => {
      if (this.shotInMotion || this.striking || this.won || this.touchingChoice) return false
      this.finishBall(this.activeBall)
      this.advanceFinishedTurn()
      return true
    },
  }

  // --- undo shot (F2) ---------------------------------------------------

  /** Live state, shaped for the pure undo helpers. */
  private liveUndoState(): UndoState {
    return {
      balls: this.balls.map(ball => ({
        playerId: ball.playerId,
        x: ball.mesh.position.x,
        y: ball.mesh.position.y,
        z: ball.mesh.position.z,
        hits: ball.hits, size: ball.size, weight: ball.weight,
        vx: ball.velocity.x,
        vy: ball.velocity.y,
        vz: ball.velocity.z,
        cleared: ball.cleared,
        finished: ball.finished,
        sitOut: ball.sitOut,
        moving: ball.moving,
      })),
      activeIndex: this.activeIndex,
      turns: this.turns,
      won: this.won,
      winnerId: this.winnerId,
      wobble: this.wobble,
      tamper: this.tamper,
      round: this.round,
      piuha: this.piuha,
      obstacles: this.obstacles.map(obstacle => ({
        id: obstacle.id,
        x: obstacle.mesh.position.x,
        y: obstacle.mesh.position.y,
        z: obstacle.mesh.position.z,
        moved: obstacle.moved,
      })),
      event: this.eventEl.textContent ?? '',
      bonusStrikes: this.bonusStrikes,
    }
  }

  private undoFlags(): UndoFlags {
    return {
      shotInMotion: this.shotInMotion,
      striking: this.striking,
      charging: this.charging,
      won: this.won,
      handoffOpen: this.handoff !== null,
      touchingAwaiting: this.touchingChoice !== null,
      wrestlingActive: this.wrestling !== null,
      playBlocked: this.isPlayBlocked(),
    }
  }

  private canUndo(): boolean {
    return undoAvailable(this.undoSnapshot, this.undoFlags())
  }

  /** Put a snapshot back: balls, chairs, turn, gates, wobble and stats. */
  private applySnapshot(snapshot: UndoState, showHandoff: boolean): void {
    for (const saved of snapshot.balls) {
      const ball = this.balls.find(b => b.playerId === saved.playerId)
      if (!ball) continue
      ball.mesh.position.set(saved.x, saved.y, saved.z)
      ball.velocity.set(saved.vx, saved.vy, saved.vz)
      ball.cleared = saved.cleared
      ball.finished = saved.finished
      ball.sitOut = saved.sitOut
      ball.hits = saved.hits ?? snapshot.turns
      ball.size = saved.size ?? 3
      ball.weight = saved.weight ?? 3
      ball.mesh.scale.setScalar(this.ballRadius(ball) / CONFIG.player.ballRadius)
      ball.moving = false
    }
    for (const saved of snapshot.obstacles) {
      const obstacle = this.obstacles.find(o => o.id === saved.id)
      if (!obstacle) continue
      obstacle.mesh.position.set(saved.x, saved.y, saved.z)
      obstacle.moved = saved.moved
    }
    this.turns = snapshot.turns
    this.won = false
    this.winnerId = snapshot.winnerId
    this.wobble = snapshot.wobble
    this.tamper = snapshot.tamper
    this.round = snapshot.round
    this.bonusStrikes = snapshot.bonusStrikes ?? 0
    while (this.tuesdayStrikes.length && this.tuesdayStrikes[this.tuesdayStrikes.length - 1].round >= snapshot.round) this.tuesdayStrikes.pop()
    this.piuha = snapshot.piuha
    this.shotInMotion = false
    this.striking = false
    this.strikeTime = 0
    this.pendingVelocity = null
    this.cancelCharge()
    this.touchingChoice = null
    this.strokeKind = 'shot'
    this.status.classList.remove('win')
    this.applyActivePlayer(Math.max(0, Math.min(this.partySize - 1, snapshot.activeIndex)))
    // Party mode: the previous shooter gets the handoff prompt again before the retry.
    if (showHandoff) this.showHandoff(this.identity.playerId)
    const previous = snapshot.event
    if (previous) this.eventEl.textContent = previous
  }

  /** Take back the last shot: put the ball, turn, gates, chairs and stats back. */
  private undo(): boolean {
    const result = takeUndo(this.undoSnapshot, this.undoFlags())
    if (!result.restored) return false
    this.undoSnapshot = result.snapshot
    this.applySnapshot(result.restored, true)
    // Append the undo notice to the history and show a short note on screen.
    this.eventLog.push('Undo — the last shot is taken back.')
    this.eventEl.textContent = 'Undo — the last shot is taken back.'
    this.updateHud()
    this.persistSoloRun()
    return true
  }

  // --- replay the last shot (F11) --------------------------------------------

  private canReplay(): boolean {
    const replay = this.lastReplay
    if (!replay || !replayAvailable(replay, this.undoFlags())) return false
    return replayMatchesLive(replay, this.liveUndoState())
  }

  /**
   * Play the last shot again: restore the pre-shot state and fire the same
   * launch velocity. The replayed shot counts as the shot, so the turn,
   * wobble and undo snapshot end up as they do after a normal strike.
   * If the live state moved on (resync, reload, reset), the record is stale:
   * replay turns off and nothing is restored.
   */
  private replayLastShot(): boolean {
    const replay = this.lastReplay
    if (!replay) return false
    if (!replayAvailable(replay, this.undoFlags())) return false
    if (!replayMatchesLive(replay, this.liveUndoState())) {
      this.lastReplay = null
      this.updateHud()
      return false
    }
    return this.playReplay(replay)
  }

  /** Restore a replay's pre-shot state and fire its recorded launch. */
  private playReplay(replay: ShotReplay): boolean {
    const snapshot = restoreUndoState(replay.state)
    this.applySnapshot(snapshot, false)
    this.undoSnapshot = snapshot
    this.lastReplay = cloneReplay(replay)
    this.beginStrokeRecord(/Luckshot (?:SUCCESS|CRITICAL HIT)/.test(replay.note))
    this.activeBall.hits += 1
    this.turns += 1
    this.wobble = replay.wobble
    this.tamper = 0
    const style = hittingStyle(replay.inputs.styleId)
    const timing = styleTiming(style)
    this.strikeDuration = timing.duration
    this.strikeContactDelay = timing.contactDelay
    this.lastWindup = styleChargeWindup(style, replay.inputs.power)
    this.pendingVelocity = new THREE.Vector3(replay.velocity.x, replay.velocity.y, replay.velocity.z)
    this.pendingNote = `REPLAY — ${replay.note}`
    this.striking = true
    this.strikeTime = 0
    this.character.rotation.y = Math.atan2(replay.velocity.x, replay.velocity.z)
    this.updateHud()
    return true
  }

  // --- saved highlights and replay codes (F11) --------------------------------

  /** Save the last shot to the highlight library. */
  private saveHighlight(): boolean {
    if (!this.lastReplay || !this.canReplay()) return false
    this.highlights = addHighlight(this.highlights, this.lastReplay, Date.now())
    writeHighlights(this.highlights)
    this.highlightMsgEl.textContent = 'Highlight saved.'
    this.event('Highlight saved. Open HIGHLIGHTS to play it again or copy its replay code.')
    this.updateHud()
    return true
  }

  private deleteHighlight(id: string): void {
    this.highlights = removeHighlight(this.highlights, id)
    writeHighlights(this.highlights)
    this.highlightMsgEl.textContent = 'Highlight removed.'
    this.renderHighlights()
    this.updateHud()
  }

  /** Put a saved shot's replay code in the code box and try the clipboard. */
  private copyHighlightCode(id: string): void {
    const highlight = this.highlights.find(entry => entry.id === id)
    if (!highlight) return
    const code = encodeReplayCode(highlight.replay)
    this.replayCodeEl.value = code
    this.replayCodeEl.select()
    const copied = () => {
      this.highlightMsgEl.textContent = 'Replay code copied.'
    }
    const manual = () => {
      this.highlightMsgEl.textContent = 'Replay code ready in the box — copy it by hand.'
    }
    const pending = navigator.clipboard?.writeText(code)
    if (pending) pending.then(copied, manual)
    else manual()
  }

  /** Play a shared replay code: decode it, then restore and fire that shot. */
  private playReplayCode(code: string): boolean {
    const replay = decodeReplayCode(code)
    if (!replay) {
      this.highlightMsgEl.textContent = 'That is not a valid Wembly replay code.'
      return false
    }
    return this.playLibraryReplay(replay, 'Finish the current shot before playing a replay.')
  }

  private playHighlight(id: string): boolean {
    const highlight = this.highlights.find(entry => entry.id === id)
    if (!highlight) return false
    return this.playLibraryReplay(highlight.replay, 'Finish the current shot before playing a saved shot.')
  }

  /** Play a saved or shared replay from the library modal. */
  private playLibraryReplay(replay: ShotReplay, blockedNote: string): boolean {
    if (!undoAvailable(replay.state, this.undoFlags())) {
      this.highlightMsgEl.textContent = blockedNote
      return false
    }
    const played = this.playReplay(replay)
    if (played) this.closeHighlights()
    return played
  }

  /** Title screen / HUD: open the highlight library and replay code box. */
  openHighlights(): void {
    this.highlightMsgEl.textContent = this.highlights.length
      ? 'Pick a saved shot, or paste a replay code.'
      : 'No saved shots yet. Take a shot, then press SAVE SHOT.'
    this.renderHighlights()
    this.highlightsModal.classList.remove('hidden')
  }

  private closeHighlights(): void {
    this.highlightsModal.classList.add('hidden')
  }

  private renderHighlights(): void {
    this.highlightListEl.innerHTML = this.highlights.length
      ? this.highlights
          .map(
            h =>
              `<div class="highlight-row"><span class="highlight-note">${escapeText(h.replay.note)}</span><span class="highlight-actions"><button type="button" class="highlight-btn" data-highlight="${h.id}" data-act="play">PLAY</button><button type="button" class="highlight-btn" data-highlight="${h.id}" data-act="code">CODE</button><button type="button" class="highlight-btn" data-highlight="${h.id}" data-act="remove" aria-label="Remove saved shot">✕</button></span></div>`,
          )
          .join('')
      : '<p class="highlight-empty">No saved shots yet.</p>'
  }

  // --- resume solo run (F7) -----------------------------------------------

  /** Live solo state shaped for the saved-run helpers. */
  private soloRunNow(): SoloRun {
    const ball = this.balls[0]
    return {
      version: SOLO_RUN_VERSION,
      savedAt: Date.now(),
      turns: this.turns,
      round: this.round,
      piuha: this.piuha,
      wobble: this.wobble,
      tamper: this.tamper,
      grass: this.grass,
      wobbleMode: this.wobbleMode,
      angle: this.angle,
      handleHeight: this.handleHeight,
      styleId: this.style.id,
      ball: {
        playerId: ball.playerId,
        x: ball.mesh.position.x,
        y: ball.mesh.position.y,
        z: ball.mesh.position.z,
        cleared: ball.cleared,
        finished: ball.finished,
        sitOut: ball.sitOut, size: ball.size, weight: ball.weight,
      },
      obstacles: this.obstacles.map(obstacle => ({
        id: obstacle.id,
        x: obstacle.mesh.position.x,
        y: obstacle.mesh.position.y,
        z: obstacle.mesh.position.z,
        moved: obstacle.moved,
      })),
    }
  }

  /** Save the solo run after a settled shot; clear it in party or after a win. */
  private persistSoloRun(): void {
    if (this.tuesday) return
    if (this.partySize !== 1 || this.won || this.turns < 1) {
      clearSoloRun()
      return
    }
    const run = this.soloRunNow()
    if (isResumable(run)) writeSoloRun(run)
    else clearSoloRun()
  }

  /** Offer the saved solo run once after a page load. */
  private initResume(): void {
    this.savedRun = readSoloRun()
    this.syncContinueButton()
  }

  private syncContinueButton(): void {
    if (!this.continueBtn) return
    const run = this.savedRun
    if (this.tuesday || !run || this.partySize !== 1) {
      this.continueBtn.classList.add('hidden')
      return
    }
    this.continueBtn.textContent = `CONTINUE SOLO RUN — ${run.turns} TURN${run.turns === 1 ? '' : 'S'}`
    this.continueBtn.classList.remove('hidden')
  }

  private discardSavedRun(): void {
    this.savedRun = null
    if (!this.tuesday) clearSoloRun()
    this.syncContinueButton()
  }

  /** Put a saved solo run back on the course (F7). */
  private resumeSoloRun(): boolean {
    const run = this.savedRun
    if (!run || this.partySize !== 1) return false
    if (this.shotInMotion || this.striking || this.charging || this.touchingChoice || this.won) return false
    this.savedRun = null
    this.syncContinueButton()
    const radius = CONFIG.player.ballRadius
    const ball = this.balls[0]
    if (ball) {
      ball.cleared = Math.max(0, Math.min(this.gates.length, Math.floor(run.ball.cleared)))
      ball.finished = false
      ball.sitOut = Math.max(0, Math.floor(run.ball.sitOut))
      ball.mesh.position.set(run.ball.x, groundY(run.ball.x, run.ball.z, this.course) + radius, run.ball.z)
      ball.velocity.set(0, 0, 0)
      ball.moving = false
    }
    for (const saved of run.obstacles) {
      const obstacle = this.obstacles.find(entry => entry.id === saved.id)
      if (!obstacle) continue
      obstacle.mesh.position.set(saved.x, saved.y, saved.z)
      obstacle.moved = saved.moved
    }
    this.turns = Math.max(0, Math.floor(run.turns))
    ball.hits = this.turns
    ball.size = run.ball.size ?? 3
    ball.weight = run.ball.weight ?? 3
    this.syncBallSize(ball)
    this.round = Math.max(1, Math.floor(run.round))
    this.piuha = Math.max(0, Math.floor(run.piuha))
    this.pendingPiuha = 0
    this.wobble = Math.max(0, Math.min(1, run.wobble))
    this.tamper = clampTamper(Math.floor(run.tamper))
    this.grass = (GRASS_LEVELS as readonly string[]).includes(run.grass) ? (run.grass as GrassLevel) : this.grass
    this.wobbleMode = (WOBBLE_MODES as readonly string[]).includes(run.wobbleMode)
      ? (run.wobbleMode as WobbleMode)
      : this.wobbleMode
    this.angle = run.angle
    this.handleHeight = Math.max(0.05, Math.min(1.1, run.handleHeight))
    this.style = hittingStyle(run.styleId)
    this.shotInMotion = false
    this.striking = false
    this.strikeTime = 0
    this.pendingVelocity = null
    this.cancelCharge()
    this.skillshotArmed = false
    this.touchingChoice = null
    this.strokeKind = 'shot'
    this.won = false
    this.winnerId = null
    this.undoSnapshot = null
    this.lastReplay = null
    this.wrestling = null
    this.blockedWait = 0
    this.wrestlingTime = 0
    this.wrestlingPick = -1
    this.wrestlingAwaitingPick = false
    this.wrestlingEnding = false
    this.hideLandmark()
    this.hideWrestlingStage()
    this.renderWrestling()
    this.status.classList.remove('win')
    this.luckModal.classList.add('hidden')
    this.applyActivePlayer(0)
    this.applyStylePose()
    this.syncGates()
    this.event(
      `Solo run resumed — ${this.turns} turn${this.turns === 1 ? '' : 's'}, gate ${this.currentGate} / ${this.gates.length}.`,
    )
    this.updateHud()
    return true
  }

  /** Test hooks (F7): query, apply or discard the saved solo run. */
  readonly debugResume = {
    available: (): boolean => this.savedRun !== null,
    continue: (): boolean => this.resumeSoloRun(),
    discard: (): void => this.discardSavedRun(),
  }

  /** Test hooks (F5): open/close/step the first-run tutorial through the real UI. */
  readonly debugTutorial = {
    open: (): void => this.openTutorial(0),
    close: (): void => this.closeTutorial(),
    isOpen: (): boolean => this.tutorialOpen,
    step: (): number => this.tutorialStep,
    next: (): void => this.advanceTutorial(),
  }

  /** Test hooks (F2): take back the last shot or query availability. */
  readonly debugUndo = {
    canUndo: (): boolean => this.canUndo(),
    undo: (): boolean => this.undo(),
  }

  /** Test hooks (F11): instant replay, saved highlights and replay codes. */
  readonly debugReplay = {
    available: (): boolean => this.canReplay(),
    replay: (): boolean => this.replayLastShot(),
    save: (): boolean => this.saveHighlight(),
    highlights: (): { id: string; note: string }[] => this.highlights.map(h => ({ id: h.id, note: h.replay.note })),
    playHighlight: (id: string): boolean => this.playHighlight(id),
    removeHighlight: (id: string): void => this.deleteHighlight(id),
    code: (id: string): string => {
      const highlight = this.highlights.find(h => h.id === id)
      return highlight ? encodeReplayCode(highlight.replay) : ''
    },
    playCode: (code: string): boolean => this.playReplayCode(code),
  }

  /** Test hooks (F9): frame-time sample window, low-end profile and budget verdict. */
  readonly debugPerf = {
    reset: (): void => {
      this.frameWindow.reset()
      this.lastFrameAt = 0
    },
    snapshot: () => {
      const summary = this.frameWindow.summary()
      return { profile: LOW_END_PROFILE, budget: PERF_BUDGET, summary, verdict: checkFrameBudget(summary) }
    },
  }

  readonly debugTouching = {
    /** Place the active ball touching a partner ball with equal gate progress. */
    arm: (partnerId: string, gates = 0): boolean => {
      if (this.shotInMotion || this.striking || this.won) return false
      this.undoSnapshot = null
      this.lastReplay = null
      const other = this.balls.find(ball => ball.playerId === partnerId && ball.playing)
      const shooter = this.activeBall
      if (!other || other === shooter) return false
      const radius = CONFIG.player.ballRadius
      const cleared = Math.max(0, Math.min(this.gates.length, Math.floor(gates)))
      shooter.cleared = cleared
      other.cleared = cleared
      shooter.finished = false
      other.finished = false
      const snapped = snapPositionToTouch(
        { x: shooter.mesh.position.x, z: shooter.mesh.position.z },
        { x: other.mesh.position.x, z: other.mesh.position.z },
        radius,
        { x: Math.sin(this.angle), z: Math.cos(this.angle) },
      )
      shooter.mesh.position.x = snapped.position.x
      shooter.mesh.position.z = snapped.position.z
      shooter.mesh.position.y = groundY(shooter.mesh.position.x, shooter.mesh.position.z, this.course) + radius
      this.syncGates()
      this.updateHud()
      return true
    },
    /** Run the real settle-time touch check now. */
    check: (): boolean => this.checkTouching(),
    /** Choose with injected rolls (0 = key 1 extra shot, 1 = key 2 Newton cradle). */
    choose: (index: number, rolls?: { outcome?: number; medicine?: number }): boolean => this.chooseTouching(index, rolls),
  }

  // --- wrestling at the Big Tree (B8) ----------------------------------------

  /** Whether the current round refuses shots (active player DQ'd or field waits). */
  private isPlayBlocked(): boolean {
    return blocksPlay(this.wrestling, this.identity.playerId)
  }

  private playBlockReason(): string {
    const w = this.wrestling
    if (!w || w.ended) return ''
    if (w.waitPassed) {
      return `The field waits — ${w.voteWait}/${w.eligibleOthers.length} voted to wait while the wrestling continues.`
    }
    if (isDisqualified(w, this.identity.playerId)) {
      return `${this.identity.playerName} is DISQUALIFIED this round — others may play.`
    }
    return ''
  }

  /** Refuse a shot attempt while a choice is pending or the round is blocked. */
  private refuseBlockedShot(): boolean {
    if (this.touchingChoice) {
      this.event(this.touchingPrompt())
      return true
    }
    if (!this.isPlayBlocked()) return false
    const reason = this.playBlockReason()
    if (reason) this.event(reason)
    return true
  }

  private beginStrokeRecord(luck: boolean): void {
    const { x, z } = this.activeBall.mesh.position
    this.strokeStart = { gates: this.activeBall.cleared, x, z, luck }
    this.equalContact = null
  }

  private recordStrike(round: number): void {
    const start = this.strokeStart
    this.strokeStart = null
    if (!start) return
    const gates = Math.max(0, this.activeBall.cleared - start.gates)
    this.bonusStrikes += gates
    const { x, z } = this.activeBall.mesh.position
    const points = trickshotPoints(gates, this.equalContact !== null, start.luck, Math.hypot(x - start.x, z - start.z))
    this.tuesdayStrikes.push({ round, playerId: this.activeBall.playerId, points })
  }

  /** After each settled stroke: the round ticks, then contact or turn rotation. */
  private onShotSettled(): void {
    this.recordStrike(this.round)
    this.round += 1
    if (this.strokeKind === 'shot') {
      const notices: string[] = []
      for (const event of this.parkEvents.values()) {
        if (event.fired || !nearBigTree(this.activeBall.mesh.position, event)) continue
        event.fired = true
        event.scenery ??= parkEventScenery(event.kind, this.course, event.x, event.z)
        this.scene.add(event.scenery)
        this.undoSnapshot = null
        this.lastReplay = null
        if (event.kind === 'geese') {
          this.grassBeforeGeese ??= this.grass
          this.grass = gooseGrass(this.grass)
          notices.push('Goose Invasion! Goose-shit everywhere. Grass: 0 (marble-smooth). Players are irritated.')
        } else {
          notices.push('Blackmetal Yoga Crew: corpse-paint salutations. Hold the pose.')
        }
      }
      if (notices.length) this.parkStatus.textContent = notices.join(' ')
    }
    if (this.wrestling && !this.wrestling.ended) {
      this.wrestling = advanceRound(this.wrestling, this.round)
      this.afterWrestlingRound()
    } else if (this.bigTree && this.strokeKind === 'shot') {
      const near = nearBigTree(this.activeBall.mesh.position, this.bigTree.mesh.position)
      if (wrestlingTriggers(near, Math.random())) {
        const variant = this.wrestlingVariant ?? (isWrestler(this.identity.playerId) ? 'players' : 'watering')
        this.triggerWrestling(variant)
      }
    }
    if (!this.consorta && this.strokeKind === 'shot' && this.equalContact && !this.balls.find(ball => ball.playerId === this.equalContact?.partnerId)?.eliminated && !this.won && !this.isPlayBlocked()) {
      this.touchingChoice = { shooterId: this.activeBall.playerId, ...this.equalContact }
      this.event(this.touchingPrompt())
      this.updateHud()
      this.persistSoloRun()
      return
    }
    this.strokeKind = 'shot'
    if (this.bonusStrikes > 0 && !this.isPlayBlocked()) {
      this.bonusStrikes -= 1
      this.event('Gate bonus — take another strike.')
      this.updateHud()
    } else {
      this.endTurn()
    }
    this.persistSoloRun()
    // Remember the settled state so a later replay checks the live state first (F11).
    if (this.lastReplay && this.strokeKind === 'shot') this.lastReplay.expected = captureUndoState(this.liveUndoState())
  }

  /** True (and prompts) when the active ball may invoke the Balls Touching rule. */
  private canEarnContactBonus(shooterId: string, gates: number): boolean {
    return gates > (this.spentContactGates.get(shooterId) ?? 0)
  }

  private checkTouching(): boolean {
    if (this.touchingChoice) return true
    const shooter = this.activeBall
    if (!shooter || !this.canEarnContactBonus(shooter.playerId, shooter.cleared)) return false
    const partner = touchingPartner(
      {
        playerId: shooter.playerId,
        position: { x: shooter.mesh.position.x, z: shooter.mesh.position.z },
        cleared: shooter.cleared,
        finished: shooter.finished,
      },
      this.balls.map(ball => ({
        playerId: ball.playerId,
        position: { x: ball.mesh.position.x, z: ball.mesh.position.z },
        cleared: ball.cleared,
        finished: ball.finished,
      })),
      CONFIG.player.ballRadius,
    )
    if (!partner) return false
    this.touchingChoice = { shooterId: shooter.playerId, partnerId: partner.playerId, gates: shooter.cleared }
    this.event(this.touchingPrompt())
    this.updateHud()
    return true
  }

  private touchingPrompt(): string {
    const t = this.touchingChoice
    if (!t) return ''
    return `Equal-gate hit: ${this.playerName(t.shooterId)} hit ${this.playerName(t.partnerId)}. [1] Extra shot · [2] Knockoff (65% foot-hit risk)`
  }

  /**
   * Resolve the Balls Touching pick. Extra shot keeps the turn; the Newton's
   * cradle snaps own ball against the other, drives the mallet straight down
   * and either blasts the other ball away or lands on the shooter's own foot.
   */
  private chooseTouching(index: number, rolls?: { outcome?: number; medicine?: number }): boolean {
    const choice = this.touchingChoice
    if (!choice) return false
    const pick = pickTouchingChoice(index)
    if (!pick) return false
    const shooter = this.balls.find(ball => ball.playerId === choice.shooterId)
    const other = this.balls.find(ball => ball.playerId === choice.partnerId)
    if (!shooter || !other || !this.canEarnContactBonus(choice.shooterId, choice.gates)) return false
    this.spentContactGates.set(choice.shooterId, choice.gates)
    this.touchingChoice = null
    this.undoSnapshot = null
    this.lastReplay = null
    if (pick === 'extra-shot') {
      this.event(`${this.playerName(shooter.playerId)} takes the extra shot.`)
      this.updateHud()
      return true
    }
    const radius = this.ballRadius(shooter)
    const sp = shooter.mesh.position
    const op = other.mesh.position
    const fallback = { x: Math.sin(this.angle), z: Math.cos(this.angle) }
    const snapped = snapPositionToTouch({ x: sp.x, z: sp.z }, { x: op.x, z: op.z }, (radius + this.ballRadius(other)) / 2, fallback)
    sp.x = snapped.position.x
    sp.z = snapped.position.z
    sp.y = groundY(sp.x, sp.z, this.course) + radius
    shooter.velocity.set(0, 0, 0)
    other.velocity.set(0, 0, 0)
    shooter.moving = false
    other.moving = false
    const outcome = cradleStrike({ x: sp.x, z: sp.z }, { x: op.x, z: op.z }, {
      outcome: rolls?.outcome ?? Math.random(),
      medicine: rolls?.medicine ?? Math.random(),
    })
    this.strokeKind = 'cradle'
    this.shotInMotion = true
    this.shotElapsed = 0
    const shooterName = this.playerName(shooter.playerId)
    const otherName = this.playerName(other.playerId)
    if (outcome.kind === 'clean') {
      other.velocity.set(outcome.otherVelocity.x, 0, outcome.otherVelocity.z)
      other.moving = true
      this.event(`NEWTON'S CRADLE — clean hit! ${shooterName} blasts ${otherName}'s ball down the field.`)
    } else {
      shooter.velocity.set(outcome.shooterVelocity.x, TOUCHING.footHopSpeedY, outcome.shooterVelocity.z)
      shooter.moving = true
      this.wobble = Math.min(1, this.wobble + TOUCHING.footPainWobble)
      if (outcome.needsMedication) shooter.sitOut = 1
      this.event(
        `OUCH — ${shooterName}'s mallet lands on their own foot instead of the ball! ` +
          (outcome.needsMedication
            ? `${shooterName} misses the next turn for urgent medicating.`
            : `${shooterName} walks it off.`),
      )
    }
    this.updateHud()
    return true
  }

  /** Pass the turn to the next player (skips finished, DQ and medicating players). */
  private endTurn(): void {
    this.strokeKind = 'shot'
    this.bonusStrikes = 0
    if (this.consorta) {
      let next: number | undefined
      while ((next = this.consorta.shift()) !== undefined) {
        const ball = this.balls[next]
        if (ball.finished || ball.eliminated) continue
        if (ball.sitOut > 0) { ball.sitOut--; continue }
        this.applyActivePlayer(next)
        this.showHandoff(ball.playerId)
        this.event(`Consorta — ${this.playerName(ball.playerId)} gets a final turn.`)
        return
      }
      this.completeMatch(this.balls.filter(ball => ball.playing && ball.finished && !ball.eliminated))
      return
    }
    const w = this.wrestling && !this.wrestling.ended ? this.wrestling : null
    const result = nextTurn(
      this.balls.slice(0, this.partySize).map(ball => ({ id: ball.playerId, finished: ball.finished || ball.eliminated, sitOut: ball.sitOut })),
      this.activeIndex,
      w ? w.disqualified : [],
    )
    for (const [i, slot] of result.slots.entries()) this.balls[i].sitOut = slot.sitOut
    const notes = result.skipped
      .filter(skip => skip.reason === 'medicating')
      .map(skip => `${this.playerName(skip.id)} misses the turn for urgent medicating.`)
    if (result.index === this.activeIndex) {
      this.updateHud()
      return
    }
    playSound('turnEnd')
    this.applyActivePlayer(result.index)
    this.showHandoff(this.identity.playerId)
    const prefix = notes.length ? `${notes.join(' ')} ` : ''
    this.event(`${prefix}${this.turnLine()}`)
  }

  /** Fire the event: both wrestlers DQ'd for this round; eligible others vote. */
  private triggerWrestling(variant: WrestlingVariant, waitRolls?: number[]): boolean {
    if (this.wrestling || !this.bigTree) return false
    const event = startWrestling({
      variant,
      treeId: this.bigTree.id,
      round: this.round,
      waitRolls: waitRolls ?? eligibleOthersFromRoster().map(() => Math.random()),
    })
    this.wrestling = event
    this.blockedWait = 0
    this.wrestlingTime = 0
    this.wrestlingMoveText = ''
    this.wrestlingCamOn = true
    this.wrestlingPick = -1
    this.wrestlingAwaitingPick = false
    this.wrestlingEnding = false
    this.showLandmark()
    this.showWrestlingStage()
    this.renderWrestling()
    this.event(describeWrestling(event))
    return true
  }

  /** Shared bookkeeping after the event's round counter advances. */
  private afterWrestlingRound(): void {
    const w = this.wrestling
    if (!w) return
    // At each round end (including the win) the show waits for the player pick.
    this.wrestlingAwaitingPick = true
    if (w.ended) {
      this.hideLandmark()
      this.event(w.outcome)
    } else {
      this.event(describeWrestling(w))
    }
    this.renderWrestling()
  }

  /** BIG TREE landmark sprite above the tree while the event runs. */
  private showLandmark(): void {
    if (this.landmark || !this.bigTree) return
    const p = this.bigTree.mesh.position
    this.landmark = makeTextSprite('BIG TREE', '#ffd35c')
    this.landmark.scale.set(3.4, 0.85, 1)
    this.landmark.position.set(p.x, groundY(p.x, p.z, this.course) + 7.4, p.z)
    this.scene.add(this.landmark)
  }

  private hideLandmark(): void {
    if (!this.landmark) return
    this.landmark.material.map?.dispose()
    this.landmark.material.dispose()
    this.landmark.removeFromParent()
    this.landmark = null
  }

  /** Build the in-world wrestling stage in front of the Big Tree (hidden). */
  private setupWrestlingStage(): void {
    if (!this.bigTree || this.wrestlingStage) return
    const stage = createWrestlingStage()
    const p = this.bigTree.mesh.position
    const x = p.x
    const z = p.z - STAGE_TREE_OFFSET
    stage.group.position.set(x, groundY(x, z, this.course), z)
    stage.group.visible = false
    this.scene.add(stage.group)
    this.wrestlingStage = stage
  }

  private showWrestlingStage(): void {
    if (!this.wrestlingStage) return
    if (reducedMotionOn()) this.wrestlingTime = 0
    this.wrestlingStage.group.visible = true
    this.wrestlingStage.setCrowd(this.wrestling ? crowdAwake(this.wrestling) : false)
    this.wrestlingStopAt = STAGE_INTRO_END
    this.wrestlingEnding = false
    this.wrestlingFade = 1
    this.wrestlingStage.setAlpha(1)
    this.wrestlingStage.apply(this.wrestlingTime)
    this.wrestlingCamBlend = 0
  }

  private hideWrestlingStage(): void {
    if (this.wrestlingStage) {
      this.wrestlingStage.group.visible = false
      this.wrestlingStage.setAlpha(1)
    }
    this.wrestlingFade = 1
    this.wrestlingEnding = false
  }

  /** Advance the round show; each clip stops and holds at its last frame. */
  private advanceWrestlingStage(dt: number): void {
    const stage = this.wrestlingStage
    const w = this.wrestling
    if (!stage || !w) {
      this.updateWrestlingMove()
      return
    }
    if (reducedMotionOn()) {
      // Reduced motion: hold the stage on its first frame; hide it when the event ends.
      if (stage.group.visible && w.ended) this.hideWrestlingStage()
      this.updateWrestlingMove()
      return
    }
    // The intro build plays once on event start and holds. At each round end the
    // player picks one finisher clip; it plays and holds its last frame.
    if (stage.group.visible) {
      if (this.wrestlingTime < this.wrestlingStopAt) {
        this.wrestlingTime = Math.min(this.wrestlingStopAt, this.wrestlingTime + dt)
        stage.apply(this.wrestlingTime)
      }
      // After the final finisher holds, the stage fades out on the event clock.
      if (this.wrestlingEnding && this.wrestlingTime >= this.wrestlingStopAt) {
        this.wrestlingFade = Math.max(0, this.wrestlingFade - dt / STAGE_FADE_SECONDS)
        stage.setAlpha(this.wrestlingFade)
        if (this.wrestlingFade <= 0) this.hideWrestlingStage()
      }
    }
    this.updateWrestlingMove()
  }

  /** Player pick: play the chosen finisher clip now and hold its last frame. */
  private pickWrestlingFinisher(index: number): void {
    const stage = this.wrestlingStage
    const w = this.wrestling
    const move = STAGE_MOVES[index]
    if (!stage || !w || !this.wrestlingAwaitingPick || !move) return
    this.wrestlingAwaitingPick = false
    this.wrestlingPick = index
    this.wrestlingTime = move.from
    this.wrestlingStopAt = move.to
    this.wrestlingEnding = w.ended
    stage.setCrowd(crowdAwake(w))
    stage.apply(this.wrestlingTime)
    this.updateWrestlingMove()
    this.event(w.ended ? `${move.name}! ${w.outcome}` : `${move.name}!`)
  }

  private updateWrestlingMove(): void {
    const stage = this.wrestlingStage
    const w = this.wrestling
    if (!stage || !w || !stage.group.visible) {
      if (this.wrestlingMoveText !== '') {
        this.wrestlingMoveText = ''
        this.wrestlingMoveEl.textContent = ''
      }
      return
    }
    const beat = beatAt(stage.version, this.wrestlingTime)
    const text = this.wrestlingAwaitingPick
      ? `${roundSummary(w)} — Pick a finisher: ${FINISHER_CHOICES}`
      : `${roundSummary(w)} · ${stage.version.name} — ${beat} · STAGE CAMERA ${this.wrestlingCamOn ? 'ON' : 'OFF'} (K)`
    if (text !== this.wrestlingMoveText) {
      this.wrestlingMoveText = text
      this.wrestlingMoveEl.textContent = text
    }
  }

  /** K: turn the stage camera off/on while the Big Tree event runs. */
  private toggleWrestlingCamera(): void {
    if (!this.wrestling || !this.wrestlingStage || !this.wrestlingStage.group.visible) return
    this.wrestlingCamOn = !this.wrestlingCamOn
    this.wrestlingCamBlend = 0
    this.updateWrestlingMove()
    this.event(
      this.wrestlingCamOn
        ? 'Stage camera ON — K switches back to your own camera.'
        : 'Stage camera OFF — your own camera is back. K turns the stage camera on.',
    )
  }

  /** Banner + visible DQ state (nameplate chip, bench marks, club stow). */
  private renderWrestling(): void {
    const w = this.wrestling
    const dqActive = w ? isDisqualified(w, this.identity.playerId) : false
    this.nameplate.classList.toggle('dq', dqActive)
    this.character.userData.setClubVisible(!dqActive)
    for (const [id, mark] of this.wrestlerDqMarks) mark.visible = w ? isDisqualified(w, id) : false
    if (!w) {
      this.wrestlingEl.classList.add('hidden')
      this.wrestlingMoveText = ''
      this.wrestlingMoveEl.textContent = ''
      return
    }
    this.wrestlingEl.classList.remove('hidden')
    this.wrestlingVariantEl.textContent =
      w.variant === 'players'
        ? `${wrestlerNames().join(' and ')} both joined as players — the game steps back politely.`
        : 'Garden Hippy is watering the grass by the tree — and Ukko has opinions about it.'
    this.wrestlingDqEl.innerHTML = w.ended
      ? 'Disqualifications LIFTED — next round resets them.'
      : w.disqualified.length
        ? `DISQUALIFIED this round: <b>${wrestlerNames().join(' + ')}</b>`
        : 'Disqualifications lifted for this round.'
    this.wrestlingVoteEl.textContent = `VOTE TO WAIT: ${w.voteWait} / ${w.eligibleOthers.length} eligible others — ${w.waitPassed ? 'THE FIELD WAITS' : 'PLAY CONTINUES'}`
    this.wrestlingRoundEl.textContent = `${roundSummary(w)} · ${crowdLine(w)} · the Big Tree stands unchanged`
    this.wrestlingOutcomeEl.textContent = w.ended
      ? w.outcome
      : this.isPlayBlocked()
        ? this.playBlockReason()
        : 'Eligible players keep playing while the event runs.'
    this.updateWrestlingMove()
  }

  private shotInputCovered(): boolean {
    return this.menuOpen || this.tutorialOpen || !!this.handoff ||
      !this.luckModal.classList.contains('hidden') || !$('account-modal').classList.contains('hidden')
  }

  private adjustAim(direction: number, fine = false): void {
    this.angle += direction * (fine ? 0.01 : 0.045)
  }

  private adjustHandle(direction: number, fine = false): void {
    this.handleHeight = THREE.MathUtils.clamp(this.handleHeight + direction * (fine ? 0.01 : 0.05), 0.05, 1.1)
  }

  private beginCharge(source: NonNullable<WemblyGame['chargeSource']>, releaseHint: string): boolean {
    if (this.shotInputCovered() || this.shotInMotion || this.won || this.charging || this.striking || this.refuseBlockedShot()) return false
    this.chargeSource = source
    this.chargeHeld = 0
    this.power = 0
    this.event(`Charging… ${releaseHint}`)
    return true
  }

  private cancelCharge(): void {
    this.chargeSource = null
    this.chargeHeld = 0
    this.power = 0
  }

  private addInput(): void {
    window.addEventListener('keydown', event => {
      if (event.target === this.malletSelect || event.target === this.malletRepair || (event.target instanceof HTMLElement && (event.target.id === 'mallet-workshop-toggle' || !!event.target.closest('#ball-kit')))) return
      // The key panel captures one key press to rebind the chosen action.
      if (this.captureAction) {
        event.preventDefault()
        if (event.code === 'Escape') {
          this.captureAction = null
          this.keybindMsgEl.textContent = 'Key change cancelled.'
        } else {
          const action = this.captureAction
          const result = bindKey(action, event.code)
          this.captureAction = null
          this.keybindMsgEl.textContent = result.ok
            ? `${actionLabel(action)} is now ${keyLabel(boundKey(action))}.`
            : 'That key is reserved. Pick another key.'
        }
        this.renderKeybind()
        return
      }
      // The tutorial overlay owns the keyboard while it is open: Space/Enter
      // advance it and MUST NOT charge a shot, Esc closes it, then we stop.
      if (this.tutorialOpen) {
        if (event.code === 'Escape') {
          event.preventDefault()
          if (!event.repeat) this.closeTutorial()
        } else if (event.code === 'Enter' || event.code === 'NumpadEnter' || event.code === 'Space') {
          event.preventDefault()
          if (!event.repeat) this.advanceTutorial()
        }
        return
      }
      // The highlights modal owns the keyboard while it is open: Esc closes it.
      if (!this.highlightsModal.classList.contains('hidden')) {
        if (event.code === 'Escape') this.closeHighlights()
        return
      }
      if (this.menuOpen) return
      const act = actionFor(event.code)
      if (act === 'aim-left' || event.code === 'ArrowLeft') this.adjustAim(-1, event.shiftKey)
      if (act === 'aim-right' || event.code === 'ArrowRight') this.adjustAim(1, event.shiftKey)
      if (act === 'handle-up' || event.code === 'ArrowUp') this.adjustHandle(1, event.shiftKey)
      if (act === 'handle-down' || event.code === 'ArrowDown') this.adjustHandle(-1, event.shiftKey)
      if (event.code === 'KeyC') this.rig.reset(this.defaultCamDistance)
      if (event.code === 'KeyQ') this.rig.rotate(-1)
      if (event.code === 'KeyE') this.rig.rotate(1)
      if (event.code === 'Equal' || event.code === 'NumpadAdd') this.rig.zoom(1)
      if (event.code === 'Minus' || event.code === 'NumpadSubtract') this.rig.zoom(-1)
      if (event.code === 'BracketLeft') this.rig.elevate(-1)
      if (event.code === 'BracketRight') this.rig.elevate(1)
      if (event.code === 'Comma') this.rig.strafe(-1, 0)
      if (event.code === 'Period') this.rig.strafe(1, 0)
      if (event.code === 'KeyT' && !event.repeat) this.addTamper()
      if (act === 'style' && !event.repeat) this.cycleHittingStyle()
      if (act === 'undo' && !event.repeat) {
        if (!this.undo()) this.event('Nothing to undo right now.')
      }
      if (event.code === 'KeyB' && !event.repeat) {
        if (!this.replayLastShot()) this.event('Nothing to replay right now.')
      }
      if (act === 'party' && !event.repeat) this.cyclePartySize()
      if (event.code === 'KeyK' && !event.repeat) this.toggleWrestlingCamera()
      const pickKey = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)
      if (pickKey && !event.repeat) {
        const index = Number(pickKey[1]) - 1
        if (this.wrestlingAwaitingPick) this.pickWrestlingFinisher(index)
        else if (this.touchingChoice) this.chooseTouching(index)
      }
      if (act === 'vectors' && !event.repeat) this.toggleVectors()
      if (event.code === 'KeyZ') this.cycleWobble()
      if (event.code === 'KeyG') this.cycleGrass()
      if (act === 'luckshot') this.openLuckshot()
      if (event.code === 'KeyR') this.restart()
      if (act === 'strike') {
        // The strike key only closes the pass-the-device prompt; it must not charge a shot.
        event.preventDefault()
        if (this.handoff) {
          if (!event.repeat) this.dismissHandoff()
          return
        }
        if (!event.repeat) this.beginCharge('keyboard', chargeHint(keyLabel(boundKey('strike')), touchControlsShown()))
        return
      }
      if (this.handoff && !event.repeat && (event.code === 'Enter' || event.code === 'NumpadEnter')) {
        event.preventDefault()
        this.dismissHandoff()
        return
      }
    })
    window.addEventListener('keyup', event => {
      if (actionFor(event.code) === 'strike' && this.chargeSource === 'keyboard') this.releaseShot()
      if (event.code === 'KeyN' && !this.luckModal.classList.contains('hidden')) this.closeLuckshot(false)
      if (event.code === 'KeyY' && !this.luckModal.classList.contains('hidden')) this.closeLuckshot(true)
    })
    this.renderer.domElement.addEventListener('pointerdown', event => {
      if (event.button === 0 && event.pointerType !== 'touch') this.beginCharge('canvas', 'release mouse to strike.')
    })
    this.renderer.domElement.addEventListener('pointerup', event => {
      if (event.button === 0 && event.pointerType !== 'touch' && this.chargeSource === 'canvas') this.releaseShot()
    })

    const touchActions = {
      'touch-left': () => this.adjustAim(-1),
      'touch-right': () => this.adjustAim(1),
      'touch-lower': () => this.adjustHandle(-1),
      'touch-raise': () => this.adjustHandle(1),
    }
    for (const [id, adjust] of Object.entries(touchActions)) {
      $(id).addEventListener('click', () => { if (!this.shotInputCovered()) adjust() })
    }
    const strike = $('touch-strike')
    let pointer: number | null = null
    const finishTouch = (shoot: boolean): void => {
      pointer = null
      if (this.chargeSource !== 'button') return
      if (shoot) this.releaseShot()
      else {
        this.cancelCharge()
        this.event('Shot cancelled.')
      }
    }
    strike.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0 || pointer !== null) return
      if (!this.beginCharge('button', 'release to strike.')) return
      pointer = event.pointerId
      strike.setPointerCapture(pointer)
    })
    strike.addEventListener('pointerup', event => { if (pointer === event.pointerId) finishTouch(true) })
    for (const type of ['pointercancel', 'lostpointercapture'] as const) {
      strike.addEventListener(type, event => { if (pointer === event.pointerId) finishTouch(false) })
    }
    strike.addEventListener('contextmenu', event => event.preventDefault())
    strike.addEventListener('click', event => {
      // A keyboard or assistive activation without a pointer takes a minimum-power shot.
      if (event.detail === 0 && this.beginCharge('button', 'striking now.')) this.releaseShot()
    })
    const cancelInput = (): void => {
      if (pointer !== null) finishTouch(false)
      if (this.charging) this.cancelCharge()
    }
    window.addEventListener('blur', cancelInput)
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancelInput() })

    // Free camera: wheel zoom, right-drag orbit, middle- or shift+right-drag strafe.
    this.renderer.domElement.addEventListener('contextmenu', event => event.preventDefault())
    this.renderer.domElement.addEventListener(
      'wheel',
      event => {
        event.preventDefault()
        this.rig.zoom(event.deltaY < 0 ? 1 : -1)
      },
      { passive: false },
    )
    this.renderer.domElement.addEventListener('pointerdown', event => {
      if (event.button === 2 || event.button === 1) {
        this.camDragging = true
        this.camDragMode = event.button === 2 && !event.shiftKey ? 'orbit' : 'strafe'
        this.lastPointer.set(event.clientX, event.clientY)
        this.renderer.domElement.setPointerCapture(event.pointerId)
      }
    })
    this.renderer.domElement.addEventListener('pointermove', event => {
      if (!this.camDragging) return
      const dx = event.clientX - this.lastPointer.x
      const dy = event.clientY - this.lastPointer.y
      this.lastPointer.set(event.clientX, event.clientY)
      if (this.camDragMode === 'orbit') this.rig.orbit(-dx * 0.005, dy * 0.005)
      else this.rig.strafe(-dx * 0.02, dy * 0.02)
    })
    const endDrag = (event: PointerEvent): void => {
      if (event.button === 2 || event.button === 1) {
        this.camDragging = false
        try {
          this.renderer.domElement.releasePointerCapture(event.pointerId)
        } catch {
          /* ignore */
        }
      }
    }
    this.renderer.domElement.addEventListener('pointerup', endDrag)
    this.renderer.domElement.addEventListener('pointercancel', endDrag)

    this.luckshotBtn.addEventListener('click', () => this.openLuckshot())
    $('luck-yes').addEventListener('click', () => this.closeLuckshot(true))
    $('luck-no').addEventListener('click', () => this.closeLuckshot(false))
    $('restart').addEventListener('click', () => this.restart())
    $('drop-ball').addEventListener('click', () => this.dropBall())
    for (const stat of ['size', 'weight'] as const) {
      const select = $<HTMLSelectElement>(`ball-${stat}`)
      select.addEventListener('change', () => {
        const value = Number(select.value)
        if (!this.canDropBall() || this.activeBall.hits || ![2, 3, 4].includes(value)) return
        this.activeBall[stat] = value
        this.syncBallSize(this.activeBall)
        this.updateHud()
        this.persistSoloRun()
      })
    }
    this.malletSelect.addEventListener('change', () => {
      const player = this.identity.playerId
      const kit = this.kitFor(player)
      const kind = this.malletSelect.value
      if (this.canDropBall() && (kind === 'default' || kind === 'special' || kind === 'tuned') && malletAvailable(kit, kind)) {
        this.setKit(player, { ...kit, equipped: kind })
      }
      this.updateHud()
    })
    this.malletRepair.addEventListener('click', () => {
      if (!this.canDropBall()) return
      const player = this.identity.playerId
      const kit = this.kitFor(player)
      const repaired = repairMallet(kit)
      if (kit === repaired) return
      this.setKit(player, repaired)
      this.event('Mallet repaired and tuned: +10% launch speed. Broken specials stay gone.')
      this.updateHud()
    })
    $('contact-extra').addEventListener('click', () => this.chooseTouching(0))
    $('contact-knockoff').addEventListener('click', () => this.chooseTouching(1))
    this.vectorsBtn.addEventListener('click', () => this.toggleVectors())
    this.styleBtn.addEventListener('click', () => this.cycleHittingStyle())
    this.partyBtn.addEventListener('click', () => this.cyclePartySize())
    this.controlsToggle.addEventListener('click', () => this.toggleControls())
    this.handoffStart.addEventListener('click', () => this.dismissHandoff())
    this.undoBtn?.addEventListener('click', () => {
      if (!this.undo()) this.event('Nothing to undo right now.')
    })
    this.replayBtn?.addEventListener('click', () => {
      if (!this.replayLastShot()) this.event('Nothing to replay right now.')
    })
    this.tutorialNext.addEventListener('click', () => this.advanceTutorial())
    this.tutorialSkip.addEventListener('click', () => this.closeTutorial())
    this.tutorialBtn?.addEventListener('click', () => this.openTutorial(0))
    this.soundBtn?.addEventListener('click', () => {
      toggleSound()
      this.syncSoundButton()
      if (soundOn()) playSound('handoff')
    })
    this.continueBtn?.addEventListener('click', () => {
      if (!this.resumeSoloRun()) this.event('No saved solo run to continue.')
    })
    this.keybindListEl.addEventListener('click', event => {
      const btn = (event.target as HTMLElement).closest<HTMLElement>('.keybind-btn')
      if (!btn?.dataset.action) return
      this.captureAction = btn.dataset.action as KeyAction
      this.keybindMsgEl.textContent = 'Press the new key now, or Esc to cancel.'
      this.renderKeybind()
    })
    this.keybindReset.addEventListener('click', () => {
      resetKeys()
      this.captureAction = null
      this.keybindMsgEl.textContent = 'Keys reset to the defaults.'
      this.renderKeybind()
    })
    this.keybindClose.addEventListener('click', () => this.closeKeybind())
    this.highlightsClose.addEventListener('click', () => this.closeHighlights())
    this.highlightLoadBtn.addEventListener('click', () => this.playReplayCode(this.replayCodeEl.value))
    this.highlightListEl.addEventListener('click', event => {
      const btn = (event.target as HTMLElement).closest<HTMLElement>('.highlight-btn')
      const id = btn?.dataset.highlight
      if (!btn || !id) return
      if (btn.dataset.act === 'play') this.playHighlight(id)
      else if (btn.dataset.act === 'code') this.copyHighlightCode(id)
      else if (btn.dataset.act === 'remove') this.deleteHighlight(id)
    })
    this.saveHighlightBtn?.addEventListener('click', () => {
      if (!this.saveHighlight()) this.event('Nothing to save right now.')
    })
    this.openHighlightsBtn?.addEventListener('click', () => this.openHighlights())
  }

  // --- title screen, first-run tutorial, sound ------------------------------

  /** Title screen START: hide the menu and show the first-run tutorial if needed. */
  startFromMenu(): void {
    if (!this.menuOpen) return
    this.menuOpen = false
    this.initTutorial()
  }

  startTuesday(): void {
    if (!this.menuOpen) return
    this.tuesday = true
    this.startFromMenu()
    this.updateHud()
    this.event('Trickshots Tuesday: score for gates, equal-gate hits, Luckshots and distance.')
  }

  private canDropBall(): boolean {
    return !this.shotInputCovered() && !this.shotInMotion && !this.striking && !this.charging && !this.won && !this.touchingChoice && !this.isPlayBlocked()
  }

  private dropBall(): void {
    if (!this.canDropBall()) return
    const ball = this.activeBall
    const { x, z } = ball.mesh.position
    const radius = this.ballRadius(ball)
    const { width, depth } = this.course.bounds
    let drop: { x: number; z: number } | undefined
    for (let distance = 1; distance <= 8 && !drop; distance++) {
      for (let i = 0; i < 16; i++) {
        const angle = this.angle + i * Math.PI / 8
        const px = x + Math.sin(angle) * distance
        const pz = z + Math.cos(angle) * distance
        if (Math.abs(px) > width / 2 - radius || Math.abs(pz) > depth / 2 - radius) continue
        if (this.obstacles.some(o => Math.hypot(px - o.mesh.position.x, pz - o.mesh.position.z) < o.radius + radius)) continue
        if (this.balls.some(b => b !== ball && b.playing && !b.eliminated && Math.hypot(px - b.mesh.position.x, pz - b.mesh.position.z) < this.ballRadius(b) + radius)) continue
        drop = { x: px, z: pz }
        break
      }
    }
    if (!drop) { this.event('No clear lie within drop range.'); return }
    ball.mesh.position.set(drop.x, groundY(drop.x, drop.z, this.course) + radius, drop.z)
    ball.velocity.set(0, 0, 0)
    ball.moving = false
    ball.hits += 1
    this.turns += 1
    this.undoSnapshot = null
    this.lastReplay = null
    this.event(`${this.playerName(ball.playerId)} drops the ball: one penalty stroke. Play from the new lie.`)
    this.updateHud()
    this.persistSoloRun()
  }

  /** Title screen HOW TO PLAY: open the tutorial walkthrough over the menu. */
  openHowToPlay(): void {
    this.openTutorial(0)
  }

  /** Show the tutorial on a real first play (not under automation/smokes). */
  private initTutorial(): void {
    if (readTutorialSeen()) {
      this.closeTutorial(false)
      return
    }
    // Browser smokes run with navigator.webdriver; never block them with the modal.
    const automated = typeof navigator !== 'undefined' && navigator.webdriver === true
    if (automated) {
      this.closeTutorial(false)
      return
    }
    this.openTutorial(0)
  }

  private openTutorial(step = 0): void {
    this.tutorialStep = clampTutorialStep(step)
    this.tutorialOpen = true
    this.cancelCharge()
    this.tutorialEl.classList.remove('hidden')
    this.renderTutorial()
  }

  private renderTutorial(): void {
    const step = tutorialStepAt(this.tutorialStep)
    const last = this.tutorialStep >= TUTORIAL_STEPS.length - 1
    this.tutorialCountEl.textContent = step.eyebrow
    this.tutorialTitleEl.textContent = step.title
    const content = tutorialContent(step, touchControlsShown())
    this.tutorialBodyEl.textContent = content.body
    this.tutorialKeysEl.innerHTML = content.keys.map(key => `<kbd>${key}</kbd>`).join('')
    this.tutorialNext.textContent = last ? 'GOT IT' : 'NEXT'
  }

  private advanceTutorial(): void {
    if (this.tutorialStep >= TUTORIAL_STEPS.length - 1) {
      this.closeTutorial()
      return
    }
    this.tutorialStep = nextTutorialStep(this.tutorialStep)
    this.renderTutorial()
  }

  /** Close the tutorial and remember it is done (unless the caller opts out). */
  private closeTutorial(markSeen = true): void {
    this.tutorialOpen = false
    this.cancelCharge()
    this.tutorialEl.classList.add('hidden')
    if (markSeen) markTutorialSeen()
  }

  private syncSoundButton(): void {
    if (!this.soundBtn) return
    const on = soundOn()
    this.soundBtn.textContent = on ? 'SOUND: ON' : 'SOUND: OFF'
    this.soundBtn.setAttribute('aria-pressed', String(on))
  }

  /** Title screen accessibility switches (F10): palette + reduced motion. */
  toggleColourBlind(): void {
    const on = setColourBlind(!colourBlindOn())
    this.applyAccessibility()
    this.event(on ? 'Colour-blind-safe player colours ON.' : 'Player colours back to standard.')
  }

  toggleReducedMotion(): void {
    const on = setReducedMotion(!reducedMotionOn())
    this.syncAccessibilityButtons()
    this.event(on ? 'Reduced motion ON — steady camera and a still wrestling stage.' : 'Reduced motion OFF.')
  }

  private syncAccessibilityButtons(): void {
    const colour = colourBlindOn()
    this.menuColoursBtn.textContent = colourModeLabel(colour)
    this.menuColoursBtn.setAttribute('aria-pressed', String(colour))
    const motion = reducedMotionOn()
    this.menuMotionBtn.textContent = motionLabel(motion)
    this.menuMotionBtn.setAttribute('aria-pressed', String(motion))
  }

  /** Title screen CHANGE KEYS: open the key remapping panel. */
  openKeybind(): void {
    this.captureAction = null
    this.keybindMsgEl.textContent = 'Pick a control, then press its new key.'
    this.renderKeybind()
    this.keybindModal.classList.remove('hidden')
  }

  closeKeybind(): void {
    this.captureAction = null
    this.keybindModal.classList.add('hidden')
  }

  /** Redraw the key rows and refresh every key hint on screen. */
  private renderKeybind(): void {
    this.keybindListEl.innerHTML = KEY_ACTIONS.map(action => {
      const capturing = this.captureAction === action.id
      const key = capturing ? 'PRESS A KEY…' : keyLabel(boundKey(action.id))
      return `<div class="keybind-row"><span>${action.label}</span><button type="button" class="keybind-btn${capturing ? ' capturing' : ''}" data-action="${action.id}" aria-label="Change key for ${action.label}">${key}</button></div>`
    }).join('')
    this.syncKeyLabels()
  }

  /** Keep key hints in the controls card, buttons and counters in step with the keymap. */
  private syncKeyLabels(): void {
    const map = keyMap()
    const touch = touchControlsShown()
    for (const el of document.querySelectorAll<HTMLElement>('[data-key]')) {
      el.textContent = keyLabel(map[el.dataset.key as KeyAction])
    }
    if (this.undoBtn) {
      const undo = undoHint(keyLabel(map.undo), touch)
      this.undoBtn.textContent = undo.text
      this.undoBtn.title = undo.title
    }
    if (this.replayBtn) {
      const replay = replayHint(touch)
      this.replayBtn.textContent = replay.text
      this.replayBtn.title = replay.title
    }
    this.styleBtn.textContent = styleHint(this.style.label, keyLabel(map.style), touch)
    this.partyBtn.textContent = partyHint(this.partySize, keyLabel(map.party), touch)
  }

  /** Repaint every party view (balls, clubs, scoreboard, nameplate, handoff). */
  private applyAccessibility(): void {
    const mode = colourMode()
    const other: ColourMode = mode === 'standard' ? 'colour-blind' : 'standard'
    for (const ball of this.balls) {
      const material = ball.mesh.material as THREE.MeshStandardMaterial
      material.color.setHex(playerColor(ball.playerId, mode))
    }
    for (const [id, actor] of this.actors) {
      const from = clubIdentity(id, other)
      const to = clubIdentity(id, mode)
      actor.traverse(object => {
        const mesh = object as THREE.Mesh
        const raw = mesh.material as THREE.Material | THREE.Material[] | undefined
        if (!raw) return
        for (const material of Array.isArray(raw) ? raw : [raw]) {
          const color = (material as THREE.MeshStandardMaterial).color
          if (!color) continue
          const hex = color.getHex()
          if (hex === from.color) color.setHex(to.color)
          else if (hex === from.shaftAccentColor) color.setHex(to.shaftAccentColor)
        }
      })
    }
    this.scoreSig = ''
    this.applyActivePlayer(this.activeIndex)
    if (this.handoff) this.handoffEl.style.setProperty('--player', clubIdentity(this.handoff, mode).cssColor)
    this.syncAccessibilityButtons()
  }

  /** Show or hide the key list; the action buttons stay visible either way. */
  private toggleControls(): void {
    this.controlsOpen = !this.controlsOpen
    this.controlsKeys.classList.toggle('hidden', !this.controlsOpen)
    this.controlsToggle.setAttribute('aria-expanded', String(this.controlsOpen))
    this.controlsToggle.textContent = this.controlsOpen ? 'HIDE KEYS' : 'SHOW KEYS'
  }

  /** Cycle hitting style (H / HUD button): pose preview, label, club pivot. */
  private cycleHittingStyle(): void {
    if (this.shotInMotion || this.striking) {
      this.event('Finish the shot before changing hitting style.')
      return
    }
    this.style = nextHittingStyle(this.style.id)
    this.applyStylePose()
    this.event(`Hitting style: ${this.style.label} — ${this.style.hint}`)
    this.updateHud()
  }

  /** Apply the style's mallet pivot (hand offset) + HUD preview illustration. */
  private applyStylePose(): void {
    if (this.mallet) {
      const hand = styleHand(this.style)
      this.mallet.position.set(hand.x, hand.y, hand.z)
    }
    this.styleNameEl.textContent = this.style.label
    this.styleHintEl.textContent = this.style.hint
    this.stylePoseEl.innerHTML = this.style.poseSvg
    this.styleBtn.textContent = styleHint(this.style.label, keyLabel(boundKey('style')), touchControlsShown())
  }

  /** Party size 1..roster size: the first N roster players play; changing it resets the course. */
  private setPartySize(size: number): void {
    const next = Math.max(1, Math.min(ROSTER.length, Math.floor(Number.isFinite(size) ? size : 1)))
    this.partySize = next
    this.menuPartyBtn.textContent = `PARTY SIZE: ${next} PLAYER${next === 1 ? '' : 'S'}`
    this.restart()
    const names = ROSTER.slice(0, next).map(p => p.name).join(', ')
    this.event(`Party size: ${next} player${next === 1 ? '' : 's'} — ${names}.`)
  }

  /** P / HUD button / title screen: cycle the party size 1 → 2 → … → roster size → 1. */
  cyclePartySize(): void {
    if (this.shotInMotion || this.striking || this.touchingChoice || this.won) {
      this.event('Finish the current shot before changing the party size.')
      return
    }
    this.setPartySize((this.partySize % ROSTER.length) + 1)
  }

  private cycleWobble(): void {
    this.wobbleMode = WOBBLE_MODES[(WOBBLE_MODES.indexOf(this.wobbleMode) + 1) % WOBBLE_MODES.length]
    this.wobble = wobbleBase[this.wobbleMode]
    this.event(`Wobble mode: ${this.wobbleMode}. Fictional status effect only.`)
  }

  private cycleGrass(): void {
    this.grass = GRASS_LEVELS[(GRASS_LEVELS.indexOf(this.grass) + 1) % GRASS_LEVELS.length]
    this.event(`Grass level: ${this.grass}. ${this.grass === 'High' ? 'Slow roll, big reads.' : 'The lie has changed.'}`)
  }

  private openLuckshot(): void {
    if (this.shotInputCovered() || this.charging || this.shotInMotion || this.striking || this.won || this.isPlayBlocked()) return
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
    let chance = CONFIG.luck.baseChance
    if (this.handleHeight < 0.3) chance += CONFIG.luck.lowHandleBonus
    if (this.handleHeight > 0.6) chance -= CONFIG.luck.highHandlePenalty
    if (this.grass === 'High') chance -= CONFIG.luck.highGrassPenalty
    if (this.wobbleMode === 'Party Chaos') chance -= CONFIG.luck.chaosPenalty
    // Character grass rules (P1): only Ukko gets a modifier; others are clamped as before.
    const p = this.ball.position
    return characterLuckChance(
      this.identity.playerId,
      chance,
      this.grass,
      isInGrassArea(p.x, p.z, this.course.bounds),
    )
  }

  private releaseShot(): void {
    if (!this.charging) return
    if (this.shotInputCovered() || this.shotInMotion || this.won || this.refuseBlockedShot()) {
      this.cancelCharge()
      return
    }
    const player = this.identity.playerId
    const kit = this.kitFor(player)
    const risk = malletBreakRisk(this.chargeHeld, kit.equipped)
    if (risk > 0 && Math.random() < risk) {
      const replacement = breakMallet(kit, kit.carpenter ? 1 : Math.random())
      this.setKit(player, replacement)
      this.cancelCharge()
      this.skillshotArmed = false
      this.undoSnapshot = null
      this.lastReplay = null
      this.activeBall.hits += 1
      this.turns += 1
      this.endTurn()
      this.event(`${MALLET_STATS[kit.equipped].label} mallet snapped. ${kit.equipped === 'special' ? 'Special lost permanently.' : 'Broken wood saved for repair.'} Default spare equipped. ${!kit.carpenter && replacement.carpenter ? 'Luckbox unlocked Carpenter!' : ''}`.trim())
      this.persistSoloRun()
      return
    }
    this.chargeSource = null
    // A finished event's banner leaves on the next real shot.
    if (this.wrestling?.ended) {
      this.wrestling = null
      this.hideWrestlingStage()
      this.renderWrestling()
    }
    const luck = this.skillshotArmed
    this.skillshotArmed = false
    // Save the pre-shot state so U / UNDO can take the shot back (F2).
    this.beginStrokeRecord(luck)
    const preShot = captureUndoState(this.liveUndoState())
    this.undoSnapshot = this.tuesday ? null : preShot
    this.activeBall.hits += 1
    this.turns += 1
    // One shared launch path (B10/B11): charge + handle + grass + tamper +
    // style, with all randomness injected as rolls. Style modifiers are
    // bounded and applied at launch only — collisions, gates, jump clearance
    // and boundaries are untouched downstream rules.
    const launch = computeLaunch({
      angle: this.angle,
      handleHeight: this.handleHeight,
      charge: this.power,
      grass: this.grass,
      tamperStacks: this.tamper,
      style: this.style,
      tamperRoll: Math.random(),
      styleRoll: Math.random(),
    })
    const charge = Math.max(CONFIG.shot.minPower, Math.min(CONFIG.shot.maxPower, this.power))
    const verticalAngle = launch.launchRad
    const stacks = clampTamper(this.tamper)
    const spread = tamperSpread(stacks)
    const shotAngle = launch.shotAngle
    const powerMul = launch.powerMul
    const direction = new THREE.Vector3(launch.direction.x, 0, launch.direction.z).normalize()
    const launchVelocity = new THREE.Vector3(direction.x * launch.rollSpeed, launch.vy, direction.z * launch.rollSpeed).multiplyScalar(MALLET_STATS[kit.equipped].speed * Math.sqrt(3 / this.activeBall.weight))
    let shotNote = `${Math.round(charge * 100)}% power / ${Math.round(THREE.MathUtils.radToDeg(verticalAngle))}° launch / ${this.style.label}`
    if (kit.equipped !== 'default') shotNote += ` / ${MALLET_STATS[kit.equipped].label} mallet`
    if (stacks > 0) {
      shotNote += ` / TAMPER x${stacks}: +${Math.round((powerMul - 1) * 100)}% power, ±${Math.round(THREE.MathUtils.radToDeg(spread))}° spread`
      this.wobble = Math.min(1, this.wobble + stacks * 0.03)
    }
    if (this.style.physics.speedMul !== 1 || this.style.physics.extraSpreadRad > 0) {
      shotNote += ` / style ×${launch.styleSpeedMul.toFixed(2)}`
    }
    if (luck) {
      const result = this.resolveLuckshot(launchVelocity)
      if (this.strokeStart) this.strokeStart.luck = result === 'SUCCESS — clean contact' || result === 'CRITICAL HIT — lucky burst!'
      shotNote += ` / Luckshot ${result}`
    }
    // Save the shot record so B / REPLAY can play it again (F11).
    this.lastReplay = makeReplay(
      preShot,
      { angle: this.angle, handleHeight: this.handleHeight, power: charge, styleId: this.style.id },
      launchVelocity,
      shotNote,
      this.wobble,
    )
    // Swing first: the mallet strikes the ball at STRIKE_CONTACT_DELAY, and the
    // physics impulse is applied then so the hit lines up with the animation.
    this.pendingVelocity = launchVelocity
    if (this.tuesday) this.lastReplay = null
    this.pendingNote = shotNote
    const timing = styleTiming(this.style)
    this.strikeDuration = timing.duration
    this.strikeContactDelay = timing.contactDelay
    this.lastWindup = styleChargeWindup(this.style, charge)
    this.striking = true
    this.strikeTime = 0
    this.character.rotation.y = shotAngle
    this.tamper = 0
    this.updateHud()
  }

  private resolveLuckshot(target: THREE.Vector3): string {
    const d20 = 1 + Math.floor(Math.random() * 20)
    const d100 = 1 + Math.floor(Math.random() * 100)
    const chance = this.luckChance()
    this.d20El.textContent = String(d20)
    this.d100El.textContent = String(d100)
    let result = ''
    if (d20 === 20) {
      target.multiplyScalar(1.16)
      result = 'CRITICAL HIT — lucky burst!'
    } else if (d20 === 1) {
      target.multiplyScalar(0.72)
      this.wobble = Math.min(1, this.wobble + 0.1)
      this.resultEl.textContent = 'CRITICAL FAILURE — soft power, extra wobble.'
      result = 'CRITICAL FAILURE'
    } else if (d100 <= chance) {
      target.multiplyScalar(1.1)
      result = 'SUCCESS — clean contact'
    } else {
      target.applyAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 0.35)
      this.wobble = Math.min(1, this.wobble + 0.07)
      result = 'FAILURE — accidental sidespin'
    }
    this.resultEl.textContent = `d20 ${d20} / d100 ${d100} vs ${chance}% — ${result}`
    return result
  }

  /** Reset every player's ball to its start spot and give the course to player 0. */
  private resetBall(): void {
    this.cancelCharge()
    for (const [index, ball] of this.balls.entries()) {
      const spot = this.startSpot(index)
      ball.playing = index < this.partySize
      ball.mesh.visible = ball.playing
      ball.mesh.position.set(spot.x, groundY(spot.x, spot.z, this.course) + this.ballRadius(ball), spot.z)
      ball.velocity.set(0, 0, 0)
      ball.cleared = 0
      ball.hits = 0
      ball.eliminated = false
      ball.finished = false
      ball.sitOut = 0
      ball.moving = false
    }
    this.shotInMotion = false
    this.striking = false
    this.strikeTime = 0
    this.pendingVelocity = null
    this.touchingChoice = null
    this.winnerId = null
    this.undoSnapshot = null
    this.lastReplay = null
    this.strokeKind = 'shot'
    this.strokeStart = null
    this.equalContact = null
    this.bonusStrikes = 0
    this.consorta = null
    this.lavaLosses = []
    this.spentContactGates.clear()
    this.tuesdayStrikes.length = 0
    this.turns = 0
    this.piuha = 0
    this.pendingPiuha = 0
    this.won = false
    this.gates.forEach(gate => {
      gate.passed = false
      gate.material.color.setHex(0xffc857)
    })
    this.status.classList.remove('win')
    this.applyActivePlayer(0)
    if (this.partySize > 1) this.showHandoff(this.identity.playerId)
    else this.hideHandoff()
    this.updateHud()
  }

  private restart(): void {
    for (const event of this.parkEvents.values()) {
      event.scenery?.removeFromParent()
      event.fired = false
    }
    if (this.grassBeforeGeese !== null) this.grass = this.grassBeforeGeese
    this.grassBeforeGeese = null
    this.parkStatus.textContent = ''
    this.wrestling = null
    this.round = 1
    this.blockedWait = 0
    this.wrestlingTime = 0
    this.wrestlingPick = -1
    this.wrestlingAwaitingPick = false
    this.wrestlingStopAt = STAGE_INTRO_END
    this.wrestlingEnding = false
    this.hideLandmark()
    this.hideWrestlingStage()
    this.renderWrestling()
    for (const obstacle of this.obstacles) {
      if (obstacle.movable && obstacle.moved) {
        // Return movable obstacles are not auto-repositioned; reset the moved flag.
        obstacle.moved = false
      }
    }
    this.resetBall()
    this.savedRun = null
    if (!this.tuesday) clearSoloRun()
    this.syncContinueButton()
    this.event('Wembly reset. The bicycle remains sacred.')
    this.luckModal.classList.add('hidden')
    this.emitGameEvent('restart')
  }

  private step(dt: number): void {
    this.advanceWrestlingStage(dt)
    if (this.wrestling && !this.wrestling.ended && this.isPlayBlocked()) {
      // Blocked rounds are long-running, not deadlocks: they auto-advance.
      this.blockedWait += dt
      if (this.blockedWait >= WRESTLING.waitRoundSeconds) {
        this.blockedWait = 0
        this.round += 1
        this.wrestling = advanceRound(this.wrestling, this.round)
        this.afterWrestlingRound()
      }
    }
    if (this.charging) {
      this.chargeHeld += dt
      this.power = Math.min(CONFIG.shot.maxPower, this.chargeHeld / CONFIG.shot.chargeSeconds)
    }
    if (this.striking) {
      this.strikeTime += dt
      if (this.pendingVelocity && this.strikeTime >= this.strikeContactDelay) {
        // Contact: the mallet meets the ball — hand the computed impulse to physics.
        this.activeBall.velocity.copy(this.pendingVelocity)
        this.activeBall.moving = true
        this.pendingVelocity = null
        playSound('strike')
        this.shotInMotion = true
        this.shotElapsed = 0
        this.strokeKind = 'shot'
        this.event(this.pendingNote)
      }
      if (this.strikeTime >= this.strikeDuration) {
        this.striking = false
        this.strikeTime = 0
      }
    }
    this.updatePhysics(dt)
  }

  /**
   * One physics step for every moving ball. All balls respect the terrain,
   * island boundaries and obstacles, and balls knock each other.
   * The stroke ends when every ball is at rest.
   */
  private updatePhysics(dt: number): void {
    if (!this.shotInMotion) return
    this.shotElapsed += dt
    for (const ball of this.balls) {
      if (ball.playing && ball.moving) this.stepBall(ball, dt)
    }
    this.resolveBallContacts()
    for (const ball of this.balls) if (ball.playing && ball.moving) this.resolveLava(ball)
    let anyMoving = false
    for (const ball of this.balls) {
      if (!ball.playing || !ball.moving) continue
      this.resolveGateProgress(ball)
      if (this.won || !this.shotInMotion) return
      const speed = ball.velocity.length()
      const settled = speed < CONFIG.shot.settleSpeed && Math.abs(ball.velocity.y) < CONFIG.shot.settleSpeed
      const timedOut = this.shotElapsed > CONFIG.shot.settleElapsed && speed < CONFIG.shot.settleFastSpeed
      if (settled || timedOut) {
        ball.velocity.set(0, 0, 0)
        ball.moving = false
      } else {
        anyMoving = true
      }
    }
    // Let the swing finish before releasing input or handing off to another player.
    if (anyMoving || this.striking) return
    this.shotInMotion = false
    this.wobble = Math.max(wobbleBase[this.wobbleMode], this.wobble - 0.025)
    if (this.strokeKind === 'shot') {
      this.event(
        this.currentGate < this.gates.length ? 'Ball settled. Adjust the line for the next gate.' : 'Find the finishing stick for the direct hit.',
      )
    }
    const losses = this.lavaLosses.splice(0)
    if (this.advanceFinishedTurn()) return
    if (losses.length) {
      const remaining = this.balls.filter(ball => ball.playing && !ball.eliminated)
      if (!this.consorta && remaining.length <= 1) {
        this.completeMatch(remaining, `${losses.join(', ')} hit lava. No equipment damaged.`)
        return
      }
      if (this.activeBall.eliminated) {
        this.recordStrike(this.round++)
        this.endTurn()
        this.event(`${losses.join(', ')} hit lava and are out. No equipment damaged. ${this.won ? this.eventEl.textContent : this.turnLine()}`)
        return
      }
    }
    this.emitGameEvent('settle')
    this.onShotSettled()
    if (losses.length) this.event(`${losses.join(', ')} hit lava and are out. No equipment damaged. ${this.eventEl.textContent}`)
  }

  /** Terrain, boundary and obstacle physics for one moving ball. */
  private stepBall(ball: RuntimeBall, dt: number): void {
    const { course } = this
    const radius = this.ballRadius(ball)
    const p = ball.mesh.position
    const v = ball.velocity
    const onGround = p.y <= groundY(p.x, p.z, course) + radius + 0.04 && v.y <= 0.25
    if (!onGround || v.y > 0.2) {
      v.y -= CONFIG.player.gravity * -1 * dt
      p.addScaledVector(v, dt)
      const surface = groundY(p.x, p.z, course) + radius
      if (p.y <= surface) {
        p.y = surface
        v.y = Math.abs(v.y) > 0.75 ? -v.y * 0.34 : 0
      }
    } else {
      const eps = 0.08
      const dx = (groundY(p.x + eps, p.z, course) - groundY(p.x - eps, p.z, course)) / (2 * eps)
      const dz = (groundY(p.x, p.z + eps, course) - groundY(p.x, p.z - eps, course)) / (2 * eps)
      const g = Math.abs(CONFIG.player.gravity)
      v.x -= dx * g * 0.48 * dt
      v.z -= dz * g * 0.48 * dt
      v.multiplyScalar(Math.max(0, 1 - grassFriction[this.grass] * dt * 2.2))
      p.addScaledVector(v, dt)
      p.y = groundY(p.x, p.z, course) + radius
    }
    ball.mesh.rotation.x += v.z * dt * 2.6
    ball.mesh.rotation.z -= v.x * dt * 2.6
    if (!this.resolveLava(ball)) {
      this.resolveObstacles(ball)
      this.resolveLava(ball)
    }
  }

  /** Ball-vs-ball contact for every pair, at least one of them moving. */
  private resolveBallContacts(): void {
    for (let i = 0; i < this.balls.length; i += 1) {
      for (let j = i + 1; j < this.balls.length; j += 1) {
        const a = this.balls[i]
        const b = this.balls[j]
        if (!a.playing || !b.playing || a.finished || b.finished || a.eliminated || b.eliminated || (!a.moving && !b.moving)) continue
        const ap = a.mesh.position
        const bp = b.mesh.position
        // A ball flying over another ball does not touch it.
        const radiusA = this.ballRadius(a), radiusB = this.ballRadius(b)
        const dy = ap.y - bp.y
        if (Math.abs(dy) >= radiusA + radiusB) continue
        const closing = Math.hypot(a.velocity.x - b.velocity.x, a.velocity.z - b.velocity.z)
        const hit = resolveBallCollision(
          { position: { x: ap.x, z: ap.z }, velocity: { x: a.velocity.x, z: a.velocity.z } },
          { position: { x: bp.x, z: bp.z }, velocity: { x: b.velocity.x, z: b.velocity.z } },
          radiusA, TOUCHING.restitution,
          { radiusA: Math.sqrt((radiusA + radiusB) ** 2 - dy ** 2) - radiusB, radiusB, massA: a.weight, massB: b.weight },
        )
        if (!hit.hit) continue
        if (this.strokeKind === 'shot' && this.strokeStart && !this.equalContact && closing > .025 && a.cleared === b.cleared) {
          const rival = a === this.activeBall && a.moving ? b : b === this.activeBall && b.moving ? a : null
          if (rival && !rival.finished && this.canEarnContactBonus(this.activeBall.playerId, a.cleared)) {
            this.equalContact = { partnerId: rival.playerId, gates: a.cleared }
          }
        }
        ap.x = hit.a.position.x
        ap.z = hit.a.position.z
        bp.x = hit.b.position.x
        bp.z = hit.b.position.z
        ap.y = groundY(ap.x, ap.z, this.course) + radiusA
        bp.y = groundY(bp.x, bp.z, this.course) + radiusB
        a.velocity.x = hit.a.velocity.x
        a.velocity.z = hit.a.velocity.z
        b.velocity.x = hit.b.velocity.x
        b.velocity.z = hit.b.velocity.z
        if (Math.hypot(hit.a.velocity.x, hit.a.velocity.z) > CONFIG.shot.settleSpeed) a.moving = true
        if (Math.hypot(hit.b.velocity.x, hit.b.velocity.z) > CONFIG.shot.settleSpeed) b.moving = true
        if (closing > 0.25) {
          this.event(`${this.playerName(a.playerId)}'s ball touches ${this.playerName(b.playerId)}'s ball.`)
          if (this.shotElapsed - this.lastContactSoundAt > 0.15) {
            this.lastContactSoundAt = this.shotElapsed
            playSound('contact')
          }
        }
      }
    }
  }

  private resolveLava(ball: RuntimeBall): boolean {
    const { x, z } = ball.mesh.position
    const r = this.ballRadius(ball)
    if (Math.abs(x) + r < this.course.bounds.width / 2 && Math.abs(z) + r < this.course.bounds.depth / 2) return false
    ball.eliminated = true
    ball.mesh.visible = false
    ball.moving = false
    ball.velocity.set(0, 0, 0)
    this.undoSnapshot = null
    this.lastReplay = null
    this.lavaLosses.push(this.playerName(ball.playerId))
    return true
  }

  private resolveObstacles(ball: RuntimeBall): void {
    const radius = this.ballRadius(ball)
    const p = ball.mesh.position
    const v = ball.velocity
    for (const obstacle of this.obstacles) {
      const hit = resolveObstacle(
        { position: { x: p.x, y: p.y, z: p.z }, velocity: { x: v.x, y: v.y, z: v.z } },
        {
          position: { ...obstacle.mesh.position },
          radius: obstacle.radius,
          movable: obstacle.movable,
          moved: obstacle.moved,
          sacred: obstacle.sacred,
          kind: obstacle.kind,
          clearance: obstacle.clearance,
        },
        radius,
      )
      if (!hit.hit) continue
      p.set(hit.position.x, hit.position.y, hit.position.z)
      v.set(hit.velocity.x, hit.velocity.y, hit.velocity.z)
      if (hit.obstacle.x !== obstacle.mesh.position.x || hit.obstacle.z !== obstacle.mesh.position.z) {
        obstacle.mesh.position.set(hit.obstacle.x, hit.obstacle.y, hit.obstacle.z)
        obstacle.mesh.position.y = groundY(hit.obstacle.x, hit.obstacle.z, this.course)
      }
      obstacle.moved = hit.moved
      if (hit.wobbleDelta > 0) this.wobble = Math.min(1, this.wobble + hit.wobbleDelta)
      if (hit.message) this.event(hit.message)
    }
  }

  /** Gate + finish progress for a moving ball (each player keeps their own count). */
  private resolveGateProgress(ball: RuntimeBall): void {
    if (ball.finished) return
    const p = ball.mesh.position
    const gate = this.gates[ball.cleared]
    if (gate && Math.hypot(p.x - gate.center.x, p.z - gate.center.z) < gate.width * 0.58) {
      ball.cleared += 1
      if (ball === this.activeBall) {
        gate.passed = true
        gate.material.color.setHex(0x71e39a)
        this.wobble = Math.max(wobbleBase[this.wobbleMode], this.wobble - 0.06)
        const piuha = earnedCurrency(
          ball.playerId,
          GATE_PIUHA_REWARD,
          this.grass,
          isInGrassArea(p.x, p.z, this.course.bounds),
        )
        this.piuha += piuha
        this.pendingPiuha += piuha
        this.event(`${gate.label} CLEARED — bonus hit earned. +${piuha} piuha.`)
      } else {
        this.event(`${this.playerName(ball.playerId)}'s ball clears ${gate.label}.`)
      }
      this.updateHud()
    }
    if (ball.cleared >= this.gates.length && Math.hypot(p.x - this.finish.x, p.z - this.finish.z) < 1 &&
      p.y <= groundY(p.x, p.z, this.course) + this.ballRadius(ball) + 1) this.finishBall(ball)
  }

  private finishBall(ball: RuntimeBall): void {
    if (this.won || ball.finished) return
    ball.finished = true
    ball.moving = false
    ball.velocity.set(0, 0, 0)
    if (!this.consorta) {
      this.consorta = this.balls.slice(0, this.partySize).flatMap((b, i) =>
        i > this.activeIndex && !b.eliminated && !b.finished ? [i] : [])
    }
    this.undoSnapshot = null
    this.lastReplay = null
  }

  private advanceFinishedTurn(): boolean {
    if (!this.activeBall.finished) return false
    this.recordStrike(this.round++)
    this.endTurn()
    return true
  }

  private completeMatch(candidates: RuntimeBall[], prefix = ''): void {
    const ranked = [...candidates].sort((a, b) => a.hits - b.hits)
    const winner = ranked[0] && ranked[0].hits !== ranked[1]?.hits ? ranked[0] : null
    this.won = true
    this.winnerId = winner?.playerId ?? null
    this.shotInMotion = false
    this.hideHandoff()
    if (winner) this.tuesdayWins.set(winner.playerId, (this.tuesdayWins.get(winner.playerId) ?? 0) + 1)
    const result = winner ? `${this.playerName(winner.playerId)} wins with ${winner.hits} hits.`
      : ranked.length ? `Tie at ${ranked[0].hits} hits — no outright winner.` : 'No winner.'
    this.event(`${prefix} ${result}`.trim())
    this.status.textContent = 'COURSE COMPLETE'
    this.status.classList.add('win')
    if (!this.tuesday) clearSoloRun()
    this.savedRun = null
    this.syncContinueButton()
    this.updateHud()
    this.emitGameEvent('win')
  }

  private updateAim(): void {
    const start = this.ball.position.clone().setY(this.ball.position.y + 0.04)
    const jitter = this.shotInMotion || this.striking ? 0 : this.wobbleMode === 'Sober' ? 0 : Math.sin(performance.now() * 0.002) * this.wobble * 0.05
    const direction = new THREE.Vector3(Math.sin(this.angle + jitter), 0, Math.cos(this.angle + jitter)).normalize()
    const aimLength = 2.5 + this.power * 4
    const end = start.clone().add(direction.clone().multiplyScalar(aimLength))
    this.aimLine.geometry.setFromPoints([start, end])
    this.aimArrow.position.copy(end)
    this.aimArrow.position.y = groundY(end.x, end.z, this.course) + 0.12
    this.aimArrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction)
    const aiming = !this.shotInMotion && !this.won && !this.striking && !this.touchingChoice
    this.aimLine.visible = aiming
    this.aimArrow.visible = aiming
  }

  /** Position the striker beside the ball, wind up / swing the mallet. */
  private updateStriker(delta: number): void {
    // Walk back to the ball between shots; stay planted through the swing.
    if (!this.shotInMotion) {
      const stand = strikerPosition(this.ball.position.x, this.ball.position.z, this.angle, styleStance(this.style))
      const targetY = groundY(stand.x, stand.z, this.course)
      const dx = stand.x - this.character.position.x
      const dz = stand.z - this.character.position.z
      const distance = Math.hypot(dx, dz)
      const step = Math.min(distance, STRIKER_APPROACH_SPEED * delta)
      if (distance > 1e-4) {
        this.character.position.x += (dx / distance) * step
        this.character.position.z += (dz / distance) * step
      }
      this.character.position.y = targetY
    }
    if (!this.shotInMotion && !this.striking) this.character.rotation.y = this.angle
    if (!this.mallet) return
    const swingT = this.striking ? this.strikeTime / this.strikeDuration : 0
    const target = this.striking
      ? styleSwingRotation(this.style, swingT, this.lastWindup)
      : this.charging
        ? styleChargeWindup(this.style, this.power)
        : 0
    this.mallet.rotation.x += (target - this.mallet.rotation.x) * Math.min(1, delta * 22)
    // Bounded lateral whip (B10): 0 for every style except the exaggerated one.
    const rollTarget = this.striking ? styleLateralRoll(this.style, swingT) : 0
    this.mallet.rotation.z += (rollTarget - this.mallet.rotation.z) * Math.min(1, delta * 22)
  }

  /** Launch vector + ballistic preview arc, toggled with V / the HUD button. */
  private updateVectors(): void {
    const aiming = !this.shotInMotion && !this.won && !this.striking && !this.touchingChoice
    this.vectorGroup.visible = this.vectorsOn && aiming
    if (!this.vectorGroup.visible) return
    const start = this.ball.position.clone()
    const launch = launchAngleRad(this.handleHeight)
    const direction = new THREE.Vector3(Math.sin(this.angle), 0, Math.cos(this.angle)).normalize()
    const vectorLength = 2.2 + this.power * 2.6
    const end = start
      .clone()
      .addScaledVector(direction, Math.cos(launch) * vectorLength)
      .setY(start.y + Math.sin(launch) * vectorLength)
    this.launchLine.geometry.setFromPoints([start, end])
    this.launchArrow.position.copy(end)
    this.launchArrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.clone().sub(start).normalize())
    // Ballistic preview from the ball's rest surface, using the same launch math as the shot.
    const surfaceY = groundY(start.x, start.z, this.course) + this.ballRadius(this.activeBall)
    const speed = previewSpeed(Math.max(this.power, CONFIG.shot.minPower), CONFIG.shot.baseSpeed, CONFIG.shot.speedPerPower) * MALLET_STATS[this.kitFor(this.identity.playerId).equipped].speed * Math.sqrt(3 / this.activeBall.weight)
    const arc = trajectoryPoints({ speed, launchRad: launch, gravity: CONFIG.player.gravity })
    const points = arc.map(
      point => new THREE.Vector3(start.x + direction.x * point.x, surfaceY + point.y, start.z + direction.z * point.x),
    )
    const usable = points.length > 1 ? points : [start, start]
    this.trajectoryLine.geometry.setFromPoints(usable)
    this.trajectoryLine.geometry.setDrawRange(0, usable.length)
    this.trajectoryLine.computeLineDistances()
    // Degree label at the vector tip, rebuilt only when the integer degree changes.
    const deg = Math.round(THREE.MathUtils.radToDeg(launch))
    if (deg !== this.elevLabelDeg) {
      if (this.elevLabel) {
        this.vectorGroup.remove(this.elevLabel)
        this.elevLabel.material.map?.dispose()
        this.elevLabel.material.dispose()
      }
      this.elevLabel = makeTextSprite(`${deg}°`, '#8be8af')
      this.elevLabel.scale.set(1.4, 0.35, 1)
      this.vectorGroup.add(this.elevLabel)
      this.elevLabelDeg = deg
    }
    if (this.elevLabel) this.elevLabel.position.copy(end).add(new THREE.Vector3(0, 0.45, 0))
  }

  private toggleVectors(): void {
    this.vectorsOn = !this.vectorsOn
    this.event(this.vectorsOn ? 'Elevation vectors ON — launch line + trajectory preview.' : 'Elevation vectors OFF.')
    this.vectorsBtn.textContent = this.vectorsOn ? 'ELEVATION VECTORS: ON' : 'ELEVATION VECTORS: OFF'
    this.updateHud()
  }

  /** Player camera normally; frames the wrestling stage while the event runs. */
  private updateCamera(delta: number): void {
    const w = this.wrestling
    const stage = this.wrestlingStage
    if (stage && w && stage.group.visible && this.wrestlingCamOn && !reducedMotionOn()) {
      const shot = cameraFor(WRESTLING_SPECTACLE_ID, this.wrestlingTime)
      const base = stage.group.position
      // The stage is turned half around, so local (x, z) maps to world (-x, -z).
      this.camShotPos.set(base.x - shot.position[0], base.y + shot.position[1], base.z - shot.position[2])
      this.camShotTarget.set(base.x - shot.target[0], base.y + shot.target[1], base.z - shot.target[2])
      if (this.wrestlingCamBlend === 0) {
        this.camFromPos.copy(this.camera.position)
        this.camFromTarget.copy(this.rig.focus(this.ball.position))
      }
      this.wrestlingCamBlend = Math.min(1, this.wrestlingCamBlend + delta / 0.8)
      const b = this.wrestlingCamBlend
      const e = b * b * (3 - 2 * b)
      this.camera.position.copy(this.camFromPos).lerp(this.camShotPos, e)
      this.camLook.copy(this.camFromTarget).lerp(this.camShotTarget, e)
      this.camera.lookAt(this.camLook)
      return
    }
    this.wrestlingCamBlend = 0
    const target = this.ball.position
    this.camera.position.copy(this.rig.position(target))
    this.camera.lookAt(this.rig.focus(target))
  }

  private addTamper(): void {
    if (this.won || this.shotInMotion || this.striking) return
    this.tamper = clampTamper(this.tamper + 1)
    this.event(`TAMPER x${this.tamper} — grass pressed down: more power, wider spread.`)
    this.updateHud()
  }

  private updateMarker(): void {
    for (let i = 0; i < this.gates.length; i += 1) {
      const g = this.gates[i]
      if (i === this.currentGate && !this.won) {
        const pulse = 0.5 + Math.sin(performance.now() * 0.005) * 0.4
        g.material.emissive.setHex(0x9ad9ff)
        g.material.emissiveIntensity = pulse
      } else {
        g.material.emissive.setHex(0x000000)
      }
    }
    if (this.won) {
      this.nextMarker.group.visible = false
      return
    }
    const gate = this.gates[this.currentGate]
    const point = gate ? gate.center : this.finish
    const pulse = 1 + Math.sin(performance.now() * 0.005) * 0.15
    this.nextMarker.group.visible = true
    this.nextMarker.group.position.set(point.x, groundY(point.x, point.z, this.course) + 3.6, point.z)
    this.nextMarker.group.scale.setScalar(pulse)
  }

  /** Party scoreboard: name, gates passed, medicating sit-out and current turn. */
  private renderScoreboard(): void {
    const party = this.partySize > 1
    this.scoreboardEl.classList.toggle('hidden', !party)
    if (!party) {
      this.scoreRowsEl.innerHTML = ''
      return
    }
    this.scoreRowsEl.innerHTML = this.balls
      .slice(0, this.partySize)
      .map(ball => {
        const player = ROSTER.find(p => p.id === ball.playerId)
        const turn = ball.playerId === this.identity.playerId
        const medicating = ball.sitOut > 0
        const tags =
          (turn ? '<em class="turn">TURN</em>' : '') +
          (ball.eliminated ? '<em class="medic">LAVA OUT</em>' : '') +
          (medicating ? '<em class="medic" title="Urgent medicating: misses the next turn">MEDICATING</em>' : '')
        const colour = cssColor(playerColor(ball.playerId, colourMode()))
        return `<li class="score-row${turn ? ' active' : ''}" data-player-id="${ball.playerId}" data-turn="${turn}" data-medicating="${medicating}" style="--player:${colour}"><span class="score-dot"></span><span class="score-name">${player?.name ?? ball.playerId}</span><span class="score-gates" title="Gates passed">${Math.min(ball.cleared, this.gates.length)} / ${this.gates.length} · ${ball.hits} hits</span>${tags}</li>`
      })
      .join('')
  }

  private updateHud(): void {
    const sig =
      this.partySize > 1
        ? [this.partySize, this.identity.playerId, ...this.balls.slice(0, this.partySize).map(b => `${b.cleared},${b.finished},${b.sitOut}`)].join('|')
        : 'solo'
    if (sig !== this.scoreSig) {
      this.scoreSig = sig
      this.renderScoreboard()
    }
    $<HTMLButtonElement>('drop-ball').disabled = !this.canDropBall()
    for (const stat of ['size', 'weight'] as const) {
      const select = $<HTMLSelectElement>(`ball-${stat}`)
      select.disabled = !this.canDropBall() || this.activeBall.hits > 0
      if (select.value !== String(this.activeBall[stat])) select.value = String(this.activeBall[stat])
    }
    $('contact-actions').classList.toggle('hidden', !this.touchingChoice)
    const strikeBoardSig = [this.tuesday, this.partySize, this.tuesdayStrikes.length, ...this.tuesdayWins.values()].join('|')
    if (strikeBoardSig !== this.strikeBoardSig) {
      this.strikeBoardSig = strikeBoardSig
      $('tuesday-board').classList.remove('hidden')
      $('strike-board-title').textContent = this.tuesday ? 'TRICKSHOTS TUESDAY' : 'STRIKE LEADERBOARD'
      const { rows, crown, thirdEye } = trickshotStandings(this.tuesdayStrikes, this.tuesdayWins, this.balls.slice(0, this.partySize).map(b => b.playerId))
      const last = this.tuesdayStrikes[this.tuesdayStrikes.length - 1]
      $('tuesday-last').textContent = last ? `Round ${last.round} strike: ${this.playerName(last.playerId)} · ${last.points} pts` : 'No strikes recorded yet.'
      $('strike-history').replaceChildren(...this.tuesdayStrikes.map(strike => {
        const item = document.createElement('li')
        item.textContent = `Round ${strike.round}: ${this.playerName(strike.playerId)} · ${strike.points} pts`
        return item
      }))
      $('tuesday-leaders').textContent = rows.map(row => `${this.playerName(row.id)}: ${row.points} pts, ${row.wins} wins${row.id === crown ? ' [CARDBOARD CROWN]' : ''}${row.id === thirdEye?.playerId ? ' [THIRD EYE]' : ''}`).join(' · ')
    }
    this.turnsEl.textContent = String(this.turns)
    this.partyBtn.textContent = partyHint(this.partySize, keyLabel(boundKey('party')), touchControlsShown())
    this.gateEl.textContent = this.currentGate < this.gates.length ? `${this.currentGate + 1} / ${this.gates.length}` : 'FINISH'
    this.grassEl.textContent = this.grass
    this.wobbleEl.textContent = `${this.wobbleMode} · ${Math.round(this.wobble * 100)}%`
    this.angleEl.textContent = `${Math.round(THREE.MathUtils.radToDeg(this.angle))}°`
    this.heightEl.textContent = `${this.handleHeight.toFixed(2)} m`
    this.launchEl.textContent = `${Math.round(THREE.MathUtils.radToDeg(launchAngleRad(this.handleHeight)))}°`
    this.luckshotBtn.disabled = this.shotInputCovered() || this.charging || this.shotInMotion || this.striking || this.won || this.isPlayBlocked()
    this.luckshotBtn.setAttribute('aria-pressed', String(this.skillshotArmed))
    const kit = this.kitFor(this.identity.playerId)
    const canUseWorkshop = this.canDropBall()
    this.malletSelect.disabled = !canUseWorkshop
    if (this.malletSelect.value !== kit.equipped) this.malletSelect.value = kit.equipped
    this.malletSelect.options[1].disabled = !kit.special
    this.malletSelect.options[2].disabled = !kit.tuned
    this.malletRepair.disabled = !canUseWorkshop || !kit.carpenter || !kit.scrap || kit.tuned
    const kitText = `${kit.carpenter ? 'Carpenter unlocked' : 'Carpenter locked'} · ${kit.special ? 'Special available' : 'Special destroyed'}${kit.scrap ? ' · Broken wood saved' : ''}`
    if (this.malletStatus.textContent !== kitText) this.malletStatus.textContent = kitText
    const risk = this.charging ? Math.round(100 * malletBreakRisk(this.chargeHeld, kit.equipped)) : 0
    const riskText = risk ? `OVERCHARGE · ${risk}% break risk` : ''
    if (this.malletRisk.textContent !== riskText) this.malletRisk.textContent = riskText
    this.powerFill.classList.toggle('overcharged', risk > 0)
    this.powerFill.style.width = `${this.power * 100}%`
    this.tamperFill.style.width = `${(clampTamper(this.tamper) / TAMPER.max) * 100}%`
    this.tamperCount.textContent = `x${clampTamper(this.tamper)}`
    if (this.undoBtn) this.undoBtn.disabled = !this.canUndo()
    const replayReady = this.canReplay()
    if (this.replayBtn) this.replayBtn.classList.toggle('hidden', !replayReady)
    if (this.saveHighlightBtn) this.saveHighlightBtn.classList.toggle('hidden', !replayReady)
    if (this.openHighlightsBtn) this.openHighlightsBtn.classList.toggle('hidden', this.highlights.length === 0)
    if (!this.won) {
      this.status.textContent = this.handoff
        ? 'HANDOFF'
        : this.shotInMotion
        ? 'BALL IN PLAY'
        : this.striking
          ? 'STRIKE'
          : this.charging
            ? 'CHARGING'
            : this.touchingChoice
              ? TOUCHING.ruleName
              : this.isPlayBlocked()
                ? this.wrestling?.waitPassed
                  ? 'FIELD WAITS'
                  : 'PLAYER DQ'
                : 'AIMING'
    }
  }

  /** Every event line in order (capped) — transient lines (shot notes at
   *  contact) can be overwritten within the same frame, so smokes read the
   *  history instead of racing the visible text. */
  readonly eventLog: string[] = []
  private event(message: string): void {
    this.eventEl.textContent = message
    this.eventLog.push(message)
    if (this.eventLog.length > 200) this.eventLog.shift()
  }

  private renderFrame(delta: number): void {
    const now = performance.now()
    if (this.lastFrameAt > 0) this.frameWindow.push(now - this.lastFrameAt)
    this.lastFrameAt = now
    this.updateMmaMike(delta)
    this.updateAim()
    this.updateVectors()
    this.updateStriker(delta)
    this.updateMarker()
    this.updateCamera(delta)
    this.updateHud()
    this.renderer.render(this.scene, this.camera)
  }

  /** MMA-Mike hops and does air-karate moves while he waits on the bench.
   *  When it is his turn the pose relaxes to neutral so the swing stays clean. */
  private updateMmaMike(delta: number): void {
    this.karateTime += delta
    const actor = this.actors.get(MMA_MIKE_ID)
    const karate = actor?.userData.karate as
      | { torso: THREE.Group; legL: THREE.Group; legR: THREE.Group; armL: THREE.Group; armR: THREE.Group }
      | undefined
    if (!actor || !karate) return
    const pose = actor === this.character ? null : airKaratePose(this.karateTime)
    const targets = pose
      ? { torso: pose.torso, legL: pose.legL, legR: pose.legR, armL: pose.armL, armR: pose.armR }
      : { torso: 0, legL: 0, legR: 0, armL: 0, armR: 0 }
    const blend = Math.min(1, delta * 10)
    for (const key of ['torso', 'legL', 'legR', 'armL', 'armR'] as const) {
      karate[key].rotation.x += (targets[key] - karate[key].rotation.x) * blend
    }
    if (pose) {
      const home = actor.userData.bench as { x: number; z: number } | undefined
      const baseY = home ? groundY(home.x, home.z, this.course) : actor.position.y
      actor.position.y = baseY + pose.hop
    }
  }

  private resize(): void {
    const width = window.innerWidth
    const height = window.innerHeight
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }
}
