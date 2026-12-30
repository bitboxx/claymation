#!/usr/bin/env node
// Seven creatures with two arms and two legs, as on the front page, each moved by kit.alive(): how long their poses
// take on the main thread, how long the draw takes to submit (the processor's bending sends every point again
// here), and how long the graphics card takes, bent on the processor and then in the shader. Each mode gets a fresh
// tab, 12 frames to warm up and 120 timed frames, and the last frame of each is saved to compare.
//   CHROME_FLAGS=--use-angle=metal node scripts/bench-pose-browser.mjs [--size 1280x720]
// tests/chrome.mjs uses SwiftShader unless CHROME_FLAGS says otherwise; check the device on the first line.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, serve } from '../tests/chrome.mjs';

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const size = (arg('--size') ?? '1280x720').split('x').map(Number);
const root = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-bench-'));
for (const [name, folder] of Object.entries({ assets: 'skills/claymation/assets', three: 'skills/claymation/node_modules/three' })) fs.symlinkSync(path.join(root, folder), path.join(dir, name), 'junction');
fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><meta name="viewport" content="width=device-width"><link rel="icon" href="data:,"><body style="margin:0">
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>`);

async function measure(gpu, [W, H]) {
  const THREE = await import('three'), kit = await import('/assets/lib/index.js');
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.setSize(W, H); document.body.append(renderer.domElement);
  renderer.info.autoReset = false;
  const gl = renderer.getContext(), timer = gl.getExtension('EXT_disjoint_timer_query_webgl2'), info = gl.getExtension('WEBGL_debug_renderer_info');
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, W / H, 0.1, 60); camera.position.set(0, 2.6, 17.5); camera.lookAt(0, 0.8, 0);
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
  const poses = [], submits = [], frames = [], queries = [];
  const frame = () => new Promise(requestAnimationFrame);
  const collect = () => { while (queries.length && gl.getQueryParameter(queries[0], gl.QUERY_RESULT_AVAILABLE)) { const q = queries.shift(); frames.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q); } };
  for (let i = -12; i < 120; i++) {
    await frame(); if (timer) collect();
    const t0 = performance.now(); for (const l of lives) l.step(); const t1 = performance.now();
    const q = timer && i >= 0 ? gl.createQuery() : null; if (q) { queries.push(q); gl.beginQuery(timer.TIME_ELAPSED_EXT, q); }
    renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera); const t2 = performance.now();
    if (q) gl.endQuery(timer.TIME_ELAPSED_EXT);
    if (i >= 0) { poses.push(t1 - t0); submits.push(t2 - t1); }
  }
  gl.flush(); for (const end = performance.now() + 5000; queries.length && performance.now() < end;) { await new Promise((r) => setTimeout(r, 5)); collect(); }
  const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return +((s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2).toFixed(3); };
  return { mode: gpu ? 'gpu' : 'cpu', points, pose: median(poses), submit: median(submits), gpu: median(frames), device: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL), image: renderer.domElement.toDataURL() };
}

let server, browser;
try {
  server = await serve(dir); const port = server.address().port;
  browser = await launch();
  fs.mkdirSync(path.join(root, 'out'), { recursive: true });
  const base = `http://127.0.0.1:${port}/`, out = fs.mkdtempSync(path.join(root, 'out', 'bench-pose-'));
  const results = [];
  for (const gpu of [false, true, false, true]) {
    const tab = await browser.open();
    try {
      await tab.go(base); const r = await tab.js(`(${measure.toString()})(${gpu}, ${JSON.stringify(size)})`);
      const errors = tab.logs.filter(([kind]) => kind !== 'warning'); if (errors.length) throw Error(JSON.stringify(errors));
      fs.writeFileSync(path.join(out, `${r.mode}-${results.length}.png`), Buffer.from(r.image.split(',')[1], 'base64')); delete r.image;
      if (!results.length) console.log(r.device, `${size.join('x')}, ${r.points} points in 7 creatures. Medians of 120 frames, in ms.`, await tab.js('navigator.userAgent'));
      delete r.device; results.push(r); console.log(JSON.stringify(r));
    } finally { await tab.close(); }
  }
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 1)); console.log('frames and results in', out);
} finally {
  browser?.close(); server?.close(); fs.rmSync(dir, { recursive: true, force: true });
}
