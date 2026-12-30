#!/usr/bin/env node
// Strong poses side by side: each row is one pose, bent on the processor, in the shader, and the difference eight times
// over. The processor puts three points in four back between two others and the shader bends every point, so this is
// where the two part most. Also prints, for each pose, the mean picture difference and how far apart the points are.
//   node scripts/bench-strong-poses.mjs [out/strong-poses.png]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

globalThis.self = globalThis;
const repo = path.resolve(import.meta.dirname, '..'), out = process.argv[2] ?? path.join(repo, 'out', 'strong-poses.png');
const require = createRequire(path.join(repo, 'skills/claymation/package.json'));
const THREE = await import(pathToFileURL(require.resolve('three')).href);
const kit = await import(pathToFileURL(path.join(repo, 'skills/claymation/assets/lib/index.js')).href);
const { PNG } = require('pngjs');

const W = 480, H = 400;
const gl = require('gl')(W, H, { preserveDrawingBuffer: true });
const renderer = new THREE.WebGLRenderer({ canvas: { width: W, height: H, style: {}, addEventListener() {}, removeEventListener() {}, getContext: () => gl }, context: gl, antialias: true });
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, W / H, 0.25, 30);
camera.position.set(0.5, 1.2, 4.6); camera.lookAt(0, 0.75, 0); camera.updateMatrixWorld();
const set = kit.claySet(scene); kit.setupRenderer(renderer, set);

const ring = (r, n, cy) => Array.from({ length: n }, (_, i) => { const a = (i / (n - 1)) * Math.PI * 2; return [Math.cos(a) * r, cy + Math.sin(a) * r]; });
const line = (...p) => p.slice(1).flatMap((q, i) => Array.from({ length: 9 }, (_, k) => [p[i][0] + (q[0] - p[i][0]) * k / 8, p[i][1] + (q[1] - p[i][1]) * k / 8]));
const pulled = (gpu) => {
  const d = kit.doodle([{ points: ring(0.5, 48, 0.75), color: 0xd9472f }], { seed: 5, gpu });
  d.pull([[-0.4, 0.85], [-0.75, 1.05], [-0.95, 1.3]], true); d.pull([[0.4, 0.85], [0.75, 1.05], [0.95, 1.3]], true);
  d.pull([[-0.2, 0.32], [-0.22, -0.05]], true); d.pull([[0.2, 0.32], [0.22, -0.05]], true);
  d.stick({ sticker: 'tophat', ...kit.fitting(d, 'tophat') }); d.stick({ sticker: 'bow', at: [0.8, 1.2], size: 0.25 });
  return d;
};
const drawn = (gpu) => {
  const d = kit.doodle([{ points: ring(0.45, 48, 0.85), color: 0x3b84cc }, { points: line([-0.38, 0.95], [-0.7, 1.15], [-0.9, 1.4]) }, { points: line([0.38, 0.95], [0.7, 1.15], [0.9, 1.4]) },
    { points: line([-0.18, 0.45], [-0.22, 0.02]) }, { points: line([0.18, 0.45], [0.22, 0.02]) }], { seed: 4, gpu });
  d.stick({ sticker: 'star', at: [0.72, 1.17], size: 0.2 }); d.stick({ sticker: 'shades', ...kit.fitting(d, 'shades') });
  return d;
};
const ROWS = [
  ['pulled', pulled, { step: 1, lift: 1.5, sway: -0.6 }],
  ['pulled', pulled, { squash: 0.6, bend: -1.2, twist: -0.9, sway: 1, step: 1, lift: 2, ripple: -0.2, phase: 4 }],
  ['drawn', drawn, { squash: 0.7, bend: 1, twist: 0.8, sway: 1, step: -1, lift: -1.5 }],
];
const made = {};
const draw = (d, pose) => {
  scene.add(d.group); d.pose(pose); d.group.updateMatrixWorld(true); kit.boil(3); renderer.render(scene, camera);
  const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); scene.remove(d.group); return px;
};
const meshes = (d) => [...d.pieces.map((p) => p.mesh), ...d.stuck.flatMap((s) => s.lumps.map((l) => l.mesh)), ...Object.values(d.mouths).map((m) => m.mesh)];
const png = new PNG({ width: W * 3, height: H * ROWS.length });
ROWS.forEach(([name, make, pose], r) => {
  const [cpu, gpu] = made[name] ??= [make(false), make(true)], a = draw(cpu, pose), b = draw(gpu, pose);
  let sum = 0, gap = 0;
  gpu.bake(); meshes(gpu).forEach((m, i) => { if (!m.visible) return; const p = m.geometry.attributes.position.array, q = meshes(cpu)[i].geometry.attributes.position.array; for (let k = 0; k < p.length; k += 3) gap = Math.max(gap, Math.hypot(p[k] - q[k], p[k + 1] - q[k + 1], p[k + 2] - q[k + 2])); });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = ((H - 1 - y) * W + x) * 4;                     // the canvas is read bottom row first
    for (let k = 0; k < 3; k++) {
      const e = Math.abs(a[i + k] - b[i + k]); sum += e;
      png.data[((r * H + y) * W * 3 + x) * 4 + k] = a[i + k]; png.data[((r * H + y) * W * 3 + W + x) * 4 + k] = b[i + k]; png.data[((r * H + y) * W * 3 + 2 * W + x) * 4 + k] = 255 - Math.min(255, e * 8);
    }
    for (const c of [0, 1, 2]) png.data[((r * H + y) * W * 3 + c * W + x) * 4 + 3] = 255;
  }
  console.log(`${name} ${JSON.stringify(pose)}: mean difference ${(sum / (W * H * 3)).toFixed(3)} of 255, points up to ${gap.toFixed(4)} apart, height ${cpu.height.toFixed(2)}`);
});
fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, PNG.sync.write(png)); console.log('wrote', out);
gl.getExtension('STACKGL_destroy_context').destroy();
