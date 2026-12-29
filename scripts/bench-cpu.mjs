#!/usr/bin/env node
// node --expose-gc scripts/bench-cpu.mjs
// Sample JS and WASM on the main thread. No WebGL drawing or GPU work here.
// Time poses separately from builds. Export the same static breakfast in both formats.
import { Session } from 'node:inspector/promises';
import { setImmediate } from 'node:timers/promises';
import { createStage } from '../skills/claymation/assets/lib/claystage.js';
import { toGLB, toOBJ } from '../skills/claymation/assets/lib/clayexport.js';

if (!global.gc) throw Error('Run with node --expose-gc scripts/bench-cpu.mjs');
const session = new Session();
session.connect();
await session.post('Profiler.enable');
await session.post('Profiler.setSamplingInterval', { interval: 250 });

async function measure(name, fn, samples, batch = 1) {
  for (let i = 0; i < 2; i++) await fn(i);
  // Release the previous builds and any materials still held by WeakRef.deref() in this turn.
  await setImmediate();
  global.gc();
  const times = [];
  await session.post('Profiler.start');
  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    if (batch === 1) await fn(i);
    else for (let j = 0; j < batch; j++) fn(i * batch + j);
    times.push((performance.now() - start) / batch);
    await setImmediate();
  }
  const { profile } = await session.post('Profiler.stop');
  const hits = new Map();
  let total = 0;
  for (const { callFrame: f, hitCount: count } of profile.nodes) {
    if (!count) continue;
    const label = f.functionName || f.url.split('/').pop() + ':' + (f.lineNumber + 1);
    total += count;
    hits.set(label, (hits.get(label) || 0) + count);
  }
  const top = [...hits].sort((a, b) => b[1] - a[1]).slice(0, 6)
    .map(([label, count]) => label + ' ' + (100 * count / total).toFixed(1) + '%');
  const ms = times.sort((a, b) => a - b)[Math.floor(samples / 2)];
  console.log(name, ms.toFixed(4) + ' ms median', top.join(', '));
}

try {
  for (const name of ['balloon-hill', 'breakfast', 'clay-letters', 'lily-pond']) {
    const mod = await import('../skills/claymation/assets/scenes/' + name + '.js');
    const build = () => createStage(mod, { renderer: { shadowMap: {} }, width: 1280, height: 720,
      headless: true, overrides: { lens: false } });
    await measure('build ' + name, build, 11);
    const stage = await build();
    await measure('pose ' + name, (i) => stage.pose(i / stage.meta.fps), 101, 200);
    if (name === 'breakfast') {
      stage.pose(0);
      await measure('OBJ ' + name, () => toOBJ(stage.scene), 5);
      await measure('GLB ' + name, () => toGLB(stage.scene, { animate: false }), 9);
    }
  }
} finally {
  session.disconnect();
}
