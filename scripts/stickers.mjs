// Takes the pictures in the sticker box on the front page: every ready-made piece in its own colour and in each colour
// of clay, one sheet a colour. Run it again after changing claystickers.js:
//   node site/build.mjs _site && node scripts/stickers.mjs _site
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { serve, launch, findChrome } from '../tests/chrome.mjs';

const site = path.resolve(process.argv[2] ?? '_site'), out = path.resolve(import.meta.dirname, '../site/draw/stickers'), only = process.argv[3];
const srv = await serve(site), browser = await launch({ chrome: findChrome() ?? '/opt/pw-browsers/chromium' }), t = await browser.open();
await t.size(1000, 700); await t.go(`http://127.0.0.1:${srv.address().port}/`);
await t.js(`(async () => {
  const THREE = await import('three'), kit = await import('/lib/index.js'), { SET, COLORS } = await import('/scenes/doodle.js');
  const CELL = 192, all = Object.keys(kit.STICKERS), r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }), big = CELL * 2; r.setSize(big, big, false);
  const scene = new THREE.Scene(), set = kit.claySet(scene, { ...SET.set, light: SET.light }); kit.setupRenderer?.(r, set); scene.background = null; r.setClearColor(0, 0); scene.traverse((o) => { if (o.isMesh) o.visible = false; });
  window.sheet = (color, abc) => {
    const names = all.filter((n) => Boolean(kit.STICKERS[n].letter) === abc), c = document.createElement('canvas'); c.width = CELL * 6; c.height = CELL * Math.ceil(names.length / 6); const g = c.getContext('2d');
    names.forEach((name, i) => {
      const [y, wide] = kit.STICKERS[name].frame, m = kit.sticker(name, color ? { color: COLORS[color] } : {}), h = wide / 2, cam = new THREE.OrthographicCamera(-h, h, h, -h, 0.1, 20); m.position.y = 0.6 - y; cam.position.set(0, 0.6 + 1.2, 6); cam.lookAt(0, 0.6, 0);
      scene.add(m); r.shadowMap.needsUpdate = true; r.render(scene, cam); g.drawImage(r.domElement, (i % 6) * CELL, Math.floor(i / 6) * CELL, CELL, CELL); scene.remove(m);
    });
    return c.toDataURL('image/png').split(',')[1];
  };
  window.colors = Object.keys(COLORS);
})()`);
fs.mkdirSync(out, { recursive: true });
for (const color of ['own', ...(only ? [] : await t.js('window.colors'))]) for (const [abc, file] of [[false, color], [true, `abc-${color}`]]) {
  const png = path.join(site, `${file}.png`); fs.writeFileSync(png, Buffer.from(await t.js(`window.sheet(${color === 'own' ? 'null' : JSON.stringify(color)}, ${abc})`), 'base64'));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-c:v', 'libwebp', '-quality', '82', path.join(out, `${file}.webp`)]); console.log(file, fs.statSync(path.join(out, `${file}.webp`)).size);
}
console.log(t.logs.slice(0, 5)); await t.close(); browser.close(); srv.close(); process.exit(0);
