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

The stage benchmark includes both `full` and `fast`. These GPU times use the same M1 Ultra setup at 1280 × 720, with two runs per mode in full, fast, fast, full order. Each number is the median of two 32-frame medians. RGB error compares the final frames on a 0 to 255 scale.

| Scene | Full (ms) | Fast (ms) | Reduction | Mean absolute RGB error |
| --- | ---: | ---: | ---: | ---: |
| Breakfast | 5.407 | 4.396 | 18.7% | 0.270 |
| Balloon hill | 3.676 | 3.069 | 16.5% | 0.273 |
| Clay letters | 1.762 | 1.506 | 14.5% | 0.349 |
| Lily pond | 3.075 | 2.462 | 19.9% | 0.340 |
| Pad hop | 3.389 | 2.798 | 17.4% | 0.275 |
| Snail log | 4.297 | 3.583 | 16.6% | 0.268 |

Individual highlights can differ more than the averages. The largest channel difference in these six frames was 31. The six default gallery stills at one second matched the original PNGs byte for byte.

A separate Android test drew a single clay surface at 1280 × 720 on an Adreno 740. It used the material shader's colour, height, roughness and normal code with simple lighting in an offscreen OpenGL ES 3 surface. Each of three runs alternated 80 pairs after 24 warmup pairs and timed the draw through `glFinish`. The median of the three run medians fell from 9.21 to 7.10 ms. This isolates the material cost and excludes the scene, WebView and post-processing.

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
