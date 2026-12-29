// Behaviour of skills/pixel-art/assets/fluid.js and scripts/bake.mjs.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BAYER4, PRESETS, createFluid } from '../skills/pixel-art/assets/fluid.js';

const SKILL = join(import.meta.dirname ?? new URL('.', import.meta.url).pathname, '../skills/pixel-art');
const at = (f, x, y) => x + 1 + f.stride * (y + 1);
const quiet = { ...PRESETS.smoke, gravity: 0, buoyancy: 0, vorticity: 0, densityDecay: 0, temperatureDecay: 0, damping: 1 };
const look = (over) => ({ ...quiet, look: { ...quiet.look, dither: 0, hold: 0, cutoffHold: 0, light: [0, 0], outline: null, ...over } });
const paint = (f, field, fn) => { for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) field[at(f, x, y)] = fn(x, y); };
const alone = (px, w, h) => px.filter((c, i) => c && !(i % w && px[i - 1]) && !(i % w < w - 1 && px[i + 1]) && !px[i - w] && !(i < w * (h - 1) && px[i + w])).length;
const divergence = (f) => {
  let sum = 0;
  for (let y = 2; y < f.height - 2; y++) for (let x = 2; x < f.width - 2; x++) {
    const k = at(f, x, y);
    sum += Math.abs(f.u[k + 1] - f.u[k - 1] + f.v[k + f.stride] - f.v[k - f.stride]) / 2;
  }
  return sum;
};
const energy = (f) => f.u.reduce((s, v, k) => s + v * v + f.v[k] ** 2, 0);
const whirl = (f, speed) => {
  const c = f.width / 2 - 0.5, r = f.width / 6;
  const fall = (x, y) => speed * Math.exp(-((x - c) ** 2 + (y - c) ** 2) / (2 * r * r)) / r;
  paint(f, f.u, (x, y) => -(y - c) * fall(x, y));
  paint(f, f.v, (x, y) => (x - c) * fall(x, y));
};

for (const [name, preset] of Object.entries(PRESETS)) test(`${name}: 120 steps stay finite, visible and free of stray pixels`, () => {
  const f = createFluid(64, 64, preset);
  for (let n = 0; n < 120; n++) {
    preset.emit(f, n);
    f.step();
    if (n % (60 / preset.look.fps)) continue;
    const px = f.renderIndices().map((c) => (c === f.outlineIndex ? 0 : c));
    assert.equal(alone(px, 64, 64), 0, `stray pixels at step ${n}`);
  }
  for (const field of [f.u, f.v, f.density, f.temperature]) assert.ok(field.every(Number.isFinite));
  const seen = f.renderIndices().filter(Boolean).length;
  assert.ok(seen > 100 && seen < 64 * 64 * 0.9, `${seen} pixels`);
});

test('the side facing the light is the brighter one', () => {
  const f = createFluid(33, 33, look({ light: [-1, -1], ramp: ['#000000', '#222222', '#444444', '#666666', '#888888', '#aaaaaa'] }));
  paint(f, f.density, (x, y) => Math.max(0, 1 - Math.hypot(x - 16, y - 16) / 14));
  const px = f.renderIndices();
  assert.ok(px[9 * 33 + 9] > px[23 * 33 + 23], `lit ${px[9 * 33 + 9]}, shaded ${px[23 * 33 + 23]}`);
});

test('a stray pixel goes away without leaving an empty outline ring', () => {
  const f = createFluid(9, 9, look({ outline: '#000000' }));
  f.density[at(f, 4, 4)] = 1;
  assert.ok(f.renderIndices().every((c) => c === 0));
});

test('a removed stray pixel is forgotten, so hysteresis cannot bring it back', () => {
  const f = createFluid(9, 9, look({ cutoff: 0.2, cutoffHold: 0.05 }));
  f.density[at(f, 4, 4)] = 1;
  f.renderIndices();
  f.density[at(f, 4, 4)] = 0.18; // visible only to a pixel that was already on
  f.density[at(f, 5, 4)] = f.density[at(f, 5, 5)] = 1;
  assert.equal(f.renderIndices()[4 * 9 + 4], 0);
});

test('the Bayer matrix neither brightens nor darkens', () => {
  assert.equal(BAYER4.length, 16);
  assert.ok(Math.abs(BAYER4.reduce((a, b) => a + b)) < 1e-6);
});

const ditherShare = (tones, dither, hold, frames, drift = 0) => {
  const ramp = Array.from({ length: tones }, (_, i) => '#' + (i * 30 + 16).toString(16).padStart(2, '0').repeat(3));
  const [a, b] = [dither, 0].map((d) => createFluid(256, 16, look({ ramp, dither: d, hold, cutoff: 0.1 })));
  let last;
  for (let n = 0; n < frames; n++) last = [a, b].map((f) => { paint(f, f.density, (x) => 0.12 + 0.87 * (x / 256) + (n - frames) * drift); return f.renderIndices(); });
  return last[0].filter((c, i) => c !== last[1][i]).length / last[0].length;
};
test('dither strength is counted in palette steps, whatever the number of tones', () => {
  // A band of `dither` steps out of `tones` is mixed, around each of the tones-1 borders.
  for (const tones of [3, 6]) assert.ok(Math.abs(ditherShare(tones, 0.5, 0, 1) - (0.5 / 4) * ((tones - 1) / tones)) < 0.02, `${tones}: ${ditherShare(tones, 0.5, 0, 1)}`);
});
test('the dither of every preset survives its own hysteresis', () => {
  for (const [name, { look: l }] of Object.entries(PRESETS)) if (l.dither) assert.ok(ditherShare(l.ramp.length, l.dither, l.hold, 60, 4e-3) > 0.05, `${name} ${ditherShare(l.ramp.length, l.dither, l.hold, 60, 4e-3)}`);
});
test('the dither pattern belongs to the world, not to the screen', () => {
  const f = createFluid(16, 16, look({ dither: 1 })), g = createFluid(16, 16, look({ dither: 1 }));
  paint(f, f.density, (x) => 0.3 + x / 32);
  paint(g, g.density, (x) => 0.3 + (x + 1) / 32); // the camera moved one pixel to the right and one down
  const a = f.renderIndices(0, 0), b = g.renderIndices(1, 1);
  for (let y = 0; y < 15; y++) for (let x = 1; x < 14; x++) assert.equal(a[(y + 1) * 16 + x + 1], b[y * 16 + x]);
});

test('hot gas takes the flame colours, and the same gas turns to soot when it cools', () => {
  const f = createFluid(16, 16, PRESETS.fire), { ramp, soot } = PRESETS.fire.look;
  const middle = (heat) => { f.density.fill(0.8); f.temperature.fill(heat); f.renderIndices(); return f.colors[f.renderIndices()[8 * 16 + 8]]; };
  assert.ok(ramp.slice(-2).includes(middle(1)));
  assert.ok(soot.includes(middle(0)));
});
test('the fire preset gives off visible smoke', () => {
  const f = createFluid(48, 48, PRESETS.fire), smoke = PRESETS.fire.look.soot.length;
  let seen = 0;
  for (let n = 0; n < 240; n++) { PRESETS.fire.emit(f, n); f.step(); if (n >= 180 && n % 4 === 0) seen += f.renderIndices().filter((c) => c && c <= smoke).length; }
  assert.ok(seen / 15 > 40, `${seen / 15} pixels per frame`);
});
test('spinning plasma is brighter than still plasma', () => {
  const sum = (speed) => { const f = createFluid(32, 32, PRESETS.plasma); f.density.fill(0.5); whirl(f, speed); return f.renderIndices().reduce((a, b) => a + b); };
  assert.ok(sum(40) > sum(0));
});

test('vorticity confinement feeds a whirl', () => {
  const [on, off] = [6, 0].map((vorticity) => { const f = createFluid(48, 48, { ...quiet, vorticity }); whirl(f, 30); f.step(); return energy(f); }); // with the wrong sign the first step adds nothing
  assert.ok(on > off * 1.005, `${on / off}`);
});
test('balancing removes most of the piled-up air', () => {
  const f = createFluid(48, 48, quiet);
  f.splat(24, 24, 5, { u: 0, v: -40 });
  const before = divergence(f);
  for (let n = 0; n < 3; n++) f.step();
  assert.ok(divergence(f) < before * 0.5, `${before} to ${divergence(f)}`);
});
test('a wall one cell thick lets nothing through, even at high speed', () => {
  const f = createFluid(48, 32, quiet);
  for (let y = 0; y < 32; y++) f.wall(24, y);
  for (let n = 0; n < 120; n++) { f.splat(16, 16, 4, { density: 1, temperature: 1, u: 300, v: 0 }); f.step(); }
  let right = 0;
  for (let y = 0; y < 32; y++) for (let x = 25; x < 48; x++) { const k = at(f, x, y); right += f.density[k] + f.temperature[k] + Math.abs(f.u[k]) + Math.abs(f.v[k]); }
  assert.equal(right, 0);
});
test('a sealed room keeps its gas through strong gusts on both sides', () => {
  const f = createFluid(48, 48, { ...quiet, diffusion: 0, open: ['top', 'left', 'right'] });
  const inside = (x, y) => x > 14 && x < 33 && y > 14 && y < 33;
  for (let i = 14; i <= 33; i++) { f.wall(i, 14); f.wall(i, 33); f.wall(14, i); f.wall(33, i); }
  paint(f, f.density, (x, y) => (inside(x, y) ? 1 : 0));
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, gust = () => (random() - 0.5) * 600;
  for (let n = 0; n < 150; n++) { f.splat(4 + random() * 40, 4 + random() * 40, 3, { u: gust(), v: gust() }); f.step(); }
  for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) if (!inside(x, y)) assert.equal(f.density[at(f, x, y)], 0, `${x},${y}`);
});
test('a moving wall drags the air along', () => {
  const f = createFluid(32, 32, quiet);
  for (let n = 0; n < 10; n++) { f.clearWalls(); for (let y = 12; y < 20; y++) f.wall(16, y, 20, 0); f.step(); }
  assert.ok(f.u[at(f, 19, 16)] > 0.5, String(f.u[at(f, 19, 16)]));
});
const plume = (over, steps = 400) => {
  const f = createFluid(32, 32, { ...PRESETS.fire, buoyancy: 200, vorticity: 6.5, diffusion: 0, densityDecay: 0, temperatureDecay: 0, ...over });
  const mass = () => f.density.reduce((a, b) => a + b);
  let start;
  for (let n = 0; n < steps; n++) {
    if (n < 60) { f.splat(16, 26, 3, { density: 1, temperature: 1, v: -20 }); start = mass(); }
    f.step();
    assert.ok(Math.max(...f.v.map(Math.abs)) < 400, `speed at step ${n}`);
  }
  return mass() / start;
};
test('gas is not created out of nothing in a closed box', () => assert.ok(plume({ open: [] }) < 1.2, String(plume({ open: [] }))));
test('open sides let the plume out without blowing up', () => assert.ok(plume({ open: ['top', 'left', 'right'] }, 150) < 0.18, String(plume({ open: ['top', 'left', 'right'] }, 150))));
test('sharp advection keeps a silhouette that the plain one loses', () => {
  const area = (sharp) => {
    const f = createFluid(64, 64, { ...quiet, viscosity: 0, diffusion: 0, sharp });
    paint(f, f.density, (x, y) => (Math.hypot(x - 32, y - 16) < 5 ? 1 : 0));
    for (let n = 0; n < 120; n++) { paint(f, f.u, (x, y) => -(y - 31.5) * Math.PI); paint(f, f.v, (x) => (x - 31.5) * Math.PI); f.step(); }
    return f.density.filter((d) => d >= 0.5).length;
  };
  assert.ok(area(true) > 60 && area(false) < 10, `${area(true)} and ${area(false)} of 81`);
});
test('a source beside an open side does not start a storm', () => {
  const f = createFluid(32, 32, PRESETS.fire);
  for (let n = 0; n < 600; n++) { f.splat(8, 24, 4, { density: 1, temperature: 1, v: -20 }); f.step(); }
  const top = Math.max(...f.u.map(Math.abs), ...f.v.map(Math.abs));
  assert.ok(top < 120, `${top} cells/s`);
  assert.ok(f.renderIndices().filter(Boolean).length > 60);
});
test('a slipping floor slows the current less than a sticky one', () => {
  const speed = (slip) => { const f = createFluid(32, 16, { ...quiet, viscosity: 1, slip, open: ['left', 'right'] }); f.u.fill(10); for (let n = 0; n < 30; n++) f.step(); return f.u[at(f, 16, 15)]; };
  assert.ok(speed(true) > speed(false) * 1.05, `${speed(true)} against ${speed(false)}`);
});

test('sampleVelocity reads between cells', () => {
  const f = createFluid(8, 8, quiet), out = [0, 0];
  paint(f, f.u, (x) => x);
  f.sampleVelocity(2.5, 3, out);
  assert.deepEqual(out, [2.5, 0]);
});
test('renderABGR writes opaque colours in the byte order of ImageData', () => {
  const f = createFluid(8, 8, look({ ramp: ['#102030'] })), data = new Uint8ClampedArray(8 * 8 * 4);
  f.density.fill(1);
  f.renderABGR(new Uint32Array(data.buffer));
  assert.deepEqual([...data.slice(0, 4)], [0x10, 0x20, 0x30, 255]);
});

test('effect ramps are the ones in palettes.json', () => {
  const file = JSON.parse(readFileSync(join(SKILL, 'assets/palettes.json'), 'utf8'));
  for (const [name, { look: l }] of Object.entries(PRESETS)) assert.deepEqual(l.ramp, file[name], name);
});

test('bake writes frames that sprite.py accepts and can draw', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bake-')), out = join(dir, 'fire.sprite.json');
  try {
    execFileSync(process.execPath, [join(SKILL, 'scripts/bake.mjs'), 'fire', '-o', out, '--size', '24x32', '--frames', '6', '--wall', '8,12,15,13']);
    const sheet = JSON.parse(readFileSync(out, 'utf8'));
    assert.deepEqual([sheet.size, sheet.frames.length, sheet.frames[0].ms], [[24, 32], 6, Math.round(1000 / PRESETS.fire.look.fps)]);
    assert.ok(sheet.frames.some((f, i) => i && f.rows.join() !== sheet.frames[0].rows.join()));
    for (const f of sheet.frames) assert.equal(f.rows[12].slice(8, 16), '........');
    const check = spawnSync('python3', [join(SKILL, 'scripts/sprite.py'), 'check', out], { encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr);
  } finally { rmSync(dir, { recursive: true }); }
});
test('a baked loop closes without a visible jump', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bake-')), out = join(dir, 'x.sprite.json');
  try {
    execFileSync(process.execPath, [join(SKILL, 'scripts/bake.mjs'), 'steam', '-o', out, '--size', '40x40', '--frames', '12']);
    const all = JSON.parse(readFileSync(out, 'utf8')).frames.map((f) => f.rows.join(''));
    const change = (a, b) => [...a].filter((c, i) => c !== b[i]).length;
    const inside = all.slice(1).map((f, i) => change(f, all[i]));
    assert.ok(change(all[11], all[0]) <= 1.5 * Math.max(...inside), `${change(all[11], all[0])} against ${inside}`);
  } finally { rmSync(dir, { recursive: true }); }
});
test('bake takes a preset of your own from a file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bake-')), out = join(dir, 'x.sprite.json'), mine = join(dir, 'mine.mjs');
  try {
    writeFileSync(mine, "export default ({ fire }) => ({ ...fire, look: { ...fire.look, fps: 10, ramp: ['#112233', '#445566'] }, emit: (f) => f.splat(8, 24, 4, { density: 1, temperature: 1, v: -20 }) });");
    execFileSync(process.execPath, [join(SKILL, 'scripts/bake.mjs'), mine, '-o', out, '--size', '32x32', '--frames', '4']);
    const { palette, frames } = JSON.parse(readFileSync(out, 'utf8')), letter = Object.keys(palette).find((k) => palette[k] === '#445566');
    assert.equal(frames[0].ms, 100);
    assert.ok(frames[0].rows.join('').includes(letter));
    writeFileSync(mine, 'export default 3;');
    assert.match(spawnSync(process.execPath, [join(SKILL, 'scripts/bake.mjs'), mine, '-o', out], { encoding: 'utf8' }).stderr, /^error: /);
  } finally { rmSync(dir, { recursive: true }); }
});
test('bake refuses what it does not know', () => {
  for (const args of [[], ['lava', '-o', 'x'], ['fire'], ['fire', '-o', 'x', '--size', 'big'], ['fire', '-o', 'x', '--size', '400x400'], ['fire', '-o', 'x', '--frames', '0'], ['fire', '-o', 'x', '--wall', '1,2']]) {
    const run = spawnSync(process.execPath, [join(SKILL, 'scripts/bake.mjs'), ...args], { encoding: 'utf8' });
    assert.equal(run.status, 1, args.join(' '));
    assert.match(run.stderr, /^error: /);
  }
});
