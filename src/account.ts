/**
 * Account panel: sign-in / register / forgot / reset, sync status, owned game
 * records, course drafts, and an admin users view — plus the progress sync
 * that follows the game's structured events.
 *
 * Design notes:
 *  - Signed-out local play is a first-class state: every failure that is
 *    network-level renders as "server unreachable → playing locally" rather
 *    than an error the player must understand.
 *  - All user-controlled strings enter the DOM through esc() — no innerHTML
 *    with raw usernames/emails (stored-XSS pitfall avoided).
 *  - Progress writes are debounced and revision-guarded; a 409 re-bases on the
 *    server's record instead of stomping another device's progress.
 */
import { api, ApiError, putPlayerResolving } from './net/api'
import type { DraftRecord, GameRecord, PlayerState, PublicUser } from './net/api'
import type { WemblyGame, GameEvent } from './game/game'
import { DRAFT_KEY } from './editor/model'

type Mode = 'signin' | 'register' | 'forgot' | 'reset' | 'signedin'
type SyncState = 'unknown' | 'offline' | 'signed-out' | 'syncing' | 'synced' | 'conflict' | 'error'

type ProgressShape = {
  shots: number
  wins: number
  gatesCleared: number
  /** Lifetime piuha earned (run rewards, with character multipliers applied). */
  piuha: number
  turns: number
  style: string
  updatedAt?: string
}

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

/** Escape for interpolation into innerHTML — the only safe way in this file. */
function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  state_mismatch: 'Google sign-in expired or was cancelled — please try again.',
  not_configured: 'Google sign-in is not configured on this server yet.',
  exchange_failed: 'Google sign-in failed while confirming your identity.',
  provider_denied: 'Google sign-in was cancelled.',
  email_unverified: 'That Google address is not verified, so it can not claim an existing account.',
  banned: 'This account has been suspended.',
}

class AccountPanel {
  private user: PublicUser | null = null
  private player: PlayerState | null = null
  private drafts: DraftRecord[] = []
  private games: GameRecord[] = []
  private mode: Mode = 'signin'
  private sync: SyncState = 'unknown'
  private resetToken = ''
  private googleOn = false
  private progress: ProgressShape = { shots: 0, wins: 0, gatesCleared: 0, piuha: 0, turns: 0, style: 'one-hand' }
  private runActive = false
  private runSnapshot: GameEvent | null = null
  private saveTimer: number | null = null
  private unsub: (() => void) | null = null

  // --- lifecycle -------------------------------------------------------------

  init(game?: WemblyGame): void {
    const open = document.getElementById('account-open')
    const modal = document.getElementById('account-modal')
    if (!open || !modal) return // editor mode or UI not mounted — nothing to bind
    open.addEventListener('click', () => this.open())
    $('account-close').addEventListener('click', () => this.close())
    $('account-modal').addEventListener('click', event => {
      if (event.target === $('account-modal')) this.close()
    })
    window.addEventListener('keydown', event => {
      if (event.code === 'Escape' && !$('account-modal').classList.contains('hidden')) this.close()
    })
    window.addEventListener('pagehide', () => this.onPageHide())

    if (game) {
      this.unsub = game.onGameEvent(event => this.onGameEvent(event))
    }
    void this.readUrlParams()
    void this.refreshGoogle()
    void this.refreshSession()
  }

  destroy(): void {
    this.unsub?.()
    this.unsub = null
  }

  private open(mode?: Mode): void {
    if (mode) this.mode = mode
    else this.mode = this.user ? 'signedin' : 'signin'
    $('account-modal').classList.remove('hidden')
    this.render()
    void this.refreshData()
  }

  private close(): void {
    $('account-modal').classList.add('hidden')
    this.hideMsg()
  }

  /** ?reset=<token> · ?auth=google · ?auth_error=<code> — fixed-path redirects. */
  private async readUrlParams(): Promise<void> {
    const params = new URLSearchParams(window.location.search)
    const reset = params.get('reset')
    const auth = params.get('auth')
    const authError = params.get('auth_error')
    if (!reset && !auth && !authError) return

    // Clean the URL so a refresh doesn't replay the same handoff.
    params.delete('reset')
    params.delete('auth')
    params.delete('auth_error')
    const query = params.toString()
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`)

    if (reset) {
      this.resetToken = reset
      this.open('reset')
      return
    }
    if (authError) {
      this.open('signin')
      this.showMsg(AUTH_ERROR_MESSAGES[authError] ?? `Sign-in failed (${authError}).`, true)
      return
    }
    if (auth === 'google') {
      await this.refreshSession()
      this.open('signedin')
      this.showMsg('Signed in with Google.', false)
    }
  }

  // --- data refresh ----------------------------------------------------------

  private async refreshSession(): Promise<void> {
    try {
      const { user } = await api.session()
      this.user = user
      this.sync = user ? this.sync === 'unknown' || this.sync === 'signed-out' ? 'synced' : this.sync : 'signed-out'
    } catch (error) {
      this.user = null
      this.sync = error instanceof ApiError && error.offline ? 'offline' : 'error'
    }
    this.updateChrome()
    if (this.user) void this.refreshData()
    else {
      this.player = null
      this.drafts = []
      this.games = []
    }
  }

  private async refreshData(): Promise<void> {
    if (!this.user) return
    try {
      const [{ player }, { drafts }, { games }] = await Promise.all([
        api.player(),
        api.drafts(),
        api.games(8),
      ])
      this.player = player
      this.drafts = drafts
      this.games = games
      this.progress = { ...this.progress, ...(player.progress as Partial<ProgressShape>) }
      this.sync = 'synced'
    } catch (error) {
      this.sync = error instanceof ApiError && error.offline ? 'offline' : 'error'
    }
    this.updateChrome()
    if (!$('account-modal').classList.contains('hidden')) this.render()
  }

  private async refreshGoogle(): Promise<void> {
    try {
      this.googleOn = (await api.googleEnabled()).enabled
    } catch {
      this.googleOn = false
    }
    if (!$('account-modal').classList.contains('hidden')) this.render()
  }

  // --- chrome (button + sync pill) --------------------------------------------

  private updateChrome(): void {
    const open = $('account-open')
    const pill = $('sync-pill')
    if (!open || !pill) return
    open.textContent = this.user ? this.user.username : 'SIGN IN'
    open.classList.toggle('signed-in', this.user !== null)
    pill.classList.remove('hidden')
    const labels: Record<SyncState, [string, string]> = {
      unknown: ['SYNC …', 'neutral'],
      offline: ['OFFLINE · LOCAL PLAY', 'warn'],
      'signed-out': ['SIGNED OUT', 'neutral'],
      syncing: ['SYNCING', 'neutral'],
      synced: ['SYNCED', 'good'],
      conflict: ['SYNC REBASED', 'warn'],
      error: ['SYNC RETRYING', 'warn'],
    }
    const [text, tone] = labels[this.sync]
    pill.textContent = text
    pill.dataset.tone = tone
  }

  private setSync(state: SyncState): void {
    this.sync = state
    this.updateChrome()
  }

  // --- messaging ---------------------------------------------------------------

  private showMsg(text: string, isError: boolean): void {
    const el = $('account-msg')
    el.textContent = text
    el.classList.remove('hidden')
    el.classList.toggle('error', isError)
  }

  private hideMsg(): void {
    $('account-msg').classList.add('hidden')
  }

  // --- rendering ------------------------------------------------------------------

  private render(): void {
    const view = $('account-view')
    const title = $('account-title')
    // The view DOM is rebuilt from scratch — any expanded admin list is gone,
    // so its toggle state must reset too (otherwise the next click clears an
    // already-empty list instead of fetching users).
    this.adminUsersVisible = false
    if (this.mode === 'signedin' && this.user) {
      title.textContent = this.user.username
      view.innerHTML = this.signedInHtml()
      this.bindSignedIn()
    } else if (this.mode === 'register') {
      title.textContent = 'CREATE ACCOUNT'
      view.innerHTML = this.registerHtml()
      this.bindRegister()
    } else if (this.mode === 'forgot') {
      title.textContent = 'FORGOT PASSWORD'
      view.innerHTML = this.forgotHtml()
      this.bindForgot()
    } else if (this.mode === 'reset') {
      title.textContent = 'CHOOSE A NEW PASSWORD'
      view.innerHTML = this.resetHtml()
      this.bindReset()
    } else {
      title.textContent = 'SIGN IN'
      view.innerHTML = this.signinHtml()
      this.bindSignin()
    }
  }

  private googleHtml(): string {
    if (this.googleOn) return `<button class="acct-btn google" id="do-google">SIGN IN WITH GOOGLE</button>`
    return `<p class="acct-note">Google sign-in: not configured on this server yet (set GOOGLE_CLIENT_ID / SECRET).</p>`
  }

  private signinHtml(): string {
    return `
      <div class="acct-form">
        <label>USERNAME OR EMAIL<input id="f-ident" autocomplete="username" maxlength="320" /></label>
        <label>PASSWORD<input id="f-pass" type="password" autocomplete="current-password" maxlength="400" /></label>
        <button class="acct-btn primary" id="do-signin">SIGN IN</button>
        ${this.googleHtml()}
        <div class="acct-links">
          <button class="link" id="go-register">Create account</button>
          <button class="link" id="go-forgot">Forgot password</button>
        </div>
        <p class="acct-note">Play works offline — signing in syncs progress, records and course drafts.</p>
      </div>`
  }

  private registerHtml(): string {
    return `
      <div class="acct-form">
        <label>USERNAME<input id="f-user" autocomplete="username" maxlength="32" /></label>
        <label>EMAIL<input id="f-email" type="email" autocomplete="email" maxlength="320" /></label>
        <label>PASSWORD<input id="f-pass" type="password" autocomplete="new-password" maxlength="200" /></label>
        <p class="acct-note">At least 10 characters. No composition games — length beats "P@ssw0rd!".</p>
        <button class="acct-btn primary" id="do-register">CREATE MY ACCOUNT</button>
        <div class="acct-links"><button class="link" id="go-signin">I already have an account</button></div>
      </div>`
  }

  private forgotHtml(): string {
    return `
      <div class="acct-form">
        <label>EMAIL<input id="f-email" type="email" autocomplete="email" maxlength="320" /></label>
        <button class="acct-btn primary" id="do-forgot">SEND RESET LINK</button>
        <p class="acct-note">If the address has an account, a reset link arrives shortly (30 minutes, one use).</p>
        <div class="acct-links"><button class="link" id="go-signin">Back to sign in</button></div>
      </div>`
  }

  private resetHtml(): string {
    return `
      <div class="acct-form">
        <label>NEW PASSWORD<input id="f-pass" type="password" autocomplete="new-password" maxlength="200" /></label>
        <label>REPEAT PASSWORD<input id="f-pass2" type="password" autocomplete="new-password" maxlength="200" /></label>
        <button class="acct-btn primary" id="do-reset">SET NEW PASSWORD</button>
        <p class="acct-note">Signing out every device once set. The link is used up even on a refused attempt.</p>
      </div>`
  }

  private syncLine(): string {
    const map: Record<SyncState, string> = {
      unknown: 'checking…',
      offline: 'server unreachable — playing locally',
      'signed-out': 'signed out',
      syncing: 'saving…',
      synced: 'synced',
      conflict: 'rebased on server state after a conflict',
      error: 'sync failing — will retry',
    }
    return map[this.sync]
  }

  private signedInHtml(): string {
    const user = this.user!
    const p = this.player
    const progress = (p?.progress ?? this.progress) as Partial<ProgressShape>
    const hasDraft = this.readSessionDraft() !== null
    const admin = user.role === 'admin' ? '<span class="acct-badge admin">ADMIN</span>' : ''
    const games = this.games.length
      ? `<ul class="acct-list">${this.games
          .map(
            g =>
              `<li><span class="acct-k">${esc(g.status.toUpperCase())}</span><span class="acct-t">${esc(g.title || 'Run')}</span><span class="acct-d">${esc(g.createdAt.slice(0, 16).replace('T', ' '))}</span></li>`,
          )
          .join('')}</ul>`
      : `<p class="acct-note">No game records yet — finish or reset a run to record it.</p>`
    const drafts = this.drafts.length
      ? `<ul class="acct-list">${this.drafts
          .map(
            d =>
              `<li><span class="acct-t">${esc(d.title)}</span><span class="acct-d">rev ${d.revision} · ${esc(d.updatedAt.slice(0, 16).replace('T', ' '))}</span><button class="link" data-load="${esc(d.id)}">LOAD</button><button class="link danger" data-del="${esc(d.id)}">DELETE</button></li>`,
          )
          .join('')}</ul>`
      : `<p class="acct-note">No course drafts saved to your account yet.</p>`
    return `
      <div class="acct-sum">
        <div><span>EMAIL</span><b>${esc(user.email)}</b></div>
        <div><span>SYNC</span><b>${this.syncLine()}</b></div>
        <div><span>PROGRESS</span><b>${progress.shots ?? 0} shots · ${progress.wins ?? 0} wins · ${progress.gatesCleared ?? 0} gates · ${progress.piuha ?? 0} piuha</b></div>
      </div>
      <div class="acct-block">
        <div class="acct-h">RECENT GAMES</div>
        ${games}
      </div>
      <div class="acct-block">
        <div class="acct-h">COURSE DRAFTS</div>
        ${drafts}
        <button class="acct-btn" id="do-save-draft"${hasDraft ? '' : ' disabled'}>${hasDraft ? 'SAVE CURRENT COURSE' : 'NO EDITED COURSE IN THIS SESSION'}</button>
      </div>
      ${user.role === 'admin' ? `<div class="acct-block"><div class="acct-h">ADMIN ${admin}</div><button class="acct-btn" id="do-admin-users">MANAGE USERS</button><div id="admin-users"></div></div>` : ''}
      <div class="acct-links"><button class="link danger" id="do-signout">SIGN OUT</button></div>`
  }

  private bindSignin(): void {
    $('go-register').addEventListener('click', () => {
      this.mode = 'register'
      this.hideMsg()
      this.render()
    })
    $('go-forgot').addEventListener('click', () => {
      this.mode = 'forgot'
      this.hideMsg()
      this.render()
    })
    this.bindGoogle()
    const submit = async (): Promise<void> => {
      const identifier = ($('f-ident') as HTMLInputElement).value.trim()
      const password = ($('f-pass') as HTMLInputElement).value
      if (!identifier || !password) return this.showMsg('Enter your username/email and password.', true)
      try {
        const { user } = await api.login(identifier, password)
        this.user = user
        this.setSync('syncing')
        this.mode = 'signedin'
        this.hideMsg()
        await this.refreshData()
        this.showMsg(`Welcome back, ${user.username}.`, false)
        this.render()
      } catch (error) {
        this.showMsg(this.errorText(error), true)
      }
    }
    $('do-signin').addEventListener('click', () => void submit())
    ;($('f-pass') as HTMLInputElement).addEventListener('keydown', event => {
      if (event.key === 'Enter') void submit()
    })
  }

  private bindGoogle(): void {
    const button = document.getElementById('do-google')
    if (button) button.addEventListener('click', () => (window.location.href = '/auth/google'))
  }

  private bindRegister(): void {
    $('go-signin').addEventListener('click', () => {
      this.mode = 'signin'
      this.hideMsg()
      this.render()
    })
    $('do-register').addEventListener('click', () => void this.submitRegister())
  }

  private async submitRegister(): Promise<void> {
    const username = ($('f-user') as HTMLInputElement).value.trim()
    const email = ($('f-email') as HTMLInputElement).value.trim()
    const password = ($('f-pass') as HTMLInputElement).value
    if (!username || !email || !password) return this.showMsg('All three fields are required.', true)
    if (password.length < 10) return this.showMsg('Password needs at least 10 characters.', true)
    if (password.toLowerCase().includes(username.toLowerCase())) return this.showMsg('Password must not contain your username.', true)
    try {
      const { user } = await api.register(username, email, password)
      this.user = user
      this.setSync('syncing')
      this.mode = 'signedin'
      await this.refreshData()
      this.showMsg(`Account created — welcome, ${user.username}.`, false)
      this.render()
    } catch (error) {
      this.showMsg(this.errorText(error), true)
    }
  }

  private bindForgot(): void {
    $('go-signin').addEventListener('click', () => {
      this.mode = 'signin'
      this.hideMsg()
      this.render()
    })
    $('do-forgot').addEventListener('click', () => void this.submitForgot())
  }

  private async submitForgot(): Promise<void> {
    const email = ($('f-email') as HTMLInputElement).value.trim()
    if (!email) return this.showMsg('Enter the email on your account.', true)
    try {
      const { message } = await api.forgot(email)
      this.showMsg(message, false)
      ;($('f-email') as HTMLInputElement).value = ''
    } catch (error) {
      this.showMsg(this.errorText(error), true)
    }
  }

  private bindReset(): void {
    $('do-reset').addEventListener('click', () => void this.submitReset())
  }

  private async submitReset(): Promise<void> {
    const password = ($('f-pass') as HTMLInputElement).value
    const repeat = ($('f-pass2') as HTMLInputElement).value
    if (password.length < 10) return this.showMsg('Password needs at least 10 characters.', true)
    if (password !== repeat) return this.showMsg('Passwords do not match.', true)
    if (!this.resetToken) return this.showMsg('Missing reset token — open the link from your email again.', true)
    try {
      const { message } = await api.reset(this.resetToken, password)
      this.resetToken = ''
      this.mode = 'signin'
      this.showMsg(`${message} Sign in with your new password.`, false)
      this.render()
    } catch (error) {
      this.showMsg(this.errorText(error), true)
    }
  }

  private bindSignedIn(): void {
    $('do-signout').addEventListener('click', () => void this.signOut())
    const saveDraft = document.getElementById('do-save-draft')
    if (saveDraft) saveDraft.addEventListener('click', () => void this.saveCurrentDraft())
    const view = $('account-view')
    view.querySelectorAll<HTMLButtonElement>('[data-load]').forEach(button => {
      button.addEventListener('click', () => void this.loadDraft(button.dataset.load ?? ''))
    })
    view.querySelectorAll<HTMLButtonElement>('[data-del]').forEach(button => {
      button.addEventListener('click', () => void this.deleteDraft(button.dataset.del ?? ''))
    })
    const admin = document.getElementById('do-admin-users')
    if (admin) admin.addEventListener('click', () => void this.toggleAdminUsers())
  }

  private async signOut(): Promise<void> {
    try {
      await api.logout()
    } catch {
      /* server gone — local sign-out still clears state */
    }
    this.user = null
    this.player = null
    this.drafts = []
    this.games = []
    this.setSync('signed-out')
    this.mode = 'signin'
    this.showMsg('Signed out. Progress stays local until you sign in again.', false)
    this.render()
  }

  // --- drafts --------------------------------------------------------------------

  private readSessionDraft(): Record<string, unknown> | null {
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY)
      if (!raw) return null
      return JSON.parse(raw) as Record<string, unknown>
    } catch {
      return null
    }
  }

  private async saveCurrentDraft(): Promise<void> {
    const course = this.readSessionDraft()
    if (!course) return this.showMsg('No edited course in this session — save one in the level editor first.', true)
    try {
      const { draft } = await api.createDraft(`Draft ${new Date().toLocaleString()}`, course)
      await this.refreshData()
      this.showMsg(`Saved "${draft.title}" to your account (revision ${draft.revision}).`, false)
    } catch (error) {
      this.showMsg(this.errorText(error), true)
    }
  }

  private async loadDraft(id: string): Promise<void> {
    const safeId = draftId(id)
    if (!safeId) return this.showMsg('That draft id looks wrong — refresh your drafts.', true)
    try {
      const { draft } = await api.draft(safeId)
      if (!draft.course) throw new ApiError(400, 'empty_draft', 'Draft has no course body.')
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft.course))
      this.close()
      window.location.search = '' // boot player mode from the stored draft
    } catch (error) {
      this.showMsg(this.errorText(error), true)
    }
  }

  private async deleteDraft(id: string): Promise<void> {
    const safeId = draftId(id)
    if (!safeId) return this.showMsg('That draft id looks wrong — refresh your drafts.', true)
    try {
      await api.deleteDraft(safeId)
      await this.refreshData()
      this.showMsg('Draft deleted.', false)
    } catch (error) {
      this.showMsg(this.errorText(error), true)
    }
  }

  // --- admin -----------------------------------------------------------------------

  private adminUsersVisible = false

  private async toggleAdminUsers(): Promise<void> {
    const host = $('admin-users')
    if (this.adminUsersVisible) {
      host.innerHTML = ''
      this.adminUsersVisible = false
      return
    }
    try {
      const { users } = await api.adminUsers()
      host.innerHTML = `<ul class="acct-list">${users
        .map(
          u =>
            `<li><span class="acct-t">${esc(u.username)}</span><span class="acct-k">${esc(u.role.toUpperCase())}</span><span class="acct-d">${esc(u.email)}</span>${u.banned ? '<span class="acct-k danger">BANNED</span>' : ''}<button class="link" data-ban="${esc(u.id)}" data-banned="${u.banned ? '1' : '0'}">${u.banned ? 'UNBAN' : 'BAN'}</button></li>`,
        )
        .join('')}</ul>`
      this.adminUsersVisible = true
      host.querySelectorAll<HTMLButtonElement>('[data-ban]').forEach(button => {
        button.addEventListener('click', () => void this.toggleBan(button.dataset.ban!, button.dataset.banned !== '1'))
      })
    } catch (error) {
      this.showMsg(this.errorText(error), true)
    }
  }

  private async toggleBan(id: string, banned: boolean): Promise<void> {
    if (id === this.user?.id) return this.showMsg('You can not ban yourself.', true)
    try {
      await api.adminSetBan(id, banned)
      this.adminUsersVisible = false
      await this.toggleAdminUsers()
      this.showMsg(banned ? 'Account banned and signed out everywhere.' : 'Account unbanned.', false)
    } catch (error) {
      this.showMsg(this.errorText(error), true)
    }
  }

  // --- progress sync ----------------------------------------------------------------

  private onGameEvent(event: GameEvent): void {
    this.runSnapshot = event
    const gained = Math.max(0, Number.isFinite(event.earnedPiuha) ? event.earnedPiuha : 0)
    const bank = Number.isFinite(this.progress.piuha) ? this.progress.piuha : 0
    if (event.type === 'settle') {
      this.runActive = true
      this.progress = {
        shots: this.progress.shots + 1,
        wins: this.progress.wins,
        gatesCleared: Math.max(this.progress.gatesCleared, event.gatesCleared),
        piuha: bank + gained,
        turns: event.turns,
        style: event.style,
      }
      this.scheduleProgressSave()
    } else if (event.type === 'win') {
      this.progress = {
        ...this.progress,
        wins: this.progress.wins + 1,
        gatesCleared: event.gatesTotal,
        piuha: bank + gained,
        turns: event.turns,
        style: event.style,
      }
      void this.saveProgressNow()
      void this.recordGame('completed', 'Wembly complete', event)
      this.runActive = false
    } else if (event.type === 'restart') {
      if (this.runActive && this.runSnapshot) {
        void this.recordGame('abandoned', 'Run reset', this.runSnapshot)
      }
      this.runActive = false
    }
  }

  private scheduleProgressSave(): void {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer)
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null
      void this.saveProgressNow()
    }, 1200)
  }

  /** Revision-guarded PUT; a 409 re-bases on the server record and retries once. */
  private async saveProgressNow(): Promise<void> {
    if (!this.user || !this.player) return
    if (this.sync === 'offline') return // don't hammer an unreachable server
    this.setSync('syncing')
    const progress = { ...this.progress, updatedAt: new Date().toISOString() }
    try {
      const first = await putPlayerResolving({ progress, expectedRevision: this.player.revision })
      if (first.ok) {
        this.player = first.player
        this.setSync('synced')
        return
      }
      // Conflict: another device wrote first — merge numerics upward, re-base.
      const merged = mergeProgress(first.player.progress as Partial<ProgressShape>, progress)
      const retry = await putPlayerResolving({ progress: merged, expectedRevision: first.player.revision })
      if (retry.ok) {
        this.player = retry.player
        this.progress = { ...this.progress, ...(merged as Partial<ProgressShape>) }
        this.setSync('conflict')
      } else {
        this.player = retry.player
        this.setSync('conflict')
      }
    } catch (error) {
      this.setSync(error instanceof ApiError && error.offline ? 'offline' : 'error')
    }
  }

  private async recordGame(status: GameRecord['status'], title: string, event: GameEvent): Promise<void> {
    if (!this.user) return
    try {
      const { game } = await api.createGame(status, title, {
        turns: event.turns,
        gatesCleared: event.gatesCleared,
        gatesTotal: event.gatesTotal,
        style: event.style,
      })
      this.games = [game, ...this.games].slice(0, 8)
      if (!$('account-modal').classList.contains('hidden') && this.mode === 'signedin') this.render()
    } catch {
      // A missing record must never disrupt play; retried opportunities are
      // the next win/reset while signed in.
    }
  }

  private onPageHide(): void {
    if (!this.user || !this.runActive || !this.runSnapshot) return
    // Best-effort interrupted record: sendBeacon survives the page leaving.
    try {
      const body = JSON.stringify({
        status: 'interrupted',
        title: 'Run interrupted',
        payload: {
          turns: this.runSnapshot.turns,
          gatesCleared: this.runSnapshot.gatesCleared,
          gatesTotal: this.runSnapshot.gatesTotal,
          style: this.runSnapshot.style,
        },
      })
      navigator.sendBeacon('/api/games', new Blob([body], { type: 'application/json' }))
    } catch {
      /* page is leaving anyway */
    }
  }

  private errorText(error: unknown): string {
    if (error instanceof ApiError) {
      if (error.offline) return 'Server unreachable — you can keep playing locally.'
      return error.message
    }
    return 'Something went wrong — try again.'
  }
}

/** Max-merge numeric progress fields; keeps the local copy for everything else. */
function mergeProgress(server: Partial<ProgressShape>, local: ProgressShape): ProgressShape {
  const merged: ProgressShape = { ...local }
  for (const key of ['shots', 'wins', 'gatesCleared', 'piuha', 'turns'] as const) {
    const serverValue = server[key]
    if (typeof serverValue === 'number' && Number.isFinite(serverValue)) {
      merged[key] = Math.max(merged[key], serverValue)
    }
  }
  return merged
}

/** Draft ids come from the server and round-trip through data attributes. */
function draftId(raw: string): string {
  return /^[\w-]+$/.test(raw) ? raw : ''
}

const panel = new AccountPanel()

/** Mount the account panel; call once in player mode after setUi(). */
export function initAccount(game?: WemblyGame): void {
  panel.init(game)
}