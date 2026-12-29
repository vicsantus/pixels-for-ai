# pixels-for-ai

A skill that lets AI agents make real pixel art: sprites written as text, and smoke and fire simulated and drawn with a fixed palette.

| Drawn as text | Joined from parts, recoloured by palette | Animated | Simulated fire on a drawn log |
|---|---|---|---|
| ![Red potion, enlarged with a ruler](examples/potion.preview.png) | ![Shelf with three potions](examples/shelf.preview.png) | ![Torch with a flickering flame](examples/torch.gif) | ![Campfire](examples/campfire.gif) |

| smoke | steam | fire | miasma | plasma | current |
|---|---|---|---|---|---|
| ![](examples/effects/smoke.gif) | ![](examples/effects/steam.gif) | ![](examples/effects/fire.gif) | ![](examples/effects/miasma.gif) | ![](examples/effects/plasma.gif) | ![](examples/effects/current.gif) |

## Why

Ask an image generator for a 24x24 potion and you get a large picture with uneven "pixels" and hundreds of colours. Shrinking it makes it worse. Ask for smoke and you get a soft blur that floats over the sprites.

Here the agent writes a grid of letters. Each letter is a colour and each position is a pixel. A script checks the grid, names the row that is wrong, draws the PNG and shows it back enlarged with a ruler, so the agent can fix one pixel without redrawing the rest. For gas and fire, a small fluid simulation moves the air and a renderer turns it into hard-edged pixels from a palette.

## Install

Copy the folder `skills/pixel-art` to where your agent looks for skills. For Claude Code:

```bash
git clone https://github.com/vicsantus/pixels-for-ai
cp -r pixels-for-ai/skills/pixel-art ~/.claude/skills/
```

Use `.claude/skills/` inside a project to share it with a team. Other agents that support [Agent Skills](https://agentskills.io) have a folder of their own. An agent without skills can simply be told to read `skills/pixel-art/SKILL.md`.

It needs Python 3.8 or newer with Pillow (`python3 -m pip install Pillow`), and Node.js 18.3 or newer for the baked effects.

Then ask: "Draw a 32x32 treasure chest with my game's palette", "Turn this picture into a real 48x48 sprite", "Add pixel art smoke to the chimney in my canvas game".

## Use the tools yourself

```bash
cd skills/pixel-art
python3 scripts/sprite.py render ../../examples/potion.sprite.json -o potion   # PNG and preview
python3 scripts/sprite.py import picture.png -o item.sprite.json --bg auto     # picture to grid
node scripts/bake.mjs fire -o fire.sprite.json --size 48x64                    # simulated frames
```

Live demo of the effects:

```bash
cd skills/pixel-art/assets
python3 -m http.server --bind 127.0.0.1
```

Open <http://127.0.0.1:8000/demo.html>. Opening the file directly does not work: browsers block JavaScript modules on `file://`.

## What is inside

| File | Purpose |
|---|---|
| `SKILL.md` | What the agent reads first |
| `scripts/sprite.py` | `check`, `render`, `edit` and `import` |
| `scripts/bake.mjs` | Runs an effect and saves looping frames |
| `assets/fluid.js` | The fluid solver and its six presets, without dependencies, ready to copy into a game |
| `assets/demo.html` | A complete page with the game loop |
| `assets/palettes.json` | 32 general colours and one ramp per effect |
| `references/` | Drawing, fluids, and showing pixel art on a screen |

## Limits

- Sprites above 32x32 are drawn in parts. Large scenes in one go are still beyond a text grid.
- `import` needs a picture with a grid to recover. A photo has none.
- The simulation runs on the CPU and is comfortable up to 64x64 cells. There is no WebGL2 version.
- An agent that cannot view images can still check a grid, but cannot judge how it looks.

## Tests

```bash
python3 -m unittest discover test
node --test
```

## Credits

- Fluid method: Jos Stam, *Stable Fluids* (1999) and *Real-Time Fluid Dynamics for Games* (2003). Vorticity confinement and heat: Fedkiw, Stam and Jensen, *Visual Simulation of Smoke* (2001). Walls and MacCormack advection: Harris, *GPU Gems* chapter 38, and Crane, Llamas and Tariq, *GPU Gems 3* chapter 30.
- Sharp scaling: Inigo Quilez. Pixel art practice: Pedro Medeiros (Saint11).
- Sprites as text grids: the idea came from [eixo9games](https://www.instagram.com/eixo9games/) and their PixyBaiGrid, who in turn credit Avalonia Studio and the channel Can It Code?.
- Stable Fluids as pixel art in a game: [MAGOS](https://www.instagram.com/magos.game/).

MIT licence.
