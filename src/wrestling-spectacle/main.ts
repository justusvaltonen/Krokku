import './spectacle.css'
import * as THREE from 'three'
import { makeMaterial, makeTextSprite } from '../game/render'
import { createWrestler, shadowed } from './puppet'
import {
  SPECTACLE_IDS,
  SPECTACLE_VERSIONS,
  applySpectacle,
  beatAt,
  cameraFor,
  getSpectacleVersion,
} from './variants'
import type { RigPair, SpectacleEffects, SpectacleId, SpectacleVersion } from './variants'

type Look = {
  background: number
  fog: number
  fogNear: number
  fogFar: number
  hemiSky: number
  hemiGround: number
  hemi: number
  sun: number
  sunColor: number
  sunPos: [number, number, number]
  spotlight: number
  ground: number
  ring: number
}

const LOOKS: Record<SpectacleId, Look> = {
  classic: {
    background: 0xd7a26e,
    fog: 0xe0b07a,
    fogNear: 20,
    fogFar: 55,
    hemiSky: 0xffe6bb,
    hemiGround: 0x385447,
    hemi: 2.1,
    sun: 3.0,
    sunColor: 0xfff2cf,
    sunPos: [-8, 14, 9],
    spotlight: 0,
    ground: 0x6f9b52,
    ring: 0.58,
  },
  sprinkle: {
    background: 0xa9cfc2,
    fog: 0xb7d9cc,
    fogNear: 18,
    fogFar: 48,
    hemiSky: 0xf2ffe8,
    hemiGround: 0x405b3c,
    hemi: 2.3,
    sun: 3.2,
    sunColor: 0xfff7db,
    sunPos: [6, 14, 8],
    spotlight: 0,
    ground: 0x78a95b,
    ring: 0.35,
  },
  grudge: {
    background: 0x2b2036,
    fog: 0x34263f,
    fogNear: 14,
    fogFar: 38,
    hemiSky: 0x8f7fc0,
    hemiGround: 0x221a22,
    hemi: 0.75,
    sun: 1.2,
    sunColor: 0xff9b5e,
    sunPos: [-7, 10, -2],
    spotlight: 320,
    ground: 0x3f5341,
    ring: 0.52,
  },
  forgotten: {
    background: 0xe3b27c,
    fog: 0xe8bd8c,
    fogNear: 20,
    fogFar: 55,
    hemiSky: 0xfff0cc,
    hemiGround: 0x3a5446,
    hemi: 2.15,
    sun: 3.2,
    sunColor: 0xffe9bf,
    sunPos: [7, 13, 10],
    spotlight: 0,
    ground: 0x6e9a51,
    ring: 0.58,
  },
  finishers: {
    background: 0x9fc6d8,
    fog: 0xafd2e0,
    fogNear: 20,
    fogFar: 55,
    hemiSky: 0xf4fbff,
    hemiGround: 0x3b5648,
    hemi: 2.2,
    sun: 3.1,
    sunColor: 0xfff4d6,
    sunPos: [-6, 14, 8],
    spotlight: 0,
    ground: 0x74a35a,
    ring: 0.62,
  },
}

function createBigTreeProp(): THREE.Group {
  const group = new THREE.Group()
  group.position.set(0, 0, -3.2)
  group.scale.setScalar(0.95)

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.66, 3.25, 12), makeMaterial(0x6f4a2e, 0.9))
  trunk.position.y = 1.625
  group.add(trunk)
  for (const [angle, radius] of [
    [0.4, 0.32],
    [2.5, 0.28],
    [4.7, 0.3],
  ] as const) {
    const root = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 0.6, 8), makeMaterial(0x6f4a2e, 0.9))
    root.position.set(Math.cos(angle) * 0.65, 0.18, Math.sin(angle) * 0.65)
    root.rotation.z = Math.cos(angle) * radius
    root.rotation.x = -Math.sin(angle) * radius
    group.add(root)
  }

  const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(2.05, 1), makeMaterial(0x3f7d3a, 0.9))
  canopy.position.set(0, 4.55, 0)
  group.add(canopy)
  const canopyLeft = new THREE.Mesh(new THREE.IcosahedronGeometry(1.3, 1), makeMaterial(0x4b8c43, 0.9))
  canopyLeft.position.set(-1.15, 3.9, -0.15)
  group.add(canopyLeft)
  const canopyRight = new THREE.Mesh(new THREE.IcosahedronGeometry(1.36, 1), makeMaterial(0x356b32, 0.9))
  canopyRight.position.set(1.2, 4.1, 0.1)
  group.add(canopyRight)
  const canopyTop = new THREE.Mesh(new THREE.IcosahedronGeometry(1.12, 1), makeMaterial(0x4f9347, 0.9))
  canopyTop.position.set(-0.2, 5.45, -0.25)
  group.add(canopyTop)

  const sign = makeTextSprite('THE BIG TREE', '#ffd35c')
  sign.position.set(0, 2.3, 0.74)
  sign.scale.set(2.35, 0.6, 1)
  group.add(sign)

  shadowed(group)
  group.traverse(node => {
    if (node instanceof THREE.Sprite) node.castShadow = false
  })
  return group
}

function createBunting(): THREE.Group {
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

function createFlowers(): THREE.Group {
  const group = new THREE.Group()
  const stemMat = makeMaterial(0x4c7f3d, 0.9)
  const centerMat = makeMaterial(0xffd35c, 0.6)
  const spots: [number, number, number][] = [
    [-4.2, -1.4, 0xffd35c],
    [-3.9, 1.8, 0xf1785f],
    [4.1, -1.5, 0xfff5d4],
    [4.4, 1.5, 0xffd35c],
    [-2.6, -2.5, 0x8be8af],
    [2.4, -2.6, 0xf1785f],
    [-4.9, 0.4, 0xfff5d4],
    [4.9, 0.6, 0xffd35c],
    [0.4, 3.5, 0xf1785f],
  ]
  for (const [x, z, color] of spots) {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.34, 6), stemMat)
    stem.position.set(x, 0.17, z)
    group.add(stem)
    for (let p = 0; p < 5; p += 1) {
      const angle = (p / 5) * Math.PI * 2
      const petal = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), makeMaterial(color, 0.7))
      petal.position.set(x + Math.cos(angle) * 0.085, 0.39, z + Math.sin(angle) * 0.085)
      group.add(petal)
    }
    const center = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), centerMat)
    center.position.set(x, 0.4, z)
    group.add(center)
  }
  const puddle = new THREE.Mesh(
    new THREE.CircleGeometry(0.95, 24),
    new THREE.MeshBasicMaterial({ color: 0x7bc7d9, transparent: true, opacity: 0.38, depthWrite: false }),
  )
  puddle.rotation.x = -Math.PI / 2
  puddle.position.set(1.9, 0.025, -1.25)
  puddle.scale.set(1.35, 0.75, 1)
  group.add(puddle)
  shadowed(group)
  return group
}

function createTorches(): { group: THREE.Group; lights: THREE.PointLight[] } {
  const group = new THREE.Group()
  const lights: THREE.PointLight[] = []
  const poleMat = makeMaterial(0x3d2a22, 0.9)
  const flameMat = new THREE.MeshStandardMaterial({
    color: 0xff8a2a,
    emissive: 0xff4d00,
    emissiveIntensity: 2.4,
    roughness: 0.5,
  })
  for (const side of [-1, 1]) {
    const x = side * 4.9
    const z = -1.3
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.1, 2.45, 8), poleMat)
    pole.position.set(x, 1.22, z)
    group.add(pole)
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.14, 0.22, 10), poleMat)
    bowl.position.set(x, 2.48, z)
    group.add(bowl)
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.5, 8), flameMat)
    flame.position.set(x, 2.82, z)
    group.add(flame)
    const light = new THREE.PointLight(0xff9a52, 0, 10, 2)
    light.position.set(x, 2.95, z)
    group.add(light)
    lights.push(light)
  }
  shadowed(group)
  return { group, lights }
}

function createCornerPost(): THREE.Group {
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

function createShrubs(): THREE.Group {
  const group = new THREE.Group()
  const positions: [number, number, number][] = [
    [-9, -7.5, 1.7],
    [-5.6, -8.2, 1.3],
    [5.8, -8.4, 1.5],
    [9.4, -7.2, 1.8],
    [-11, -5.2, 1.2],
    [11.2, -5.0, 1.3],
  ]
  positions.forEach(([x, z, scale], index) => {
    const shrub = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.3, 1),
      makeMaterial(index % 2 === 0 ? 0x355f36 : 0x3f6f3e, 0.95),
    )
    shrub.position.set(x, 0.55, z)
    shrub.scale.set(scale, scale * 0.75, scale)
    group.add(shrub)
  })
  shadowed(group)
  return group
}

// --- Renderer, scene and camera --------------------------------------------

const canvas = document.getElementById('spectacle') as HTMLCanvasElement
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.12

const scene = new THREE.Scene()
scene.fog = new THREE.Fog(0xe0b07a, 20, 55)
scene.background = new THREE.Color(0xd7a26e)

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 140)

const hemi = new THREE.HemisphereLight(0xffe6bb, 0x385447, 2.1)
scene.add(hemi)

const sun = new THREE.DirectionalLight(0xfff2cf, 3.0)
sun.position.set(-8, 14, 9)
sun.castShadow = true
sun.shadow.mapSize.set(1024, 1024)
sun.shadow.camera.near = 1
sun.shadow.camera.far = 45
sun.shadow.camera.left = -12
sun.shadow.camera.right = 12
sun.shadow.camera.top = 12
sun.shadow.camera.bottom = -12
scene.add(sun)

const spotlight = new THREE.SpotLight(0xffd9a8, 0, 30, 0.58, 0.55, 1.4)
spotlight.position.set(0, 11, 4)
spotlight.target.position.set(0, 1, -0.6)
spotlight.castShadow = true
spotlight.shadow.mapSize.set(1024, 1024)
scene.add(spotlight)
scene.add(spotlight.target)

const groundMaterial = new THREE.MeshStandardMaterial({ color: 0x6f9b52, roughness: 0.96 })
const ground = new THREE.Mesh(new THREE.PlaneGeometry(85, 85), groundMaterial)
ground.rotation.x = -Math.PI / 2
ground.receiveShadow = true
scene.add(ground)

const ringMaterial = new THREE.MeshBasicMaterial({
  color: 0xfff3c4,
  transparent: true,
  opacity: 0.58,
  depthWrite: false,
})
const ring = new THREE.Mesh(new THREE.RingGeometry(3.35, 3.45, 72), ringMaterial)
ring.rotation.x = -Math.PI / 2
ring.position.set(0, 0.02, 0.1)
scene.add(ring)

const tree = createBigTreeProp()
scene.add(tree)
scene.add(createShrubs())

const classicProps = createBunting()
scene.add(classicProps)
const sprinkleProps = createFlowers()
scene.add(sprinkleProps)
const { group: grudgeProps, lights: torchLights } = createTorches()
scene.add(grudgeProps)
const forgottenProps = createCornerPost()
scene.add(forgottenProps)

const ukko = createWrestler('ukko')
const hippy = createWrestler('garden-hippy')
scene.add(ukko.root)
scene.add(hippy.root)
const rigs: RigPair = { ukko, hippy }

// --- Stage effects ---------------------------------------------------------

const dustMaterial = () => new THREE.MeshBasicMaterial({ color: 0xe9d6a8, transparent: true, opacity: 0, depthWrite: false })
const dustGeo = new THREE.IcosahedronGeometry(0.32, 0)
const dust: THREE.Mesh[] = []
for (let i = 0; i < 9; i += 1) {
  const mesh = new THREE.Mesh(dustGeo, dustMaterial())
  mesh.visible = false
  mesh.renderOrder = 2
  scene.add(mesh)
  dust.push(mesh)
}

const dropletGeo = new THREE.SphereGeometry(1, 8, 6)
const dropletMaterial = new THREE.MeshBasicMaterial({
  color: 0xa8e8ff,
  transparent: true,
  opacity: 0.82,
  depthWrite: false,
})
const droplets: THREE.Mesh[] = []
for (let i = 0; i < 24; i += 1) {
  const mesh = new THREE.Mesh(dropletGeo, dropletMaterial)
  mesh.visible = false
  mesh.renderOrder = 2
  scene.add(mesh)
  droplets.push(mesh)
}

const shockwaveMaterial = new THREE.MeshBasicMaterial({
  color: 0xffd35c,
  transparent: true,
  opacity: 0,
  side: THREE.DoubleSide,
  depthWrite: false,
})
const shockwaveGeo = new THREE.RingGeometry(0.62, 0.82, 48)
shockwaveGeo.rotateX(-Math.PI / 2)
const shockwave = new THREE.Mesh(shockwaveGeo, shockwaveMaterial)
shockwave.visible = false
shockwave.renderOrder = 1
scene.add(shockwave)

const confettiCount = 96
const confettiPositions = new Float32Array(confettiCount * 3)
const confettiColors = new Float32Array(confettiCount * 3)
const confettiPalette = [0xffd35c, 0xf1785f, 0x8be8af, 0xfff5d4]
for (let i = 0; i < confettiCount; i += 1) {
  const color = new THREE.Color(confettiPalette[i % confettiPalette.length])
  confettiColors[i * 3] = color.r
  confettiColors[i * 3 + 1] = color.g
  confettiColors[i * 3 + 2] = color.b
}
const confettiGeometry = new THREE.BufferGeometry()
confettiGeometry.setAttribute('position', new THREE.BufferAttribute(confettiPositions, 3))
confettiGeometry.setAttribute('color', new THREE.BufferAttribute(confettiColors, 3))
const confetti = new THREE.Points(
  confettiGeometry,
  new THREE.PointsMaterial({
    size: 0.16,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  }),
)
confetti.frustumCulled = false
confetti.visible = false
scene.add(confetti)

const effects: SpectacleEffects = {
  dust,
  droplets,
  confetti,
  confettiPositions,
  shockwave,
}

// --- UI --------------------------------------------------------------------

const versionsEl = document.getElementById('sp-versions')!
const modeEl = document.getElementById('sp-mode')!
const beatEl = document.getElementById('sp-beat')!
const timeEl = document.getElementById('sp-time')!
const fillEl = document.getElementById('sp-fill')!
const descEl = document.getElementById('sp-desc')!
const toggleBtn = document.getElementById('sp-toggle') as HTMLButtonElement
const restartBtn = document.getElementById('sp-restart') as HTMLButtonElement

const initialId = SPECTACLE_IDS.find(id => id === window.location.hash.slice(1)) ?? 'classic'
let currentId: SpectacleId = initialId
let version: SpectacleVersion = getSpectacleVersion(initialId)
let currentTime = 0
let playing = true

function updateLook(id: SpectacleId): void {
  const look = LOOKS[id]
  scene.background = new THREE.Color(look.background)
  const fog = scene.fog as THREE.Fog
  fog.color.setHex(look.fog)
  fog.near = look.fogNear
  fog.far = look.fogFar
  hemi.color.setHex(look.hemiSky)
  hemi.groundColor.setHex(look.hemiGround)
  hemi.intensity = look.hemi
  sun.color.setHex(look.sunColor)
  sun.intensity = look.sun
  sun.position.set(...look.sunPos)
  spotlight.intensity = look.spotlight
  groundMaterial.color.setHex(look.ground)
  ringMaterial.opacity = look.ring
  classicProps.visible = id === 'classic' || id === 'forgotten' || id === 'finishers'
  sprinkleProps.visible = id === 'sprinkle'
  grudgeProps.visible = id === 'grudge'
  forgottenProps.visible = id === 'forgotten' || id === 'finishers'
  for (const light of torchLights) light.intensity = id === 'grudge' ? 20 : 0
}

function updateButtonState(): void {
  versionsEl.querySelectorAll<HTMLButtonElement>('.sp-version').forEach(button => {
    const active = button.dataset.view === currentId
    button.classList.toggle('is-active', active)
    button.setAttribute('aria-selected', active ? 'true' : 'false')
  })
}

function updateUi(): void {
  beatEl.textContent = beatAt(version, currentTime)
  timeEl.textContent = `${currentTime.toFixed(1)} / ${version.duration.toFixed(1)} s`
  fillEl.style.width = `${(currentTime / version.duration) * 100}%`
  toggleBtn.textContent = playing ? 'PAUSE' : 'PLAY'
}

function setVersion(id: SpectacleId): void {
  currentId = id
  version = getSpectacleVersion(id)
  currentTime = 0
  playing = true
  updateLook(id)
  updateButtonState()
  modeEl.textContent = `VERSION ${version.number} / ${String(SPECTACLE_VERSIONS.length).padStart(2, '0')}`
  descEl.textContent = version.description
  if (window.location.hash !== `#${id}`) {
    window.history.replaceState(null, '', `#${id}`)
  }
  updateUi()
}

function setTime(t: number): number {
  const wrapped = ((t % version.duration) + version.duration) % version.duration
  currentTime = wrapped
  playing = false
  updateUi()
  return currentTime
}

for (const item of SPECTACLE_VERSIONS) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'sp-version'
  button.dataset.view = item.id
  button.setAttribute('role', 'tab')
  button.innerHTML = `<span class="num">${item.number}</span><span class="name">${item.name}</span><span class="sub">${item.subtitle}</span>`
  button.addEventListener('click', () => setVersion(item.id))
  versionsEl.appendChild(button)
}

function togglePlay(): void {
  playing = !playing
  updateUi()
}

function restart(): void {
  currentTime = 0
  playing = true
  updateUi()
}

toggleBtn.addEventListener('click', togglePlay)
restartBtn.addEventListener('click', restart)

window.addEventListener('keydown', event => {
  if (event.code === 'Digit1') setVersion('classic')
  else if (event.code === 'Digit2') setVersion('sprinkle')
  else if (event.code === 'Digit3') setVersion('grudge')
  else if (event.code === 'Digit4') setVersion('forgotten')
  else if (event.code === 'Digit5') setVersion('finishers')
  else if (event.code === 'Space') {
    if (event.target instanceof HTMLButtonElement) return
    event.preventDefault()
    togglePlay()
  } else if (event.code === 'KeyR') {
    restart()
  }
})

window.addEventListener('hashchange', () => {
  const id = SPECTACLE_IDS.find(value => value === window.location.hash.slice(1))
  if (id && id !== currentId) setVersion(id)
})

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
})

setVersion(initialId)

// --- Debug handle for evaluation tools / screenshots -----------------------

const debugApi = {
  setVersion: (id: string): SpectacleId => {
    const found = SPECTACLE_IDS.find(value => value === id)
    if (found) setVersion(found)
    return currentId
  },
  setTime: (t: number): number => setTime(t),
  getState: () => ({
    version: currentId,
    t: currentTime,
    duration: version.duration,
    playing,
    beat: beatAt(version, currentTime),
    ukko: {
      x: ukko.root.position.x,
      y: ukko.root.position.y,
      z: ukko.root.position.z,
      rotationX: ukko.root.rotation.x,
    },
    hippy: {
      x: hippy.root.position.x,
      y: hippy.root.position.y,
      z: hippy.root.position.z,
      rotationX: hippy.root.rotation.x,
    },
    canVisible: hippy.can.visible,
    dustVisible: dust.filter(mesh => mesh.visible).length,
    dropletsVisible: droplets.filter(mesh => mesh.visible).length,
  }),
}
;(window as unknown as { __wrestlingSpectacle?: typeof debugApi }).__wrestlingSpectacle = debugApi

// --- Main loop -------------------------------------------------------------

let lastFrame = performance.now()

function renderFrame(now: number): void {
  const delta = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000))
  lastFrame = now
  if (playing) {
    currentTime = (currentTime + delta) % version.duration
    updateUi()
  }
  applySpectacle(currentId, currentTime, rigs, effects)
  const shot = cameraFor(currentId, currentTime)
  camera.position.set(...shot.position)
  camera.lookAt(...shot.target)
  renderer.render(scene, camera)
  requestAnimationFrame(renderFrame)
}

requestAnimationFrame(renderFrame)
