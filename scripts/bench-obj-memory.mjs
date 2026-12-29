// One fresh process per checkout, invoked by bench-exact.mjs.
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const load = file => import(pathToFileURL(path.resolve(process.argv[2], 'skills/claymation/assets', file)));
const { createStage } = await load('lib/claystage.js');
const { toOBJ } = await load('lib/clayexport.js');
const stage = await createStage(await load('scenes/breakfast.js'), {
  renderer: { shadowMap: {} }, headless: true, width: 1280, height: 720, overrides: { lens: false },
});
stage.pose(0);
global.gc();
const { obj, mtl } = toOBJ(stage.scene);
console.log(JSON.stringify({ bytes: Buffer.byteLength(obj) + Buffer.byteLength(mtl), peakKiB: process.resourceUsage().maxRSS }));
