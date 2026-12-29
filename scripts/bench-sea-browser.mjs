// CHROME_FLAGS=--use-angle=metal node scripts/bench-sea-browser.mjs /path/to/clean/baseline
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, serve } from '../tests/chrome.mjs';

if (!process.argv[2]) throw Error('Supply the path of a baseline checkout.');
const root = path.resolve(import.meta.dirname, '..');
const ref = path.resolve(process.argv[2]);
if (fs.realpathSync(ref) === fs.realpathSync(root)) throw Error('Use a separate baseline checkout');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-sea-'));

async function compare() {
  const THREE = await import('three');
  const mod = await import('/scenes/lighthouse-night.js');
  const width = 1280, height = 720, count = mod.meta.fps * mod.meta.seconds;
  const runs = [];
  for (const version of ['before', 'after']) {
    const { createStage } = await import('/' + version + '/claystage.js');
    const renderer = new THREE.WebGLRenderer();
    renderer.setSize(width, height);
    const gl = renderer.getContext();
    const stage = await createStage(mod, { renderer, width, height, headless: true });
    runs.push({ stage, gl, pixels: new Uint8Array(width * height * 4), ms: [] });
  }
  // Measure only pose updates. Keep GPU draw calls and readback out of the samples.
  for (const j of [0, 1, 1, 0]) {
    const { stage, ms } = runs[j];
    for (let i = 0; i < 8; i++) stage.pose(i / mod.meta.fps);
    for (let i = 0; i < count; i++) {
      const t = performance.now();
      stage.pose(i / mod.meta.fps);
      ms.push(performance.now() - t);
    }
  }
  let previous, changed = false;
  for (let frame = 0; frame < count; frame++) {
    for (const { stage, gl, pixels } of runs) {
      stage.shoot(frame / mod.meta.fps);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw Error('Failed to read frame ' + frame);
    }
    const [a, b] = runs.map(r => r.pixels);
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) throw Error('Image changed at frame ' + frame + ', byte ' + i);
      if (previous && a[i] !== previous[i]) changed = true;
    }
    if (!changed) previous = a.slice();
  }
  if (!changed) throw Error('No movement in the reference scene');
  const [beforeMs, afterMs] = runs.map(({ ms }) => {
    ms.sort((a, b) => a - b);
    return (ms[ms.length / 2 - 1] + ms[ms.length / 2]) / 2;
  });
  const gl = runs[0].gl, info = gl.getExtension('WEBGL_debug_renderer_info');
  return { width, height, matchingFrames: count, beforeMs, afterMs, device: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL) };
}

let browser, server;
try {
  for (const [name, folder] of Object.entries({
    before: path.join(ref, 'skills/claymation/assets/lib'),
    after: path.join(root, 'skills/claymation/assets/lib'),
    three: path.join(root, 'skills/claymation/node_modules/three'),
    scenes: path.join(root, 'evals/round2/scenes'),
  })) fs.symlinkSync(folder, path.join(dir, name), 'junction');
  fs.writeFileSync(path.join(dir, 'index.html'), `<link rel="icon" href="data:,">
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>`);
  server = await serve(dir);
  browser = await launch();
  const tab = await browser.open();
  try {
    await tab.go('http://127.0.0.1:' + server.address().port + '/');
    const result = await tab.js('(' + compare.toString() + ')()');
    const errors = tab.logs.filter(([kind]) => kind !== 'warning');
    if (errors.length) throw Error(JSON.stringify(errors));
    console.log(JSON.stringify(result));
  } finally { await tab.close(); }
} finally {
  browser?.close();
  server?.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
