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

test('fast clay keeps the rendered colour and surface relief close to the full material', async () => {
  const width = 256, height = 144;
  const gl = require('gl')(width, height, { preserveDrawingBuffer: true });
  const canvas = { width, height, style: {}, addEventListener() {}, removeEventListener() {}, getContext: () => gl };
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl });
  renderer.debug.onShaderError = (ctx, prog, vs, fs) => assert.fail(ctx.getShaderInfoLog(vs) + ctx.getShaderInfoLog(fs));
  async function render(fastClay) {
    const mod = { meta: { lens: false }, build({ scene, set, camera, kit, THREE }) {
      set.backdrop.visible = false;
      camera.position.set(0, 0, 4);
      for (const hand of [0, 1]) {
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.85, 48, 32), kit.clay(0xcb683f, { hand, grip: 0.6 }));
        ball.position.x = hand ? 0.92 : -0.92;
        scene.add(ball);
      }
    } };
    const stage = await createStage(mod, { renderer, width, height, overrides: { fastClay } });
    stage.shoot(0.5);
    const rgba = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    return rgba;
  }
  try {
    const a = await render(false), b = await render(true);
    const mean = a.reduce((n, x, i) => n + Math.abs(x - b[i]), 0) / (width * height * 3);
    assert.ok(mean > 0 && mean < 1, 'mean RGB error: ' + mean);
    assert.deepEqual(await render(false), a);
  } finally { gl.getExtension('STACKGL_destroy_context').destroy(); }
});
