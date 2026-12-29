const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

export function setUi(): void {
  const ui = $('ui')
  ui.innerHTML = `
    <header class="topbar">
      <div>
        <div class="eyebrow">TEST COURSE / 01</div>
        <h1>WEMBLY</h1>
      </div>
      <div class="topbar-right">
        <button id="account-open" class="account-btn" aria-haspopup="dialog">SIGN IN</button>
        <span id="sync-pill" class="sync-pill hidden" title="Server sync status">SYNC —</span>
        <div class="nameplate" id="nameplate" style="--player:#4fa3d1">
          <span class="portrait" id="portrait">G</span>
          <span class="nameplate-text"><em>ON THE COURSE</em><strong id="player-name">Generic Croquet Player</strong></span>
        </div>
        <div class="status-pill" id="status">AIMING</div>
      </div>
    </header>
    <main class="hud">
      <section class="card scoreboard hidden" id="scoreboard" aria-label="Party scoreboard">
        <div class="card-label">PARTY SCOREBOARD</div>
        <ol class="score-rows" id="score-rows"></ol>
      </section>
      <section class="card controls">
        <div class="controls-head">
          <div class="card-label">CONTROLS</div>
          <button id="controls-toggle" class="controls-toggle" type="button" aria-expanded="false" aria-controls="controls-keys">SHOW KEYS</button>
        </div>
        <div id="controls-keys" class="controls-keys hidden">
          <p><kbd data-key="aim-left">A</kbd> <kbd data-key="aim-right">D</kbd> or <kbd>← →</kbd> aim · <kbd data-key="handle-up">W</kbd> <kbd data-key="handle-down">S</kbd> or <kbd>↑ ↓</kbd> handle height</p>
          <p><kbd data-key="strike">SPACE</kbd> hold/release to strike</p>
          <p><kbd data-key="luckshot">L</kbd> optional Luckshot · <kbd>Y/N</kbd> accept/decline</p>
          <p><kbd>G</kbd> grass · <kbd>Z</kbd> wobble</p>
          <p><kbd>Q/E</kbd> rotate · <kbd>=/-</kbd> zoom · <kbd>,/.</kbd> strafe · <kbd>C</kbd> reset cam</p>
          <p><kbd>RMB</kbd> drag orbit · <kbd>Shift+RMB</kbd> pan · <kbd>wheel</kbd> zoom</p>
          <p><kbd>T</kbd> tamper grass — power ↑ spread ↑</p>
          <p><kbd data-key="strike">SPACE</kbd> hold winds the mallet — release swings</p>
          <p><kbd data-key="vectors">V</kbd> elevation vectors on/off</p>
          <p><kbd data-key="style">H</kbd> cycle hitting style — pose + bounded physics</p>
          <p><kbd>K</kbd> stage camera on/off during the Big Tree event</p>
          <p><kbd>1 2 3</kbd> pick a wrestling finisher at round end</p>
          <p>Pass a gate for a bonus strike. Equal-gate hits after gate 1: <kbd>1</kbd> extra shot or <kbd>2</kbd> Knockoff (once per player per gate).</p>
          <p><kbd data-key="party">P</kbd> party size 1–6 players (starts a fresh round)</p>
          <p><kbd data-key="undo">U</kbd> undo the last shot · <kbd>B</kbd> replay the last shot</p>
          <div class="keys-touch">
            <p><kbd>← →</kbd> aim · <kbd>↑ ↓</kbd> handle height</p>
            <p><kbd>Hold to strike</kbd> press and hold to charge — lift your finger to swing</p>
            <p>On a tablet or wide screen the buttons below change hitting style and party size.</p>
            <p>Party mode: pass the phone, then tap START TURN. Tap UNDO to take back a shot.</p>
          </div>
        </div>
        <button id="vectors-toggle">ELEVATION VECTORS: ON</button>
        <button id="style-cycle">HITTING STYLE: ONE-HAND — H TO CYCLE</button>
        <button id="party-cycle">PARTY: 1 PLAYER — P TO CHANGE</button>
        <button id="open-editor">LEVEL EDITOR — design courses</button>
        <button id="back-editor" class="hidden">◄ BACK TO EDITOR</button>
        <button id="restart">RESET WEMBLY</button>
      </section>
      <section class="card telemetry">
        <div class="card-label">COURSE TELEMETRY</div>
        <div class="telemetry-grid">
          <div><span>GATE</span><strong id="gate">1 / 4</strong></div>
          <div><span>TURNS</span><strong id="turns">0</strong></div>
          <div><span>GRASS</span><strong id="grass">High</strong></div>
          <div><span>WOBBLE</span><strong id="wobble">Tipsy · 28%</strong></div>
        </div>
        <div class="meter-row"><span>POWER</span><div class="meter"><i id="power-fill"></i></div></div>
        <p id="mallet-risk"></p>
        <details id="ball-kit">
          <summary>Starting ball</summary>
          <label>Size <select id="ball-size"><option>2</option><option selected>3</option><option>4</option></select></label>
          <label>Weight <select id="ball-weight"><option>2</option><option selected>3</option><option>4</option></select></label>
          <p>Choose before your first strike. Lava is out of play.</p>
        </details>
        <details>
          <summary id="mallet-workshop-toggle">Mallet workshop</summary>
          <label>Mallet <select id="mallet-select">
            <option value="default">Default</option><option value="special">Special (+18% speed)</option><option value="tuned">Carpenter-tuned (+10% speed)</option>
          </select></label>
          <button type="button" id="mallet-repair">REPAIR &amp; TUNE</button>
          <div id="mallet-status" role="status"></div>
          <p>Release after charging. Holding at full power too long risks a break. Breaking your own mallet gives a 1-in-6.5 chance to unlock Carpenter.</p>
        </details>
        <div class="meter-row"><span>TAMPER</span><div class="meter"><i id="tamper-fill"></i></div><b id="tamper-count">x0</b></div>
        <div class="telemetry-actions">
          <button id="drop-ball" type="button" title="Relocate to a clear lie for one penalty stroke">DROP BALL</button>
          <button id="open-luckshot" type="button" aria-pressed="false">LUCKSHOT</button>
          <button id="open-tutorial" type="button">HOW TO PLAY</button>
          <button id="sound-toggle" type="button" aria-pressed="true">SOUND: ON</button>
          <button id="undo-shot" type="button" title="Undo the last shot (U)" aria-label="Undo the last shot" disabled>UNDO — U</button>
          <button id="replay-shot" type="button" title="Replay the last shot (B)" aria-label="Replay the last shot" class="hidden">REPLAY — B</button>
          <button id="save-highlight" type="button" title="Save this shot as a highlight" aria-label="Save this shot as a highlight" class="hidden">SAVE SHOT</button>
          <button id="open-highlights" type="button" title="Open saved highlights and replay codes" aria-label="Open saved highlights" class="hidden">HIGHLIGHTS</button>
        </div>
        <button id="continue-run" class="continue-run hidden" type="button">CONTINUE SOLO RUN</button>
      </section>
      <section class="card shot-panel">
        <div class="card-label">SHOT READOUT</div>
        <div class="readout"><span>HANDLE HEIGHT</span><b id="height">0.20 m</b></div>
        <div class="readout"><span>HORIZONTAL AIM</span><b id="angle">20°</b></div>
        <div class="readout"><span>LAUNCH ELEVATION</span><b id="launch">11°</b></div>
        <div class="style-preview" id="style-preview" style="--player:#4fa3d1">
          <span class="style-pose" id="style-pose" aria-hidden="true"></span>
          <span class="style-text">
            <span>HITTING STYLE</span>
            <b id="style-name">One-Hand</b>
            <em id="style-hint">Classic one-handed swing. Honest, balanced, no tricks.</em>
          </span>
        </div>
        <div class="event" id="event">Wembly is ready.</div>
        <div class="event" id="park-event-status" role="status"></div>
        <div id="contact-actions" class="hidden" aria-label="Equal-gate hit options">
          <button id="contact-extra" type="button">EXTRA SHOT</button>
          <button id="contact-knockoff" type="button" title="65% chance to hit your own foot">KNOCKOFF</button>
        </div>
        <div id="tuesday-board" class="hidden" aria-label="Trickshots Tuesday leaderboard">
          <div class="card-label" id="strike-board-title">STRIKE LEADERBOARD</div>
          <div id="tuesday-last" role="status"></div><div id="tuesday-leaders"></div>
          <details><summary>Strike history &amp; scoring</summary><p>Gate +10 · equal-gate hit +6 · successful Luckshot +3 · 1 per 3 m, up to 5.</p><ol id="strike-history"></ol></details>
        </div>
      </section>
    </main>
    <section class="touch-controls" aria-label="Touch shot controls">
      <button id="touch-left" type="button" aria-label="Aim left">←</button>
      <button id="touch-right" type="button" aria-label="Aim right">→</button>
      <button id="touch-lower" type="button" aria-label="Lower handle">↓</button>
      <button id="touch-raise" type="button" aria-label="Raise handle">↑</button>
      <button id="touch-strike" type="button">Hold to strike</button>
    </section>
    <footer class="legend"><span class="dot gold"></span> gates <span class="dot red"></span> player balls <span class="dot blue"></span> sacred bicycle <span class="dot coral"></span> movable chair</footer>
    <div id="main-menu" class="main-menu" role="dialog" aria-modal="true" aria-labelledby="menu-title">
      <div class="menu-card">
        <div class="eyebrow">WOBBLY BACKYARD CROQUET</div>
        <h1 id="menu-title">WEMBLY</h1>
        <p class="menu-note">Aim the mallet. Strike the ball. Pass every gate.</p>
        <div class="menu-actions">
          <button id="menu-start" class="primary" type="button">START GAME</button>
          <button id="menu-party" type="button">PARTY SIZE: 1 PLAYER</button>
          <button id="menu-colours" type="button" aria-pressed="false">PLAYER COLOURS: STANDARD</button>
          <button id="menu-motion" type="button" aria-pressed="false">MOTION: FULL</button>
          <button id="menu-keys" type="button">CHANGE KEYS</button>
          <button id="menu-highlights" type="button">HIGHLIGHTS</button>
          <button id="menu-how" type="button">HOW TO PLAY</button>
          <button id="menu-editor" type="button">LEVEL EDITOR</button>
          <button id="menu-kiwa" type="button" aria-haspopup="dialog">KIWA</button>
          <button id="menu-sidegames" type="button" aria-haspopup="dialog">SIDEGAMES</button>
        </div>
      </div>
    </div>
    <dialog id="kiwa" class="menu-card side-menu" aria-labelledby="kiwa-title">
      <h2 id="kiwa-title">KIWA</h2>
      <p id="kiwa-stock"></p>
      <form method="dialog"><button type="submit">BACK</button></form>
    </dialog>
    <dialog id="sidegames" class="menu-card side-menu" aria-labelledby="sidegames-title">
      <h2 id="sidegames-title">SIDEGAMES</h2>
      <p><a href="${import.meta.env.BASE_URL}wrestling-spectacle.html">Play Smack and Wrestling</a></p>
      <p><button id="start-tuesday" type="button">PLAY TRICKSHOTS TUESDAY</button></p>
      <p>On the schedule — not playable yet:</p>
      <ul>
        <li><b>Wednesday:</b> FLY.</li>
        <li><b>Thursday:</b> Lauttaverse — race via lightning rods; bonus for most speed tokens.</li>
        <li><b>Friday:</b> Fighters and Fifties — cats vs dogs. MMA-Mike accepts challenges; Chessman counters with chess. Neither plays the other's game.</li>
        <li><b>Saturday:</b> Elton WASP reports: three couples, contradictory witnesses, and double in-game wagers.</li>
        <li><b>Winter:</b> Indoor practice.</li>
      </ul>
      <form method="dialog"><button type="submit">BACK</button></form>
    </dialog>
    <div id="wrestling" class="wrestling hidden" role="status" aria-live="polite">
      <div class="wrestling-head">WRESTLING AT THE BIG TREE</div>
      <div id="wrestling-variant"></div>
      <div id="wrestling-dq"></div>
      <div id="wrestling-vote"></div>
      <div id="wrestling-round"></div>
      <div id="wrestling-move"></div>
      <div class="wrestling-outcome" id="wrestling-outcome"></div>
    </div>
    <div id="handoff" class="handoff hidden" role="dialog" aria-modal="true" aria-labelledby="handoff-name">
      <div class="handoff-card">
        <div class="eyebrow">PASS THE DEVICE</div>
        <div class="handoff-next"><span class="score-dot"></span><span>NEXT TURN</span></div>
        <h2 id="handoff-name">Generic Croquet Player</h2>
        <p>Take your shot when you are ready.</p>
        <button id="handoff-start" class="primary">START TURN</button>
      </div>
    </div>
    <div id="tutorial" class="tutorial hidden" role="dialog" aria-modal="true" aria-labelledby="tutorial-title">
      <div class="tutorial-card">
        <div class="eyebrow" id="tutorial-count">HOW TO PLAY · 1 / 4</div>
        <h2 id="tutorial-title">Aim the shot</h2>
        <p id="tutorial-body"></p>
        <div class="tutorial-keys" id="tutorial-keys"></div>
        <div class="tutorial-actions">
          <button id="tutorial-skip" type="button">SKIP</button>
          <button id="tutorial-next" type="button" class="primary">NEXT</button>
        </div>
      </div>
    </div>
    <div id="account-modal" class="modal hidden" role="dialog" aria-modal="true" aria-label="Wembly account">
      <div class="modal-card account-card">
        <div class="eyebrow">WEMBLY ACCOUNT</div>
        <h2 id="account-title">SIGN IN</h2>
        <div id="account-view"></div>
        <div class="account-msg hidden" id="account-msg" role="status" aria-live="polite"></div>
        <div class="modal-actions"><button id="account-close">CLOSE</button></div>
      </div>
    </div>
    <div id="keybind-modal" class="modal hidden" role="dialog" aria-modal="true" aria-labelledby="keybind-title">
      <div class="modal-card keybind-card">
        <div class="eyebrow">ACCESSIBILITY · KEYS</div>
        <h2 id="keybind-title">CHANGE KEYS</h2>
        <p>Pick a control, then press the new key. Arrow keys stay as extra aim and handle keys. A key in use swaps with the other control.</p>
        <div id="keybind-list" class="keybind-list"></div>
        <p id="keybind-msg" class="keybind-msg" role="status" aria-live="polite"></p>
        <div class="modal-actions"><button id="keybind-reset" type="button">RESET KEYS</button><button id="keybind-close" type="button" class="primary">CLOSE</button></div>
      </div>
    </div>
    <div id="highlights-modal" class="modal hidden" role="dialog" aria-modal="true" aria-labelledby="highlights-title">
      <div class="modal-card highlights-card">
        <div class="eyebrow">REPLAY · HIGHLIGHTS</div>
        <h2 id="highlights-title">SHOT HIGHLIGHTS</h2>
        <p>Save a shot, play a saved shot again, or share a replay code with a friend.</p>
        <div id="highlight-list" class="highlight-list"></div>
        <p id="highlight-msg" class="keybind-msg" role="status" aria-live="polite"></p>
        <p class="replay-code-label">REPLAY CODE</p>
        <textarea id="replay-code" class="replay-code" rows="3" spellcheck="false" placeholder="Paste a replay code here, then press PLAY CODE."></textarea>
        <div class="modal-actions"><button id="highlight-load" type="button">PLAY CODE</button><button id="highlights-close" type="button" class="primary">CLOSE</button></div>
      </div>
    </div>
    <div id="luck-modal" class="modal hidden">
      <div class="modal-card">
        <div class="eyebrow">OPTIONAL RISK / D&amp;D FLAVOR</div>
        <h2>Try a LUCKSHOT?</h2>
        <div class="chance" id="luck-chance">29%</div>
        <p>Failure may create accidental sidespin and extra wobble. Natural 20 = critical hit. Natural 1 = critical failure.</p>
        <div class="dice"><span>d20 <b id="d20">—</b></span><span>d100 <b id="d100">—</b></span></div>
        <div class="luck-result" id="luck-result">Optional risk: failure may add sidespin and wobble.</div>
        <div class="modal-actions"><button id="luck-no">N / ORDINARY</button><button class="primary" id="luck-yes">Y / TRY LUCK</button></div>
      </div>
    </div>
  `
}
