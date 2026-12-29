import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { sameImage } from '../compare-clay.mjs';
const { PNG } = createRequire(new URL('../../skills/claymation/package.json', import.meta.url))('pngjs');

test('compare decoded dimensions and RGBA, not compression or metadata', () => {
  const img = new PNG({ width: 40, height: 40 });
  img.data.fill(185);
  const a = PNG.sync.write(img, { deflateLevel: 0 }), b = PNG.sync.write(img, { deflateLevel: 9 });
  assert.ok(!a.equals(b));
  assert.ok(sameImage(a, b));
  img.data[3]++;
  assert.ok(!sameImage(a, PNG.sync.write(img)));
  img.data[3]--;
  img.width = 20; img.height = 80;
  assert.ok(!sameImage(a, PNG.sync.write(img)));
});
