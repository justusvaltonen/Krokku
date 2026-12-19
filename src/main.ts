import './styles/main.css'
import { WemblyEditor } from './game/editor'

function boot(): void {
  try {
    const editor = new WemblyEditor()
    ;(window as unknown as { __game: unknown }).__game = { editor }
  } catch (error) {
    console.error(error)
    const ui = document.getElementById('ui')
    if (ui) ui.innerHTML = `<div class="fatal">Wembly could not start: ${String((error as Error)?.message ?? error).replace(/[<>&]/g, '')}</div>`
  }
}

boot()
