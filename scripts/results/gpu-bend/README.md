# Doodles bent in the vertex shader

Branch `perf/gpu-bend` at `a8cbfd6`. An M1 Ultra (macOS, Node 26.13.0, Chrome 157 with Metal) and a Galaxy Tab S10 FE
(Samsung Xclipse 540, Android, Chrome 159).

## `d.pose()` in Node

```bash
node scripts/bench-pose.mjs          # bent on the CPU
node scripts/bench-pose.mjs --gpu    # bent in the shader
```

Medians over 1,200 steps of the idle loop from `alive()` and 600 poses of squash, bend and twist, after 24 to warm up.

```
CPU bending, Node v26.13.0, darwin arm64
pulled limbs    94432 points  idle loop            median 2.277 ms  mean 2.311 ms  p95 2.768 ms
pulled limbs    94432 points  squash, bend, twist  median 2.684 ms  mean 2.678 ms  p95 2.839 ms
drawn limbs    139882 points  idle loop            median 3.159 ms  mean 3.202 ms  p95 3.810 ms
drawn limbs    139882 points  squash, bend, twist  median 3.745 ms  mean 3.748 ms  p95 3.945 ms
GPU bending, Node v26.13.0, darwin arm64
pulled limbs    94432 points  idle loop            median 0.006 ms  mean 0.014 ms  p95 0.018 ms
pulled limbs    94432 points  squash, bend, twist  median 0.004 ms  mean 0.005 ms  p95 0.005 ms
drawn limbs    139882 points  idle loop            median 0.010 ms  mean 0.017 ms  p95 0.019 ms
drawn limbs    139882 points  squash, bend, twist  median 0.010 ms  mean 0.011 ms  p95 0.011 ms
```

## Seven creatures in Chrome: idle, hover and press

```bash
CHROME_FLAGS=--use-angle=metal node scripts/bench-pose-browser.mjs                  # desktop.json, two runs each
node scripts/bench-pose-browser.mjs --adb <serial> --repeat 1                       # tablet.json, one run each
```

Seven creatures with two arms and two legs (640,214 points) at 1280 × 720, each moved by `alive()` 12 times a second
and drawn when they move, as the front page does. Idle: nobody touches them. Hover: a pointer moves to and fro over all
seven, with a raycast on every screen refresh, as the page does for the cursor. Press: a finger presses one creature for
1.5 s, moving a little, with a raycast on every refresh and the dent made again on every pose; then it lets go, the
dent eases out over 9 poses, and the next creature is pressed. Medians over 10 s after 1 s to warm up, in ms. The
column definitions are at the top of the script.

| Device | Run | Bend | pose | hand | submit | busy | busiest | refresh | refresh p95 | gpu |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| M1 Ultra | idle | CPU | 15.9 | | 1.1 | 17.1 | 17.1 | 16.7 | 16.7 | 4.58 |
| M1 Ultra | idle | shader | 0.2 | | 0.6 | 0.8 | 0.8 | 16.7 | 16.8 | 4.60 |
| M1 Ultra | hover | CPU | 15.8 | 12.5 | 1.2 | 79.3 | 29.7 | 16.7 | 33.3 | 4.13 |
| M1 Ultra | hover | shader | 0.2 | 12.7 | 0.5 | 69.0 | 18.2 | 16.7 | 33.3 | 3.94 |
| M1 Ultra | press | CPU | 39.2 | 12.3 | 1.2 | 77.0 | 50.0 | 16.7 | 50.0 | 4.43 |
| M1 Ultra | press | shader | 28.0 | 12.5 | 0.7 | 72.1 | 38.3 | 16.7 | 33.4 | 4.41 |
| Tab S10 FE | idle | CPU | 36.9 | | 3.7 | 40.8 | 40.8 | 16.6 | 33.3 | |
| Tab S10 FE | idle | shader | 1.6 | | 5.7 | 7.2 | 7.2 | 16.6 | 16.7 | |
| Tab S10 FE | hover | CPU | 27.4 | 17.4 | 3.4 | 82.7 | 48.3 | 16.7 | 66.4 | |
| Tab S10 FE | hover | shader | 0.3 | 17.7 | 1.1 | 81.1 | 27.3 | 16.6 | 49.8 | |
| Tab S10 FE | press | CPU | 63.8 | 17.6 | 3.5 | 83.3 | 77.5 | 66.3 | 99.6 | |
| Tab S10 FE | press | shader | 41.8 | 17.8 | 1.8 | 71.6 | 59.4 | 33.2 | 66.5 | |

The M1 Ultra rows are the first of two runs; the second is within 0.5 ms of each. The tablet ran each once. Its Chrome
does not let a page time the GPU. With the shader, the tablet's idle submit is longer because `render()` waits for the
GPU, and no refresh is missed. In hover and press most of the time goes to three.js raycasting, which tests every
triangle (12.5 ms a refresh on the M1 Ultra, 17.5 ms on the tablet), and in press to `d.remark()`. Both are the same
in either mode and on `main`. With the shader, the first ray after a pose also bakes the piece it reaches: 6.5 ms for
a body of 86,088 points on the M1 Ultra.

`tablet.png` is the tablet's last idle frame with the shader, cropped to the creatures. The runs end after 10 s, so
the two modes end in poses one step apart and their last frames do not compare; `strong-poses.png` does that.

## Strong poses

```bash
node scripts/bench-strong-poses.mjs scripts/results/gpu-bend/strong-poses.png
```

Each row is one pose: bent on the CPU, in the shader, and the difference eight times over, in headless-gl's WebGL1 on
the M1 Ultra. The CPU puts three points in four back between two others, and the shader and `d.bake()` bend every
point directly, so these poses are where the two part most.

```
pulled {"step":1,"lift":1.5,"sway":-0.6}: mean difference 0.016 of 255, points up to 0.0543 apart, height 1.56
pulled {"squash":0.6,"bend":-1.2,"twist":-0.9,"sway":1,"step":1,"lift":2,"ripple":-0.2,"phase":4}: mean difference 0.034 of 255, points up to 0.0540 apart, height 1.56
drawn {"squash":0.7,"bend":1,"twist":0.8,"sway":1,"step":-1,"lift":-1.5}: mean difference 0.011 of 255, points up to 0.0042 apart, height 1.70
```

In the strongest pose the normals differ by up to 22° on the pulled creature and 27° on the drawn one, with 1.0% and
0.26% of points off by more than 5°.
