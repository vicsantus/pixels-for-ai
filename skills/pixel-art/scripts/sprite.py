#!/usr/bin/env python3
"""Pixel art as text: one character is one pixel.

  sprite.py check  FILE [--palette NAME|FILE]
  sprite.py render FILE -o PREFIX [--scale N]
  sprite.py edit   FILE [--new WxH] [--clone-frame N] [--blit PART@x,y] [--mirror-x] [--set x,y=C] [--frame N | --all]
  sprite.py import IMAGE -o FILE [--size WxH] [--colors N] [--palette NAME|FILE] [--bg auto]

FILE is a *.sprite.json: {"size": [w, h], "palette": {".": null, "K": "#1a1c2c"},
"frames": [{"ms": 100, "rows": ["..KK", ...]}]}. Coordinates start at 0,0 in the top left corner.
--palette takes a name from assets/palettes.json or any text file with #rrggbb colours in it.
Needs Python 3.8+ and Pillow.
"""
import argparse
import cmath
import json
import math
import re
import string
import sys
from collections import Counter, deque
from pathlib import Path
from statistics import median

try:
    from PIL import Image, ImageChops, ImageDraw, ImageFont
except ImportError:
    sys.exit("error: Pillow is missing. Run: python3 -m pip install Pillow")

PALETTES = Path(__file__).resolve().parent.parent / "assets" / "palettes.json"
LETTERS = string.ascii_uppercase + string.ascii_lowercase + string.digits
HEX = re.compile(r"#[0-9a-fA-F]{6}")
LOW_CONTRAST = 0.05  # OKLab distance under which two touching colours read as one
STANDS_OUT = 0.2  # distance from which a single pixel is a speck and not a step between two shades
Fail = ValueError


# ---------- colour ----------

def rgb(hex_colour):
    return tuple(bytes.fromhex(hex_colour[1:]))


def oklab(colour):
    r, g, b = (v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in (c / 255 for c in colour))
    l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    return (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)


def load_colours(name):
    named = json.loads(PALETTES.read_text()) if PALETTES.exists() else {}
    if name in named:
        return [c.lower() for c in named[name]]
    try:
        text = Path(name).read_text()
    except (OSError, UnicodeDecodeError):
        raise Fail(f"palette '{name}' is neither a text file nor one of: {', '.join(named)}")
    found = HEX.findall(text) or ["#" + c for c in re.findall(r"^\s*([0-9a-fA-F]{6})\s*$", text, re.M)]
    if not found:
        raise Fail(f"no #rrggbb colour in {name}")
    return list(dict.fromkeys(c.lower() for c in found))


# ---------- file ----------

def no_repeats(pairs):
    for key, times in Counter(k for k, _ in pairs).items():
        if times > 1:
            raise Fail(f"repeated key '{key}'")
    return dict(pairs)


def load(path):
    try:
        return json.loads(Path(path).read_text(), object_pairs_hook=no_repeats)
    except json.JSONDecodeError as e:
        raise Fail(f"{path} is not valid JSON: {e}")
    except (OSError, UnicodeDecodeError) as e:
        raise Fail(f"cannot read {path}: {e}")


def save(sprite, path):
    """One row per line, so the picture can be read and edited in the file itself."""
    frames = []
    for f in sprite["frames"]:
        rows = ",\n".join("      " + json.dumps(r) for r in f["rows"])
        frames.append(f'    {{ "ms": {f.get("ms", 100)}, "rows": [\n{rows}\n    ] }}')
    Path(path).write_text('{\n  "size": %s,\n  "palette": %s,\n  "frames": [\n%s\n  ]\n}\n' % (
        json.dumps(sprite["size"]), json.dumps(sprite["palette"]), ",\n".join(frames)))


def is_count(v):
    return isinstance(v, int) and not isinstance(v, bool) and v > 0


def errors(sprite, allowed=None):
    if not isinstance(sprite, dict):
        return ["the file must hold an object with size, palette and frames"]
    size, palette, frames = (sprite.get(k) for k in ("size", "palette", "frames"))
    if not (isinstance(size, list) and len(size) == 2 and all(map(is_count, size))):
        return ['"size" must be [width, height] in whole pixels']
    if not (isinstance(palette, dict) and palette):
        return ['"palette" must map characters to "#rrggbb", or to null for transparent']
    if not (isinstance(frames, list) and frames):
        return ['"frames" must be a list with at least one frame']
    out, (w, h) = [], size
    for key, colour in palette.items():
        if len(key) != 1 or not "!" <= key <= "~":
            out.append(f"palette key '{key}' must be one ASCII character")
        if colour is None:
            continue
        if not (isinstance(colour, str) and HEX.fullmatch(colour)):
            out.append(f"palette '{key}': {colour!r} is not #rrggbb or null")
        elif allowed and colour.lower() not in allowed:
            out.append(f"palette '{key}' {colour} is not in the project palette")
    for n, f in enumerate(frames):
        rows = f.get("rows") if isinstance(f, dict) else None
        if not (isinstance(rows, list) and all(isinstance(r, str) for r in rows)):
            out.append(f'frame {n}: "rows" must be a list of strings')
            continue
        if not is_count(f.get("ms", 100)):
            out.append(f'frame {n}: "ms" must be a whole number above 0')
        if len(rows) != h:
            out.append(f"frame {n}: {len(rows)} rows, expected {h}")
        for y, row in enumerate(rows):
            if len(row) != w:
                out.append(f'frame {n}, row {y}: {len(row)} characters, expected {w}: "{row}"')
            for x, c in enumerate(row):
                if c not in palette:
                    out.append(f"frame {n}, row {y}, column {x}: '{c}' is not in the palette")
    return out


def warnings(sprite):
    """Things a person should look at. None of them blocks: a glint is a single pixel on purpose."""
    out, palette, (w, h) = [], sprite["palette"], sprite["size"]
    touching, used, lone, edges = {}, set(), {}, set()
    lab = {c: oklab(rgb(v)) for c, v in palette.items() if v}
    apart = lambda a, b: math.dist(lab[a], lab[b])
    for n, f in enumerate(sprite["frames"]):
        rows = f["rows"]
        solid = lambda x, y: 0 <= x < w and 0 <= y < h and palette[rows[y][x]] is not None
        for y in range(h):
            for x in range(w):
                if not solid(x, y):
                    continue
                c = rows[y][x]
                used.add(palette[c].lower())
                around = {rows[y + j][x + i] for i in (-1, 0, 1) for j in (-1, 0, 1) if (i or j) and solid(x + i, y + j)}
                if all(apart(c, other) >= STANDS_OUT for other in around):
                    lone.setdefault(n, []).append(f"({x},{y})")
                for side, hit in (("left", x == 0), ("top", y == 0), ("right", x == w - 1), ("bottom", y == h - 1)):
                    if hit:
                        edges.add(side)
                for i, j in ((x + 1, y), (x, y + 1)):
                    if solid(i, j) and rows[j][i] != c:
                        touching.setdefault(tuple(sorted((c, rows[j][i]))), (n, x, y))
    if lone:
        first, spots = next(iter(lone.items()))
        more = f" and {len(spots) - 12} more" if len(spots) > 12 else ""
        others = f", in {len(lone)} frames" if len(lone) > 1 else ""
        out.append(f"single pixels at frame {first} {' '.join(spots[:12])}{more}{others}: noise, unless each is a deliberate glint, eye or spark")
    if edges:
        out.append(f"touches the {', '.join(sorted(edges))} edge: fine for tiles and effects, cropped for anything else")
    for (a, b), (n, x, y) in sorted(touching.items()):
        if apart(a, b) < LOW_CONTRAST:
            out.append(f"'{a}' and '{b}' touch but look the same (first at frame {n}, {x},{y}): merge them or separate their brightness")
    limit = 16 if max(w, h) <= 64 else 32
    if len(used) > limit:
        out.append(f"{len(used)} colours: more than {limit} at this size stops reading as pixel art")
    if not used:
        out.append("every pixel is transparent")
    return out


def checked(path, palette=None):
    sprite = load(path)
    found = errors(sprite, palette and load_colours(palette))
    if found:
        raise Fail("\n".join(found))
    return sprite


def report(sprite):
    for text in warnings(sprite):
        print("warning:", text)


# ---------- render ----------

def picture(sprite, frame):
    im = Image.new("RGBA", tuple(sprite["size"]))
    colour = {c: (0, 0, 0, 0) if v is None else (*rgb(v), 255) for c, v in sprite["palette"].items()}
    im.putdata([colour[c] for row in sprite["frames"][frame]["rows"] for c in row])
    return im


def layout(size, frames, scale):
    """Size of one enlarged frame with its rulers, and how many fit side by side."""
    cell_w, cell_h = 24 + size[0] * scale + 10, 26 + size[1] * scale + 6
    columns = max(1, min(frames, 1400 // cell_w))
    return cell_w, cell_h, columns, math.ceil(frames / columns)


def best_scale(size, frames):
    """The largest enlargement that still gives a preview of about 1400x1400."""
    fits = lambda scale: (lambda cw, ch, columns, lines: cw * columns <= 1400 and ch * lines <= 1300)(*layout(size, frames, scale))
    return next((scale for scale in range(20, 2, -1) if fits(scale)), 2)


def preview(sprite, images, scale):
    """Enlarged frames over a checkerboard, with a ruler every 4 pixels. Underneath: the palette, and frame 0 at real
    size and doubled on a dark, a middle and a light ground."""
    (w, h), left, top = sprite["size"], 24, 26
    cell_w, cell_h, columns, lines = layout(sprite["size"], len(images), scale)
    legend, grounds = list(sprite["palette"].items()), ("#16161e", "#6f7480", "#e6e2d6")
    width = max(columns * cell_w, 220, 9 * w + 12)
    per_line = max(1, width // 100)
    below = lines * cell_h + 18 * math.ceil(len(legend) / per_line) + 8
    out = Image.new("RGB", (width, below + 2 * h + 4), "#202028")
    draw, font = ImageDraw.Draw(out), ImageFont.load_default()
    board = Image.new("RGB", (w, h))
    board.putdata([(112, 112, 120) if (x + y) % 2 else (136, 136, 144) for y in range(h) for x in range(w)])
    for n, im in enumerate(images):
        ox, oy = (n % columns) * cell_w + left, (n // columns) * cell_h + top
        flat = board.copy()
        flat.paste(im, mask=im.getchannel("A"))
        out.paste(flat.resize((w * scale, h * scale), Image.NEAREST), (ox, oy))
        draw.text((ox, oy - 25), f"frame {n}", fill="#ffd166", font=font)
        for x in range(0, w + 1, 4):
            draw.line((ox + x * scale, oy, ox + x * scale, oy + h * scale), fill="#5a5a66")
            if x < w and x * scale % 24 < 4 * scale:
                draw.text((ox + x * scale + 1, oy - 12), str(x), fill="#d0d0d8", font=font)
        for y in range(0, h + 1, 4):
            draw.line((ox, oy + y * scale, ox + w * scale, oy + y * scale), fill="#5a5a66")
            if y < h and y * scale % 12 < 4 * scale:
                draw.text((ox - 20, oy + y * scale), str(y), fill="#d0d0d8", font=font)
    for i, (key, colour) in enumerate(legend):
        x, y = (i % per_line) * 100 + 6, lines * cell_h + 18 * (i // per_line) + 4
        draw.rectangle((x, y, x + 12, y + 12), fill=colour or "#202028", outline="#d0d0d8")
        draw.text((x + 18, y + 1), f"{key} {colour or 'clear'}", fill="#ffffff", font=font)
    for i, ground in enumerate(grounds):
        x = 4 + i * (3 * w + 2)
        draw.rectangle((x, below, x + 3 * w - 1, below + 2 * h - 1), fill=ground)
        for im, at in ((images[0], (x, below + h)), (images[0].resize((2 * w, 2 * h), Image.NEAREST), (x + w, below))):
            out.paste(im, at, im)
    return out


def save_gif(sprite, path, scale):
    """Indexed by hand, so that no colour is approximated and index 0 stays transparent."""
    keys = list(sprite["palette"])
    colours = [(0, 0, 0)] + [rgb(sprite["palette"][k] or "#000000") for k in keys]
    index = {k: 0 if sprite["palette"][k] is None else i + 1 for i, k in enumerate(keys)}
    frames = []
    for f in sprite["frames"]:
        im = Image.new("P", tuple(sprite["size"]))
        im.putpalette([v for c in colours for v in c] + [0] * (768 - 3 * len(colours)))
        im.putdata([index[c] for row in f["rows"] for c in row])
        frames.append(im.resize((im.width * scale, im.height * scale), Image.NEAREST))
    frames[0].save(path, save_all=True, append_images=frames[1:], loop=0, disposal=2, transparency=0, optimize=False,
                   duration=[f.get("ms", 100) for f in sprite["frames"]])


def cmd_render(a):
    sprite = checked(a.file)
    (w, h), images = sprite["size"], [picture(sprite, n) for n in range(len(sprite["frames"]))]
    scale = a.scale or best_scale((w, h), len(images))
    sheet = Image.new("RGBA", (w * len(images), h))
    for n, im in enumerate(images):
        sheet.paste(im, (n * w, 0))
    sheet.save(f"{a.out}.png")
    preview(sprite, images, scale).save(f"{a.out}.preview.png")
    if len(images) > 1:
        save_gif(sprite, f"{a.out}.gif", scale)
    print(f"wrote {a.out}.png ({sheet.width}x{h}, {len(images)} frame{'s' * (len(images) > 1)}), {a.out}.preview.png" + (f", {a.out}.gif" if len(images) > 1 else ""))
    report(sprite)


# ---------- edit ----------

def pair(text, sep):
    m = re.fullmatch(rf"(\d+){sep}(\d+)", text)
    if not m:
        raise Fail(f"'{text}' should look like 12{sep}8")
    return int(m[1]), int(m[2])


def blit(sprite, grid, spec, n):
    path, _, at = spec.rpartition("@")
    if not path:
        raise Fail(f"--blit '{spec}' should look like part.sprite.json@x,y")
    part, (ox, oy), (w, h) = checked(path), pair(at, ","), sprite["size"]
    pw, ph = part["size"]
    if ox + pw > w or oy + ph > h:
        raise Fail(f"{path} is {pw}x{ph} and does not fit at {ox},{oy} in {w}x{h}")
    palette, rename = sprite["palette"], {}
    for key, colour in part["palette"].items():
        same = next((k for k, c in palette.items() if c and colour and c.lower() == colour.lower()), None)
        if colour and not same:
            same = next((k for k in key + LETTERS if k not in palette), None)
            if not same:
                raise Fail("no free character left for the colours of " + path)
            palette[same] = colour
        rename[key] = same
    for y, row in enumerate(part["frames"][n % len(part["frames"])]["rows"]):
        for x, c in enumerate(row):
            if rename[c]:
                grid[oy + y][ox + x] = rename[c]


def cmd_edit(a):
    if a.new:
        if Path(a.file).exists():
            raise Fail(f"{a.file} already exists: --new only creates")
        w, h = pair(a.new, "x")
        sprite = {"size": [w, h], "palette": {".": None}, "frames": [{"ms": 100, "rows": ["." * w] * h}]}
    else:
        sprite = checked(a.file)
    frames, (w, h) = sprite["frames"], sprite["size"]
    for n in (a.frame, a.clone_frame):
        if n is not None and not 0 <= n < len(frames):
            raise Fail(f"there is no frame {n}: the file has {len(frames)}, counted from 0")
    targets = range(len(frames)) if a.all else [a.frame or 0]
    if a.clone_frame is not None:
        frames.append(dict(frames[a.clone_frame]))
        targets = [len(frames) - 1]
    for n in targets:
        grid = [list(row) for row in frames[n]["rows"]]
        for spec in a.blit:
            blit(sprite, grid, spec, n)
        if a.mirror_x:
            for row in grid:
                row[w - w // 2:] = row[:w // 2][::-1]
        for spec in a.set:
            at, _, c = spec.partition("=")
            x, y = pair(at, ",")
            if x >= w or y >= h:
                raise Fail(f"{x},{y} is outside {w}x{h}")
            if c not in sprite["palette"]:
                raise Fail(f"'{c}' is not in the palette")
            grid[y][x] = c
        frames[n]["rows"] = ["".join(row) for row in grid]
    found = errors(sprite)
    if found:
        raise Fail("\n".join(found))
    save(sprite, a.file)
    print(f"wrote {a.file}, frame{'s 0 to' if a.all else ''} {targets[-1]}")
    report(sprite)


# ---------- import ----------

def values(im):
    return list(im.get_flattened_data() if hasattr(im, "get_flattened_data") else im.getdata())  # Pillow 14 drops getdata


def edge_profile(im, vertical):
    """How much the picture changes between each column (or row) and the next one."""
    if vertical:
        im = im.transpose(Image.TRANSPOSE)
    w, h = im.size
    flat = Image.new("RGB", im.size)
    flat.paste(im, mask=im.getchannel("A"))
    total = [0.0] * (w - 1)
    for band in (*flat.split(), im.getchannel("A")):
        step = ImageChops.difference(band.crop((1, 0, w, h)), band.crop((0, 0, w - 1, h)))
        for i, v in enumerate(values(step.convert("F").resize((w - 1, 1), Image.BOX))):
            total[i] += v
    floor = median(total)  # noise is everywhere, seams are not
    return [math.sqrt(max(0.0, v - floor)) for v in total]


def rhythm(profile, step):
    """From 0 to 1: how well the seams repeat every `step` pixels."""
    total = sum(profile)
    return abs(sum(v * cmath.exp(2j * math.pi * i / step) for i, v in enumerate(profile) if v)) / total if total else 0.0


def find_step(profiles, longest):
    score = lambda cells: sum(rhythm(p, longest / cells) for p in profiles) / 2
    tried = [(score(n / 4), n / 4) for n in range(16, 2 * longest + 1)]
    best = max(tried)[0]
    if best < 0.5:
        raise Fail("no regular pixel grid found: pass --size WxH (the image's own size if it is already 1:1)")
    # Every second, third... seam also fits a finer grid, so the coarsest strong answer is the real one.
    start = next(i for i, (s, _) in enumerate(tried) if s >= 0.85 * best)
    while start + 1 < len(tried) and tried[start + 1][0] > tried[start][0]:
        start += 1
    cells = max((score(tried[start][1] + d / 50), tried[start][1] + d / 50) for d in range(-12, 13))[1]
    return longest / cells


def seams(profile, length, step, count=None):
    """Walks both ways from the strongest seam and settles on the real edge near each step: generated cells drift."""
    strong = sum(profile) / len(profile)

    def settle(at):
        lo, hi = max(0, round(at - step / 4) - 1), min(len(profile), round(at + step / 4))
        near = profile[lo:hi] if step >= 4 else []
        return sum((lo + i + 1) * v for i, v in enumerate(near)) / sum(near) if near and max(near) > strong else at

    anchor = settle(profile.index(max(profile)) + 1)
    before = min(count, round(anchor / step)) if count else None
    left, right = [anchor], [anchor]
    while len(left) <= before if count else left[-1] > step / 2:
        left.append(settle(left[-1] - step))
    while len(right) <= count - before if count else right[-1] < length - step / 2:
        right.append(settle(right[-1] + step))
    return [min(max(v, 0), length) for v in left[:0:-1] + right]


def sample(im, xs, ys):
    """The median of the middle of each cell: the borders carry the blur."""
    out = []
    for y0, y1 in zip(ys, ys[1:]):
        for x0, x1 in zip(xs, xs[1:]):
            left, up = int(x0 + (x1 - x0) / 4), int(y0 + (y1 - y0) / 4)
            box = im.crop((left, up, max(left + 1, int(x1 - (x1 - x0) / 4)), max(up + 1, int(y1 - (y1 - y0) / 4))))
            if box.width > 8 or box.height > 8:
                box = box.resize((min(8, box.width), min(8, box.height)), Image.NEAREST)
            inside = values(box)
            seen = [p for p in inside if p[3] >= 128]
            out.append(tuple(round(median(p[i] for p in seen)) for i in range(3)) if 2 * len(seen) > len(inside) else None)
    return out


def drop_background(cells, w, h):
    """Clears the corner colour, spreading in from the border so that the same colour inside stays."""
    corners = Counter(cells[i] for i in (0, w - 1, w * (h - 1), w * h - 1) if cells[i])
    if not corners:
        return
    back = oklab(corners.most_common(1)[0][0])
    todo = deque((x, y) for y in range(h) for x in range(w) if x in (0, w - 1) or y in (0, h - 1))
    while todo:
        x, y = todo.popleft()
        if 0 <= x < w and 0 <= y < h and cells[y * w + x] and math.dist(oklab(cells[y * w + x]), back) < 0.08:
            cells[y * w + x] = None
            todo.extend(((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))


def group(count, limit):
    """Up to `limit` colours of the picture itself that stand for all the others."""
    if len(count) <= limit:
        return list(count)
    lab = {c: oklab(c) for c in count}
    centres = [lab[count.most_common(1)[0][0]]]
    while len(centres) < limit:
        far, c = max((min(math.dist(v, k) for k in centres), c) for c, v in lab.items())
        if far < LOW_CONTRAST:
            break
        centres.append(lab[c])
    for _ in range(8):
        groups = [[] for _ in centres]
        for c, v in lab.items():
            groups[min(range(len(centres)), key=lambda i: math.dist(v, centres[i]))].append(c)
        groups = [g for g in groups if g]
        centres = [tuple(sum(lab[c][i] * count[c] for c in g) / sum(count[c] for c in g) for i in range(3)) for g in groups]
    return [min(g, key=lambda c: math.dist(lab[c], k)) for g, k in zip(groups, centres)]


def cmd_import(a):
    try:
        im = Image.open(a.file).convert("RGBA")
    except OSError as e:
        raise Fail(f"cannot open {a.file}: {e}")
    size, longest = pair(a.size, "x") if a.size else None, max(im.size)
    if size and (not all(size) or size[0] > im.width or size[1] > im.height):
        raise Fail(f"--size {a.size} must be between 1x1 and the image's {im.width}x{im.height}")
    if size == im.size or (not size and longest <= 64):
        axes = [range(im.width + 1), range(im.height + 1)]
    else:
        profiles = [edge_profile(im, False), edge_profile(im, True)]
        step = None if size else find_step(profiles, longest)
        axes = [seams(p, n, step or n / size[i], size and size[i]) for i, (p, n) in enumerate(zip(profiles, im.size))]
    xs, ys = axes
    w, h = len(xs) - 1, len(ys) - 1
    cells = sample(im, xs, ys)
    if a.bg == "auto":
        drop_background(cells, w, h)
    elif all(cells):
        print("note: the picture has no transparent pixel. If it has a flat background, use --bg auto")
    count = Counter(c for c in cells if c)
    keep = [rgb(c) for c in load_colours(a.palette)] if a.palette else group(count, a.colors)
    lab = {k: oklab(k) for k in keep}
    near = {c: min(keep, key=lambda k: math.dist(oklab(c), lab[k])) for c in count}
    used = sorted(set(near.values()), key=lambda c: lab[c])
    if len(used) > len(LETTERS):
        raise Fail(f"{len(used)} colours left: use --colors to keep at most {len(LETTERS)}")
    letter = dict(zip(used, LETTERS))
    text = "".join(letter[near[c]] if c else "." for c in cells)
    sprite = {"size": [w, h], "palette": {".": None, **{k: "#%02x%02x%02x" % c for c, k in letter.items()}},
              "frames": [{"ms": 100, "rows": [text[y * w:(y + 1) * w] for y in range(h)]}]}
    save(sprite, a.out)
    print(f"wrote {a.out}: {w}x{h} pixels, {len(used)} colours, from {im.width}x{im.height}. A is the darkest colour.")
    report(sprite)


def cmd_check(a):
    sprite = checked(a.file, a.palette)
    w, h = sprite["size"]
    print(f"ok: {w}x{h}, {len(sprite['frames'])} frame(s)")
    report(sprite)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    p = commands.add_parser("check", help="find mistakes in the grid")
    p.add_argument("--palette")
    p = commands.add_parser("render", help="write PNG, GIF and an enlarged preview")
    p.add_argument("-o", dest="out", metavar="PREFIX", required=True)
    p.add_argument("--scale", type=int, choices=range(1, 65), metavar="N", help="enlargement of the preview and the GIF")
    p = commands.add_parser("edit", help="change pixels by coordinate; runs in the order: blit, mirror, set")
    p.add_argument("--new", metavar="WxH", help="create FILE, empty, first")
    which = p.add_mutually_exclusive_group()
    which.add_argument("--frame", type=int, metavar="N", help="frame to change (default 0)")
    which.add_argument("--clone-frame", type=int, metavar="N", help="append a copy of frame N and change the copy")
    which.add_argument("--all", action="store_true", help="change every frame")
    p.add_argument("--blit", action="append", default=[], metavar="PART@x,y", help="paste another file; frame N gets its frame N, starting over when it runs out")
    p.add_argument("--mirror-x", action="store_true", help="copy the left half over the right half")
    p.add_argument("--set", action="append", default=[], metavar="x,y=C")
    p = commands.add_parser("import", help="recover the real pixel grid of an image")
    p.add_argument("-o", dest="out", metavar="FILE", required=True)
    p.add_argument("--size", metavar="WxH")
    p.add_argument("--colors", type=int, default=16, choices=range(1, 63), metavar="N")
    p.add_argument("--palette")
    p.add_argument("--bg", choices=["auto"], help="remove a flat background")
    for p in commands.choices.values():
        p.add_argument("file")
    a = parser.parse_args()
    try:
        globals()["cmd_" + a.command](a)
    except (Fail, OSError) as e:
        for line in str(e).splitlines():
            print("error:", line, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
