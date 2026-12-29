// Smoke, fire and other gases as pixel art: Stable Fluids (Jos Stam, 1999) drawn with a fixed palette.
// No dependencies. One cell is one pixel. x grows to the right and y grows DOWN, as on a canvas.
//
//   const fluid = createFluid(64, 64, PRESETS.fire);
//   every 1/60 s:         PRESETS.fire.emit(fluid, tick); fluid.step();
//   `look.fps` times/s:   fluid.renderABGR(new Uint32Array(imageData.data.buffer)); ctx.putImageData(imageData, 0, 0);

/** Physics step in seconds. Fixed: call step() again to catch up, never stretch it. */
export const DT = 1 / 60;
/** Below this heat, gas no longer glows and shows as soot. */
const GLOW = 0.2;
/** 4x4 ordered dither with mean 0, in palette steps. */
export const BAYER4 = Float32Array.from([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5], (v) => (v + 0.5) / 16 - 0.5);

/**
 * Speeds in cells/s, decays in 1/s, viscosity and diffusion in cells²/s.
 * @typedef {object} Preset
 * @property {number} viscosity         0 skips the pass
 * @property {number} diffusion         0 skips the pass; blurs density and temperature
 * @property {number} pressurePasses    more: tighter swirls, slower
 * @property {number} vorticity         gives back the small swirls that a coarse grid loses
 * @property {number} gravity           how hard density sinks
 * @property {number} buoyancy          how hard heat rises
 * @property {number} densityDecay
 * @property {number} temperatureDecay
 * @property {number} damping           what is left of the speed after each step
 * @property {boolean} sharp            MacCormack advection: keeps the silhouette. false: softer and cheaper
 * @property {('top'|'right'|'bottom'|'left')[]} open  sides where gas leaves; the others are walls
 * @property {boolean} slip             gas slides along the closed sides instead of sticking to them
 * @property {Look} look
 * @property {(fluid: Fluid, tick: number, loop?: number) => void} emit  a sample source, for previews and as a starting point.
 *                                      loop: length in ticks of an animation that must repeat; the source then sways in time with it
 *
 * @typedef {object} Look
 * @property {'lit'|'fire'|'swirl'} mode  lit: density with a light side. fire: heat picks the flame colour, cold gas is soot. swirl: spin and speed add light
 * @property {number} fps               how often to draw, a divisor of 60
 * @property {number} cutoff            density where the silhouette starts: a hard edge, never alpha
 * @property {number} cutoffHold        dead band of the silhouette, against flicker
 * @property {number} dither            in palette steps: 0 none, 1 mixes all the way between two tones
 * @property {number} hold              dead band between tones, in palette steps. Below dither / 2, or it cancels the dither
 * @property {[number, number]} light   points AT the light: [-1, -1] is the top left
 * @property {string[]} ramp            dark to bright
 * @property {string[]} [soot]          fire only, dark to bright
 * @property {string|null} outline
 *
 * @typedef {ReturnType<typeof createFluid>} Fluid
 */

const TOP_LEFT = /** @type {[number, number]} */ ([-1, -1]);
/** The period closest to `ticks` that fits a whole number of times into the loop. */
const fit = (loop, ticks) => (loop ? loop / Math.max(1, Math.round(loop / ticks)) : ticks);
const sway = (tick, period, loop) => Math.sin((tick * 2 * Math.PI) / fit(loop, period));

/** @type {Record<'smoke'|'steam'|'fire'|'miasma'|'plasma'|'current', Preset>} */
export const PRESETS = {
  smoke: {
    viscosity: 0.4, diffusion: 0.08, pressurePasses: 20, vorticity: 4, gravity: 4, buoyancy: 80, densityDecay: 0.45, temperatureDecay: 0.7, damping: 0.99,
    sharp: true, open: ['top', 'left', 'right'], slip: true,
    look: { mode: 'lit', fps: 12, cutoff: 0.18, cutoffHold: 0.02, dither: 0.7, hold: 0.1, light: TOP_LEFT, ramp: ['#2c2b41', '#454c63', '#667287', '#909dab'], outline: '#121221' },
    emit: (f, n, loop) => f.splat(f.width * (0.5 + 0.05 * sway(n, 70, loop)), f.height * 0.9, f.width * 0.09, { density: 1, temperature: 1, u: 16 * sway(n, 45, loop), v: -24 }),
  },
  steam: {
    viscosity: 0.05, diffusion: 0.3, pressurePasses: 16, vorticity: 3, gravity: 0, buoyancy: 90, densityDecay: 0.8, temperatureDecay: 0.7, damping: 0.99,
    sharp: false, open: ['top', 'left', 'right'], slip: true,
    look: { mode: 'lit', fps: 12, cutoff: 0.12, cutoffHold: 0.02, dither: 0.9, hold: 0.12, light: TOP_LEFT, ramp: ['#849ab7', '#b1c8d9', '#e4f2f2'], outline: null },
    emit: (f, n, loop) => f.splat(f.width * (0.5 + 0.05 * sway(n, 70, loop)), f.height * 0.92, f.width * 0.08, { density: 1, temperature: 1, u: 14 * sway(n, 50, loop), v: -24 }),
  },
  fire: {
    viscosity: 0, diffusion: 1, pressurePasses: 20, vorticity: 6.5, gravity: 0, buoyancy: 220, densityDecay: 0.95, temperatureDecay: 2, damping: 0.995,
    sharp: true, open: ['top', 'left', 'right'], slip: true,
    look: {
      mode: 'fire', fps: 15, cutoff: 0.22, cutoffHold: 0.02, dither: 0, hold: 0.06, light: TOP_LEFT,
      ramp: ['#60132e', '#9f1c33', '#de3f20', '#fa8927', '#fdce4e', '#fcf5c7'], soot: ['#2c2b41', '#454c63', '#667287'], outline: null,
    },
    emit: (f, n, loop) => f.splat(f.width * (0.5 + 0.05 * sway(n, 24, loop)), f.height * 0.9, f.width * 0.1, { density: 1, temperature: 1, u: 20 * sway(n, 20, loop), v: -30 }),
  },
  miasma: {
    viscosity: 1.1, diffusion: 0.2, pressurePasses: 20, vorticity: 2.3, gravity: 32, buoyancy: 3, densityDecay: 0.35, temperatureDecay: 0.8, damping: 0.995,
    sharp: true, open: ['top'], slip: true,
    look: { mode: 'lit', fps: 12, cutoff: 0.2, cutoffHold: 0.02, dither: 0.7, hold: 0.12, light: TOP_LEFT, ramp: ['#31265a', '#066054', '#479c4d', '#b1d538'], outline: '#121221' },
    emit: (f, n, loop) => f.splat(f.width * 0.3, f.height * 0.45, f.width * 0.08, { density: 1, temperature: 0.4, u: 16 + 8 * sway(n, 60, loop), v: 4 }),
  },
  plasma: {
    viscosity: 0, diffusion: 0, pressurePasses: 22, vorticity: 9, gravity: 0, buoyancy: 0, densityDecay: 1.2, temperatureDecay: 1.2, damping: 0.99,
    sharp: true, open: [], slip: true,
    look: { mode: 'swirl', fps: 20, cutoff: 0.2, cutoffHold: 0.02, dither: 0, hold: 0.05, light: TOP_LEFT, ramp: ['#3b1a7a', '#7935c6', '#bf73df', '#f3d1f4'], outline: null },
    emit(f, n, loop) {
      for (const turn of [0, Math.PI]) {
        const a = (n * Math.PI) / fit(loop, 38) + turn, r = f.width * 0.2;
        f.splat(f.width / 2 + r * Math.cos(a), f.height / 2 + r * Math.sin(a), f.width * 0.05, { density: 1, u: -45 * Math.sin(a), v: 45 * Math.cos(a) });
      }
    },
  },
  current: {
    viscosity: 0.7, diffusion: 0.05, pressurePasses: 22, vorticity: 1.2, gravity: 0, buoyancy: 0, densityDecay: 0.28, temperatureDecay: 0.5, damping: 1,
    sharp: true, open: ['left', 'right'], slip: true,
    look: { mode: 'swirl', fps: 12, cutoff: 0.15, cutoffHold: 0.02, dither: 0.6, hold: 0.1, light: TOP_LEFT, ramp: ['#2a4072', '#266ea4', '#43a6c3', '#c7edef'], outline: null },
    emit(f, n, loop) {
      for (const y of [0.25, 0.5, 0.75]) f.splat(2, f.height * (y + 0.04 * sway(n + y * 200, 90, loop)), f.height * 0.06, { density: 1, u: 26, v: 6 * sway(n + y * 300, 70, loop) });
    },
  },
};

/** '#rrggbb' as the 32-bit number that ImageData expects on little-endian machines, which is every current browser. */
const abgr = (hex) => { const n = parseInt(hex.slice(1), 16); return ((255 << 24) | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0; };

/**
 * @param {number} width   cells, and pixels
 * @param {number} height
 * @param {Preset} preset
 */
export function createFluid(width, height, preset) {
  const S = width + 2, SIZE = S * (height + 2); // a border of 1 cell on every side
  const field = () => new Float32Array(SIZE);
  let u = field(), v = field(), density = field(), temperature = field(), spare = field(), spareU = field(), spareV = field();
  const p = field(), div = field(), curl = field(), back = field(), low = field(), high = field(), wallU = field(), wallV = field();
  const wall = new Uint8Array(SIZE), nearWall = new Uint8Array(SIZE);
  const open = new Set(preset.open), densityKept = Math.exp(-preset.densityDecay * DT), heatKept = Math.exp(-preset.temperatureDecay * DT);
  let walls = 0, wallsMoved = true;

  const { look } = preset, soot = look.soot ?? [], outlineIndex = look.outline ? 1 + soot.length + look.ramp.length : 0;
  /** Index to colour: 0 is transparent, then soot, ramp and outline. */
  const colors = [null, ...soot, ...look.ramp, ...(look.outline ? [look.outline] : [])];
  const colors32 = Uint32Array.from(colors, (c) => (c ? abgr(c) : 0));
  const shown = new Uint8Array(width * height), out = new Uint8Array(width * height);
  const lightSize = Math.hypot(...look.light) || 1, lx = look.light[0] / lightSize, ly = look.light[1] / lightSize;

  // ---------- borders ----------

  /** Fills the border. kind 0: density or heat; 1: horizontal speed; 2: vertical speed; 3: pressure.
   *  calm: the air outside the open sides stands still. Needed when moving, or air that comes in brings its own speed and turns into a storm. */
  function border(f, kind, calm = false) {
    const side = (name, first, stride, count, inward, across) => {
      const isOpen = open.has(name), normal = kind === across, along = kind === 3 - across;
      for (let i = 0, k = first; i < count; i++, k += stride) {
        const own = f[k + inward];
        if (isOpen) f[k] = calm || kind === 0 || kind === 3 ? 0 : own; // fresh air may come in: if it cannot, the plume cannot leave either
        else f[k] = normal || (along && !preset.slip) ? -own : own;
      }
    };
    side('left', S, S, height, 1, 1);
    side('right', S + width + 1, S, height, -1, 1);
    side('top', 0, 1, S, S, 2);
    side('bottom', S * (height + 1), 1, S, -S, 2);
  }

  /** Cells beside a wall or the border, where MacCormack would read across it. */
  function findEdges() {
    for (let y = 1; y <= height; y++) for (let x = 1; x <= width; x++) {
      const k = x + S * y;
      nearWall[k] = x === 1 || y === 1 || x === width || y === height || (walls > 0 &&
        wall[k] + wall[k - 1] + wall[k + 1] + wall[k - S] + wall[k + S] + wall[k - S - 1] + wall[k - S + 1] + wall[k + S - 1] + wall[k + S + 1] > 0) ? 1 : 0;
    }
    wallsMoved = false;
  }
  function holdWalls() {
    if (walls) for (let k = 0; k < SIZE; k++) if (wall[k]) { u[k] = wallU[k]; v[k] = wallV[k]; }
  }

  /** How much of the way from (x, y) can be walked before the first wall, from 0 to 1. Coordinates include the border. */
  function clearWay(x, y, dx, dy) {
    const hops = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)));
    for (let i = 1; i <= hops; i++) {
      const nx = Math.round(x + (dx * i) / hops), ny = Math.round(y + (dy * i) / hops);
      if (nx < 0 || ny < 0 || nx > width + 1 || ny > height + 1) return 1;
      if (wall[nx + S * ny]) return (i - 1) / hops;
    }
    return 1;
  }

  // ---------- step 1: move ----------

  /** Each cell looks back along the wind and copies what was there. sign -1 looks ahead instead. */
  function carry(to, from, sign, keepRange) {
    for (let y = 1; y <= height; y++) for (let x = 1; x <= width; x++) {
      const k = x + S * y;
      if (wall[k]) { to[k] = 0; continue; }
      const dx = -u[k] * DT * sign, dy = -v[k] * DT * sign, way = walls ? clearWay(x, y, dx, dy) : 1;
      let px = x + dx * way, py = y + dy * way;
      px = px < 0.5 ? 0.5 : px > width + 0.5 ? width + 0.5 : px;
      py = py < 0.5 ? 0.5 : py > height + 0.5 ? height + 0.5 : py;
      const i = px | 0, j = py | 0, s = px - i, t = py - j, n = i + S * j;
      const a = from[n], b = from[n + 1], c = from[n + S], d = from[n + S + 1];
      let wa = (1 - s) * (1 - t), wb = s * (1 - t), wc = (1 - s) * t, wd = s * t;
      if (nearWall[k] && walls) { // walls hold no gas: share their part among the free corners
        if (wall[n]) wa = 0;
        if (wall[n + 1]) wb = 0;
        if (wall[n + S]) wc = 0;
        if (wall[n + S + 1]) wd = 0;
        const sum = wa + wb + wc + wd;
        if (!sum) { to[k] = 0; continue; }
        wa /= sum; wb /= sum; wc /= sum; wd /= sum;
      }
      to[k] = wa * a + wb * b + wc * c + wd * d;
      if (keepRange) { low[k] = Math.min(a, b, c, d); high[k] = Math.max(a, b, c, d); }
    }
  }
  /** Semi-Lagrangian, or MacCormack: go there and back, and use half the mismatch to undo the blur. */
  function advect(to, from, kind) {
    border(from, kind, true);
    carry(to, from, 1, preset.sharp);
    if (!preset.sharp) return;
    border(to, kind, true);
    carry(back, to, -1, false);
    for (let y = 2; y < height; y++) for (let x = 2; x < width; x++) {
      const k = x + S * y;
      if (nearWall[k]) continue;
      const value = to[k] + 0.5 * (from[k] - back[k]);
      if (value >= low[k] && value <= high[k]) to[k] = value; // out of range: keep the plain value. Clamping instead makes gas out of nothing
    }
  }
  function diffuse(f, rate, kind) {
    const a = rate * DT;
    if (!a) return;
    back.set(f);
    for (let n = 0; n < 4; n++) {
      border(f, kind);
      for (let y = 1; y <= height; y++) for (let x = 1; x <= width; x++) {
        const k = x + S * y;
        if (wall[k]) continue;
        const of = (m) => (kind === 0 && wall[m] ? f[k] : f[m]);
        f[k] = (back[k] + a * (of(k - 1) + of(k + 1) + of(k - S) + of(k + S))) / (1 + 4 * a);
      }
    }
  }

  // ---------- step 2: balance ----------

  /** Pressure pushes out of every cell the air that piled up in it. This is what makes the gas curl. */
  function balance() {
    holdWalls();
    border(u, 1);
    border(v, 2);
    for (let y = 1; y <= height; y++) for (let x = 1; x <= width; x++) {
      const k = x + S * y;
      div[k] = 0.5 * (u[k + 1] - u[k - 1] + v[k + S] - v[k - S]);
      p[k] *= 0.85; // starting from the last answer saves most of the passes
    }
    for (let n = 0; n < preset.pressurePasses; n++) {
      border(p, 3);
      for (let y = 1; y <= height; y++) for (let x = 1; x <= width; x++) {
        const k = x + S * y;
        if (wall[k]) continue;
        const own = p[k]; // a wall pushes back exactly as hard as it is pushed
        p[k] = 0.25 * ((wall[k - 1] ? own : p[k - 1]) + (wall[k + 1] ? own : p[k + 1]) + (wall[k - S] ? own : p[k - S]) + (wall[k + S] ? own : p[k + S]) - div[k]);
      }
    }
    border(p, 3);
    for (let y = 1; y <= height; y++) for (let x = 1; x <= width; x++) {
      const k = x + S * y, own = p[k];
      if (wall[k]) continue;
      u[k] -= 0.5 * ((wall[k + 1] ? own : p[k + 1]) - (wall[k - 1] ? own : p[k - 1]));
      v[k] -= 0.5 * ((wall[k + S] ? own : p[k + S]) - (wall[k - S] ? own : p[k - S]));
    }
  }

  function push() {
    for (let k = 0; k < SIZE; k++) v[k] += DT * (preset.gravity * density[k] - preset.buoyancy * temperature[k]);
    if (!preset.vorticity) return;
    border(u, 1);
    border(v, 2);
    spin();
    for (let y = 2; y < height; y++) for (let x = 2; x < width; x++) {
      const k = x + S * y, gx = Math.abs(curl[k + 1]) - Math.abs(curl[k - 1]), gy = Math.abs(curl[k + S]) - Math.abs(curl[k - S]);
      const force = (preset.vorticity * DT * curl[k]) / (Math.sqrt(gx * gx + gy * gy) + 1e-5);
      u[k] += gy * force;
      v[k] -= gx * force; // the minus matters: with a plus, nothing spins
    }
  }
  function spin() {
    for (let y = 1; y <= height; y++) for (let x = 1; x <= width; x++) { const k = x + S * y; curl[k] = 0.5 * (v[k + 1] - v[k - 1] - u[k + S] + u[k - S]); }
  }

  // ---------- drawing ----------

  /** Place of a cell on the ramp, in palette steps counted from the first colour. */
  function level(k) {
    const d = (density[k] - look.cutoff) / (1 - look.cutoff), tones = look.ramp.length;
    if (look.mode === 'swirl') return tones * (0.6 * d + 0.02 * Math.abs(curl[k]) + 0.004 * Math.hypot(u[k], v[k]));
    if (look.mode === 'fire' && temperature[k] > GLOW) return soot.length + (tones * (temperature[k] - GLOW)) / (1 - GLOW);
    // The gradient points into the cloud, so its opposite faces out: towards the light means bright.
    const gx = 0.5 * (density[k + 1] - density[k - 1]), gy = 0.5 * (density[k + S] - density[k - S]);
    const shade = (-0.3 * (gx * lx + gy * ly)) / (Math.hypot(gx, gy) + 0.02), steps = look.mode === 'fire' ? soot.length : tones;
    return Math.min(steps - 1e-3, steps * (d + shade));
  }

  const fluid = {
    width, height, stride: S, colors, outlineIndex,
    get u() { return u; }, get v() { return v; }, get density() { return density; }, get temperature() { return temperature; },

    /** Blends a soft round blob in. Whatever you leave out stays as it is. Keep the radius at 2 or more. */
    splat(x, y, radius, add) {
      const reach = Math.ceil(radius * 2.5), cx = Math.round(x), cy = Math.round(y);
      for (let j = Math.max(0, cy - reach); j <= Math.min(height - 1, cy + reach); j++) for (let i = Math.max(0, cx - reach); i <= Math.min(width - 1, cx + reach); i++) {
        const k = i + 1 + S * (j + 1), g = Math.exp(-((i - x) ** 2 + (j - y) ** 2) / (radius * radius));
        if (walls && clearWay(cx + 1, cy + 1, i - cx, j - cy) < 1) continue; // no painting through walls
        if (add.density) density[k] = Math.max(density[k], add.density * g);
        if (add.temperature) temperature[k] = Math.max(temperature[k], add.temperature * g);
        if (add.u !== undefined) u[k] += (add.u - u[k]) * g;
        if (add.v !== undefined) v[k] += (add.v - v[k]) * g;
      }
    },
    /** Makes a cell solid. Give its speed in cells/s when it moves. */
    wall(x, y, speedX = 0, speedY = 0) {
      if (x < 0 || y < 0 || x >= width || y >= height) return;
      const k = x + 1 + S * (y + 1);
      if (!wall[k]) walls++;
      wall[k] = 1; wallU[k] = speedX; wallV[k] = speedY;
      density[k] = temperature[k] = p[k] = 0;
      wallsMoved = true;
    },
    clearWalls() {
      if (walls) for (let k = 0; k < SIZE; k++) if (wall[k]) wall[k] = u[k] = v[k] = 0;
      walls = 0;
      wallsMoved = true;
    },

    /** Advances 1/60 s. */
    step() {
      if (wallsMoved) findEdges();
      push();
      holdWalls();
      advect(spareU, u, 1);
      advect(spareV, v, 2);
      [u, spareU, v, spareV] = [spareU, u, spareV, v];
      diffuse(u, preset.viscosity, 1);
      diffuse(v, preset.viscosity, 2);
      balance();
      for (let k = 0; k < SIZE; k++) { u[k] *= preset.damping; v[k] *= preset.damping; }
      holdWalls();
      border(u, 1);
      border(v, 2);
      advect(spare, density, 0);
      [density, spare] = [spare, density];
      advect(spare, temperature, 0);
      [temperature, spare] = [spare, temperature];
      diffuse(density, preset.diffusion, 0);
      diffuse(temperature, preset.diffusion, 0);
      for (let k = 0; k < SIZE; k++) { density[k] *= densityKept; temperature[k] *= heatKept; }
    },

    /** Speed between cells, for sparks and leaves that ride the wind. Coordinates as in splat. */
    sampleVelocity(x, y, result) {
      const px = Math.min(width, Math.max(0, x + 1)), py = Math.min(height, Math.max(0, y + 1)), i = px | 0, j = py | 0, s = px - i, t = py - j, n = i + S * j;
      const mix = (f) => (1 - t) * ((1 - s) * f[n] + s * f[n + 1]) + t * ((1 - s) * f[n + S] + s * f[n + S + 1]);
      result[0] = mix(u);
      result[1] = mix(v);
      return result;
    },

    /** One palette index per pixel, valid until the next call. Pass the world position of the top left pixel so the dither does not swim with the camera. */
    renderIndices(worldX = 0, worldY = 0) {
      if (look.mode === 'swirl') spin();
      border(density, 0);
      const last = soot.length + look.ramp.length;
      for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) {
        const k = x + 1 + S * (y + 1), before = shown[i];
        // The silhouette is cut first and never dithered: dither on the edge is dust.
        if (!(density[k] >= look.cutoff + (before ? -look.cutoffHold : look.cutoffHold))) { shown[i] = 0; continue; }
        const l = Math.min(last - 1e-3, Math.max(0, level(k) + look.dither * BAYER4[(((y + worldY) & 3) << 2) | ((x + worldX) & 3)])), tone = 1 + (l | 0);
        const stay = (tone === before + 1 && l <= before + look.hold) || (tone === before - 1 && l >= before - 1 - look.hold);
        if (!before || !stay) shown[i] = tone;
      }
      // Stray pixels go before the outline is drawn, or each one leaves an empty ring.
      const on = (x, y, i) => (x > 0 && shown[i - 1]) || (x < width - 1 && shown[i + 1]) || (y > 0 && shown[i - width]) || (y < height - 1 && shown[i + width]);
      for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) if (shown[i] && !on(x, y, i)) shown[i] = 0;
      for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) out[i] = shown[i] || (outlineIndex && !wall[x + 1 + S * (y + 1)] && on(x, y, i) ? outlineIndex : 0);
      return out;
    },
    /** The same picture as 32-bit colours: pass new Uint32Array(imageData.data.buffer). */
    renderABGR(pixels, worldX = 0, worldY = 0) {
      const indices = fluid.renderIndices(worldX, worldY);
      for (let i = 0; i < indices.length; i++) pixels[i] = colors32[indices[i]];
    },
  };
  return fluid;
}
