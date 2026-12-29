# Water and scene performance

Run from the root of a checkout after `npm run setup`. The stage test needs Chrome. Set `CHROME` to the executable if the test helper cannot find it.

```sh
node scripts/bench-build.mjs
node --expose-gc scripts/bench-cpu.mjs
CHROME_FLAGS=--use-angle=metal node scripts/bench-stage.mjs
CHROME_FLAGS=--use-angle=metal node scripts/bench-stage.mjs lighthouse
```

The last two commands select Metal on macOS. Set the ANGLE backend for the device you want to measure. The default browser test helper uses SwiftShader. Check the device on the first line. A browser without GPU timer queries reports `null` for GPU time.

## An example run

Apple M1 Ultra, Chrome for Testing 156, ANGLE Metal, WebGL 2, 1280 × 720. Each case opens a fresh tab, warms up for 8 frames and reports medians over the next 32. Build time is a single sample. Pose and draw submission measure time on the main thread. GPU time comes from timer queries around the draw. These times can overlap. They do not measure display FPS or sustained phone performance.

| Lighthouse, 62,712 water vertices | CPU pose (ms) | CPU draw submission (ms) | GPU draw (ms) |
| --- | ---: | ---: | ---: |
| Default sea | 16.6 | 0.5 | 2.80 |
| `kit.sea({ gpu: true })` | <0.1 | 0.5 | 2.84 |

The GPU sea keeps the vertex buffers fixed. The CPU updates wave phases and shore radii. Both versions drew 587,310 triangles in 42 calls. The GPU version moves the work off the main thread. GPU time varied between runs. Keep CPU water for export, raycasts and applications that need the displaced mesh.

## Fast clay on 1.7.0

Use `kit.clay(colour, { fast: true })` for one material or `createStage(mod, { renderer, width, height, overrides: { fastClay: true } })` for the whole set. The default stays the same. The fast shader keeps the first noise octave at its original weight for tint and roughness. This saves four 3D noise evaluations per tinted fragment. The height field, hand marks, fingerprints, pits, wax, shadows and lens stay the same.

To repeat the comparisons, use a checkout of this branch and a clean checkout of the baseline. Both need Node 22 or later, the same version of Chrome and the skill dependencies. The example uses Chrome with Metal on macOS. Select the appropriate ANGLE backend on a different platform.

```sh
npm run setup
git worktree add --detach ../clay-baseline 3b9cf12
npm --prefix ../clay-baseline run setup
node --test scripts/bench-tests/compare.test.mjs
CHROME_FLAGS=--use-angle=metal node scripts/bench-stage.mjs --compare ../clay-baseline
```

The command prints a new directory in `out/`. It saves each final frame, the GPU samples in milliseconds and `results.json`. With no baseline argument it skips the default still check. With a baseline, it renders both default gallery stills at one second in each scene, compares the dimensions and decoded RGBA values and returns a nonzero exit code for a difference. All six matched here.

[Raw WebGL 2 results](results/webgl2.json) on an M1 Ultra, Chrome 157 with Metal, at 1280 × 720. The order is full, fast, fast, full. Each run uses a fresh tab, eight warmups and 32 timed frames. GPU time is the median of two run medians. A missing timer produces null results. The images use the last frame in each run, after the timer stops. The table shows the first pair. Both pairs gave the same image errors. Mean errors use RGB channels from 0 to 255. Bright pixels have at least one channel at or above 220 in the full image. Peak is the largest absolute channel difference across the whole frame.

| Scene | Full (ms) | Fast (ms) | Reduction | Mean error | Bright mean | Peak |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Breakfast | 5.340 | 4.370 | 18.2% | 0.270 | 0.328 | 31 |
| Balloon hill | 3.664 | 3.037 | 17.1% | 0.273 | 0.331 | 20 |
| Clay letters | 1.723 | 1.502 | 12.8% | 0.349 | 0.225 | 7 |
| Lily pond | 2.921 | 2.468 | 15.5% | 0.340 | 0.229 | 19 |
| Pad hop | 3.376 | 2.850 | 15.6% | 0.275 | 0.143 | 17 |
| Snail log | 4.315 | 3.616 | 16.2% | 0.268 | 0.226 | 6 |

### Isolated material test on Android

Use an arm64 Android device with API 28 or later, USB debugging, `adb` and an Android NDK on Linux or macOS. Set `ANDROID_NDK_HOME` to the NDK directory and `ANDROID_SERIAL` to the device listed by `adb devices`.

```sh
node scripts/bench-android.mjs
```

The script extracts both shader variants from the current library and builds a temporary native executable. It runs the executable three times and removes it. No APK is necessary. It writes the timing samples to a new directory in `out/`. Each run uses one 1280 × 720 offscreen OpenGL ES 3 surface, simple lighting and the kit's tint, roughness, height and normal code. After 24 warmup pairs, 80 pairs alternate draw order. `glFinish` drains work before the clock starts. The clock stops after the draw and a second `glFinish`. The timing includes CPU submission and synchronization. It excludes the rest of the scene, WebView and post-processing.

[Raw Android results](results/android.json) on Adreno 740 with NDK 28.2.13676358. The median of three run medians fell from 7.09 to 5.42 ms (23.5%). The mean RGB error on the first measured frame was 0.76 out of 255, peak 5. Device clocks change between runs. Compare both modes within one run before comparing results across devices.

## Other GPU costs

Each column changes one thing from the full scene. Values are median GPU milliseconds per frame.

| Scene | Full | No lens | No shadows | No clay shader extensions |
| --- | ---: | ---: | ---: | ---: |
| Breakfast | 5.48 | 4.18 | 5.29 | 1.76 |
| Balloon hill | 3.83 | 2.67 | 3.11 | 1.34 |
| Clay letters | 1.83 | 1.31 | 1.49 | 0.79 |
| Lily pond | 3.12 | 2.32 | 2.91 | 1.13 |
| Pad hop | 3.51 | 2.63 | 3.01 | 1.39 |

The largest difference came from removing all the kit's shader extensions while keeping the Three.js physical materials. This changes the appearance, including shadow filtering. It gives a starting point for a cheaper shader for distant objects. The differences overlap and cannot be added. In each scene the lens cost more than the shadow map.

## CPU work

The CPU script samples the Node main thread at 250 µs intervals. It builds scenes without a lens or a draw, times batches of 200 poses and exports one fixed pose. Node 26 on the same machine took 66–107 ms to build balloon hill, breakfast and lily pond. Sculpting and mesh extraction accounted for much of the work. Clay letters took 144 ms, with 29% of samples in `drawStroke`. Posing these scenes took under 0.01 ms per call in batches.

Breakfast took 1,064 ms to export as OBJ and 102 ms as static GLB. The garbage collector accounted for 41% of OBJ samples. The OBJ writer builds an array of formatted lines before joining it. A useful next test would compare chunked output with the original text byte for byte.
