#!/usr/bin/env node
// Run with CHROME_FLAGS=--use-angle=metal on macOS, or point CHROME at another Chrome.
// tests/chrome.mjs otherwise uses SwiftShader. Check the printed device before comparing runs.
// No download or build step: uses the installed skill, the scene modules and a temporary page.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, serve } from '../tests/chrome.mjs';

const compare = process.argv[2] === '--compare';
const root = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-bench-'));
for (const [name, folder] of Object.entries({
  assets: 'skills/claymation/assets', three: 'skills/claymation/node_modules/three',
  scenes: 'evals/round2/scenes',
})) fs.symlinkSync(path.join(root, folder), path.join(dir, name), 'junction');
fs.writeFileSync(path.join(dir, 'index.html'), `<link rel="icon" href="data:,">
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>`);

async function measure(name, mode, capture) {
  const THREE = await import('three');
  const { createStage } = await import('/assets/lib/claystage.js');
  const src = name === 'lighthouse' ? '/scenes/lighthouse-night.js' :
    name === 'pad-hop' ? '/assets/games/pad-hop/scene.js' : '/assets/scenes/' + name + '.js';
  const mod = await import(src);
  const scene = { meta: mod.meta, build(ctx) {
    const sea = ctx.kit.sea;
    return mod.build({ ...ctx, kit: { ...ctx.kit, sea: (options) => sea({ ...options, gpu: mode === 'gpu' }) } });
  } };
  const renderer = new THREE.WebGLRenderer();
  renderer.setSize(1280, 720);
  renderer.info.autoReset = false;
  const gl = renderer.getContext(), timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const device = gl.getExtension('WEBGL_debug_renderer_info');
  const start = performance.now();
  const stage = await createStage(scene, { renderer, width: 1280, height: 720, headless: true,
    overrides: mode === 'direct' ? { lens: false } : { fastClay: mode === 'fast' } });
  const build = performance.now() - start;
  if (mode === 'no-shadows') renderer.shadowMap.enabled = false;
  // Keep the physical material and its lighting, but remove the kit's custom shader code.
  if (mode === 'no-clay') stage.scene.traverse((o) => {
    for (const m of [o.material].flat()) if (m?.userData.clay) m.onBeforeCompile = () => {};
  });
  let image;
  const poses = [], draws = [], gpu = [], queries = [], triangles = [], calls = [];
  const frame = () => new Promise(requestAnimationFrame);
  function collect() {
    if (!timer) return;
    if (gl.getParameter(timer.GPU_DISJOINT_EXT)) throw Error('Disjoint GPU clock, rerun.');
    while (queries.length && gl.getQueryParameter(queries[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = queries.shift();
      gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(q);
    }
  }
  for (let i = -8; i < 32; i++) {
    await frame();
    collect();
    renderer.info.reset();
    const t = performance.now();
    stage.pose((i + 8) / stage.meta.fps);
    const posed = performance.now();
    if (timer && i >= 0) {
      const q = gl.createQuery(); queries.push(q); gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
    }
    const before = performance.now();
    stage.redraw();
    const done = performance.now();
    if (i < 0) continue;
    if (timer) gl.endQuery(timer.TIME_ELAPSED_EXT);
    // Read before the next animation frame clears the canvas, outside the timed draw.
    if (capture && i === 31) image = renderer.domElement.toDataURL();
    poses.push(posed - t); draws.push(done - before);
    triangles.push(renderer.info.render.triangles); calls.push(renderer.info.render.calls);
  }
  // Headless Chrome can run animation frames ahead of the GPU. Flush the last query
  // and wait for actual elapsed time instead of counting animation frames.
  gl.flush();
  for (const end = performance.now() + 5000; queries.length && performance.now() < end;) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    collect();
  }
  if (queries.length) throw Error('GPU timings did not arrive.');
  function median(a) {
    if (!a.length) return null;
    a = a.slice().sort((x, y) => x - y);
    return +((a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2).toFixed(3);
  }
  const result = { name, mode, build: Math.round(build), pose: median(poses), submit: median(draws),
    gpu: median(gpu), calls: median(calls), triangles: median(triangles),
    device: device && gl.getParameter(device.UNMASKED_RENDERER_WEBGL) };
  if (capture) Object.assign(result, { image, samples: gpu });
  renderer.dispose();
  return result;
}

let server, browser;
try {
  server = await serve(dir);
  browser = await launch();
  if (compare) {
    const { compareClay } = await import('./compare-clay.mjs');
    await compareClay(run, process.argv[3]);
  } else {
    const scenes = process.argv.length > 2 ? process.argv.slice(2) :
      ['lighthouse', 'breakfast', 'balloon-hill', 'clay-letters', 'lily-pond', 'pad-hop'];
    let first = true;
    for (const name of scenes) for (const mode of name === 'lighthouse' ? ['cpu', 'gpu'] : ['full', 'fast', 'direct', 'no-shadows', 'no-clay']) {
      const { device, ...stats } = await run(name, mode);
      if (first) { console.log(device, '1280x720, times in ms. Medians of 32 frames after 8 warmups.'); first = false; }
      console.log(JSON.stringify(stats));
    }
  }
  async function run(name, mode) {
    const tab = await browser.open();
    try {
      await tab.go('http://127.0.0.1:' + server.address().port + '/');
      const args = [name, mode, compare].map(x => JSON.stringify(x)).join(',');
      const result = await tab.js('(' + measure.toString() + ')(' + args + ')');
      const errors = tab.logs.filter(([kind]) => kind !== 'warning');
      if (errors.length) throw Error(JSON.stringify(errors));
      return { ...result, browser: await tab.js('navigator.userAgent') };
    } finally { await tab.close(); }
  }
} finally {
  browser?.close(); server?.close(); fs.rmSync(dir, { recursive: true, force: true });
}
