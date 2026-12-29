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

test('ACTS.no shakes left, right, left with twist and matching look, ending at rest', () => {
  assert.ok(Array.isArray(ACTS.no));
  assert.deepEqual(ACTS.no.at(-1), {});

  const turns = [];
  for (const row of ACTS.no) {
    if (!row.twist) continue;
    assert.ok(row.look && Math.sign(row.look[0]) === Math.sign(row.twist));
    const dir = Math.sign(row.twist);
    if (turns.at(-1) !== dir) turns.push(dir);
  }
  assert.ok(turns.length >= 3, `expected at least 3 direction changes, got ${turns}`);
  assert.deepEqual(turns.slice(0, 3), [-1, 1, -1]);

  const d = stubDoodle();
  const life = alive(d, { seed: 3, calm: true });
  life.play('no');
  assert.equal(life.busy, true);
  for (let i = 0; i < ACTS.no.length; i++) life.step();
  assert.equal(life.busy, false);
  assert.equal(d.poses.length, ACTS.no.length);

  const mirrored = stubDoodle();
  const mirroredLife = alive(mirrored, { seed: 3, calm: true });
  mirroredLife.play('no', { mirror: true });
  for (let i = 0; i < ACTS.no.length; i++) mirroredLife.step();
  assert.equal(Math.sign(mirrored.poses[1].twist), 1);
  assert.equal(Math.sign(mirrored.poses[1].look[0]), 1);
});

test('alive() includes no in its idle rotation', () => {
  const d = stubDoodle();
  const life = alive(d, { seed: 2 });
  let sawFlatHeadShake = false;
  let dirs = [];
  for (let i = 0; i < 6000; i++) {
    life.step();
    const p = d.poses.at(-1);
    if (p.mouth === 'flat' && p.twist) {
      const s = Math.sign(p.twist);
      if (dirs.at(-1) !== s) dirs.push(s);
      if (dirs.length >= 3) sawFlatHeadShake = true;
    } else {
      dirs = [];
    }
  }
  assert.ok(sawFlatHeadShake, 'expected idle rotation to trigger the head shake act');
});
