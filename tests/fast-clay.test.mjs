import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { clay, sea } from '../skills/claymation/assets/lib/claykit.js';
import { createStage } from '../skills/claymation/assets/lib/claystage.js';

const require = createRequire(new URL('../skills/claymation/package.json', import.meta.url));
const THREE = await import(pathToFileURL(require.resolve('three')).href);

test('fast clay is opt-in and does not change the surface height or boil', () => {
  function program(m) {
    const s = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    m.onBeforeCompile(s);
    return s;
  }
  for (const make of [fast => clay(0xaccfea, { fast }), fast => sea({ gpu: true, material: { fast } }).mesh.material]) {
    const normal = make(false), fast = make(true);
    assert.notEqual(normal.customProgramCacheKey(), fast.customProgramCacheKey());
    const a = program(normal), b = program(fast);
    assert.equal(a.vertexShader, b.vertexShader);
    const height = s => s.fragmentShader.split('float clayHeight')[1].split('vec3 clayBump')[0];
    assert.ok(height(a).includes('clayPrints'));
    assert.equal(height(a), height(b));
  }
});

function fixture(t) {
  const width = 192, height = 108;
  const gl = require('gl')(width, height, { preserveDrawingBuffer: true });
  const canvas = { width, height, style: {}, addEventListener() {}, removeEventListener() {}, getContext: () => gl };
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl });
  renderer.debug.onShaderError = (ctx, prog, vs, fs) => assert.fail(ctx.getShaderInfoLog(vs) + ctx.getShaderInfoLog(fs));
  t.after(() => gl.getExtension('STACKGL_destroy_context').destroy());
  async function stage(fastClay, mesh) {
    return createStage({ meta: { lens: false }, build({ scene, set, camera }) {
      set.backdrop.visible = false;
      camera.position.set(0, 1.4, 3.4);
      camera.lookAt(0, 0, 0);
      if (mesh) scene.add(mesh);
    } }, { renderer, width, height, overrides: { fastClay } });
  }
  function draw(s) {
    s.shoot(0.5);
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    assert.equal(gl.getError(), gl.NO_ERROR);
    return pixels;
  }
  return { stage, draw, programs: () => renderer.info.programs.length };
}

test('fast clay keeps the colour of the visible surface close to full clay', async (t) => {
  const { stage, draw } = fixture(t);
  for (const hand of [0, 1]) {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.9, 48, 32), clay(0xcb683f, { hand, grip: 0.6 }));
    const normal = await stage(false, ball), fast = await stage(true, ball.clone());
    const blank = draw(await stage(false)), a = draw(normal), b = draw(fast);
    let sum = 0, visible = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (a[i] === blank[i] && a[i + 1] === blank[i + 1] && a[i + 2] === blank[i + 2]) continue;
      for (let j = 0; j < 3; j++) sum += Math.abs(a[i + j] - b[i + j]);
      visible++;
    }
    const error = sum / (visible * 3);
    assert.ok(visible > 1000 && error > 0 && error < 1, 'mean RGB error: ' + error);
  }
});

test('sharing a material across stages does not change the original stage', async (t) => {
  const { stage, draw, programs } = fixture(t);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.9, 32, 24), clay(0xd97553));
  const full = await stage(false, ball);
  const a = draw(full), fast = await stage(true, ball.clone()), b = draw(fast);
  const count = programs();
  const equal = (x, y) => x.every((v, i) => v === y[i]);
  assert.ok(!equal(a, b));
  assert.ok(equal(a, draw(full)), 'full stage changed after a fast draw');
  assert.ok(equal(b, draw(fast)));
  assert.ok(equal(a, draw(full)));
  assert.equal(programs(), count);
});

for (const water of [false, true]) {
  test('one fast program per material, selected by stage or constructor: ' + (water ? 'GPU sea' : 'hand clay'), async (t) => {
    const { stage, draw, programs } = fixture(t);
    const mesh = (fast) => {
      if (water) {
        const ocean = sea({ width: 4, depth: 3, gpu: true, material: { fast } });
        ocean.pose(0.5);
        return ocean.mesh;
      }
      return new THREE.Mesh(new THREE.SphereGeometry(0.9, 32, 24), clay(0xd97553, { fast, hand: 1 }));
    };
    const a = draw(await stage(true, mesh(false))), count = programs();
    const b = draw(await stage(false, mesh(true)));
    assert.ok(a.every((v, i) => v === b[i]));
    assert.equal(programs(), count, 'the two fast options compiled duplicate programs');
    const original = draw(await stage(false, mesh(false)));
    assert.ok(a.some((v, i) => v !== original[i]));
  });
}

test('a late mesh can mix fast, full and plain materials and reuse them after disposal', async (t) => {
  const { stage, draw } = fixture(t);
  const geo = new THREE.SphereGeometry(0.9, 32, 24);
  geo.setAttribute('rest', geo.attributes.position.clone());
  const n = geo.index.count / 3;
  for (let i = 0; i < 3; i++) geo.addGroup(i * n, n, i);
  const materials = [clay(0xcb683f, { rest: true }), clay(0xcb683f, { rest: true, fast: true }), new THREE.MeshBasicMaterial({ color: 0x55cc77 })];
  const full = await stage(false), fast = await stage(true);
  const ball = new THREE.Mesh(geo, materials);
  full.scene.add(ball); fast.scene.add(ball.clone());
  const a = draw(full), b = draw(fast);
  assert.ok(a.some((v, i) => v !== b[i]), 'the late mesh ignored the stage setting');
  assert.equal(materials[2].defines?.CLAY_FAST, undefined);
  for (const m of materials) m.dispose();
  assert.ok(draw(full).every((v, i) => v === a[i]));
  assert.ok(draw(fast).every((v, i) => v === b[i]));
});
