import test from 'node:test';
import assert from 'node:assert/strict';
import { SKETCHES } from '../site/draw/sketches.js';

test('the penguin has a closed body, two attached flippers and two feet on the table', () => {
  const penguin = SKETCHES.find(({ name }) => name === 'a penguin');
  assert.ok(penguin, 'Draw one for me offers a penguin');
  const [body, ...limbs] = penguin.lines;
  assert.deepEqual(body[0], body.at(-1));
  assert.equal(limbs.length, 4);
  for (const limb of limbs) {
    assert.ok(body.some(([x, y]) => x === limb[0][0] && y === limb[0][1]), 'each limb starts on the body');
  }
  const feet = limbs.filter((line) => line.at(-1)[1] === 97);
  assert.equal(feet.length, 2);
  assert.ok(feet.some((line) => line.at(-1)[0] < 50) && feet.some((line) => line.at(-1)[0] > 50), 'a foot on each side');
  for (const [x, y] of penguin.lines.flat()) assert.ok(x >= 0 && x <= 100 && y >= 0 && y <= 100);
});
