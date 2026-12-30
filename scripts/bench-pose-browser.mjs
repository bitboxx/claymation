#!/usr/bin/env node
// Seven creatures with two arms and two legs, as on the front page, each moved by kit.alive() 12 times a second and
// drawn when they move, as the page does. Three runs, each bent on the processor and then in the shader:
//   idle   nobody touches them.
//   hover  a mouse goes to and fro over all seven: a raycast on every screen refresh, as the page does for the cursor.
//   press  a finger presses one for a second and a half, moving a little, then lets go and presses the next: a raycast
//          on every refresh, and the dent deepened and the clay marked again on every pose, as the page does.
// What it reports, in ms, medians over 10 seconds after 1 to warm up:
//   pose     kit.alive() stepping all seven, and the press, once a pose
//   hand     the raycasts of one refresh (and, in the shader, the bending they need after a pose)
//   submit   renderer.render() once a pose (on the processor this sends every point again)
//   busy     everything above in one twelfth of a second, and long its busiest refresh
//   refresh  the time between two screen refreshes, and the 95th percentile of it: above the screen's own interval
//            when frames are missed
//   gpu      the graphics card per drawn frame, where the browser lets a page time it
//   CHROME_FLAGS=--use-angle=metal node scripts/bench-pose-browser.mjs [--size 1280x720] [--seconds 10] [--repeat 2]
//   node scripts/bench-pose-browser.mjs --adb <serial>     Chrome on an Android device, unlocked: it opens Chrome, runs in
//                                                          tabs of its own, closes them and goes back to the home screen
// tests/chrome.mjs uses SwiftShader unless CHROME_FLAGS says otherwise; check the device on the first line.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, openTab, serve, wait } from '../tests/chrome.mjs';

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const size = (arg('--size') ?? '1280x720').split('x').map(Number), seconds = Number(arg('--seconds') ?? 10), repeat = Number(arg('--repeat') ?? 2), serial = arg('--adb');
const root = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-bench-'));
for (const [name, folder] of Object.entries({ assets: 'skills/claymation/assets', three: 'skills/claymation/node_modules/three' })) fs.symlinkSync(path.join(root, folder), path.join(dir, name), 'junction');
fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><meta name="viewport" content="width=device-width"><link rel="icon" href="data:,"><body style="margin:0">
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>`);

async function measure(gpu, [W, H], run, seconds) {
  const THREE = await import('three'), kit = await import('/assets/lib/index.js');
  await navigator.wakeLock?.request('screen').catch(() => {});            // a phone's screen stays on while it runs
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.setSize(W, H); document.body.append(renderer.domElement);
  const gl = renderer.getContext(), timer = gl.getExtension('EXT_disjoint_timer_query_webgl2'), info = gl.getExtension('WEBGL_debug_renderer_info');
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, W / H, 0.1, 60); camera.position.set(0, 2.6, 17.5); camera.lookAt(0, 0.8, 0); camera.updateMatrixWorld();
  const set = kit.claySet(scene, { size: 16 }); kit.setupRenderer(renderer, set);
  const ring = (r, n, cy) => Array.from({ length: n }, (_, i) => { const a = (i / (n - 1)) * Math.PI * 2; return [Math.cos(a) * r, cy + Math.sin(a) * r]; });
  const colors = [0xd9472f, 0x3b84cc, 0xf0ae27, 0x4b9a4a, 0x8e5bb5, 0xe8848f, 0x2f9c95];
  const lives = colors.map((color, i) => {
    const d = kit.doodle([{ points: ring(0.5, 48, 0.75), color }], { seed: i + 2, gpu });
    d.pull([[-0.4, 0.85], [-0.75, 1.05], [-0.95, 1.3]], true); d.pull([[0.4, 0.85], [0.75, 1.05], [0.95, 1.3]], true);
    d.pull([[-0.2, 0.32], [-0.22, -0.05]], true); d.pull([[0.2, 0.32], [0.22, -0.05]], true);
    scene.add(d.group); const life = kit.alive(d, { seed: i + 2 }); life.at[0] = (i - 3) * 2.3; return life;
  });
  let points = 0; scene.traverse((o) => { if (o.isMesh && o.userData.piece) points += o.geometry.attributes.position.count; });

  // The hand, as the page has it: what a pointer touches, and where that is on the clay at rest.
  const ray = new THREE.Raycaster(), at = new THREE.Vector2(), things = lives.flatMap(({ d }) => [...d.pieces.map((p) => p.mesh), ...d.eyes.map((e) => e.group)]);
  const touched = (x, y) => { ray.setFromCamera(at.set(x, y), camera); return ray.intersectObjects(things, true)[0]; };
  const onScreen = (life) => new THREE.Vector3(life.at[0], 0.75, 0).project(camera);
  const atRest = ({ face, object, point }) => {
    const piece = object.userData.piece, g = object.geometry.attributes, w = new THREE.Vector3(), p = object.worldToLocal(point.clone()), P = [face.a, face.b, face.c].map((i) => new THREE.Vector3().fromBufferAttribute(g.position, i));
    THREE.Triangle.getBarycoord(p, ...P, w); const mix = (arr) => [0, 1, 2].map((k) => arr[face.a * 3 + k] * w.x + arr[face.b * 3 + k] * w.y + arr[face.c * 3 + k] * w.z);
    const n = mix(piece.baseN), l = Math.hypot(...n) || 1; return { p: mix(piece.base).map((v) => +v.toFixed(3)), n: n.map((v) => +(v / l).toFixed(3)) };
  };
  let press = null, presses = 0, tick = 0;
  const hand = (t) => {
    if (run === 'hover') { const s = Math.sin(t / 1600); touched(s * 0.85, onScreen(lives[3]).y + Math.cos(t / 700) * 0.05); return; }
    if (!press) {                                                          // a finger comes down on the next one along
      const life = lives[2 + (presses % 3)], c = onScreen(life), h = touched(c.x, c.y); if (!h?.object.userData.piece) return;
      const r = 0.12, mark = { r, depth: r * 0.32, path: [atRest(h)], most: r * 0.55 }, d = life.d;
      life.freeze({ squash: 0.965, bend: -0.03, shut: 0.2, mouth: 'oh', sway: 0 }); d.mark(mark);
      press = { life, d, mark, c, t, age: 0, dirty: false, easing: 0 }; presses++; return;
    }
    if (press.easing) return;
    const { c, mark } = press, h = touched(c.x + Math.cos((t - press.t) / 120) * 0.015, c.y + Math.sin((t - press.t) / 120) * 0.02);
    if (press.d.pieces.includes(h?.object.userData.piece)) {
      const spot = atRest(h), last = mark.path.at(-1).p; if (Math.hypot(...spot.p.map((v, k) => v - last[k])) > mark.r * 0.4 && mark.path.length < 60) { mark.path.push(spot); press.dirty = true; }
    }
  };
  const work = () => {                                                     // once a pose, as the page does
    if (!press) return;
    const { life, d, mark } = press;
    if (press.easing) {                                                    // let go: it fills out again, then the next press
      mark.depth += (mark.r * 0.2 - mark.depth) * 0.36; d.remark();
      if (++press.easing > 9) { d.undo(); press = null; }
      return;
    }
    press.age++; const depth = Math.min(mark.most, mark.r * (0.32 + press.age * 0.03)); if (depth !== mark.depth || press.dirty) { mark.depth = depth; d.remark(); }
    const k = Math.min(1, press.age / 18); Object.assign(life.hold, { squash: 0.965 - 0.2 * k, sway: k * 0.5 * (press.age % 2 ? 1 : -1), shut: Math.max(life.hold.shut, k * 0.8) });
    if (k > 0.5) life.hold.bend = (press.age % 2 ? 0.03 : -0.03) * k;
    press.dirty = false; if (press.age >= 18) { life.hold = null; press.easing = 1; }
  };

  const rows = { pose: [], hand: [], submit: [], busy: [], busiest: [], refresh: [], gpu: [] }, queries = [];
  const frame = () => new Promise(requestAnimationFrame);
  const collect = () => { while (queries.length && gl.getQueryParameter(queries[0], gl.QUERY_RESULT_AVAILABLE)) { const q = queries.shift(); if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) rows.gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q); } };
  let start = await frame(), last = start, period = null;
  for (;;) {
    const now = await frame(); if (timer) collect();
    const timing = now - start > 1000; if (now - start > 1000 * (seconds + 1)) break;
    const t0 = performance.now(); if (run !== 'idle') hand(now); const t1 = performance.now();
    let pose = 0, submit = 0; const step = Math.floor((now - start) * 12 / 1000);
    if (step !== tick) {
      tick = step; work(); for (const l of lives) l.step(); const t2 = performance.now();
      const q = timer && timing ? gl.createQuery() : null; if (q) { queries.push(q); gl.beginQuery(timer.TIME_ELAPSED_EXT, q); }
      renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera); const t3 = performance.now(); if (q) gl.endQuery(timer.TIME_ELAPSED_EXT);
      pose = t2 - t1; submit = t3 - t2;
      if (timing) { rows.pose.push(pose); rows.submit.push(submit); if (period) { rows.busy.push(period.sum); rows.busiest.push(period.most); } }
      period = { sum: 0, most: 0 };
    }
    if (timing) {
      const all = t1 - t0 + pose + submit; if (period) { period.sum += all; period.most = Math.max(period.most, all); }
      if (run !== 'idle') rows.hand.push(t1 - t0); rows.refresh.push(now - last);
    }
    last = now;
  }
  gl.flush(); for (const end = performance.now() + 5000; queries.length && performance.now() < end;) { await new Promise((r) => setTimeout(r, 5)); collect(); }
  const q = (a, p = 0.5) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor((s.length - 1) * p))].toFixed(3); };
  return {
    run, mode: gpu ? 'gpu' : 'cpu', points, poses: rows.pose.length, presses,
    pose: q(rows.pose), hand: q(rows.hand), submit: q(rows.submit), busy: q(rows.busy), busiest: q(rows.busiest), refresh: q(rows.refresh), refresh95: q(rows.refresh, 0.95), gpu: q(rows.gpu),
    device: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL), image: run === 'idle' ? renderer.domElement.toDataURL() : null,
  };
}

// On a device over adb: its Chrome's debugging socket here, and this server there.
const adb = (...a) => execFileSync('adb', ['-s', serial, ...a], { encoding: 'utf8' });
const forwards = [];
let server, browser, port, forwarded = null;
try {
  server = await serve(dir); port = server.address().port;
  if (serial) {
    // Chrome on Android will not make a tab when asked over the debugging socket: an intent opens the page, and the
    // tab it lands in is the one to drive. Its socket is chrome_devtools_remote, or that and its process id when
    // another browser on the device took the name first. Each socket tried gets a port of its own: fetch() keeps a
    // connection open, and one port moved to another socket would still reach the first.
    adb('reverse', `tcp:${port}`, `tcp:${port}`);
    const find = async () => {
      for (const name of new Set(adb('shell', 'cat', '/proc/net/unix').match(/(?<=@)chrome_devtools_remote[_0-9]*/g))) {
        const local = Number(adb('forward', 'tcp:0', `localabstract:${name}`).trim()); forwards.push(local);
        const v = await fetch(`http://127.0.0.1:${local}/json/version`, { signal: AbortSignal.timeout(5000) }).then((r) => r.json()).catch(() => null);
        if (v?.['Android-Package'] === 'com.android.chrome') { forwarded = local; return; }
      }
      throw Error('Chrome is not running with a debugging socket');
    };
    let n = 0;
    browser = { close() {}, async open() {
      const url = `http://127.0.0.1:${port}/?tab=${++n}`; adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url, 'com.android.chrome');
      let pages = [];
      for (const t0 = Date.now(); Date.now() - t0 < 60000; await wait(500)) {
        if (!forwarded) await find().catch(() => {});
        pages = forwarded ? await fetch(`http://127.0.0.1:${forwarded}/json/list`).then((r) => r.json()).catch(() => []) : [];
        const t = pages.find((x) => x.type === 'page' && x.url === url); if (t) return openTab(forwarded, t);
      }
      throw Error(`Chrome did not open ${url}. Port: ${forwarded}, ${pages.length} pages, of them here: ${JSON.stringify(pages.filter((x) => /127\.0\.0\.1|^chrome-error|^about:/.test(x.url)).map((x) => x.url))}`);
    } };
  } else browser = await launch();
  fs.mkdirSync(path.join(root, 'out'), { recursive: true });
  const base = `http://127.0.0.1:${port}/`, out = fs.mkdtempSync(path.join(root, 'out', 'bench-pose-'));
  const results = [];
  for (const run of ['idle', 'hover', 'press']) for (let i = 0; i < repeat * 2; i++) {
    const gpu = i % 2 === 1;
    const tab = await browser.open();
    try {
      await tab.send('Page.bringToFront').catch(() => {}); await tab.go(base); await wait(300);
      // A slow device takes longer to build seven creatures than one call may take: start it, then ask for the result.
      await tab.js(`window.result = null; (${measure.toString()})(${gpu}, ${JSON.stringify(size)}, ${JSON.stringify(run)}, ${seconds}).then((r) => { window.result = r; }, (e) => { window.result = { error: String(e.stack ?? e) }; })`, false);
      if (await tab.until('window.result', 300000, 1000) < 0) throw Error('no result after 5 minutes');
      const r = await tab.js('window.result'); if (r.error) throw Error(r.error);
      const errors = tab.logs.filter(([kind]) => kind !== 'warning'); if (errors.length) throw Error(JSON.stringify(errors));
      if (r.image) fs.writeFileSync(path.join(out, `${r.mode}-${results.length}.png`), Buffer.from(r.image.split(',')[1], 'base64')); delete r.image;
      if (!results.length) console.log(r.device, `${size.join('x')}, ${r.points} points in 7 creatures. Medians over ${seconds} s, in ms.`, await tab.js('navigator.userAgent'));
      delete r.device; results.push(r); console.log(JSON.stringify(r));
    } finally { await tab.close(); }
  }
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 1)); console.log('frames and results in', out);
} finally {
  browser?.close(); server?.close(); fs.rmSync(dir, { recursive: true, force: true });
  if (serial) for (const a of [...forwards.map((f) => ['forward', '--remove', `tcp:${f}`]), ['reverse', '--remove', `tcp:${port}`], ['shell', 'input', 'keyevent', 'KEYCODE_HOME']]) { try { adb(...a); } catch {} }
}
