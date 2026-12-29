// node --expose-gc scripts/bench-exact.mjs /path/to/clean/baseline
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { setImmediate } from 'node:timers/promises';
import { createStage } from '../skills/claymation/assets/lib/claystage.js';
import * as breakfast from '../skills/claymation/assets/scenes/breakfast.js';
import * as lighthouse from '../evals/round2/scenes/lighthouse-night.js';

if (!global.gc || !process.argv[2]) throw Error('Run node --expose-gc scripts/bench-exact.mjs /path/to/baseline');
const ref = path.resolve(process.argv[2]), here = path.resolve(import.meta.dirname, '..');
const load = (dir, file) => import(pathToFileURL(path.join(dir, 'skills/claymation/assets/lib', file)));
const libs = await Promise.all([ref, here].map(dir => load(dir, 'claykit.js')));
assert.notEqual(libs[0], libs[1], 'Use a separate baseline checkout');
function median(values) {
  const sorted = values.slice().sort((a, b) => a - b), n = sorted.length;
  return (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2;
}
const order = [0, 1, 1, 0];
function report(task, times) {
  const ms = times.map(median);
  console.log(JSON.stringify({ task, beforeMs: ms[0], afterMs: ms[1], percentLess: 100 * (1 - ms[1] / ms[0]), samples: times.map(t => t.length) }));
}
const stageArgs = { renderer: { shadowMap: {} }, width: 1280, height: 720, headless: true, overrides: { lens: false } };
let seaOptions;
await createStage({ ...lighthouse, build(ctx) {
  return lighthouse.build({ ...ctx, kit: { ...ctx.kit, sea(opts) { seaOptions = opts; return ctx.kit.sea(opts); } } });
} }, stageArgs);
assert.ok(seaOptions);
for (const [task, options] of Object.entries({
  default: {}, lighthouse: seaOptions,
  mixed: { width: 6, depth: 9, spacing: 0.045, shores: seaOptions.shores, swells: [
    { ...seaOptions.swells[0], dir: [0, -1] }, { ...seaOptions.swells[1], dir: [1, 0] }, seaOptions.swells[2],
  ] },
})) {
  const seas = libs.map(kit => kit.sea(options));
  function verify(t) {
    for (const s of seas) s.pose(t);
    const [a, b] = seas.map(s => s.mesh.geometry);
    for (const key of ['position', 'normal', 'color']) {
      const buf = g => { const a = g.attributes[key].array; return Buffer.from(a.buffer, a.byteOffset, a.byteLength); };
      assert.ok(buf(a).equals(buf(b)), task + ' ' + key + ' differs at ' + t);
    }
    assert.equal(seas[0].heightAt(-0.2, 0.8), seas[1].heightAt(-0.2, 0.8));
  }
  for (let i = 0; i < 48; i++) verify(i / 12);
  for (const t of [-1, 0.125, 0.67, 1.98, 3.99, 4, 60000.25]) verify(t);
  const times = [[], []];
  for (const j of order) {
    const s = seas[j];
    for (let i = 0; i < 8; i++) s.pose(i / 12);
    for (let i = 0; i < 48; i++) {
      const start = performance.now();
      s.pose(i / 12);
      times[j].push(performance.now() - start);
    }
  }
  report(task, times);
}
if (!process.argv.includes('--sea-only')) {
  const { scene, pose } = await createStage(breakfast, stageArgs);
  pose(0);
  const writers = await Promise.all([ref, here].map(dir => load(dir, 'clayexport.js')));
  const write = j => writers[j].toOBJ(scene);
  function verify() {
    const a = write(0), b = write(1);
    assert.ok(a.obj === b.obj && a.mtl === b.mtl, 'OBJ or MTL changed');
    return Buffer.byteLength(a.obj) + Buffer.byteLength(a.mtl);
  }
  const bytes = verify();
  console.log('Identical OBJ/MTL bytes:', bytes);
  const times = [[], []];
  for (const j of order) {
    for (let i = 0; i < 3; i++) {
      await setImmediate();
      global.gc();
      const start = performance.now();
      const { obj, mtl } = write(j);
      const n = Buffer.byteLength(obj) + Buffer.byteLength(mtl);
      times[j].push(performance.now() - start);
      assert.equal(n, bytes);
    }
  }
  report('breakfast OBJ', times);
  // A process's peak resident memory never resets. Run each export in its own Node process.
  const peaks = [[], []];
  for (const j of order) {
    const output = execFileSync(process.execPath, ['--expose-gc', path.join(import.meta.dirname, 'bench-obj-memory.mjs'), [ref, here][j]], { encoding: 'utf8' });
    const sample = JSON.parse(output);
    assert.equal(sample.bytes, bytes);
    peaks[j].push(sample.peakKiB);
  }
  console.log(JSON.stringify({ task: 'breakfast OBJ peak RSS', beforeKiB: peaks[0], afterKiB: peaks[1] }));
}
