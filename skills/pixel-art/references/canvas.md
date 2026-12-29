# Showing pixel art on a screen

Contents: [scaling](#scaling) · [camera](#camera) · [rotation](#rotation) · [cost of a fluid](#cost-of-a-fluid) · [fast drawing](#fast-drawing) · [webgl2](#fluids-on-webgl2)

## Scaling

Draw the whole scene, effects included, on one small canvas, then enlarge that canvas once by a whole number. Every pixel on the screen then has the same size. A sprite scaled on its own, or a particle drawn at screen resolution, breaks the illusion immediately.

- Good logical sizes: 320x180 fits 720p, 1080p and 4K exactly (4, 6 and 12 times). 640x360 fits them 2, 3 and 6 times.
- Work out the factor in physical pixels, and size the element from it:

```js
const ratio = devicePixelRatio;
const zoom = Math.max(1, Math.floor(Math.min(innerWidth * ratio / W, innerHeight * ratio / H)));
canvas.width = W * zoom; canvas.height = H * zoom;
canvas.style.width = `${canvas.width / ratio}px`; canvas.style.height = `${canvas.height / ratio}px`;
ctx.imageSmoothingEnabled = false; // setting width or height turns it back on
```

- With Windows at 125%, a 2x canvas in CSS pixels covers 2.5 physical ones: some columns get wider than others. The code above avoids it.
- Filters: `image-rendering: pixelated` in CSS, `NEAREST` in WebGL, "Point" or "Nearest" in engines. Turn texture compression and mipmaps off.
- No whole factor fits: show a little more or less of the world, or accept bars. If neither is possible, this WebGL2 function keeps the inside of each pixel pure and blends only the seam. It needs `LINEAR` filtering and premultiplied alpha. The idea is Inigo Quilez's.

```glsl
vec2 sharpUV(vec2 uv, vec2 size) {
  vec2 p = uv * size, seam = floor(p + 0.5);
  return (seam + clamp((p - seam) / fwidth(p), -0.5, 0.5)) / size;
}
```

## Camera

Round the camera to whole logical pixels before drawing, or sprites and tiles shimmer against each other. If slow scrolling then looks jerky, draw the scene 2 logical pixels larger on each side and move the finished, enlarged canvas by the fraction that was rounded off, in physical pixels. When the camera stops, let it stop on a whole pixel.

## Rotation

| Method | Use for |
|---|---|
| Steps of 90° | Always exact |
| Frames drawn or baked every 22.5° and touched up by hand | Most games |
| RotSprite or cleanEdge | Making the base of those frames |
| Free rotation with nearest filtering | Only something spinning too fast to see |

Never rotate with smoothing on: it invents colours.

## Cost of a fluid

Milliseconds per `step()` of `fluid.js`, measured with Node 24 on a laptop from 2020 (Core i7-1165G7). `renderIndices()` adds less than 0.5 ms at every size up to 128x128.

| Grid | fire | smoke |
|---|---|---|
| 32x32 | 0.5 | 0.6 |
| 64x64 | 2.0 | 2.4 |
| 96x96 | 4.4 | 5.3 |
| 128x128 | 7.7 | 9.2 |
| 192x192 | 17 | 21 |

A 60 Hz frame lasts 16.7 ms and the game needs most of it. Up to 64x64 is comfortable; 96x96 only if it is the main effect. Phones are slower: measure on the real one. Too slow? In this order: smaller grid, fewer `pressurePasses`, `sharp: false`, bake the frames. For a large area at low cost, simulate a coarse grid and sample `density` and `temperature` between cells before choosing colours. Never enlarge the finished pixels: that makes big pixels.

## Fast drawing

- Write 32-bit colours into one `ImageData` and call `putImageData` once. One `fillRect` per pixel is many times slower.
- Create arrays once. Allocating inside the loop makes the garbage collector stutter.
- Physics in fixed steps, drawing when due, and a cap on catching up after a pause: see the loop in `assets/demo.html`.
- Stop stepping when nothing is visible.

## Fluids on WebGL2

No GPU solver is included. It starts to pay off above 128x128. If you write one:

- Speed, pressure and density need float textures. 8 bits cannot store zero for a signed value, so still air drifts. Use `RG16F` and `R16F`, enable `EXT_color_buffer_float` first and check `checkFramebufferStatus`.
- 16-bit float textures filter linearly without extensions. 32-bit ones need `OES_texture_float_linear`; without it they read as black.
- Declare `precision highp float;`. Many phones run `mediump` in 16 bits, while desktops hide the problem.
- In 16-bit floats, multiplying by more than about 0.9995 per frame can change nothing at all: the value rounds back to itself and gas never fades. Decay a little faster, or keep that field in 32 bits.
- Use Jacobi passes for pressure, start from the previous frame's answer, and let each wall return the pressure of the cell beside it.
- Reading pixels back to the CPU stalls the GPU. If gameplay needs the wind, keep a small CPU fluid for it.
