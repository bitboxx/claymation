// Used by bench-stage.mjs --compare [path-to-baseline-checkout].
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const { PNG } = createRequire(path.join(root, 'skills/claymation/package.json'))('pngjs');
const scenes = ['breakfast', 'balloon-hill', 'clay-letters', 'lily-pond', 'pad-hop', 'snail-log'];
const revision = cwd => execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();

export function sameImage(left, right) {
  const a = PNG.sync.read(left), b = PNG.sync.read(right);
  return a.width === b.width && a.height === b.height && a.data.equals(b.data);
}

function pixels(left, right) {
  const a = PNG.sync.read(left), b = PNG.sync.read(right);
  if (a.width !== b.width || a.height !== b.height) throw Error('Image size changed');
  let sum = 0, peak = 0, over2 = 0, brightSum = 0, brightPixels = 0, varied = false;
  for (let i = 0; i < a.data.length; i += 4) {
    let high = 0, error = 0, largest = 0;
    for (let j = 0; j < 3; j++) {
      const value = a.data[i + j], delta = Math.abs(value - b.data[i + j]);
      varied ||= value !== a.data[j];
      high = Math.max(high, value);
      error += delta;
      largest = Math.max(largest, delta);
    }
    sum += error;
    if (high >= 220) { brightSum += error; brightPixels++; }
    if (largest > 2) over2++;
    peak = Math.max(peak, largest);
  }
  if (!varied) throw Error('Empty reference frame');
  return { mean: sum / (a.width * a.height * 3), peak, over2, brightPixels,
    brightMean: brightPixels ? brightSum / (brightPixels * 3) : null };
}

function still(dir, name, file) {
  const src = name === 'pad-hop' ? 'games/pad-hop/scene.js' : 'scenes/' + name + '.js';
  execFileSync(process.execPath, ['scripts/render.mjs', 'assets/' + src, '--still', '1', '--out', file],
    { cwd: path.join(dir, 'skills/claymation'), stdio: 'pipe' });
  return fs.readFileSync(file + '.png');
}

export async function compareClay(run, baseline) {
  const base = baseline && path.resolve(baseline);
  const info = { revision: revision(root), baseline: base ? revision(base) : null, node: process.version,
    size: [1280, 720], warmup: 8, frames: 32, scenes: {} };
  fs.mkdirSync(path.join(root, 'out'), { recursive: true });
  const dir = fs.mkdtempSync(path.join(root, 'out', 'clay-'));
  console.log(dir);
  for (const name of scenes) {
    const frames = [], runs = [];
    for (const mode of ['full', 'fast', 'fast', 'full']) {
      const { image, ...stats } = await run(name, mode);
      const frame = Buffer.from(image.split(',')[1], 'base64');
      fs.writeFileSync(path.join(dir, name + '-' + runs.length + '-' + mode + '.png'), frame);
      frames.push(frame); runs.push(stats);
    }
    const pair = (a, b) => a.gpu == null || b.gpu == null ? null : (a.gpu + b.gpu) / 2;
    const full = pair(runs[0], runs[3]), fast = pair(runs[1], runs[2]);
    const summary = { full, fast, reductionPct: full && fast ? 100 * (1 - fast / full) : null,
      rgb: pixels(frames[0], frames[1]), repeat: pixels(frames[3], frames[2]) };
    info.scenes[name] = { summary, runs };
    console.log(name, JSON.stringify(summary));
  }
  if (base) for (const name of scenes) {
    const original = still(base, name, path.join(dir, name + '-baseline'));
    const current = still(root, name, path.join(dir, name + '-default'));
    info.scenes[name].summary.defaultIdentical = sameImage(original, current);
    if (!info.scenes[name].summary.defaultIdentical) { console.error(name, 'default PNG changed'); process.exitCode = 1; }
  }
  fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(info, null, 2) + '\n');
}
