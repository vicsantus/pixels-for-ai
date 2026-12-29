#!/usr/bin/env node
// Runs a fluid preset and writes its frames as a *.sprite.json, to look at or to use in any engine.
//   bake.mjs PRESET|MINE.mjs -o FILE [--size 64x64] [--frames 12] [--wall x0,y0,x1,y1]
// The animation loops: the frames are the stretch of a longer run whose end is closest to its start, and the last few
// melt into it. Density and heat are mixed before the colours are chosen, so no colour outside the palette appears.
// MINE.mjs changes a preset: export default ({ fire }) => ({ ...fire, buoyancy: 300, emit(fluid, tick, loop) { ... } });
// Next: sprite.py render FILE -o PREFIX
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { PRESETS, createFluid } from '../assets/fluid.js';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const fail = (text) => { console.error(`error: ${text}`); process.exit(1); };
const numbers = (name, text, pattern) => (pattern.test(text) ? text.split(/[x,]/).map(Number) : fail(`--${name} ${text} is not valid`));

let args;
try {
  args = parseArgs({ allowPositionals: true, options: {
    out: { type: 'string', short: 'o' }, size: { type: 'string', default: '64x64' }, frames: { type: 'string', default: '12' }, wall: { type: 'string', multiple: true, default: [] },
  } });
} catch (e) { fail(e.message); }
const { values, positionals: [name = ''] } = args;
async function own(file) {
  try { return (await import(pathToFileURL(resolve(file)))).default(PRESETS); } catch (e) { return fail(`${file}: ${e.message}`); }
}
const preset = Object.hasOwn(PRESETS, name) ? PRESETS[name] : /\.m?js$/.test(name) ? await own(name) : fail(`choose a preset (${Object.keys(PRESETS).join(', ')}) or a .mjs file with your own`);
if (typeof preset?.emit !== 'function' || !preset.look?.ramp?.length || 60 % preset.look.fps) fail(`${name} must return a whole preset: start from { ...PRESETS.fire }, and keep look.fps a divisor of 60`);
if (!values.out) fail('-o FILE is missing');
const [w, h] = numbers('size', values.size, /^[1-9]\d{0,2}x[1-9]\d{0,2}$/), [frames] = numbers('frames', values.frames, /^[1-9]\d{0,2}$/);
if (Math.min(w, h) < 16 || Math.max(w, h) > 192) fail('--size must be between 16x16, or nothing can curl, and 192x192');

const fluid = createFluid(w, h, preset), every = 60 / preset.look.fps, WARM_UP = 180, SEARCH = 240, MELT = 4; // steps before the first picture, pictures to choose the start from, frames that melt
for (const box of values.wall) {
  const [x0, y0, x1, y1] = numbers('wall', box, /^\d+,\d+,\d+,\d+$/);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) fluid.wall(x, y);
}
const shots = [], fields = () => [fluid.density, fluid.temperature, fluid.u, fluid.v];
for (let n = 0; n < WARM_UP + (SEARCH + frames) * every; n++) {
  preset.emit(fluid, n, frames * every);
  fluid.step();
  if ((n + 1) % every || n < WARM_UP) continue;
  shots.push({ picture: fluid.renderIndices().slice(), fields: fields().map((f) => f.slice()) });
}
const gap = (a, b) => a.reduce((sum, c, i) => sum + (c !== b[i]), 0);
const melt = Math.min(MELT, frames - 1);
let start = melt, best = Infinity;
for (let i = melt; i + frames < shots.length; i++) { const g = gap(shots[i].picture, shots[i + frames].picture); if (g < best) [start, best] = [i, g]; }

let pictures;
for (let round = 0; round < 2; round++) { // twice, so that the first frame follows from the last one
  pictures = Array.from({ length: frames }, (_, i) => {
    const now = shots[start + i].fields, before = shots[start + i - frames]?.fields, share = Math.max(0, (i - (frames - 1 - melt)) / (melt + 1));
    fields().forEach((f, c) => { for (let k = 0; k < f.length; k++) f[k] = share ? now[c][k] * (1 - share) + before[c][k] * share : now[c][k]; });
    return fluid.renderIndices().slice();
  });
}

if (fluid.colors.length > LETTERS.length + 1) fail(`at most ${LETTERS.length} colours`);
const letters = ['.', ...LETTERS], ms = Math.round(1000 / preset.look.fps);
const rows = (shot) => Array.from({ length: h }, (_, y) => `      "${Array.from(shot.subarray(y * w, (y + 1) * w), (c) => letters[c]).join('')}"`).join(',\n');
const palette = Object.fromEntries(fluid.colors.map((c, i) => [letters[i], c]));
writeFileSync(values.out, `{
  "size": [${w}, ${h}],
  "palette": ${JSON.stringify(palette)},
  "frames": [
${pictures.map((s) => `    { "ms": ${ms}, "rows": [\n${rows(s)}\n    ] }`).join(',\n')}
  ]
}
`);
const changes = pictures.map((s, i) => gap(s, pictures[(i + 1) % frames])), seam = changes.pop();
console.log(`wrote ${values.out}: ${w}x${h}, ${frames} frames of ${ms} ms.` + (frames > 1 ? ` The loop seam changes ${seam} pixels; the other frames change ${Math.min(...changes)} to ${Math.max(...changes)}.` : ''));
