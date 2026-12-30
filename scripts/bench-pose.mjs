#!/usr/bin/env node
// How long d.pose() takes on the main thread, for a creature with two arms and two legs.
//   node scripts/bench-pose.mjs            (bent on the CPU, the default)
//   node scripts/bench-pose.mjs --gpu      (bent in the vertex shader: kit.doodle(strokes, { gpu: true }))
// Node only times the JavaScript. Uploading the bent points to the graphics card comes on top in a browser,
// for the CPU path only; scripts/bench-pose-browser.mjs measures that too.
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

globalThis.self = globalThis;
const repo = path.resolve(import.meta.dirname, '..'), assets = path.join(repo, 'skills/claymation/assets');
const load = (f) => import(pathToFileURL(f).href);
await load(createRequire(path.join(repo, 'skills/claymation/package.json')).resolve('three').replace(/three\.cjs$/, 'three.module.js'));
const kit = await load(path.join(assets, 'lib/index.js'));
const gpu = process.argv.includes('--gpu');

const ring = (r, n = 48, cy = 1) => Array.from({ length: n }, (_, i) => { const a = (i / (n - 1)) * Math.PI * 2; return [Math.cos(a) * r, cy + Math.sin(a) * r]; });
const line = (...p) => p.slice(1).flatMap((q, i) => Array.from({ length: 9 }, (_, k) => [p[i][0] + (q[0] - p[i][0]) * k / 8, p[i][1] + (q[1] - p[i][1]) * k / 8]));

// Limbs pulled out of the body share its mesh; limbs drawn as lines are pieces of their own.
const pulled = () => {
  const d = kit.doodle([{ points: ring(0.5, 48, 0.75), color: 0xd9472f }], { seed: 5, gpu });
  d.pull([[-0.4, 0.85], [-0.75, 1.05], [-0.95, 1.3]], true); d.pull([[0.4, 0.85], [0.75, 1.05], [0.95, 1.3]], true);
  d.pull([[-0.2, 0.32], [-0.22, -0.05]], true); d.pull([[0.2, 0.32], [0.22, -0.05]], true);
  return d;
};
const drawn = () => kit.doodle([
  { points: ring(0.45, 48, 0.85), color: 0x3b84cc },
  { points: line([-0.38, 0.95], [-0.7, 1.15], [-0.9, 1.4]) }, { points: line([0.38, 0.95], [0.7, 1.15], [0.9, 1.4]) },
  { points: line([-0.18, 0.45], [-0.22, 0.02]) }, { points: line([0.18, 0.45], [0.22, 0.02]) },
], { seed: 4, gpu });

const points = (d) => { let n = 0; d.group.traverse((o) => { if (o.isMesh) n += o.geometry.attributes.position.count; }); return n; };
const stats = (ms) => { const s = [...ms].sort((a, b) => a - b); return { median: s[s.length >> 1], mean: ms.reduce((a, b) => a + b, 0) / ms.length, p95: s[Math.floor(s.length * 0.95)] }; };
const time = (d, poses) => {
  for (const p of poses.slice(0, 24)) d.pose(p);                       // warm up
  const ms = []; for (const p of poses) { const t = performance.now(); d.pose(p); ms.push(performance.now() - t); }
  return stats(ms);
};

// What a creature does on the front page: kit.alive() at twelve poses a second, acts included.
const idle = (d) => { const poses = [], life = kit.alive({ ...d, pose: (p) => poses.push(p) }, { seed: 3 }); for (let i = 0; i < 1200; i++) life.step(); return poses; };
// Only squash, bend and twist, as in a hop, a bow or a "no".
const sbt = Array.from({ length: 600 }, (_, i) => ({ squash: 1 + 0.12 * Math.sin(i * 0.4), bend: 0.25 * Math.sin(i * 0.23), twist: 0.2 * Math.sin(i * 0.31) }));

console.log(`${gpu ? 'GPU' : 'CPU'} bending, Node ${process.version}, ${process.platform} ${process.arch}`);
for (const [name, make] of [['pulled limbs', pulled], ['drawn limbs', drawn]]) {
  const d = make(), n = points(d);
  for (const [what, poses] of [['idle loop', idle(d)], ['squash, bend, twist', sbt]]) {
    const s = time(d, poses);
    console.log(`${name.padEnd(13)} ${String(n).padStart(7)} points  ${what.padEnd(20)} median ${s.median.toFixed(3)} ms  mean ${s.mean.toFixed(3)} ms  p95 ${s.p95.toFixed(3)} ms`);
  }
  d.dispose();
}
