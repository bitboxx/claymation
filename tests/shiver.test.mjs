import assert from 'node:assert/strict';
import test from 'node:test';
import { ACTS, alive } from '../skills/claymation/assets/lib/clayalive.js';

function stubDoodle() {
  const poses = [];
  return {
    poses,
    height: 1,
    width: 1,
    legs: [],
    arms: 1,
    pose(p) {
      poses.push(p);
    },
  };
}

const trembling = (row) => row.mouth === 'flat' && row.shut >= 0.5 && row.squash >= 0.9 && row.squash <= 0.95 && row.bend;

test('ACTS.shiver trembles small and pulled in for about a second, then breathes out to rest', () => {
  assert.ok(Array.isArray(ACTS.shiver));
  assert.ok(ACTS.shiver.length >= 12 && ACTS.shiver.length <= 15, `shiver (${ACTS.shiver.length}) should last about a second`);
  assert.deepEqual(ACTS.shiver.at(-1), {});

  const rows = ACTS.shiver.filter(trembling);
  assert.ok(rows.length >= 6, `expected at least 6 trembling poses, got ${rows.length}`);
  for (const row of rows) assert.ok(Math.abs(row.bend) <= 0.03, 'smaller than giggle');
  const dirs = rows.map((row) => Math.sign(row.bend));
  for (let i = 1; i < dirs.length; i++) assert.notEqual(dirs[i], dirs[i - 1], 'trembles side to side');

  const d = stubDoodle();
  const life = alive(d, { seed: 3, calm: true });
  life.play('shiver');
  assert.equal(life.busy, true);
  for (let i = 0; i < ACTS.shiver.length; i++) life.step();
  assert.equal(life.busy, false);
  assert.equal(d.poses.length, ACTS.shiver.length);

  const mirrored = stubDoodle();
  const mirroredLife = alive(mirrored, { seed: 3, calm: true });
  mirroredLife.play('shiver', { mirror: true });
  for (let i = 0; i < ACTS.shiver.length; i++) mirroredLife.step();
  assert.equal(Math.sign(mirrored.poses[1].bend), 1);
});

test('alive() includes shiver in its idle rotation', () => {
  const d = stubDoodle();
  const life = alive(d, { seed: 2 });
  let run = 0;
  let sawShiver = false;
  for (let i = 0; i < 6000; i++) {
    life.step();
    run = trembling(d.poses.at(-1)) ? run + 1 : 0;
    if (run >= 6) sawShiver = true;
  }
  assert.ok(sawShiver, 'expected idle rotation to trigger the shiver act');
});
