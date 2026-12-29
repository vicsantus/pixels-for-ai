# Drawing sprites as text

Contents: [size and palette](#size-and-palette) · [order of work](#order-of-work) · [light](#light) · [lines](#lines-and-outline) · [texture](#texture) · [defects](#what-goes-wrong) · [animation](#animation) · [from a reference](#starting-from-a-picture)

## Size and palette

| Subject | Canvas | Colours |
|---|---|---|
| Icon, pickup, small item | 16x16 | 4 to 8 |
| Item, tile, small character | 24x24 or 32x32 | 8 to 15 |
| Character with a face, large prop | 32x48, 48x48 | up to 16 |
| Building, vehicle, boss | 64 and up, drawn in parts | up to 32 |

If the project already has a palette or a sprite size, use those. One palette for the whole game matters more than a good palette for one sprite.

`assets/palettes.json` has `general`, 32 colours made of these ramps, dark to bright:

| Ramp | Colours |
|---|---|
| Steel, outline, white | `#121221` `#27293f` `#3e4760` `#5e6c86` `#8398ad` `#afc5d2` `#eff0e4` |
| Earth, wood, skin | `#472024` `#723c2e` `#9f5f36` `#c68e56` `#e3c290` |
| Fire, red | `#60132e` `#9f1c33` `#de3f20` `#fa8927` `#fdce4e` |
| Leaf | `#043f39` `#126b47` `#529e4b` `#adcd4a` |
| Water | `#2f3671` `#2d62af` `#2b99d5` `#79d4e4` |
| Arcane | `#45266e` `#823bae` `#cb64c9` `#f7add6` |
| Gold | `#775113` `#ac7d1b` `#d7b93f` |

Making your own ramp: 3 to 5 tones per material. Each step must be clearly brighter than the last when seen in grey. Turn the hue as well: shadows towards blue or purple, highlights towards yellow. A ramp that only adds black and white looks muddy. Keep full saturation for small accents.

Pick letters that mean something and keep them for the whole project: `K` outline, `W` highlight, and one letter per ramp in two cases, such as `r` dark red and `R` red.

## Order of work

1. **Silhouette in one letter.** Type the outline and one flat fill per material. A symmetric object needs only its left half: fill the right half with dots and run `edit --mirror-x`. Render and look. Someone should recognise the object from this shape alone. Fix it now, because every later step sits on top of it.
2. **Big light.** Two or three tones per material, in large areas, light side first.
3. **Small things.** Highlights, rivets, bubbles, wood grain. Stop early: at 24 pixels one good glint beats five details.
4. **Check, look, fix by coordinate.** The ruler in the preview gives x and y for `edit --set x,y=C`.

What the silhouette and the shaded result look like for one row of a round flask:

```
.KGRRRRRRRRRRRRRRRRRRGK.     flat
.KLRWWRRRRRRRRRRRrrrrgK.     lit from the top left: L and W on the left, r and g on the right
```

Rewriting a whole row is safer than counting inside it: type the full row, and let `check` count. For one or two pixels use `edit --set`.

**Above 32x32** counting gets unreliable. Draw each part as its own file (head, torso, weapon), then `edit scene.sprite.json --new 64x64 --blit head.sprite.json@20,4 --blit ...`. Parts merge by colour, so their letters may differ. The same trick turns one potion into three: change the hex values in the palette of a copy.

**Bases for effects.** A log from the side is one long rounded box with a few grain streaks and a round, lighter end with a ring. Two logs that cross read as a campfire; three stacked boxes read as planks. A torch is a metal cup, wider than its stick.

**Regular shapes** (large circles, long slopes, brick patterns): write a few lines of code that produce the rows, then finish by hand.

## Light

- One light for the whole project. Top left is the convention.
- Shade the volume, not the outline. A ball lit from the top left has its bright spot off centre, towards the light, and its darkest crescent on the far side.
- Flat faces get flat tones: top brightest, side facing the light middle, far side darkest.
- Metal has high contrast and a sharp glint. Cloth and wood have low contrast and broad tones. Glass shows a rim on both sides and a small white spot.

## Lines and outline

- A curve is made of runs whose length changes gradually: 4, 2, 1, 1, 2, 4. A run out of order, such as 4, 1, 3, reads as a dent.
- A straight slope repeats one run length: 1-1-1 or 2-2-2.
- On a curve, two pixels meeting in an L make a thick corner. Remove the inner one. On the corner of a box the L is correct.
- Outline, pick one for the project: closed and dark, which reads on any background; or coloured, each stretch a darker tone of what it encloses and lighter on the lit side, which looks softer and gets lost on busy backgrounds.
- Do not draw black lines between parts of the same object. Use the darkest tone of the material.
- Smooth a jagged step with one in-between tone, only inside the sprite. On the outer edge it turns into a halo as soon as the background changes. Never on straight lines or 45 degree slopes.

## Texture

Dither only between neighbouring tones of one ramp, and only over areas at least 6 pixels wide. A checkerboard is the 50% mix. Dither on a small sprite, on a moving edge or between distant colours looks like dirt. Never use error diffusion such as Floyd-Steinberg on anything that animates: every frame lands differently and the surface boils.

## What goes wrong

| You see | It is | Fix |
|---|---|---|
| A cushion: dark all around, bright in the middle | Pillow shading | Move the bright area towards the light and the dark area away from it |
| Bands that follow the outline step by step | Banding | Break the alignment: change the width of the bands, shift their steps |
| Loose dots | Single pixels that stand out from everything around them | Merge them into a neighbour. Keep glints, eyes and sparks |
| A wobbly curve | Uneven runs | Redo the runs in a gradual order |
| Two colours that merge | Same brightness | Separate them. Hue alone does not read at this size |
| Mush at real size | Too much detail | Go back to the silhouette and delete |

## Animation

- Make frame 0 good first. Then `edit --clone-frame 0` and change only what moves. Redrawing each frame from memory makes the whole sprite shiver.
- Keep the contact point fixed: feet, base or handle must sit on the same pixels in every frame. The side by side preview shows drift.
- Move masses by whole pixels. For less than one pixel of movement, move the light or an inner tone instead of the outline.
- Hold the important poses longer and pass quickly through the rest: `ms` is set per frame.

| Motion | Frames | ms per frame |
|---|---|---|
| Idle breathing | 2 to 4 | 200 to 400 |
| Walk cycle | 4 to 8 | 100 to 130 |
| Attack | 3 to 6 | wind-up 150 to 250, strike 40 to 60, recovery 100 |
| Torch, small flame | 4 to 6 | 80 to 120 |
| Smoke, explosion, large fire | use the fluid path | 50 to 85 |

For a fast strike, one stretched frame that covers the path of the weapon says more than three clean ones. A loop must also flow from the last frame to the first.

## Starting from a picture

`import` recovers the real grid of an enlarged or generated picture: it finds the cell size, follows cells of uneven width and takes one colour per cell.

- `no regular pixel grid found`: the picture was never on a grid, or its cells drift too much. If you know the size, pass `--size WxH`. A photo or a smooth painting cannot be recovered: look at it and redraw it.
- The size it reports is the real one. If a picture "at 24x24" turns out to be 52x52, do not shrink it: shrinking merges outlines. Redraw at 24x24 with the import as a guide.
- `--bg auto` clears a flat background from the outside in. Holes, such as the inside of a handle, stay filled: clear them with `edit --set x,y=.`
- Always finish with `check` and the preview. Generated pictures bring loose pixels and near-duplicate colours that only show up here.
