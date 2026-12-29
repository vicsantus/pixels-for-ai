---
name: pixel-art
description: Use when creating, editing, animating or reviewing pixel art for a game or a web page, such as sprites, items, characters, tiles, icons and spritesheets; when turning a blurry, enlarged or AI-generated picture into real pixel art; or when smoke, fire, steam, poison gas, plasma or water currents must look like pixel art. Also for symptoms such as pixels of uneven size (mixels), too many colours, shimmering, flickering dither, blurry canvas scaling, or effects that look pasted over the sprites.
license: MIT
compatibility: Python 3.8+ with Pillow for scripts/sprite.py. Node.js 18.3+ for scripts/bake.mjs. The agent should be able to view images.
---

# Pixel art

In pixel art every pixel is a decision. Write the picture as text, one character per pixel, let a program draw it, look at the result, and fix it by coordinate. Image generators and smooth effects only imitate the look: their pixels have uneven sizes and hundreds of colours.

## Choose the path

| Task | Path |
|---|---|
| Item, character, tile, icon, small flame | [Sprite](#sprite) |
| A picture that only looks like pixel art, or a reference to follow | `import`, then [Sprite](#sprite) |
| Smoke, fire, gas, plasma, current | [Effect](#effect) |
| Campfire, chimney, burning crate | Both: [an effect on a drawn base](#an-effect-on-a-drawn-base) |
| Rings on a lake, sand, liquid that fills a space | Not this simulation: first table in [fluids.md](references/fluids.md) |
| Blurry or shimmering on screen, scaling, camera, speed | [canvas.md](references/canvas.md) |

Both paths share one file format, `NAME.sprite.json`:

```json
{ "size": [8, 4],
  "palette": { ".": null, "K": "#121221", "R": "#de3f20" },
  "frames": [
    { "ms": 120, "rows": [
      "..KKKK..",
      ".KRRRRK.",
      ".KRRRRK.",
      "..KKKK.."
    ] }
  ] }
```

`null` is transparent. `x,y` counts from `0,0` at the top left. Run the scripts by the full path of this skill's folder.

## Sprite

1. **Look at what the project has:** sprite size, palette, light direction, outline. Match them. With nothing to match, use `--palette general` and light from the top left. Sizes, ramps and technique are in [sprites.md](references/sprites.md): read it before the first sprite.
2. **Silhouette.** Type the rows with an outline and one flat tone per material. For a symmetric object type the left half, fill the rest with dots, and run `edit FILE --mirror-x`.
3. **Draw it and open the preview:**
   ```bash
   python3 scripts/sprite.py render potion.sprite.json -o potion
   ```
   This writes `potion.png` (real size; a horizontal sheet if there are several frames), `potion.gif` for animations, and `potion.preview.png`: every frame enlarged with a ruler, the palette, and the sprite at real size on a dark, a middle and a light ground. `--scale N` changes the enlargement. If the shape is not recognisable yet, fix it now.
4. **Light, then details.** Render and look after each.
5. **Fix by coordinate.** Read x and y from the ruler:
   ```bash
   python3 scripts/sprite.py edit potion.sprite.json --set 19,12=g --set 7,21=g
   ```
6. **Check.** Errors name the frame and the row. Warnings need your judgement: fix each one, or know why it stays.
   ```bash
   python3 scripts/sprite.py check potion.sprite.json --palette general
   ```
   `--palette` also takes any text file that contains the project's `#rrggbb` colours.

**Animation:** finish frame 0, then `edit FILE --clone-frame 0 --set ...` for each new frame. Change only what moves.
**Above 32x32:** draw parts in separate files and join them: `edit scene.sprite.json --new 64x48 --blit head.sprite.json@20,4 --blit body.sprite.json@16,20`.
**From a picture:** `sprite.py import picture.png -o item.sprite.json --colors 12 --bg auto`, then steps 3 to 6.

## Effect

Do not animate gas by hand and do not write a new solver. `assets/fluid.js` is tested and has presets: `smoke` `steam` `fire` `miasma` `plasma` `current`.

- **Frames for any engine:**
  ```bash
  node scripts/bake.mjs fire -o fire.sprite.json --size 48x64 --frames 12
  python3 scripts/sprite.py render fire.sprite.json -o fire
  ```
  The result loops. Open the preview.
- **Your own variation:** put it in a file and bake that file, `node scripts/bake.mjs mine.mjs -o ...`:
  ```js
  export default ({ fire }) => ({ ...fire, buoyancy: 300, look: { ...fire.look, outline: '#121221' } });
  ```
- **Live on a canvas, reacting to walls and characters:** copy `assets/fluid.js` and start from the loop in `assets/demo.html`.

Before changing a preset or wiring it into a game, read [fluids.md](references/fluids.md).

### An effect on a drawn base

Draw the logs, torch or chimney as a sprite with a transparent background. Bake the effect with a wall behind the base, up to its highest gap, so that no flame shows through or below. Then paste the base over every frame:

```bash
node scripts/bake.mjs fire -o campfire.sprite.json --size 48x64 --frames 12 --wall 0,59,47,63
python3 scripts/sprite.py edit campfire.sprite.json --all --blit logs.sprite.json@11,57
```

`fire` brings its own dark smoke. The source sits in the middle, at 9/10 of the height (`miasma`, `plasma` and `current` differ: look at the preview). If the base is animated too, each frame gets the matching frame of it.

## Always

- One pixel size on the whole screen: draw the scene small, then enlarge it once by a whole number, without smoothing.
- One palette, one light direction, one outline style for the project.
- A pixel is opaque or empty. No soft alpha, no gradients, no blur, no smooth rotation.
- Animated things change 8 to 20 times per second, also when the physics behind them runs at 60.

## Before you hand it over

- `check` shows no errors, and every warning is fixed or deliberate.
- You opened the final preview, every frame of it, after the last change.
- The sprite reads at real size and next to the art that is already there.
- You say what you are still unsure about.
