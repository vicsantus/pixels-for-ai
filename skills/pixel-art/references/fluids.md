# Fire, smoke and other gases

Contents: [is this the right model](#is-this-the-right-model) · [use it](#use-it) · [how it works](#how-it-works) · [tuning](#tuning) · [in a game](#in-a-game) · [symptoms](#symptoms) · [your own solver](#writing-or-porting-a-solver)

## Is this the right model

| You need | Use |
|---|---|
| Smoke, fire, steam, poison gas, plasma, a current that carries foam or leaves | Stable Fluids: this file |
| Rings on a lake, puddles, wakes | 2D wave equation: one height value per cell, far simpler and cheaper |
| Water that fills a hole, sand that piles up, oil that burns pixel by pixel | Cellular automaton ("falling sand") |
| A few sparks, leaves, dust | Particles. Let them ride on the wind of a fluid if there is one |
| A torch 16 pixels wide | Four hand-drawn frames: see `sprites.md` |
| The same explosion fifty times on screen | Bake it once and play the frames |

## Use it

**Frames for any engine.** `node scripts/bake.mjs fire -o fire.sprite.json --size 48x64 --frames 12`, then `python3 scripts/sprite.py render fire.sprite.json -o fire` for the sheet, the GIF and the preview. The animation loops: it picks the best stretch of a longer run and melts the end into the start. To set the fire on logs or a torch, see "An effect on a drawn base" in `SKILL.md`. `--wall x0,y0,x1,y1` adds an obstacle; repeat it for more.

**Live, on a canvas.** Copy `assets/fluid.js` into the project. It has no dependencies.

```js
import { DT, PRESETS, createFluid } from './fluid.js';
const preset = PRESETS.fire, fluid = createFluid(64, 64, preset);
const image = ctx.createImageData(64, 64), pixels = new Uint32Array(image.data.buffer);
// every 1/60 s
fluid.splat(32, 58, 6, { density: 1, temperature: 1, u: 0, v: -30 });
fluid.step();
// preset.look.fps times per second
fluid.renderABGR(pixels, worldX, worldY);
ctx.putImageData(image, 0, 0);
```

`assets/demo.html` is a complete page with the game loop, whole-number scaling and an obstacle. Browsers block modules opened from disk, so serve the folder: run `python3 -m http.server --bind 127.0.0.1` in `assets/` and open `http://127.0.0.1:8000/demo.html`.

Presets: `smoke` `steam` `fire` `miasma` `plasma` `current`. Change one with a spread: `{ ...PRESETS.fire, buoyancy: 300, look: { ...PRESETS.fire.look, ramp: [...] } }`. Every field is described at the top of `fluid.js`. `emit` in a preset is only a sample source; a game calls `splat` itself. To bake a changed preset, export it from a file: see `SKILL.md`. A source for a loop should sway in time with it, and `emit(fluid, tick, loop)` receives the length of the loop in ticks for that:

```js
emit(f, n, loop = 60) {
  const beat = Math.sin((2 * Math.PI * n) / loop); // or a whole fraction: loop / 2, loop / 3
  f.splat(24, 40, 5 + beat, { density: 1, temperature: 1, u: 14 * beat, v: -30 });
}
```

## How it works

The room is a grid. Each cell holds how much gas it has, how hot it is and where its air is going. Two steps, over and over:

1. **Move.** Each cell looks back along its own wind and copies what was there.
2. **Balance.** Where more air comes in than goes out, pressure pushes back until both match.

With step 1 alone, fire is a straight column. Step 2 is what makes it curl. Heat lifting the air, and a small push that keeps swirls alive (vorticity confinement), happen just before.

Drawing turns the grid into pixel art, in this order. The order matters:

1. Cut the silhouette at one density. Hard edge, no alpha.
2. Give each pixel a place on the colour ramp: by light and density, by heat, or by spin.
3. Dither inside the silhouette only, with a pattern fixed to the world.
4. Change tone only when the value has clearly crossed the border (hysteresis).
5. Delete single pixels.
6. Draw the outline.

Physics runs at 60 steps per second. The picture changes 12 to 20 times per second, the pace of hand-drawn frames. Fire that moves at 60 frames per second next to a sprite animated at 12 looks pasted on.

## Tuning

Render after each change. Change one thing at a time.

| Want | Change |
|---|---|
| Taller flame | `buoyancy` up, `temperatureDecay` down |
| Thicker, longer-lived smoke | `densityDecay` down |
| More curls | `vorticity` up, `pressurePasses` up |
| Calmer, heavier motion | `viscosity` 0.5 to 1.5, `damping` 0.98 |
| Gas that crawls on the floor | `gravity` up, `buoyancy` near 0, floor closed |
| Livelier source | Swing `x` and `u` of the splat with a sine |
| Wider colour bands | Fewer colours in `ramp` |
| Smoother shading | `dither` 0.6 to 1. For a plume thinner than about 10 pixels: 0 |
| Cleaner, rounder shapes | `diffusion` 0.5 to 1.5 |
| Fire with less smoke | `densityDecay` up |
| Fire that sways as one ribbon | Two smaller sources beside the main one, out of step with it |

**Size.** Speeds are in cells per second, so a bigger grid shows a relatively smaller flame. For the same proportions on a grid k times larger, multiply `buoyancy`, `gravity` and the splat speeds by k.

**Dither against hysteresis.** `dither` and `hold` are both in palette steps. The pattern reaches half of `dither` to each side, so `hold` must stay well below that. With `dither: 0.2, hold: 0.1` the dither vanishes completely.

**Fire** looks best without dither and without outline. Smoke and heavy gas take both well.

## In a game

- **Walls:** `fluid.wall(x, y)` per solid cell. Gas goes around, also with walls one cell thick.
- **Moving bodies:** every step, `clearWalls()` and stamp them again with their speed: `wall(x, y, speedX, speedY)`. They push the gas.
- **Wind, spells, explosions:** `splat` with only `u` and `v`.
- **Camera:** pass the world position of the top left pixel to `renderABGR`, in whole pixels, or the dither swims.
- **Sparks:** `fluid.sampleVelocity(x, y, out)`, then `x += out[0] * DT; y += out[1] * DT`. Draw each as 1 or 2 pixels.
- **Open sides:** gas leaves only through the sides in `open`. An effect in the open air needs the top and both sides open: air has to come in for the plume to go out.
- **Gameplay:** read `fluid.density` or `fluid.temperature` at `x + 1 + fluid.stride * (y + 1)`. Keep damage rules on your own grid if they must be the same on every machine.
- **Large areas:** see the cost table in `canvas.md`. Use several small fluids instead of one for the whole screen.

## Symptoms

| You see | Cause | Fix |
|---|---|---|
| Blurry smoke pasted over the sprites | Alpha gradient, colours outside the palette, 60 frames per second | Hard cutoff, ramp, 12 to 20 frames per second |
| Smoke like a cushion, dark all around | Colour from density alone | Mode `lit` with a light direction |
| Lit side darker than the far side | Sign of the gradient: it points into the cloud | Use the opposite of the gradient |
| TV static | Dither that is random or fixed to the screen | Ordered dither fixed to the world, plus hysteresis |
| Dust around the silhouette | Dither applied to the edge | Cut first, dither only inside |
| Small empty rings | Single pixels deleted after the outline was drawn | Delete them first |
| Dither does nothing | `hold` too close to half of `dither` | Raise `dither` or lower `hold` |
| Fire turns into a soft ball | Plain advection on a small grid | `sharp: true`, less `diffusion`, some `vorticity` |
| Ragged, blocky crumbs | Sharp advection with nothing to round it off | `diffusion` 0.5 to 1.5, less `vorticity` |
| Gas grows out of nothing | MacCormack result clamped to its range | Out of range: use the plain value instead |
| Swirls die although `vorticity` is on | Missing minus sign | Force is `(Ny * w, -Nx * w)` |
| Plume stops under an open top | No air can come in | Open the sides, let fresh air enter |
| Wind near an open side grows into a storm | Air that comes in copies the speed of the border | Air from outside enters at rest |
| Gas crosses a thin wall | Pressure read from inside the wall, or a step longer than the wall | A wall returns the pressure of the cell beside it; stop the look-back at the first wall |
| Checkerboard in the speed | Source of a single cell | Splat radius of 2 or more |
| NaN, white screen | Speed fed back without limit | Keep the range test of MacCormack, balance after adding forces, `damping` below 1 |

## Writing or porting a solver

Port `fluid.js` instead of starting over: its tests cover every row above that can be tested. Order inside one step: forces, move the speed, viscosity, balance, move density and heat, decay. Axis y points down, so heat subtracts from `v`; with y up, as in WebGL, flip that sign. The vorticity formula does not change. For WebGL2 texture formats, see `canvas.md`.
