import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sea, claySet, setupRenderer, boil } from '../skills/claymation/assets/lib/claykit.js';

const require = createRequire(path.resolve(import.meta.dirname, '../skills/claymation/package.json'));
const THREE = await import(pathToFileURL(require.resolve('three')).href);
const options = { width: 4, depth: 3, spacing: 0.06, seed: 4, loop: 4, foam: 0.6,
  shores: [{ x: 0, z: -0.5, r: 0.4 }, { x: 1, z: 0.75, r: 0.25 }],
  swells: [{ dir: [0.12, 1], length: 1.7, height: 0.2, sharp: 0.8, lean: 0.6, turns: 2 },
           { dir: [-0.5, 1], length: 1.05, height: 0.08, sharp: 0.5, lean: 0.3, turns: 3 }],
  colors: { mid: 0x347989, foam: 0xf3e2d4 } };

test('GPU sea keeps vertex buffers static and height queries in step with the CPU sea', () => {
  const cpu = sea(options), gpu = sea({ ...options, gpu: true });
  const versions = () => Object.values(gpu.mesh.geometry.attributes).map((a) => a.version);
  const initial = versions();
  for (const t of [0, 0.1, 0.7, 3.8, 4, 60000.25]) {
    gpu.pose(t);
    assert.deepEqual(versions(), initial);
    assert.equal(gpu.heightAt(-0.2, 0.8), cpu.heightAt(-0.2, 0.8, t));
  }
  assert.notEqual(cpu.mesh.material.customProgramCacheKey(), gpu.mesh.material.customProgramCacheKey());
});

test('the ordinary clay boil still uses the original normal before skinning', () => {
  const mat = sea(options).mesh.material;
  const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>', fragmentShader: '' };
  mat.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /transformed \+= normal \* uClayBoil/);
});

test('empty waves and large uniform lists keep the CPU path', () => {
  for (const extra of [{ swells: [] }, { swells: Array(12).fill(options.swells[0]) }, { shores: Array(20).fill(options.shores[0]) }]) {
    const s = sea({ ...options, ...extra, gpu: true });
    const pos = s.mesh.geometry.attributes.position, old = pos.version;
    s.pose(0.5);
    assert.ok(pos.version > old);
  }
});

test('the clay shader renders matching waves and foam in WebGL 1 and closes the loop', () => {
  const gl = require('gl')(240, 160, { preserveDrawingBuffer: true });
  const canvas = { width: 240, height: 160, style: {}, addEventListener() {}, removeEventListener() {}, getContext: () => gl };
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 1.5, 0.25, 30);
  camera.position.set(0.5, 2.4, 3.6); camera.lookAt(0, 0, 0);
  const set = claySet(scene); set.backdrop.visible = false;
  setupRenderer(renderer, set);
  renderer.debug.onShaderError = (ctx, program, vs, fs) => assert.fail(ctx.getShaderInfoLog(vs) + ctx.getShaderInfoLog(fs));
  function draw(ocean, t) {
    scene.add(ocean.mesh); ocean.pose(t); boil(7); renderer.render(scene, camera);
    const out = new Uint8Array(240 * 160 * 4);
    gl.readPixels(0, 0, 240, 160, gl.RGBA, gl.UNSIGNED_BYTE, out);
    scene.remove(ocean.mesh);
    return out;
  }
  function diff(a, b) { return a.reduce((v, x, i) => v + Math.abs(x - b[i]), 0) / a.length; }
  const limit = { ...options,
    swells: Array.from({ length: 8 }, (_, i) => ({ ...options.swells[i % 2], height: 0.06, turns: i + 1 })),
    shores: Array.from({ length: 16 }, (_, i) => ({ x: i * 0.25 - 2, z: 0.3, r: 0.1 })),
  };
  for (const spec of [options, { width: 4, depth: 3 }, { ...options, seed: 12, foam: 0, swells: options.swells.slice(0, 1) }, limit]) {
    const cpu = sea(spec), gpu = sea({ ...spec, gpu: true });
    assert.ok(gpu.mesh.geometry.getAttribute('seaA'));
    const first = draw(gpu, 0), second = draw(gpu, 0.67);
    assert.ok(diff(first, second) > 2);
    assert.ok(diff(first, draw(gpu, 4)) < 0.1);
    for (const t of [0, 0.67, 2.5, 60000.25]) {
      const error = diff(draw(cpu, t), draw(gpu, t));
      assert.ok(error < 1, 'mean byte error at ' + t + ' s: ' + error);
    }
  }
  gl.getExtension('STACKGL_destroy_context').destroy();
});

test('CPU sea samples a straight swell once per grid line and keeps the full profile', (t) => {
  const size = { width: 3, depth: 2, spacing: 0.125, seed: 9 };
  const still = sea({ ...size, swells: [] }).mesh.geometry.attributes.position;
  const swells = [[0, -1], [1, 0]].map((dir, i) => ({ ...options.swells[i], dir, lean: 0 }));
  const ocean = sea({ ...size, swells });
  const { position } = ocean.mesh.geometry.attributes;
  const cos = t.mock.method(Math, 'cos');
  ocean.pose(0.75);
  const calls = cos.mock.callCount();
  cos.mock.restore();
  assert.ok(calls <= 25 + 17, 'sampled ' + calls + ' profiles for 25 columns and 17 rows');
  for (const time of [0, 0.75, 4, 60000.25]) {
    ocean.pose(time);
    for (let i = 0; i < still.count; i++) {
      const x = still.getX(i), z = still.getZ(i);
      assert.equal(position.getY(i), Math.fround(ocean.heightAt(x, z, time) + still.getY(i)));
    }
  }
});

test('CPU sea normals match Three.js after each pose, including a changed index', () => {
  const ocean = sea(options), g = ocean.mesh.geometry;
  for (const time of [0, 0.67, 1.99, 4, 60000.25]) {
    if (time === 1.99) g.index.array.reverse();
    ocean.pose(time);
    const expected = g.clone();
    expected.computeVertexNormals();
    assert.deepEqual(g.attributes.normal.array, expected.attributes.normal.array);
  }
  g.setIndex(null);
  ocean.pose(2);
  const expected = g.clone();
  expected.computeVertexNormals();
  assert.deepEqual(g.attributes.normal.array, expected.attributes.normal.array);
});

test('CPU sea respects attribute counts when a mesh uses part of a buffer', () => {
  for (const limit of ['index', 'normal']) {
    const ocean = sea({ width: 1, depth: 1, spacing: 0.25 });
    const g = ocean.mesh.geometry;
    if (limit === 'index') g.index.count = 3;
    else g.attributes.normal.count = 3;
    const expected = g.clone();
    expected.index.count = g.index.count;
    expected.attributes.normal.count = g.attributes.normal.count;
    ocean.pose(0.67);
    expected.attributes.position.array.set(g.attributes.position.array);
    expected.computeVertexNormals();
    assert.deepEqual(g.attributes.normal.array, expected.attributes.normal.array, limit);
  }
});

test('CPU sea calls a custom normal calculation on the geometry', () => {
  const ocean = sea({ width: 1, depth: 1, spacing: 0.25 });
  const g = ocean.mesh.geometry;
  g.computeVertexNormals = () => g.attributes.normal.array.fill(0);
  ocean.pose(0.67);
  assert.ok(g.attributes.normal.array.every(v => v === 0));
});

test('CPU sea honours custom attribute accessors', () => {
  for (const key of ['index', 'position', 'normal']) {
    const ocean = sea({ width: 1, depth: 1, spacing: 0.25 });
    const g = ocean.mesh.geometry, { position, normal } = g.attributes;
    if (key === 'index') {
      const read = g.index.getX.bind(g.index);
      g.index.getX = i => read(i < 3 ? 2 - i : i);
    } else if (key === 'position') {
      const read = position.getY.bind(position);
      position.getY = i => read(i) * 2;
    } else {
      const write = normal.setXYZ.bind(normal);
      normal.setXYZ = (i, x, y, z) => write(i, x, y, z * 0.75);
    }
    ocean.pose(0.67);
    const actual = normal.array.slice();
    g.computeVertexNormals();
    assert.deepEqual(actual, normal.array, key);
  }
});
