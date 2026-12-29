// render.mjs --light: a name from the light rigs, or a clear message instead of a black picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { LIGHTS } from '../skills/claymation/assets/lib/claykit.js';

const skill = path.resolve(import.meta.dirname, '..', 'skills', 'claymation');
const { PNG } = createRequire(path.join(skill, 'package.json'))('pngjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-light-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (...a) => execFileSync(process.execPath, [path.join(skill, 'scripts/render.mjs'), path.join(skill, 'assets/scenes/bunny.js'), '--size', '160x160', '--ss', '1', ...a], { encoding: 'utf8', stdio: 'pipe' });

test('underwater uses an overhead blue-green key and restrained cool fill', () => {
  const [keyColor, keyIntensity, direction, skyColor, , fillIntensity, , rimIntensity] = LIGHTS.underwater;
  const channels = (color) => [(color >> 16) & 255, (color >> 8) & 255, color & 255];
  assert.deepEqual(direction, [0, 5, 0]);
  assert.ok(keyIntensity < LIGHTS.studio[1]);
  assert.ok(fillIntensity < LIGHTS.studio[5]);
  assert.ok(rimIntensity < LIGHTS.studio[7]);
  for (const color of [keyColor, skyColor]) {
    const [red, green, blue] = channels(color);
    assert.ok(green > red && blue > red, 'key and fill are blue-green');
  }
});

test('a misspelt --light stops before rendering and lists the names it knows', () => {
  const out = path.join(tmp, 'typo');
  assert.throws(() => run('--still', '0', '--light', 'goldn', '--out', out), (e) => {
    assert.equal(e.status, 1);
    assert.match(e.stderr, new RegExp(`Unknown --light goldn\\. Use ${Object.keys(LIGHTS).join(', ')}\\.`));
    assert.doesNotMatch(e.stderr, /THREE\.Color/);
    return true;
  });
  assert.equal(fs.existsSync(out + '.png'), false, 'no picture is written');
});

test('a known --light still renders', () => {
  run('--still', '0', '--light', 'golden', '--out', path.join(tmp, 'golden'));
  assert.ok(fs.statSync(path.join(tmp, 'golden.png')).size > 0);
});

test('white clay in the snow light is white where it is lit, blue in the shade and never burnt out', () => {
  const scene = path.join(tmp, 'snowball.mjs');
  fs.writeFileSync(scene, `export const meta = { size: [160, 160], seconds: 1, light: 'snow', set: { backdrop: 0xdfe8f2 } };
export function build({ kit, scene, camera, aspect }) {
  kit.frame(camera, aspect, { target: [0, 0.6, 0], dir: [0, 0, 1], width: 1.4, height: 1.4 });
  scene.add(kit.piece(kit.sd.sphere(0, 0.6, 0, 0.6), [-0.7, -0.1, -0.7, 0.7, 1.3, 0.7], 0xfafafa));
}`);
  const out = path.join(tmp, 'snowball');
  execFileSync(process.execPath, [path.join(skill, 'scripts/render.mjs'), scene, '--still', '0', '--ss', '1', '--nolens', '--out', out], { stdio: 'pipe' });
  const png = PNG.sync.read(fs.readFileSync(out + '.png'));
  const mean = (x0, y0, side = 12) => {              // the average colour of a small square
    const sum = [0, 0, 0];
    for (let y = y0; y < y0 + side; y++) for (let x = x0; x < x0 + side; x++) for (let c = 0; c < 3; c++) sum[c] += png.data[(y * png.width + x) * 4 + c];
    return sum.map((v) => v / side ** 2);
  };
  const [lit, shade] = [mean(50, 45), mean(100, 125)];   // up on the left faces the lamp, down on the right faces away
  assert.ok(Math.min(...lit) > 220, `bright: ${lit}`);
  let burnt = 0;
  for (let i = 0; i < png.data.length; i += 4) if (Math.min(png.data[i], png.data[i + 1], png.data[i + 2]) >= 252) burnt++;
  assert.equal(burnt, 0, 'no pixel is burnt out');
  assert.ok(Math.abs(lit[0] - lit[2]) < 10, `white, not beige: ${lit}`);
  assert.ok(shade[2] - shade[0] > 15, `blue in the shade: ${shade}`);
});
