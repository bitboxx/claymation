// Pad Hop's page in a real Chrome, with storage blocked and in a hidden tab. Skipped where no Chrome is found.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { serve, launch, findChrome, wait } from './chrome.mjs';

const chrome = findChrome(), skip = chrome ? false : 'no Chrome here (set CHROME to its path)';
const root = path.join(import.meta.dirname, '../skills/claymation'), cdn = /^https:\/\/cdn\.jsdelivr\.net\/npm\/three@[^/]+\//;
let srv, browser;
after(() => { browser?.close(); srv?.close(); });

async function open({ init, mobile = false, size = [640, 480] } = {}) {
  srv ??= await serve(root); browser ??= await launch({ chrome });
  const t = await browser.open(); await t.size(...size, { mobile });
  // The page asks a CDN for three.js. Answer with the installed copy, so the test needs no network.
  t.listen('Fetch.requestPaused', ({ requestId, request }) => t.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/javascript' }, { name: 'access-control-allow-origin', value: '*' }], body: fs.readFileSync(path.join(root, 'node_modules/three', request.url.replace(cdn, ''))).toString('base64') }));
  await t.send('Fetch.enable', { patterns: [{ urlPattern: 'https://cdn.jsdelivr.net/npm/three@*' }] });
  await t.go(`http://127.0.0.1:${srv.address().port}/assets/games/pad-hop/`, { init });
  return t;
}

async function play(init) {
  const t = await open({ init });
  // Hop forward without looking, run after run, until one gets past the first row and its card says so. Two seconds
  // between presses leave time for the card: it comes up 0.7 s after a fall, and a press from 0.6 s on starts a new run.
  const hop = `(/best yet/.test(document.querySelector('#card')?.textContent) || (dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp' })), false))`;
  assert.ok((await t.until(hop, 120000, 2000)) >= 0, `the end card of a record run comes up: ${JSON.stringify(t.logs)}`);
  const best = Number(await t.js(`document.querySelector('#best').textContent`));
  const errors = t.logs.filter(([kind]) => kind === 'exception');
  await t.close();
  return { best, errors };
}

test('the game runs to the end card when reading storage throws', { skip, timeout: 180000 }, async () => {
  const { best, errors } = await play(`Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } });`);
  assert.ok(best > 0, 'the best score counts for this visit'); assert.deepEqual(errors, []);
});

test('the game runs to the end card when storage is full', { skip, timeout: 180000 }, async () => {
  const { best, errors } = await play(`Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };`);
  assert.ok(best > 0, 'the best score counts for this visit'); assert.deepEqual(errors, []);
});

const card = `(document.querySelector('#card').hidden ? '' : document.querySelector('#cardText').textContent)`;
// The page keeps its stage to itself, so the test counts what it draws: a paused stage draws nothing.
const countDraws = `window.draws = 0; for (const k of ['drawElements', 'drawArrays']) { const f = WebGL2RenderingContext.prototype[k]; WebGL2RenderingContext.prototype[k] = function (...a) { window.draws++; return f.apply(this, a); }; }`;
const moves = async (t) => { const n = await t.js('draws'); return (await t.until(`draws > ${n}`, 30000)) >= 0; };
const waits = async (t) => { const n = await t.js('draws'); await wait(500); return n === await t.js('draws'); };
// A second tab in front hides the first, as it does for a player.
async function switchAway(t) {
  const other = await browser.open(); await other.send('Page.bringToFront');
  assert.ok((await t.until('document.hidden', 10000)) >= 0, 'the page is hidden'); await wait(300);
  await t.send('Page.bringToFront'); await other.close();
  assert.ok((await t.until('!document.hidden', 10000)) >= 0, 'the page is back'); await wait(300);
}

for (const mobile of [false, true]) {
  test(`switching tabs mid-run pauses until the player carries on, ${mobile ? 'on a phone' : 'at a desk'}`, { skip, timeout: 180000 }, async () => {
    const t = await open({ init: countDraws, mobile, size: [320, 240] });   // small, for machines that draw without a graphics chip
    const carryOn = () => (mobile ? t.touch([[160, 150]]) : t.js(`dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP' }))`));
    assert.ok((await t.until(`/hop forward/.test(${card})`, 60000)) >= 0, 'the title card comes up');
    await switchAway(t);
    assert.match(await t.js(card), /hop forward/, 'the title card stays');
    // A step sideways on the bank starts the run and cannot end it.
    await t.js(`dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft' }))`);
    assert.equal(await t.js(card), ''); assert.ok(await moves(t), 'the pond moves');
    await switchAway(t);
    assert.match(await t.js(card), mobile ? /Tap to carry on/ : /Press P to carry on/);
    assert.ok(await waits(t), 'the pond waits');
    await carryOn();
    assert.ok((await t.until(`${card} === ''`, 10000)) >= 0, 'the card goes'); assert.ok(await moves(t), 'the pond moves again');
    assert.deepEqual(t.logs.filter(([kind]) => kind === 'exception'), []);
    await t.close();
  });
}
