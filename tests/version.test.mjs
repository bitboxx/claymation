// The command line answers --version, -v and -h, from the npm package and from a copy installed as a skill.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const script = path.join(root, 'skills/claymation/scripts/render.mjs');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const run = (file, ...args) => execFileSync(process.execPath, [file, ...args], { encoding: 'utf8', stdio: 'pipe' });

test('--version and -v print the version of the npm package', () => {
  assert.equal(run(script, '--version').trim(), version);
  assert.equal(run(script, '-v').trim(), version);
});

test('-h prints the same help as --help', () => {
  const help = run(script, '--help');
  assert.match(help, /node render\.mjs <scene\.js>/);
  assert.equal(run(script, '-h'), help);
});

test('a copy installed as a skill says so instead of crashing', () => {
  // No package.json three folders up, the way a skill folder sits on its own.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-version-test-'));
  try {
    const copy = path.join(tmp, 'skills/claymation/scripts/render.mjs');
    fs.mkdirSync(path.dirname(copy), { recursive: true });
    fs.copyFileSync(script, copy);
    assert.match(run(copy, '--version'), /skill copy/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
