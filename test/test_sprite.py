"""Behaviour of skills/pixel-art/scripts/sprite.py, driven through its command line."""
import importlib.util
import json
import math
import random
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageFilter, ImageSequence

TOOL = Path(__file__).parent.parent / "skills/pixel-art/scripts/sprite.py"
PAL = {".": None, "K": "#1a1c2c", "R": "#b13e53", "W": "#f4f4f4"}
BOX = ["........", ".KKKKKK.", ".KRRRRK.", ".KRRRRK.", ".KRRRRK.", ".KRRRRK.", ".KKKKKK.", "........"]


def sprite(*frames, palette=PAL, size=None):
    return {"size": size or [len(frames[0][0]), len(frames[0])], "palette": palette, "frames": [{"rows": f} for f in frames]}


class Case(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)

    def write(self, data, name="a.sprite.json"):
        path = self.dir / name
        path.write_text(data if isinstance(data, str) else json.dumps(data))
        return path

    def read(self, name="a.sprite.json"):
        return json.loads((self.dir / name).read_text())

    def run_tool(self, *args, ok=True):
        done = subprocess.run([sys.executable, TOOL, *map(str, args)], capture_output=True, text=True)
        out = done.stdout + done.stderr
        self.assertNotIn("Traceback", out)
        self.assertEqual(done.returncode == 0, ok, out)
        return out


class Check(Case):
    def fails(self, data, *expected, args=()):
        out = self.run_tool("check", self.write(data), *args, ok=False)
        for text in expected:
            self.assertIn(text, out)

    def test_plain_box_is_clean(self):
        out = self.run_tool("check", self.write(sprite(BOX)))
        self.assertNotIn("warning", out)

    def test_wrong_row_width_names_frame_and_row(self):
        bad = BOX[:3] + [".KRRRRK"] + BOX[4:]
        self.fails(sprite(BOX, bad), "frame 1, row 3: 7 characters, expected 8")

    def test_every_error_is_listed_at_once(self):
        bad = BOX[:3] + [".KRRRRK"] + [".KRRRRK.."] + BOX[5:]
        self.fails(sprite(bad), "row 3: 7 characters", "row 4: 9 characters")

    def test_wrong_number_of_rows(self):
        self.fails(sprite(BOX[:-1], size=[8, 8]), "frame 0: 7 rows, expected 8")

    def test_unknown_character_names_position(self):
        self.fails(sprite(BOX[:2] + [".KRXRRK."] + BOX[3:]), "frame 0, row 2, column 3: 'X' is not in the palette")

    def test_repeated_palette_key(self):
        self.fails('{"size":[1,1],"palette":{"K":"#000000","K":"#ffffff"},"frames":[{"rows":["K"]}]}', "repeated key 'K'")

    def test_invalid_json_and_missing_file(self):
        self.fails("{", "not valid JSON")
        self.assertIn("nope", self.run_tool("check", self.dir / "nope.json", ok=False))

    def test_malformed_structure_is_reported_not_crashed(self):
        for data in ([], {}, {"size": "8x8", "palette": {}, "frames": []}, {"size": [1, 1], "palette": PAL, "frames": [{"rows": "K"}]},
                     {"size": [1, 1], "palette": PAL, "frames": [{"rows": ["K"], "ms": 0}]}, {"size": [1, 1], "palette": PAL, "frames": [3]}):
            self.fails(data, "error")

    def test_bad_colour_and_bad_key(self):
        self.fails(sprite(BOX, palette={**PAL, "Z": "red"}), "'Z'", "#rrggbb")
        self.fails(sprite(BOX, palette={**PAL, "ZZ": "#000000"}), "'ZZ'", "one ASCII character")

    def test_colour_outside_project_palette(self):
        project = self.write('export const MASTER = ["#1A1C2C", "#f4f4f4"];', "palette.ts")
        self.fails(sprite(BOX), "'R' #b13e53 is not in", args=("--palette", project))
        only = {k: v for k, v in PAL.items() if k != "R"}
        self.run_tool("check", self.write(sprite([r.replace("R", "W") for r in BOX], palette=only)), "--palette", project)

    def test_single_pixel_warning_has_coordinates(self):
        out = self.run_tool("check", self.write(sprite(BOX[:3] + [".KRWRRK."] + BOX[4:])))
        self.assertIn("(3,3)", out)

    def test_a_long_animation_gives_one_warning_of_each_kind(self):
        speck = BOX[:3] + [".KRWRRK."] + BOX[4:]
        out = self.run_tool("check", self.write(sprite(*[speck] * 6)))
        self.assertEqual(out.count("single pixels"), 1)
        self.assertIn("frame 0 (3,3)", out)
        self.assertIn("6 frames", out)

    def test_a_step_between_two_shades_is_not_noise(self):
        shades = {**PAL, "D": "#9f1c33"}
        out = self.run_tool("check", self.write(sprite(BOX[:3] + [".KRDRRK."] + BOX[4:], palette=shades)))
        self.assertNotIn("single pixels", out)

    def test_diagonal_line_is_not_a_single_pixel(self):
        out = self.run_tool("check", self.write(sprite(["......", ".K....", "..K...", "...K..", "....K.", "......"])))
        self.assertNotIn("warning", out)

    def test_low_contrast_between_touching_colours(self):
        near = {**PAL, "S": "#b34055"}
        out = self.run_tool("check", self.write(sprite(BOX[:3] + [".KSSRRK."] + BOX[4:], palette=near)))
        self.assertIn("'R' and 'S'", out)

    def test_touching_the_edge(self):
        out = self.run_tool("check", self.write(sprite(["KK..", "KK..", "....", "...."])))
        self.assertIn("edge", out)


class Render(Case):
    def test_single_frame_png_matches_the_grid(self):
        self.run_tool("render", self.write(sprite(BOX)), "-o", self.dir / "box")
        im = Image.open(self.dir / "box.png").convert("RGBA")
        self.assertEqual(im.size, (8, 8))
        self.assertEqual(im.getpixel((0, 0))[3], 0)
        self.assertEqual(im.getpixel((1, 1)), (0x1a, 0x1c, 0x2c, 255))
        self.assertEqual(im.getpixel((2, 2)), (0xb1, 0x3e, 0x53, 255))
        self.assertTrue((self.dir / "box.preview.png").exists())
        self.assertFalse((self.dir / "box.gif").exists())

    def test_animation_gives_sheet_and_gif_without_trails(self):
        a, b = ["....", ".K..", "....", "...."], ["....", "....", "..R.", "...."]
        self.run_tool("render", self.write(sprite(a, b)), "-o", self.dir / "x", "--scale", 4)
        with Image.open(self.dir / "x.png") as sheet:
            self.assertEqual(sheet.size, (8, 4))
        with Image.open(self.dir / "x.gif") as gif:
            frames = [f.convert("RGBA") for f in ImageSequence.Iterator(gif)]
        self.assertEqual(len(frames), 2)
        self.assertEqual(frames[1].getpixel((6, 6))[3], 0, "first frame still visible in the second")
        self.assertEqual(frames[1].getpixel((10, 10)), (0xb1, 0x3e, 0x53, 255))

    def test_preview_of_a_long_animation_stays_small_enough_to_look_at(self):
        self.run_tool("render", self.write(sprite(*[["K" * 64] * 64] * 12)), "-o", self.dir / "x")
        with Image.open(self.dir / "x.preview.png") as im:
            self.assertLessEqual(max(im.size), 1500)

    def test_broken_sprite_writes_nothing(self):
        self.run_tool("render", self.write(sprite(BOX[:-1], size=[8, 8])), "-o", self.dir / "x", ok=False)
        self.assertFalse((self.dir / "x.png").exists())


class Edit(Case):
    def rows(self, frame=0):
        return self.read()["frames"][frame]["rows"]

    def test_set_changes_only_that_pixel(self):
        self.run_tool("edit", self.write(sprite(BOX)), "--set", "3,2=W", "--set", "4,2=W")
        self.assertEqual(self.rows(), BOX[:2] + [".KRWWRK."] + BOX[3:])

    def test_set_outside_or_unknown_colour_leaves_file_untouched(self):
        path = self.write(sprite(BOX))
        before = path.read_text()
        self.assertIn("8,0", self.run_tool("edit", path, "--set", "8,0=K", ok=False))
        self.run_tool("edit", path, "--set", "1,1=Z", ok=False)
        self.run_tool("edit", path, "--set", "oops", ok=False)
        self.assertEqual(path.read_text(), before)

    def test_mirror_copies_left_half(self):
        self.run_tool("edit", self.write(sprite(["K....", "KR...", "KRW.."])), "--mirror-x")
        self.assertEqual(self.rows(), ["K...K", "KR.RK", "KRWRK"])

    def test_clone_frame_then_edit_the_copy(self):
        self.run_tool("edit", self.write(sprite(BOX)), "--clone-frame", 0, "--set", "3,3=W")
        self.assertEqual(self.rows(0), BOX)
        self.assertEqual(self.rows(1)[3], ".KRWRRK.")

    def test_blit_joins_parts_and_keeps_their_colours(self):
        part = self.write(sprite(["K.", "RR"], palette={".": None, "K": "#00ff00", "R": "#b13e53"}), "part.sprite.json")
        path = self.dir / "a.sprite.json"
        self.run_tool("edit", path, "--new", "4x3", "--blit", f"{self.write(sprite(['WW'], palette=PAL), 'base.sprite.json')}@0,0", "--blit", f"{part}@1,1")
        data = self.read()
        colours = [[data["palette"][c] for c in r] for r in data["frames"][0]["rows"]]
        self.assertEqual(colours, [["#f4f4f4", "#f4f4f4", None, None], [None, "#00ff00", None, None], [None, "#b13e53", "#b13e53", None]])

    def test_all_frames_take_the_matching_frame_of_an_animated_part(self):
        part = self.write(sprite(["K"], ["R"]), "part.sprite.json")
        self.run_tool("edit", self.write(sprite(["..."], ["..."], ["..."])), "--all", "--blit", f"{part}@1,0", "--set", "0,0=W")
        self.assertEqual([self.rows(n) for n in range(3)], [["WK."], ["WR."], ["WK."]])

    def test_all_frames_excludes_choosing_one(self):
        self.run_tool("edit", self.write(sprite(BOX)), "--all", "--frame", 0, "--set", "3,3=W", ok=False)

    def test_blit_that_does_not_fit_is_refused(self):
        part = self.write(sprite(BOX), "part.sprite.json")
        self.assertIn("does not fit", self.run_tool("edit", self.write(sprite(BOX)), "--blit", f"{part}@1,0", ok=False))

    def test_new_never_overwrites(self):
        self.assertIn("exists", self.run_tool("edit", self.write(sprite(BOX)), "--new", "4x4", ok=False))


class Import(Case):
    ART = ["............", "....KKKK....", "...KWRRRK...", "..KWWRRRRK..", "..KWRRRRRK..", "..KRRRRRRK..", "..KRRRRRKK..",
           "...KRRRKK...", "....KKKK....", ".....KK.....", "...KKKKKK...", "............"]

    def enlarge(self, factor, background=None, blur=1.2, noise=6):
        """What an image generator hands back: uneven cells, soft seams, noise."""
        n = len(self.ART)
        side = round(n * factor)
        im = Image.new("RGBA", (side, side))
        colour = {c: (0, 0, 0, 0) if h is None else (*bytes.fromhex(h[1:]), 255) for c, h in PAL.items()}
        if background:
            colour["."] = background
        im.putdata([colour[self.ART[min(n - 1, int(y / factor))][min(n - 1, int(x / factor))]] for y in range(side) for x in range(side)])
        im = im.filter(ImageFilter.GaussianBlur(blur))
        rnd = random.Random(7)
        im.putdata([(*(max(0, min(255, v + rnd.randint(-noise, noise))) for v in p[:3]), p[3]) for p in zip(*[iter(im.tobytes())] * 4)])
        path = self.dir / "in.png"
        im.save(path)
        return path

    def shape(self):
        data = self.read("out.sprite.json")
        return data, [[data["palette"][c] for c in r] for r in data["frames"][0]["rows"]]

    def expected(self):
        return [[PAL[c] for c in r] for r in self.ART]

    def project_palette(self):
        return self.write("#1a1c2c #b13e53 #f4f4f4 #38b764", "p.hex")

    def test_recovers_the_grid_without_being_told_the_size(self):
        out = self.run_tool("import", self.enlarge(17.3), "-o", self.dir / "out.sprite.json", "--palette", self.project_palette())
        self.assertIn("12x12", out)
        self.assertEqual(self.shape()[1], self.expected())

    def test_free_palette_keeps_one_colour_per_original_colour(self):
        self.run_tool("import", self.enlarge(17.3), "-o", self.dir / "out.sprite.json", "--colors", 8)
        data, shape = self.shape()
        self.assertEqual(len(data["palette"]), 4)
        pairs = {(a, b) for ra, rb in zip(self.expected(), shape) for a, b in zip(ra, rb)}
        self.assertEqual(len(pairs), 4)

    def test_flat_background_is_removed_but_inner_white_stays(self):
        self.run_tool("import", self.enlarge(20, background=(244, 244, 244, 255)), "-o", self.dir / "out.sprite.json",
                      "--palette", self.project_palette(), "--bg", "auto")
        self.assertEqual(self.shape()[1], self.expected())

    def test_size_can_be_forced(self):
        self.run_tool("import", self.enlarge(9.5), "-o", self.dir / "out.sprite.json", "--size", "12x12", "--palette", self.project_palette())
        self.assertEqual(self.shape()[1], self.expected())

    def test_cells_of_uneven_width_are_followed(self):
        """Generators drift: here every cell is up to 12% wider or narrower than the last."""
        rnd, n = random.Random(3), len(self.ART)
        cuts = [0.0]
        for _ in range(n):
            cuts.append(cuts[-1] + 20 * (1 + rnd.uniform(-0.12, 0.12)))
        side, cell = round(cuts[-1]), lambda v: sum(v >= c for c in cuts[1:n])
        im = Image.new("RGBA", (side, side))
        colour = {c: (0, 0, 0, 0) if h is None else (*bytes.fromhex(h[1:]), 255) for c, h in PAL.items()}
        im.putdata([colour[self.ART[cell(y)][cell(x)]] for y in range(side) for x in range(side)])
        im.save(self.dir / "in.png")
        self.run_tool("import", self.dir / "in.png", "-o", self.dir / "out.sprite.json", "--palette", self.project_palette())
        self.assertEqual(self.shape()[1], self.expected())

    def test_native_size_art_is_read_pixel_by_pixel(self):
        self.run_tool("render", self.write(sprite(self.ART)), "-o", self.dir / "n")
        self.run_tool("import", self.dir / "n.png", "-o", self.dir / "out.sprite.json")
        self.assertEqual(self.shape()[1], self.expected())


class Palettes(unittest.TestCase):
    def test_ramps_get_steadily_brighter_and_no_two_colours_look_alike(self):
        spec = importlib.util.spec_from_file_location("sprite", TOOL)
        tool = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(tool)
        for name, colours in json.loads(tool.PALETTES.read_text()).items():
            lab = [tool.oklab(tool.rgb(c)) for c in colours]
            near = min(math.dist(a, b) for i, a in enumerate(lab) for b in lab[i + 1:])
            self.assertGreaterEqual(near, tool.LOW_CONTRAST, name)
            if name != "general":
                self.assertEqual(lab, sorted(lab), name)


if __name__ == "__main__":
    unittest.main()
