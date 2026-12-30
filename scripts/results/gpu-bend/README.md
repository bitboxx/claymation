# Doodles bent in the vertex shader

M1 Ultra, macOS, Node 26.13.0 and Chrome 157 with Metal. Branch `perf/gpu-bend` at `14c5b87`.

## `d.pose()` in Node

```bash
node scripts/bench-pose.mjs          # bent on the CPU
node scripts/bench-pose.mjs --gpu    # bent in the shader
```

Medians over 1,200 steps of the idle loop from `alive()` and 600 poses of squash, bend and twist, after 24 to warm up.

```
CPU bending, Node v26.13.0, darwin arm64
pulled limbs    94432 points  idle loop            median 2.309 ms  mean 2.356 ms  p95 2.821 ms
pulled limbs    94432 points  squash, bend, twist  median 2.715 ms  mean 2.732 ms  p95 2.917 ms
drawn limbs    139882 points  idle loop            median 3.250 ms  mean 3.299 ms  p95 3.965 ms
drawn limbs    139882 points  squash, bend, twist  median 3.816 ms  mean 3.817 ms  p95 4.024 ms
GPU bending, Node v26.13.0, darwin arm64
pulled limbs    94432 points  idle loop            median 0.006 ms  mean 0.016 ms  p95 0.021 ms
pulled limbs    94432 points  squash, bend, twist  median 0.005 ms  mean 0.005 ms  p95 0.005 ms
drawn limbs    139882 points  idle loop            median 0.011 ms  mean 0.019 ms  p95 0.022 ms
drawn limbs    139882 points  squash, bend, twist  median 0.011 ms  mean 0.011 ms  p95 0.012 ms
```

## Seven creatures in Chrome

```bash
CHROME_FLAGS=--use-angle=metal node scripts/bench-pose-browser.mjs
```

Seven creatures with two arms and two legs (640,214 points), each moved by `alive()`, at 1280 × 720. Each mode runs twice
in a fresh tab: 12 frames to warm up, then 120 timed frames. `pose` is the main thread time of the seven `step()` calls,
`submit` the time `renderer.render()` takes to return, and `gpu` the GPU time from `EXT_disjoint_timer_query_webgl2`.
Medians in ms, in `results.json`. `cpu.png` and `gpu.png` are the last frames of the first run of each mode, cropped to
the creatures: a mean RGB difference of 0.0011 out of 255, and 2 of 921,600 pixels off by more than 40.
