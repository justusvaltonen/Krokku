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

if (mode === 'editor') {
  // Course editor: start from the session draft, else the bundled course.
  new LevelEditor(canvas, draftCourse() ?? loadCourse(courseJson))
} else {
  // Player mode: play the draft when it exists (Test Play / back-navigation).
  setUi()
  const hadDraft = draftJson() !== null
  const course = draftCourse() ?? loadCourse(courseJson)
  const game = new WemblyGame(canvas, course)

  // Account panel: login/register/forgot/reset, sync status, records + drafts.
  initAccount(game)

  const open = document.getElementById('open-editor')
  if (open) {
    open.addEventListener('click', () => {
      try {
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify(course))
      } catch {
        /* editor falls back to the bundled course */
      }
      window.location.search = '?mode=editor'
    })
  }
  const back = document.getElementById('back-editor')
  if (back) {
    if (hadDraft) back.classList.remove('hidden')
    back.addEventListener('click', () => {
      window.location.search = '?mode=editor'
    })
  }
}
