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
