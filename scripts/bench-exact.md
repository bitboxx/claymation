# CPU water and OBJ export

Use a separate checkout for the reference. Install the same skill dependencies in both directories with Node 22 or later. These commands use Chrome with Metal on macOS. Select the appropriate ANGLE backend on another platform.

```sh
baseline=$(mktemp -d)/baseline
git worktree add --detach "$baseline" d7213c8
npm run setup
npm --prefix "$baseline" run setup
node --expose-gc scripts/bench-exact.mjs "$baseline"
CHROME_FLAGS=--use-angle=metal node scripts/bench-sea-browser.mjs "$baseline"
git worktree remove "$baseline"
```

The Node benchmark checks all positions, normals and colours against the reference at 48 frame times and seven extra times for each sea. It checks height queries too. It times the default sea, the lighthouse sea and a mixture of straight and diagonal swells. Use `--sea-only` after the baseline path to skip export.

The browser benchmark times the CPU update of the lighthouse scene. Each version gets two runs, with the order reversed for the second pair (before, after, after, before), with eight warmups and 48 timed poses per run. It reports the median of 96 samples per version. A separate draw of every frame checks all RGBA bytes at 1280 × 720 with the scene's default material, lights, shadows, lens and antialiasing. These timings exclude GPU draws and readback.

For OBJ, the script compares both text files in full, then times six exports per version with a garbage collection before each sample. It uses the same breakfast pose for both writers. Two fresh Node processes per version report peak resident memory for a single export, including startup and scene construction. The returned strings still contain the entire export.

## Sample results

On an M1 Ultra with Node 26.13.0 and Chrome 157 using Metal, compared with `d7213c8`, all 48 frames, the CPU water buffers and both exported files matched. OBJ and MTL totalled 81,614,180 bytes.

| Measurement | Before | After |
| --- | ---: | ---: |
| Chrome lighthouse scene update | 16.4 ms | 8.9 ms |
| Node default sea update | 5.28 ms | 2.41 ms |
| Node lighthouse sea update | 16.95 ms | 10.07 ms |
| Node mixed sea update | 7.14 ms | 2.82 ms |
| Node breakfast OBJ export | 988 ms | 608 ms |
| Node peak RSS, mean of two exports in separate processes | 1057 MiB | 482 MiB |
