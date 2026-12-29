// Android offscreen microbenchmark. Requires an NDK aarch64-linux-android28-clang++
// and an explicit adb target. No APK, permissions, changes to display settings or network.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { clay } from '../skills/claymation/assets/lib/claykit.js';

function fragment(fast) {
  const chunks = ['common', 'color_fragment', 'roughnessmap_fragment', 'normal_fragment_maps'];
  const shader = { uniforms: {}, vertexShader: '', fragmentShader: chunks.map(c => '#include <' + c + '>').join('\n') };
  const mat = clay(0xcb683f, { fast });
  mat.onBeforeCompile(shader);
  mat.dispose();
  const [common, color, roughness, normal] = shader.fragmentShader.split(/#include <[^>]+>/).slice(1);
  if (!common.includes('float clayHeight') || !roughness.includes('clayFinish') ||
      !color.includes('clayFinish') || !normal.includes('clayBump')) throw Error('Review the shader chunks');
  return `#version 300 es
precision highp float;
#define varying in
out vec4 outColor;
${common}
void main() {
  vec4 diffuseColor = vec4(0.82, 0.42, 0.20, 1.);
  vec3 normal = vec3(0., 0., 1.);
  vec3 vViewPosition = -vClayPos;
  float roughnessFactor = 0.675;
  ${color}
  ${roughness}
  ${normal}
  float diffuse = max(dot(normal, normalize(vec3(-0.3, 0.7, 0.8))), 0.);
  float spec = pow(max(dot(normal, normalize(vec3(-0.23, 0.14, 0.9))), 0.), 14.);
  outColor = vec4(diffuseColor.rgb * (.25 + .75 * diffuse) + spec * (1. - roughnessFactor) * .35, 1.);
}`;
}

const root = path.resolve(import.meta.dirname, '..');
const { ANDROID_NDK_HOME: ndk, ANDROID_SERIAL: serial } = process.env;
if (!ndk || !serial) throw Error('Set ANDROID_NDK_HOME and ANDROID_SERIAL.');
const host = { darwin: 'darwin-x86_64', linux: 'linux-x86_64' }[process.platform];
if (!host) throw Error('This runner supports macOS and Linux.');
const clang = path.join(ndk, 'toolchains/llvm/prebuilt', host, 'bin/aarch64-linux-android28-clang++');
const adb = (...args) => execFileSync('adb', ['-s', serial, ...args], { encoding: 'utf8', timeout: 90000 });
if (!adb('shell', 'getprop ro.product.cpu.abilist').includes('arm64-v8a')) throw Error('Requires arm64-v8a.');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-es-')), local = path.join(tmp, 'bench');
const target = '/data/local/tmp/' + path.basename(tmp);
const median = xs => { const a = xs.slice().sort((x, y) => x - y); return (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2; };
try {
  const variants = [false, true].map(fast => 'R"GLSL(' + fragment(fast) + ')GLSL"');
  fs.writeFileSync(path.join(tmp, 'shader.inc'), 'const char *fragments[] = {' + variants.join(',\n') + '};\n');
  execFileSync(clang, ['-O2', '-std=c++17', '-static-libstdc++', '-I', tmp, path.join(import.meta.dirname, 'bench-surface.cpp'),
    '-o', local, '-lEGL', '-lGLESv3'], { stdio: 'inherit' });
  adb('shell', 'mkdir', target);
  try {
    adb('push', local, target + '/bench');
    adb('shell', 'chmod', '700', target + '/bench');
    const runs = [];
    for (let i = 0; i < 3; i++) {
      const row = JSON.parse(adb('shell', target + '/bench'));
      if (row.full.length !== 80 || row.fast.length !== 80 || !(row.mae > 0)) throw Error('Invalid run');
      runs.push(row);
      console.log('Full and fast medians (ms)', median(row.full), median(row.fast));
    }
    const full = median(runs.map(r => median(r.full))), fast = median(runs.map(r => median(r.fast)));
    const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    fs.mkdirSync(path.join(root, 'out'), { recursive: true });
    const output = path.join(fs.mkdtempSync(path.join(root, 'out', 'android-')), 'results.json');
    fs.writeFileSync(output, JSON.stringify({ revision, full, fast, reductionPct: 100 * (1 - fast / full), runs }, null, 2) + '\n');
    console.log(output);
  } finally {
    adb('shell', 'rm', '-f', target + '/bench');
    adb('shell', 'rmdir', target);
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
