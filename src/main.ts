import './styles/main.css'
import { initAccount } from './account'
import courseJson from '../wembly-course.json'
import { WemblyGame } from './game/game'
import { loadCourse } from './game/world'
import { validateCourseFile } from './game/courseSchema'
import type { WemblyCourse } from './game/world'
import { setUi } from './ui'
import { LevelEditor } from './editor/Editor'
import { DRAFT_KEY } from './editor/model'
import { parseShareHash } from './game/share'

/** Raw draft JSON in sessionStorage, or null when absent/unreadable. */
function draftJson(): string | null {
  try {
    return sessionStorage.getItem(DRAFT_KEY)
  } catch {
    return null
  }
}

/** The edited course from the level editor, if one has been saved this session. */
function draftCourse(): WemblyCourse | null {
  const raw = draftJson()
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    // A stored draft that breaks the shared course schema is ignored.
    if (!validateCourseFile(parsed).ok) return null
    return loadCourse(parsed)
  } catch {
    return null
  }
}

const canvas = document.getElementById('game') as HTMLCanvasElement
const mode = new URLSearchParams(window.location.search).get('mode')
// Read before initAccount() strips the reset query from the URL.
const resetLink = new URLSearchParams(window.location.search).has('reset')

// F4: a share link carries the course in the URL hash. Store it as the session
// draft so Test Play, BACK TO EDITOR and reloads keep the shared course, then
// strip the hash so later navigation does not reopen the link's copy.
const shared = parseShareHash(window.location.hash)
if (shared) {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(shared))
  } catch {
    /* the shared course still opens from memory */
  }
  try {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
  } catch {
    /* rewriting the URL is optional */
  }
}

if (mode === 'editor') {
  // Course editor: start from a shared link, else the session draft, else bundled.
  const editor = new LevelEditor(canvas, shared ?? draftCourse() ?? loadCourse(courseJson))
  if (shared) editor.log(`Opened shared course "${shared.name}" from a link — ${shared.objects.length} objects.`)
} else {
  // Player mode: play the draft when it exists (shared link / Test Play).
  setUi()
  const hadDraft = draftJson() !== null
  const course = shared ?? draftCourse() ?? loadCourse(courseJson)
  const game = new WemblyGame(canvas, course)

  // Account panel: login/register/forgot/reset, sync status, records + drafts.
  initAccount(game)

  const openEditor = (): void => {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(course))
    } catch {
      /* editor falls back to the bundled course */
    }
    window.location.search = '?mode=editor'
  }
  const open = document.getElementById('open-editor')
  if (open) open.addEventListener('click', openEditor)

  // Title screen: START, party size, HOW TO PLAY, editor entry.
  const menu = document.getElementById('main-menu')
  document.getElementById('menu-start')?.addEventListener('click', () => {
    menu?.classList.add('hidden')
    game.startFromMenu()
  })
  document.getElementById('menu-party')?.addEventListener('click', () => game.cyclePartySize())
  document.getElementById('menu-colours')?.addEventListener('click', () => game.toggleColourBlind())
  document.getElementById('menu-motion')?.addEventListener('click', () => game.toggleReducedMotion())
  document.getElementById('menu-keys')?.addEventListener('click', () => game.openKeybind())
  document.getElementById('menu-highlights')?.addEventListener('click', () => game.openHighlights())
  document.getElementById('menu-how')?.addEventListener('click', () => game.openHowToPlay())
  document.getElementById('menu-editor')?.addEventListener('click', openEditor)
  const kiwa = document.querySelector<HTMLDialogElement>('#kiwa')!
  const sidegames = document.querySelector<HTMLDialogElement>('#sidegames')!
  document.getElementById('menu-kiwa')?.addEventListener('click', () => {
    const soldOut = new Date().getDate() % 3 === 0
    document.getElementById('kiwa-stock')!.textContent = soldOut
      ? 'Out of stock. The punks cleaned out the shelves after Kick the Granny 3000 ran out of resources.'
      : 'In stock: practice balls and mallet grips. This shelf is a preview; checkout is not available.'
    kiwa.showModal()
  })
  document.getElementById('menu-sidegames')?.addEventListener('click', () => sidegames.showModal())
  document.getElementById('start-tuesday')?.addEventListener('click', () => {
    sidegames.close()
    menu?.classList.add('hidden')
    game.startTuesday()
  })

  // A password reset link opens the account form directly, without the title screen.
  if (resetLink) {
    menu?.classList.add('hidden')
    game.menuOpen = false
  }
  const back = document.getElementById('back-editor')
  if (back) {
    if (hadDraft) back.classList.remove('hidden')
    back.addEventListener('click', () => {
      window.location.search = '?mode=editor'
    })
  }
}

// Offline shell: the built site registers sw.js, which caches the app files so
// the home-screen icon opens without a network. Static hosting only; the dev
// server has no sw.js, so registration runs in production builds only.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
    .catch(() => {
      /* offline support is optional */
    })
}
