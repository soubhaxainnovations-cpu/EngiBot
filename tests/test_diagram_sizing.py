import sys
import unittest
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import image_generator as ig


class TestDiagramSizing(unittest.TestCase):
    def test_normalize_dimensions_clamps_and_evens(self):
        self.assertEqual(ig.normalize_dimensions(None, None), (1400, 900))
        self.assertEqual(ig.normalize_dimensions(120, 300), (480, 480))
        self.assertEqual(ig.normalize_dimensions(3500, 2800), (2400, 2400))
        self.assertEqual(ig.normalize_dimensions(769, 1025), (770, 1026))

    def test_sheet_layout_bounds_and_non_overlap(self):
        for w, h in [(576, 1024), (768, 768), (1024, 576), (1080, 1080), (1408, 792), (792, 1408), (1400, 900), (1920, 1080)]:
            layout = ig.compute_sheet_layout(w, h)
            for key in ("hdr_rect", "tb_rect", "sidebar_rect", "canvas_rect"):
                x1, y1, x2, y2 = layout[key]
                self.assertGreaterEqual(x1, 0, f"{key} x1 out of bounds for {w}x{h}")
                self.assertGreaterEqual(y1, 0, f"{key} y1 out of bounds for {w}x{h}")
                self.assertLessEqual(x2, w, f"{key} x2 out of bounds for {w}x{h}")
                self.assertLessEqual(y2, h, f"{key} y2 out of bounds for {w}x{h}")
                self.assertLess(x1, x2, f"{key} empty width for {w}x{h}")
                self.assertLess(y1, y2, f"{key} empty height for {w}x{h}")
            # Header stays above content, title block stays below content
            self.assertLess(layout["hdr_rect"][3], layout["canvas_rect"][1])
            self.assertLess(layout["canvas_rect"][3], layout["tb_rect"][1])
            self.assertLess(layout["sidebar_rect"][3], layout["tb_rect"][1])

    def test_all_renderers_match_requested_dimensions(self):
        data = ig.get_offline_engineering_research("Buck converter circuit & microcontroller", "eee")
        sizes = [(576, 1024), (768, 768), (1024, 576), (1080, 1080), (1408, 792), (792, 1408), (1400, 900)]
        renderers = (
            ig.render_tree_structure_image,
            ig.render_circuit_schematic_image,
            ig.render_motor_machine_image,
            ig.render_general_schematic_image,
        )
        for w, h in sizes:
            for fn in renderers:
                img = fn(data, W=w, H=h)
                self.assertEqual(img.size, (w, h), f"{fn.__name__} failed size {(w, h)}")
            svg = ig.generate_vector_svg(data, "circuit", w, h)
            self.assertIn(f'viewBox="0 0 {w} {h}"', svg)
            self.assertIn(f'width="{w}" height="{h}"', svg)
            self.assertIn(f"SIZE: {w}x{h}", svg)


if __name__ == "__main__":
    unittest.main()
