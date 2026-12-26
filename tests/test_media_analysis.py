import base64
import io
import os
import struct
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
import zipfile

from PIL import Image, ImageDraw

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import ai_router
import media_analyzer


def _build_minimal_docx(paragraph_text: str, table_cell: str) -> bytes:
    buf = io.BytesIO()
    doc_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        "<w:body>"
        f"<w:p><w:r><w:t>{paragraph_text}</w:t></w:r></w:p>"
        f"<w:tbl><w:tr><w:tc><w:p><w:r><w:t>{table_cell}</w:t></w:r></w:p></w:tc></w:tr></w:tbl>"
        "</w:body></w:document>"
    )
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("word/document.xml", doc_xml)
    return buf.getvalue()


def _build_minimal_xlsx(sheet_title: str, header: str, num_val: str) -> bytes:
    buf = io.BytesIO()
    wb_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f'<sheets><sheet name="{sheet_title}" sheetId="1"/></sheets></workbook>'
    )
    ss_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f"<si><t>{header}</t></si></sst>"
    )
    sheet1_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        "<sheetData>"
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>' + num_val + "</v></c></row>"
        "</sheetData></worksheet>"
    )
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("xl/workbook.xml", wb_xml)
        zf.writestr("xl/sharedStrings.xml", ss_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet1_xml)
    return buf.getvalue()


def _build_minimal_pptx(slide_text: str) -> bytes:
    buf = io.BytesIO()
    slide_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
        'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
        f"<p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>{slide_text}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>"
        "</p:sld>"
    )
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("ppt/slides/slide1.xml", slide_xml)
    return buf.getvalue()


def _build_minimal_pdf_bytes(line_text: str) -> bytes:
    stream = f"BT /F1 12 Tf 72 720 Td ({line_text}) Tj ET".encode("latin-1")
    objs = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
        b"4 0 obj << /Length " + str(len(stream)).encode("ascii") + b" >> stream\n" + stream + b"\nendstream endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objs:
        offsets.append(len(out))
        out.extend(obj)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    out.extend(f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii"))
    return bytes(out)


class TestMediaAnalysisAndMultimodalRouting(unittest.TestCase):
    def test_extracts_pdf_docx_xlsx_pptx_and_code_files(self):
        pdf_raw = _build_minimal_pdf_bytes("IS 456 M25 Beam Design")
        pdf_res = media_analyzer.process_uploaded_media(pdf_raw, "beam.pdf", "file")
        self.assertEqual(pdf_res["attachment_type"], "file")
        self.assertEqual(pdf_res["meta"]["pages"], 1)
        self.assertIn("IS 456 M25 Beam Design", pdf_res["extracted_text"])

        docx_raw = _build_minimal_docx("RCC Shear Verification", "V_u = 140 kN")
        docx_res = media_analyzer.process_uploaded_media(docx_raw, "report.docx", "file")
        self.assertIn("RCC Shear Verification", docx_res["extracted_text"])
        self.assertIn("V_u = 140 kN", docx_res["extracted_text"])

        xlsx_raw = _build_minimal_xlsx("BeamLoads", "Span_m", "6.5")
        xlsx_res = media_analyzer.process_uploaded_media(xlsx_raw, "loads.xlsx", "file")
        self.assertIn("### Sheet: BeamLoads", xlsx_res["extracted_text"])
        self.assertIn("Span_m | 6.5", xlsx_res["extracted_text"])

        pptx_raw = _build_minimal_pptx("Thermodynamics Rankine Cycle")
        pptx_res = media_analyzer.process_uploaded_media(pptx_raw, "slides.pptx", "file")
        self.assertIn("Slide 1", pptx_res["extracted_text"])
        self.assertIn("Thermodynamics Rankine Cycle", pptx_res["extracted_text"])

        code_res = media_analyzer.process_uploaded_media(b"def ohm(v, r):\n    return v / r\n", "calc.py", "file")
        self.assertIn("def ohm(v, r):", code_res["extracted_text"])

    def test_optimizes_uploaded_image_and_scanned_pdf(self):
        large_img = Image.new("RGBA", (2200, 1500), (255, 255, 255, 255))
        draw = ImageDraw.Draw(large_img)
        draw.rectangle([100, 100, 800, 400], outline="black", width=6)
        buf = io.BytesIO()
        large_img.save(buf, format="PNG")

        res = media_analyzer.process_uploaded_media(buf.getvalue(), "circuit.png", "image", mime_type="image/png")
        self.assertEqual(res["attachment_type"], "image")
        self.assertEqual(res["meta"]["width"], 2200)
        self.assertLessEqual(max(res["meta"]["resized_width"], res["meta"]["resized_height"]), 1400)
        self.assertEqual(len(res["media_items"]), 1)
        self.assertTrue(res["media_items"][0]["data_url"].startswith("data:image/jpeg;base64,"))

        # Image-only PDF (rendered via PIL -> zero text chars) retains inline PDF for Gemini VL
        scanned_buf = io.BytesIO()
        large_img.convert("RGB").resize((400, 300)).save(scanned_buf, format="PDF")
        scanned_res = media_analyzer.process_uploaded_media(scanned_buf.getvalue(), "scanned.pdf", "file")
        self.assertEqual(scanned_res["attachment_type"], "file")
        self.assertTrue(any(m["kind"] in ("image", "pdf") for m in scanned_res["media_items"]))

    def test_video_metadata_and_client_keyframe_handling(self):
        # Minimal MP4 container bytes containing an mvhd atom (timescale=1000, duration=4500 -> 4.5s)
        mvhd = b"mvhd" + b"\x00" * 12 + struct.pack(">II", 1000, 4500) + b"\x00" * 8
        fake_mp4 = b"\x00\x00\x00\x18ftypmp42" + mvhd
        sample_frame = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff\xe0frame").decode("ascii")

        vid_res = media_analyzer.process_uploaded_media(
            fake_mp4,
            file_name="motor_test.mp4",
            file_type="video",
            mime_type="video/mp4",
            client_frames=[sample_frame],
        )
        self.assertEqual(vid_res["attachment_type"], "video")
        self.assertEqual(vid_res["meta"].get("duration_sec"), 4.5)
        self.assertEqual(vid_res["meta"].get("keyframe_count"), 1)
        self.assertTrue(vid_res["meta"].get("native_video_attached"))
        self.assertEqual(vid_res["media_items"][0]["kind"], "image")
        self.assertEqual(vid_res["media_items"][1]["kind"], "video")

    def test_multimodal_router_routes_images_to_vision_models_and_google_inline(self):
        sample_b64 = base64.b64encode(b"\xff\xd8\xff\xe0fakejpeg").decode("ascii")
        media = [
            {"kind": "image", "mime_type": "image/jpeg", "data_url": f"data:image/jpeg;base64,{sample_b64}"},
            {"kind": "image", "mime_type": "image/jpeg", "data_url": f"data:image/jpeg;base64,{sample_b64}"},
            {"kind": "image", "mime_type": "image/jpeg", "data_url": f"data:image/jpeg;base64,{sample_b64}"},
            {"kind": "image", "mime_type": "image/jpeg", "data_url": f"data:image/jpeg;base64,{sample_b64}"},
        ]

        groq_calls = []

        def fake_post(url, headers=None, json=None, timeout=None, stream=False):
            groq_calls.append((url, json))
            resp = MagicMock()
            resp.status_code = 200
            resp.json.return_value = {
                "choices": [{"message": {"content": "Circuit shows 50V source."}}],
                "usage": {"prompt_tokens": 50, "completion_tokens": 12},
            }
            return resp

        with patch.dict(os.environ, {"GROQ_API_KEY": "gsk_test_vision", "OPENROUTER_API_KEY": ""}, clear=False):
            with patch.object(ai_router.requests, "post", side_effect=fake_post):
                events = list(
                    ai_router.iter_ai_response(
                        "System prompt",
                        [],
                        "Analyze this circuit image",
                        preferred_provider="auto",
                        stream=False,
                        media_attachments=media,
                    )
                )

        self.assertEqual(len(groq_calls), 1)
        payload = groq_calls[0][1]
        # Auto mode with images must select Groq's VL model (not text-only gpt-oss-120b) and cap <= 3 images
        self.assertEqual(payload["model"], "qwen/qwen3.8-27b")
        user_content = payload["messages"][-1]["content"]
        self.assertIsInstance(user_content, list)
        img_parts = [p for p in user_content if p.get("type") == "image_url"]
        self.assertEqual(len(img_parts), 3)
        self.assertEqual(events[-1][1], "Circuit shows 50V source.")

        # Google native inlineData forwarding for Gemma / Gemini
        google_calls = []

        def fake_google_post(url, headers=None, json=None, timeout=None, stream=False):
            google_calls.append((url, json))
            resp = MagicMock()
            resp.status_code = 200
            resp.json.return_value = {
                "candidates": [{"content": {"parts": [{"text": "Google VL decoded PDF."}]}}],
                "usageMetadata": {"promptTokenCount": 30, "candidatesTokenCount": 10},
            }
            return resp

        pdf_b64 = base64.b64encode(b"%PDF-1.4 dummy").decode("ascii")
        with patch.dict(os.environ, {"GEMINI_API_KEY": "AIzaVisionTest", "OPENROUTER_API_KEY": ""}, clear=False):
            with patch.object(ai_router.requests, "post", side_effect=fake_google_post):
                g_events = list(
                    ai_router.iter_ai_response(
                        "Sys",
                        [],
                        "Read this scanned PDF",
                        preferred_provider="gemma",
                        stream=False,
                        media_attachments=[
                            {"kind": "pdf", "mime_type": "application/pdf", "data_url": f"data:application/pdf;base64,{pdf_b64}"}
                        ],
                    )
                )

        self.assertEqual(g_events[-1][1], "Google VL decoded PDF.")
        parts = google_calls[0][1]["contents"][-1]["parts"]
        self.assertTrue(any(p.get("inlineData", {}).get("mimeType") == "application/pdf" for p in parts))


if __name__ == "__main__":
    unittest.main()
