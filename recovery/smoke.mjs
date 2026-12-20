import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const file = resolve(process.argv[2] ?? 'wembly-recovery.html');
const html = await readFile(file, 'utf8');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const browser = await chromium.launch({ channel: 'chrome', args });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(pathToFileURL(file).href);
  await page.waitForFunction(() => document.querySelector('#status')?.textContent === 'AIMING');
  await page.keyboard.down('Space');
  await page.waitForFunction(() => parseFloat(document.querySelector('#power-fill')?.style.width) > 10);
  await page.keyboard.up('Space');
  await page.waitForFunction(() => document.querySelector('#turns')?.textContent === '1');
  await page.locator('#restart').click();
  assert.equal(await page.locator('#turns').textContent(), '0');
  assert.equal(await page.locator('#gate').textContent(), '1 / 4');
  console.log('Offline Chrome: charged a shot, struck the ball, reset the round.');
  await page.locator('#edit-course').click();
  await page.waitForFunction(() => document.querySelector('#status')?.textContent === 'EDITING');
  await page.locator('#editor-object').selectOption({ label: 'chair' });
  await page.locator('#editor-u').fill('1.001');
  await page.getByRole('button', { name: 'Move obstacle' }).click();
  assert.equal(await page.locator('#editor-message').textContent(), '');
  await page.locator('#editor-u').fill('0.625');
  await page.locator('#editor-v').fill('0.750');
  await page.getByRole('button', { name: 'Move obstacle' }).click();
  assert.equal(await page.locator('#editor-message').textContent(), 'Moved chair. Saved locally.');
  await page.locator('#test-play').click();
  assert.equal(await page.locator('#turns').textContent(), '0');
  assert.equal(await page.locator('#course-editor').isVisible(), false);
  await page.locator('#edit-course').click();
  assert.equal(await page.locator('#editor-u').inputValue(), '0.625');
  await page.reload();
  await page.locator('#edit-course').click();
  assert.equal(await page.locator('#editor-u').inputValue(), '0.625');
  await page.locator('#editor-kind').selectOption('nap-man');
  await page.locator('#editor-add').click();
  await page.locator('#game').click({ position: { x: 550, y: 210 } });
  assert.match(await page.locator('#editor-message').textContent(), /Moved nap-man/);
  assert.notEqual(await page.locator('#editor-v').inputValue(), '0.500');
  const pendingDownload = page.waitForEvent('download');
  await page.locator('#editor-export').click();
  const download = await pendingDownload;
  const saved = await readFile(await download.path(), 'utf8');
  assert.equal(JSON.parse(saved).obstacles.at(-1).kind, 'nap-man');
  await page.locator('#editor-remove').click();
  assert.equal(await page.locator('#editor-object option').count(), 4);
  await page.locator('#editor-undo').click();
  assert.equal(await page.locator('#editor-object option').count(), 5);
  await page.locator('#editor-redo').click();
  assert.equal(await page.locator('#editor-object option').count(), 4);
  await page.locator('#editor-file').setInputFiles({ name: 'layout.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"wembly-recovery-layout-v1","obstacles":[{"kind":"chair","u":2,"v":0}]}') });
  await page.waitForFunction(() => document.querySelector('#editor-message').textContent.includes('Import rejected'));
  assert.equal(await page.locator('#editor-object option').count(), 4);
  await page.locator('#editor-file').setInputFiles({ name: 'layout.json', mimeType: 'application/json', buffer: Buffer.from(saved) });
  await page.waitForFunction(() => document.querySelector('#editor-message').textContent.includes('Imported layout'));
  assert.equal(await page.locator('#editor-object option').count(), 5);
  console.log('Editor: reload persistence, click placement, deletion, JSON round-trip, and invalid-import rollback.');

  const route = page.locator("#editor-route");
  const testPlay = page.locator("#test-play");
  const placement = (kind, x, z, id) => ({ kind, u: x / 18 + 0.5, v: z / 13 + 0.5, id });
  const importRoute = async (obstacles, state) => {
    await page.locator("#editor-file").setInputFiles({ name: "route.json", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ format: "wembly-recovery-layout-v1", obstacles })) });
    await page.waitForFunction(expected => document.querySelector("#editor-route").dataset.route === expected, state);
  };
  assert.equal(await route.getAttribute("data-route"), "open");
  const blocked = [placement("small-tree", -5.8, 3.5, "obstacle-11"), placement("big-tree", -5.2, 3.5, "obstacle-12"),
    placement("rock", 5, 5, "obstacle-13")];
  await importRoute(blocked, "blocked");
  assert.match(await route.textContent(), /Pentagram → GATE 01 — obstacle-12 \(big-tree\)/);
  assert.equal(await testPlay.isDisabled(), true);
  await page.reload();
  await page.waitForFunction(() => document.querySelector("#status").textContent === "EDITING");
  assert.equal(await testPlay.isDisabled(), true);
  await page.locator("#editor-object").selectOption("obstacle-12");
  await page.locator("#editor-u").fill("0.900");
  await page.getByRole("button", { name: "Move obstacle" }).click();
  assert.equal(await route.getAttribute("data-route"), "open");
  assert.equal(await testPlay.isEnabled(), true);
  await page.locator("#editor-undo").click();
  assert.equal(await route.getAttribute("data-route"), "blocked");
  await page.locator("#editor-object").selectOption("obstacle-12");
  await page.locator("#editor-remove").click();
  assert.equal(await route.getAttribute("data-route"), "open");

  const wall = [-8, -4.8, -1.6, 1.6, 4.8, 8].map(x => placement("fallen-tree", x, 1.6));
  await importRoute(wall, "uncertain");
  assert.equal(await testPlay.isEnabled(), true);
  const openWall = wall.map((o, i) => i === 3 ? { ...o, kind: "fallen-tree-with-jump" } : o);
  await importRoute(openWall, "jump");
  assert.match(await route.textContent(), /Trimmed grass.*obstacle-4 \(fallen-tree-with-jump\)/);
  assert.equal(await testPlay.isEnabled(), true);
  await testPlay.click();
  assert.equal(await page.locator("#course-editor").isVisible(), false);
  console.log("Route validation: rolling open; overlapping trees block Gate 01; move/delete recover; fixed wall is uncertain; jump route found and Test Play allowed.");

  await page.locator("#edit-course").click();
  await importRoute([placement("fallen-tree-with-jump", 0, -3)], "open");
  const yaw = page.locator("#editor-yaw"), scale = page.locator("#editor-scale");
  assert.equal(await yaw.inputValue(), "0");
  assert.equal(await scale.inputValue(), "1");
  await yaw.fill("90");
  await scale.fill("1.5");
  await page.getByRole("button", { name: "Apply rotation and scale" }).click();
  assert.match(await page.locator("#clearance-note").textContent(), /Below 0\.66 m/);
  await page.locator("#editor-undo").click();
  assert.equal(await scale.inputValue(), "1");
  await page.locator("#editor-redo").click();
  assert.equal(await scale.inputValue(), "1.5");
  await page.locator("#editor-snap").check();
  await page.locator("#editor-u").fill("0.526");
  await page.locator("#editor-v").fill("0.262");
  await page.getByRole("button", { name: "Move obstacle" }).click();
  assert.equal(await page.locator("#editor-u").inputValue(), "0.528");
  assert.equal(await page.locator("#editor-v").inputValue(), "0.269");
  await page.locator("#editor-view").selectOption("player");
  await page.locator("#editor-view").selectOption("top");
  await page.locator("#editor-kind").selectOption("rock");
  await page.locator("#editor-add").dragTo(page.locator("#game"), { targetPosition: { x: 550, y: 210 } });
  assert.equal(await page.locator("#editor-object option").count(), 2);
  assert.match(await page.locator("#editor-message").textContent(), /Added rock/);
  const transformedPending = page.waitForEvent("download");
  await page.locator("#editor-export").click();
  const transformed = JSON.parse(await readFile(await (await transformedPending).path(), "utf8"));
  assert.deepEqual(transformed.obstacles[0], { id: "obstacle-1", kind: "fallen-tree-with-jump", u: 0.5 + 0.5 / 18,
    v: 0.5 - 3 / 13, yaw: 90, scale: 1.5, jumpClearance: 0.66 });
  await page.reload();
  await page.locator("#edit-course").click();
  assert.equal(await yaw.inputValue(), "90");
  assert.equal(await scale.inputValue(), "1.5");
  for (const invalid of [{ scale: 9 }, { jumpClearance: 0.17 }]) {
    await page.locator("#editor-file").setInputFiles({ name: "invalid.json", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ ...transformed, obstacles: [{ ...transformed.obstacles[0], ...invalid }] })) });
    const error = "scale" in invalid ? "Invalid rotation or scale" : "Jump clearance must match";
    await page.waitForFunction(text => document.querySelector("#editor-message").textContent.includes(text), error);
    assert.equal(await scale.inputValue(), "1.5");
  }
  console.log("Editor transforms: legacy defaults, yaw/scale, undo/redo, snapped move, palette drag, JSON metadata, reload and malformed import rollback.");

  const gateSelect = page.locator('#editor-gate');
  const gateX = page.locator('#editor-gate-x'), gateZ = page.locator('#editor-gate-z');
  const gateOrder = () => gateSelect.locator('option').evaluateAll(options => options.map(o => o.value));
  const uploadGates = async (json, message) => {
    await page.locator('#editor-file').setInputFiles({ name: 'gates.json', mimeType: 'application/json', buffer: Buffer.from(json) });
    await page.waitForFunction(text => document.querySelector('#editor-message').textContent.includes(text), message);
  };
  const legacyGates = JSON.stringify({ format: transformed.format, obstacles: [placement('big-tree', -4, 1)] });
  const defaults = ['gate-01', 'gate-02', 'gate-03', 'gate-04'];
  const editedOrder = ['gate-02', 'gate-01', 'gate-03', 'gate-04'];
  await uploadGates(legacyGates, 'Imported layout');
  await page.getByText('Edit gates', { exact: true }).click();
  assert.deepEqual(await gateOrder(), defaults);
  await gateSelect.selectOption('gate-02');
  assert.deepEqual([await gateX.inputValue(), await gateZ.inputValue()], ['-2', '0.4']);
  const moveGate = async (x, z) => {
    await gateX.fill(x);
    await gateZ.fill(z);
    await page.getByRole('button', { name: 'MOVE GATE', exact: true }).click();
  };
  await moveGate('-4', '1');
  assert.match(await route.textContent(), /GATE 01 → GATE 02.*big-tree/);
  assert.equal(await testPlay.isDisabled(), true);
  await page.locator('#editor-gate-earlier').click();
  assert.deepEqual(await gateOrder(), editedOrder);
  assert.equal(await gateSelect.inputValue(), 'gate-02');
  assert.equal(await page.locator('#editor-gate-earlier').isDisabled(), true);
  assert.match(await route.textContent(), /Pentagram → GATE 02.*big-tree/);
  await page.locator('#editor-gate-later').click();
  assert.deepEqual(await gateOrder(), defaults);
  await page.locator('#editor-undo').click();
  assert.deepEqual(await gateOrder(), editedOrder);
  await page.locator('#editor-redo').click();
  assert.deepEqual(await gateOrder(), defaults);
  await page.locator('#editor-gate-earlier').click();
  await moveGate('-5', '2');
  assert.equal(await route.getAttribute('data-route'), 'open');
  assert.equal(await testPlay.isEnabled(), true);
  const gateDownload = page.waitForEvent('download');
  await page.locator('#editor-export').click();
  const gateJson = await readFile(await (await gateDownload).path(), 'utf8');
  const gateLayout = JSON.parse(gateJson);
  assert.deepEqual(gateLayout.gates, [
    { id: 'gate-02', x: -5, z: 2 }, { id: 'gate-01', x: -5.2, z: 3.5 },
    { id: 'gate-03', x: 2, z: 2.7 }, { id: 'gate-04', x: 5.4, z: -0.7 },
  ]);
  await page.reload();
  await page.locator('#edit-course').click();
  await page.getByText('Edit gates', { exact: true }).click();
  assert.deepEqual(await gateOrder(), editedOrder);
  assert.deepEqual([await gateX.inputValue(), await gateZ.inputValue()], ['-5', '2']);
  const duplicate = { ...gateLayout, gates: [gateLayout.gates[0], ...gateLayout.gates.slice(0, 3)] };
  await uploadGates(JSON.stringify(duplicate), 'Invalid gate ID, order or position');
  assert.deepEqual(await gateOrder(), editedOrder);
  assert.deepEqual([await gateX.inputValue(), await gateZ.inputValue()], ['-5', '2']);
  await uploadGates(legacyGates, 'Imported layout');
  assert.deepEqual(await gateOrder(), defaults);
  assert.deepEqual([await gateX.inputValue(), await gateZ.inputValue()], ['-2', '0.4']);
  console.log('Gate editor: move/reorder updates B6 blocked segments, moving off the tree opens the route; undo/redo, export/reload, duplicate rollback and legacy defaults passed.');

  const hook = 'new WemblyGame($("game"));';
  assert.ok(html.includes(hook), 'Build with vite build --minify false');
  // Fulfill a fresh origin in-browser so the annotated build can exercise real localStorage.
  const instrumented = 'http://wembly.test/';
  await page.route(instrumented, route => route.fulfill({ contentType: 'text/html', body: html.replace(hook, `globalThis.testGame = ${hook}`) }));
  await page.goto(instrumented);
  await page.waitForFunction(() => globalThis.testGame);
  await page.locator('#edit-course').click();
  await page.locator('#editor-file').setInputFiles({ name: 'layout.json', mimeType: 'application/json', buffer: Buffer.from(saved) });
  await page.waitForFunction(() => document.querySelector('#editor-message').textContent.includes('Imported layout'));
  await page.locator('#editor-u').fill('0.625');
  await page.locator('#editor-v').fill('0.750');
  await page.getByRole('button', { name: 'Move obstacle' }).click();
  await page.locator('#test-play').click();
  const layout = await page.evaluate(() => {
    const g = globalThis.testGame;
    const chair = g.obstacles.find(o => o.kind === 'chair').mesh.position;
    const marker = () => g.nextGate.visible && g.nextGate.position.x === g.gates[g.currentGate]?.center.x;
    const first = marker();
    g.ball.position.copy(g.gates[0].center);
    g.resolveGateProgress();
    const second = marker() && g.currentGate === 1;
    for (const gate of g.gates.slice(1)) {
      g.ball.position.copy(gate.center);
      g.resolveGateProgress();
    }
    const hiddenAtFinish = !g.nextGate.visible;
    g.restart();
    return { chair: [chair.x, chair.z], first, second, hiddenAtFinish, reset: marker() };
  });
  assert.deepEqual(layout, { chair: [2.25, 3.25], first: true, second: true, hiddenAtFinish: true, reset: true });
  console.log('Test Play: moved chair used by gameplay; gate marker advances, hides at finish, and resets.');
  const result = await page.evaluate(() => {
    const g = globalThis.testGame;
    function contact(offset, speed) {
      g.restart();
      const chair = g.obstacles.find(o => o.kind === 'chair').mesh.position;
      const x = chair.x;
      g.ball.position.copy(chair); g.ball.position.x += offset;
      g.velocity.set(speed, 0, 0);
      g.resolveObstacles();
      const moved = chair.x - x;
      const rebounded = g.velocity.x;
      const after = chair.clone();
      for (let frame = 0; frame < 60; frame++) g.resolveObstacles();
      const stable = chair.equals(after) && [...chair, ...g.ball.position, ...g.velocity].every(Number.isFinite);
      return { moved, rebounded, stable };
    }
    return { hit: contact(-1, 2), center: contact(0, 2), leaving: contact(-1, -2) };
  });
  for (const hit of [result.hit, result.center]) {
    assert.ok(Math.abs(hit.moved - 0.16) < 1e-10 && hit.rebounded < 0 && hit.stable, JSON.stringify(hit));
  }
  assert.deepEqual(result.leaving, { moved: 0, rebounded: -2, stable: true });
  assert.deepEqual(errors, []);
  console.log('Chair: normal and centered hits nudge once; separating contact adds no impulse; no drift or NaN.');
  const nap = await page.evaluate(() => {
    const g = globalThis.testGame;
    const { mesh } = g.obstacles.find(o => o.kind === 'nap-man');
    const start = mesh.position.clone();
    g.ball.position.copy(start);
    g.ball.position.x -= 0.9;
    g.velocity.set(2, 0, 0);
    g.resolveObstacles();
    return { fixed: mesh.position.equals(start), vx: g.velocity.x, notice: document.querySelector('#event').textContent };
  });
  assert.deepEqual(nap, { fixed: true, vx: -1.3, notice: 'Zzz… Nap-Man stayed asleep.' });
  console.log('Nap-Man stays put, deflects the ball with speed loss, and shows a snore cue.');
  const trees = await page.evaluate(() => {
    const g = globalThis.testGame;
    const kinds = ['fallen-tree', 'fallen-tree-with-jump', 'big-tree', 'small-tree'];
    g.replaceLayout({ ...JSON.parse(g.layoutJson()),
      obstacles: kinds.map((kind, i) => ({ kind, u: [0.2, 0.8, 0.2, 0.8][i], v: i < 2 ? 0.25 : 0.75 })) });
    function contact(kind, heightDelta) {
      const tree = g.obstacles.find(o => o.kind === kind);
      const start = tree.mesh.position.clone();
      const x = kind.startsWith('fallen-tree') ? 1 : 0;
      g.ball.position.set(start.x + x, start.y + 2 * tree.radius + 0.22 + heightDelta, start.z - tree.radius - 0.1);
      g.velocity.set(0, 0, 2);
      g.resolveObstacles();
      const velocity = [...g.velocity];
      for (let i = 0; i < 30; i++) g.resolveObstacles();
      return { fixed: tree.mesh.position.equals(start), vz: g.velocity.z, stable: velocity.every((v, i) => Number.isFinite(v) && v === g.velocity.getComponent(i)) };
    }
    return {
      saved: JSON.parse(g.layoutJson()).obstacles.map(o => o.kind),
      below: contact(kinds[1], -0.001), equal: contact(kinds[1], 0), above: contact(kinds[1], 0.001),
      fixed: [contact(kinds[0], 0.01), contact(kinds[2], -0.1), contact(kinds[3], -0.1)],
    };
  });
  assert.deepEqual(trees.saved, ['fallen-tree', 'fallen-tree-with-jump', 'big-tree', 'small-tree']);
  const bounce = { fixed: true, vz: -1.16, stable: true };
  const clear = { fixed: true, vz: 2, stable: true };
  assert.deepEqual(trees.below, bounce);
  assert.deepEqual(trees.equal, clear);
  assert.deepEqual(trees.above, clear);
  assert.deepEqual(trees.fixed, [bounce, bounce, bounce]);
  await page.locator('#edit-course').click();
  await page.locator('#editor-object').selectOption({ label: 'fallen-tree-with-jump' });
  assert.equal(await page.locator('#clearance-note').isVisible(), true);
  const guideMatches = () => page.evaluate(() => {
    const g = globalThis.testGame;
    const guide = g.clearanceGuide;
    const selected = g.obstacles.find(o => o.kind === 'fallen-tree-with-jump');
    return guide.visible && guide.position.equals(selected.mesh.position) && guide.children[1].position.y === 2 * selected.radius;
  });
  assert.equal(await guideMatches(), true);
  await page.locator('#editor-view').selectOption('angled');
  assert.equal(await guideMatches(), true);
  await page.locator('#editor-clearance').uncheck();
  assert.equal(await page.locator('#clearance-note').isVisible(), false);
  assert.equal(await page.evaluate(() => globalThis.testGame.clearanceGuide.visible), false);
  await page.locator('#editor-clearance').check();
  await page.locator('#test-play').click();
  assert.equal(await page.evaluate(() => globalThis.testGame.clearanceGuide.visible), false);
  assert.deepEqual(errors, []);
  console.log('Trees serialize; fixed trees rebound; jump log clears exactly at its threshold.');
  await page.locator("#edit-course").click();
  await page.locator("#editor-file").setInputFiles({ name: "scaled.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(transformed)) });
  await page.waitForFunction(() => document.querySelector("#editor-scale").value === "1.5");
  assert.equal(await guideMatches(), true);
  await page.locator("#test-play").click();
  const posed = await page.evaluate(() => {
    const g = globalThis.testGame;
    const log = g.obstacles[0];
    const { x, y, z } = log.mesh.position;
    const contact = (dx, dz, height) => {
      g.restart();
      g.ball.position.set(x + dx, height, z + dz);
      g.velocity.set(2, 0, 0);
      g.resolveObstacles();
      return g.velocity.x;
    };
    const threshold = y + 2 * log.radius + 0.22;
    return { yaw: log.mesh.rotation.y, scale: log.mesh.scale.x, radius: log.radius,
      oldAxis: contact(-1.5, 0, threshold - 0.001), below: contact(-0.5, 1.5, threshold - 0.001),
      equal: contact(-0.5, 1.5, threshold) };
  });
  assert.deepEqual(posed, { yaw: Math.PI / 2, scale: 1.5, radius: 0.33, oldAxis: 2, below: -1.16, equal: 2 });
  assert.deepEqual(errors, []);
  console.log("Test Play uses imported rotated/scaled collider; scaled guide and exact clearance threshold match.");
  const replay = await page.evaluate(({ wall, openWall }) => {
    const g = globalThis.testGame;
    function fly(layout) {
      g.replaceLayout({ ...JSON.parse(g.layoutJson()), obstacles: layout });
      g.restart();
      // Use a temporary placement to read the live terrain elevation at the shot origin.
      g.addObstacle("rock", 1.6, 3.35);
      g.ball.position.copy(g.obstacles.at(-1).mesh.position);
      g.ball.position.y += 0.22;
      g.removeObstacle(g.obstacles.length - 1);
      g.angle = Math.PI;
      g.grass = "Trimmed";
      g.handleHeight = 1.1;
      g.power = 0.65;
      g.charging = true;
      g.releaseShot();
      let crossed = false, bank = false;
      for (let frame = 0; frame < 75 && g.shotInMotion; frame++) {
        g.updatePhysics(1 / 60);
        crossed ||= g.ball.position.z < 1;
        bank ||= g.velocity.z > 0.5;
      }
      return { crossed, bank };
    }
    return { fixed: fly(wall), jump: fly(openWall) };
  }, { wall, openWall });
  assert.deepEqual(replay, { fixed: { crossed: false, bank: true }, jump: { crossed: true, bank: false } });
  console.log("Live shot replay: the same lofted shot banks off the fixed wall and crosses the jump log.");
  const originalSign = await page.evaluate(() => globalThis.testGame.gates[1].sign.material.map.image.toDataURL());
  await page.locator('#edit-course').click();
  await uploadGates(gateJson, 'Imported layout');
  await page.waitForFunction(() => document.querySelector('#editor-gate option')?.value === 'gate-02');
  await testPlay.click();
  const liveGates = await page.evaluate(originalSign => {
    const g = globalThis.testGame;
    const xz = ({ x, z }) => [x, z];
    const start = xz(g.ball.position), finish = xz(g.finishTarget.center);
    const positions = g.gates.map(gate => xz(gate.sign.getWorldPosition(gate.center.clone())));
    const signChanged = g.gates[0].sign.material.map.image.toDataURL() !== originalSign;
    const markers = [xz(g.nextGate.position)];
    const step = (x, z) => {
      g.ball.position.set(x, 0, z);
      g.velocity.set(0.2, 0, 0);
      g.shotInMotion = true;
      g.updatePhysics(0);
      return g.currentGate;
    };
    const progression = [step(...finish), step(-5.2, 3.5), step(-2, 0.4), step(-5, 2)];
    markers.push(xz(g.nextGate.position));
    progression.push(step(-5.2, 3.5), step(2, 2.7), step(5.4, -0.7));
    const markerHidden = !g.nextGate.visible;
    step(...finish);
    return { start, finish, positions, signChanged, markers, progression, markerHidden, won: g.won };
  }, originalSign);
  assert.deepEqual(liveGates, {
    start: [-7.8, 4.4], finish: [7.8, -3.1], positions: [[-5, 2], [-5.2, 3.5], [2, 2.7], [5.4, -0.7]],
    signChanged: true, markers: [[-5, 2], [-5.2, 3.5]], progression: [0, 0, 0, 1, 2, 3, 4], markerHidden: true, won: true,
  });
  assert.deepEqual(errors, []);
  console.log('Edited gate replay: rendered sign and marker at moved Gate 02, old position and out-of-order visits ignored; Gate 02 → 01 → 03 → 04 → fixed finish completes.');

  await page.locator('#edit-course').click();
  await page.locator('#editor-view').selectOption('top');
  await page.waitForFunction(() => globalThis.testGame.camera.position.z === 0.01);
  const layoutState = () => page.evaluate(() => JSON.parse(globalThis.testGame.layoutJson()));
  const screen = (group, id) => page.evaluate(({ group, id }) => {
    const g = globalThis.testGame;
    const item = g[group].find(item => item.id === id);
    const mesh = group === 'gates' ? item.mesh.children[2] : item.mesh.children[0];
    const p = mesh.getWorldPosition(mesh.position.clone()).project(g.camera);
    const { left, top, width, height } = g.canvas.getBoundingClientRect();
    return { x: left + (p.x + 1) * width / 2, y: top + (1 - p.y) * height / 2 };
  }, { group, id });
  const fixture = await layoutState();
  fixture.obstacles = [placement('chair', 2, -3, 'obstacle-1')];
  await page.locator('#editor-file').setInputFiles({ name: 'drag.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)) });
  await page.waitForFunction(() => document.querySelector('#editor-message').textContent.includes('Imported layout'));
  const beforeDrag = await layoutState();
  const gateId = beforeDrag.gates[0].id;
  const chairId = beforeDrag.obstacles.find(o => o.kind === 'chair').id;
  const beginDrag = async (group, id) => {
    const { x, y } = await screen(group, id);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 54, y - 25, { steps: 4 });
  };
  await beginDrag('gates', gateId);
  assert.equal(await page.locator('#editor-gate').inputValue(), gateId);
  assert.deepEqual(await layoutState(), beforeDrag, 'Drag preview must not save until release');
  assert.equal(await page.evaluate(() => {
    const gate = globalThis.testGame.gates[0];
    return gate.mesh.position.x !== gate.center.x;
  }), true, 'Gate mesh follows the pointer before release');
  await page.mouse.up();
  const afterGate = await layoutState();
  assert.notDeepEqual(afterGate.gates, beforeDrag.gates, 'Dragging a gate must move its real target');
  assert.deepEqual(afterGate.obstacles, beforeDrag.obstacles);
  await beginDrag('obstacles', chairId);
  assert.equal(await page.locator('#editor-object').inputValue(), chairId);
  await page.mouse.up();
  const afterChair = await layoutState();
  assert.notDeepEqual(afterChair.obstacles, afterGate.obstacles);
  assert.deepEqual(afterChair.gates, afterGate.gates);
  await page.locator('#editor-undo').click();
  assert.deepEqual(await layoutState(), afterGate, 'One undo reverses a whole drag');
  await page.locator('#editor-redo').click();
  assert.deepEqual(await layoutState(), afterChair);
  await beginDrag('obstacles', chairId);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.deepEqual(await layoutState(), afterChair, 'Escape must discard the drag');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('wembly-recovery-layout-v1'))), afterChair);
  await page.reload();
  await page.waitForFunction(() => globalThis.testGame);
  assert.deepEqual(await layoutState(), afterChair);
  assert.deepEqual(errors, []);
  console.log('Viewport drag: gates and obstacles move independently; release saves, undo/redo is atomic, Escape cancels.');
} finally { await browser.close(); }
