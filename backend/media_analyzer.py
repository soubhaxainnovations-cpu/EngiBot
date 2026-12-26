"""
Unified Media & Document Analysis Extractor for EngiBot.
Extracts structured text from PDF (including embedded images on scanned PDFs),
DOCX, XLSX, PPTX, CSV, and source code files; optimizes uploaded images for
Vision-Language models; and extracts metadata/keyframes/native streams for videos.
"""
import base64
import io
import os
import re
import shutil
import struct
import subprocess
import tempfile
from typing import Any, Dict, List, Optional, Tuple
import xml.etree.ElementTree as ET
import zipfile

try:
    from PIL import Image, ImageOps
    HAS_PIL = True
except ImportError:
    HAS_PIL = False

try:
    from pypdf import PdfReader
    HAS_PYPDF = True
except ImportError:
    HAS_PYPDF = False


TEXT_CODE_EXTENSIONS = {
    ".txt", ".csv", ".json", ".md", ".log", ".sql", ".xml", ".yaml", ".yml",
    ".py", ".c", ".cpp", ".cc", ".h", ".hpp", ".java", ".js", ".jsx", ".ts",
    ".tsx", ".html", ".css", ".ini", ".cfg",
}

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp"}
VIDEO_EXTENSIONS = {".mp4", ".webm", ".mov", ".m4v", ".avi", ".mkv"}

MAX_EXTRACTED_CHARS = 16000
MAX_NATIVE_VIDEO_BYTES = 8 * 1024 * 1024
MAX_NATIVE_PDF_BYTES = 8 * 1024 * 1024


def _decode_text_bytes(raw: bytes) -> str:
    for enc in ("utf-8", "utf-8-sig", "cp1252", "latin-1"):
        try:
            return raw.decode(enc)
        except Exception:
            continue
    return raw.decode("utf-8", errors="replace")


def _extract_docx(raw: bytes) -> Tuple[str, Dict[str, Any]]:
    meta: Dict[str, Any] = {"format": "docx"}
    lines: List[str] = []
    with zipfile.ZipFile(io.BytesIO(raw)) as zf:
        if "word/document.xml" not in zf.namelist():
            return "", meta
        root = ET.fromstring(zf.read("word/document.xml"))
        ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
        body = root.find("w:body", ns)
        if body is None:
            return "", meta
        para_count = 0
        for child in body:
            tag = child.tag.rsplit("}", 1)[-1]
            if tag == "p":
                txt = "".join(node.text or "" for node in child.findall(".//w:t", ns)).strip()
                if txt:
                    lines.append(txt)
                    para_count += 1
            elif tag == "tbl":
                for row in child.findall(".//w:tr", ns):
                    cells = []
                    for cell in row.findall(".//w:tc", ns):
                        c_txt = " ".join(node.text or "" for node in cell.findall(".//w:t", ns)).strip()
                        cells.append(re.sub(r"\s+", " ", c_txt))
                    if any(cells):
                        lines.append(" | ".join(cells))
        meta["paragraphs"] = para_count
    return "\n".join(lines)[:MAX_EXTRACTED_CHARS], meta


def _col_index_from_ref(cell_ref: str) -> int:
    col = 0
    for ch in cell_ref:
        if ch.isalpha():
            col = col * 26 + (ord(ch.upper()) - ord("A") + 1)
        else:
            break
    return max(0, col - 1)


def _extract_xlsx(raw: bytes) -> Tuple[str, Dict[str, Any]]:
    meta: Dict[str, Any] = {"format": "xlsx"}
    out_parts: List[str] = []
    with zipfile.ZipFile(io.BytesIO(raw)) as zf:
        shared_strings: List[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            s_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in s_root:
                txt = "".join(elem.text or "" for elem in si.iter() if elem.tag.rsplit("}", 1)[-1] == "t")
                shared_strings.append(txt)

        sheet_names: List[str] = []
        if "xl/workbook.xml" in zf.namelist():
            wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
            for sh in wb_root.iter():
                if sh.tag.rsplit("}", 1)[-1] == "sheet" and sh.attrib.get("name"):
                    sheet_names.append(sh.attrib["name"])

        sheet_files = sorted(n for n in zf.namelist() if re.match(r"^xl/worksheets/sheet\d+\.xml$", n))
        meta["sheets"] = len(sheet_files)
        for idx, s_file in enumerate(sheet_files[:6]):
            title = sheet_names[idx] if idx < len(sheet_names) else f"Sheet {idx + 1}"
            s_root = ET.fromstring(zf.read(s_file))
            rows_txt: List[str] = []
            for row in s_root.iter():
                if row.tag.rsplit("}", 1)[-1] != "row":
                    continue
                vals: Dict[int, str] = {}
                max_c = -1
                for cell in row:
                    if cell.tag.rsplit("}", 1)[-1] != "c":
                        continue
                    c_idx = _col_index_from_ref(cell.attrib.get("r", "")) if cell.attrib.get("r") else (max_c + 1)
                    max_c = max(max_c, c_idx)
                    c_type = cell.attrib.get("t", "")
                    val_str = ""
                    v_node = next((ch for ch in cell if ch.tag.rsplit("}", 1)[-1] == "v"), None)
                    is_node = next((ch for ch in cell if ch.tag.rsplit("}", 1)[-1] == "is"), None)
                    if c_type == "s" and v_node is not None and v_node.text and v_node.text.isdigit():
                        s_i = int(v_node.text)
                        val_str = shared_strings[s_i] if s_i < len(shared_strings) else v_node.text
                    elif c_type == "inlineStr" and is_node is not None:
                        val_str = "".join(e.text or "" for e in is_node.iter() if e.tag.rsplit("}", 1)[-1] == "t")
                    elif v_node is not None and v_node.text is not None:
                        val_str = v_node.text
                    vals[c_idx] = val_str.strip()
                if vals and any(vals.values()):
                    row_line = " | ".join(vals.get(i, "") for i in range(max_c + 1))
                    rows_txt.append(row_line)
                if len(rows_txt) >= 120:
                    break
            if rows_txt:
                out_parts.append(f"### Sheet: {title}\n" + "\n".join(rows_txt))
    return "\n\n".join(out_parts)[:MAX_EXTRACTED_CHARS], meta


def _extract_pptx(raw: bytes) -> Tuple[str, Dict[str, Any]]:
    meta: Dict[str, Any] = {"format": "pptx"}
    slides_out: List[str] = []
    with zipfile.ZipFile(io.BytesIO(raw)) as zf:
        slide_files = sorted(
            (n for n in zf.namelist() if re.match(r"^ppt/slides/slide\d+\.xml$", n)),
            key=lambda p: int(re.search(r"(\d+)\.xml$", p).group(1)),
        )
        meta["slides"] = len(slide_files)
        for idx, s_file in enumerate(slide_files[:40], 1):
            root = ET.fromstring(zf.read(s_file))
            texts = [
                elem.text.strip()
                for elem in root.iter()
                if elem.tag.rsplit("}", 1)[-1] == "t" and elem.text and elem.text.strip()
            ]
            if texts:
                slides_out.append(f"--- Slide {idx} ---\n" + "\n".join(texts))
    return "\n\n".join(slides_out)[:MAX_EXTRACTED_CHARS], meta


def _extract_pdf(raw: bytes) -> Tuple[str, Dict[str, Any], List[Dict[str, str]]]:
    meta: Dict[str, Any] = {"format": "pdf", "pages": 0}
    media_items: List[Dict[str, str]] = []
    if not HAS_PYPDF:
        return "", meta, media_items

    reader = PdfReader(io.BytesIO(raw))
    meta["pages"] = len(reader.pages)
    pages_txt: List[str] = []
    total_len = 0

    for page_idx, page in enumerate(reader.pages[:30], 1):
        try:
            txt = (page.extract_text() or "").strip()
        except Exception:
            txt = ""
        if txt:
            chunk = f"--- Page {page_idx} ---\n{txt}"
            pages_txt.append(chunk)
            total_len += len(chunk)
            if total_len >= MAX_EXTRACTED_CHARS:
                break

    combined_text = "\n\n".join(pages_txt)[:MAX_EXTRACTED_CHARS]

    # For scanned / diagram-heavy PDFs with sparse text, extract up to 2 embedded page images
    if len(combined_text.strip()) < 120:
        for page in reader.pages[:4]:
            try:
                page_images = getattr(page, "images", []) or []
            except Exception:
                page_images = []
            for img_file in page_images:
                img_bytes = getattr(img_file, "data", b"") or b""
                if len(img_bytes) < 512:
                    continue
                img_url, _ = prepare_image_data_url(
                    img_bytes,
                    getattr(img_file, "name", "page.png") or "page.png",
                    max_dim=1400,
                )
                if img_url:
                    media_items.append({"kind": "image", "mime_type": img_url.split(";")[0].split(":", 1)[1], "data_url": img_url})
                if len(media_items) >= 2:
                    break
            if len(media_items) >= 2:
                break
        if len(raw) <= MAX_NATIVE_PDF_BYTES:
            b64_pdf = base64.b64encode(raw).decode("ascii")
            media_items.append({
                "kind": "pdf",
                "mime_type": "application/pdf",
                "data_url": f"data:application/pdf;base64,{b64_pdf}",
            })

    return combined_text, meta, media_items


def prepare_image_data_url(
    raw: bytes,
    file_name: str = "image.png",
    mime_type: Optional[str] = None,
    max_dim: int = 1400,
) -> Tuple[Optional[str], Dict[str, Any]]:
    """Validate and resize an image cleanly for Vision-Language inference."""
    meta: Dict[str, Any] = {"size_bytes": len(raw)}
    if not raw:
        return None, meta

    if HAS_PIL:
        try:
            with Image.open(io.BytesIO(raw)) as img_raw:
                img = ImageOps.exif_transpose(img_raw)
                meta["width"], meta["height"] = img.size
                meta["format"] = (img.format or "").lower() or "image"
                if max(img.size) > max_dim:
                    img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
                    meta["resized_width"], meta["resized_height"] = img.size

                has_alpha = img.mode in ("RGBA", "LA") or ("transparency" in img.info)
                out_buf = io.BytesIO()
                if has_alpha:
                    if img.mode != "RGBA":
                        img = img.convert("RGBA")
                    bg = Image.new("RGB", img.size, (255, 255, 255))
                    bg.paste(img, mask=img.split()[-1])
                    bg.save(out_buf, format="JPEG", quality=88, optimize=True)
                    out_mime = "image/jpeg"
                else:
                    if img.mode != "RGB":
                        img = img.convert("RGB")
                    img.save(out_buf, format="JPEG", quality=88, optimize=True)
                    out_mime = "image/jpeg"
                b64 = base64.b64encode(out_buf.getvalue()).decode("ascii")
                return f"data:{out_mime};base64,{b64}", meta
        except Exception:
            pass

    ext = os.path.splitext(file_name.lower())[1]
    fallback_mime = mime_type if (mime_type and mime_type.startswith("image/")) else {
        ".png": "image/png",
        ".gif": "image/gif",
        ".webp": "image/webp",
    }.get(ext, "image/jpeg")
    if len(raw) > 5 * 1024 * 1024:
        return None, meta
    return f"data:{fallback_mime};base64,{base64.b64encode(raw).decode('ascii')}", meta


def _inspect_mp4_metadata(raw: bytes) -> Dict[str, Any]:
    """Read basic MP4/MOV duration & resolution from ISO BMFF atoms in pure Python."""
    info: Dict[str, Any] = {}
    if len(raw) < 32:
        return info
    mvhd_idx = raw.find(b"mvhd")
    if mvhd_idx != -1 and mvhd_idx + 28 <= len(raw):
        try:
            version = raw[mvhd_idx + 4]
            if version == 0 and mvhd_idx + 24 <= len(raw):
                timescale, duration = struct.unpack(">II", raw[mvhd_idx + 16 : mvhd_idx + 24])
                if timescale > 0:
                    info["duration_sec"] = round(duration / timescale, 2)
            elif version == 1 and mvhd_idx + 36 <= len(raw):
                timescale, duration = struct.unpack(">IQ", raw[mvhd_idx + 24 : mvhd_idx + 36])
                if timescale > 0:
                    info["duration_sec"] = round(duration / timescale, 2)
        except Exception:
            pass
    tkhd_idx = raw.find(b"tkhd")
    if tkhd_idx != -1 and tkhd_idx + 88 <= len(raw):
        try:
            version = raw[tkhd_idx + 4]
            dim_off = tkhd_idx + (80 if version == 0 else 92)
            if dim_off + 8 <= len(raw):
                w_fixed, h_fixed = struct.unpack(">II", raw[dim_off : dim_off + 8])
                w, h = w_fixed >> 16, h_fixed >> 16
                if 16 <= w <= 8192 and 16 <= h <= 8192:
                    info["width"] = w
                    info["height"] = h
        except Exception:
            pass
    return info


def _extract_video_keyframes_ffmpeg(raw: bytes, ext: str, max_frames: int = 3) -> List[Dict[str, str]]:
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin or not raw:
        return []
    frames: List[Dict[str, str]] = []
    try:
        with tempfile.TemporaryDirectory() as tmp:
            vid_path = os.path.join(tmp, f"input{ext or '.mp4'}")
            out_pattern = os.path.join(tmp, "frame_%02d.jpg")
            with open(vid_path, "wb") as f:
                f.write(raw)
            subprocess.run(
                [
                    ffmpeg_bin,
                    "-y",
                    "-i",
                    vid_path,
                    "-vf",
                    "fps=0.5,scale='min(960,iw)':-2",
                    "-frames:v",
                    str(max_frames),
                    "-q:v",
                    "4",
                    out_pattern,
                ],
                capture_output=True,
                timeout=15,
                check=False,
            )
            for fname in sorted(os.listdir(tmp)):
                if not fname.startswith("frame_"):
                    continue
                with open(os.path.join(tmp, fname), "rb") as jf:
                    b64 = base64.b64encode(jf.read()).decode("ascii")
                frames.append({
                    "kind": "image",
                    "mime_type": "image/jpeg",
                    "data_url": f"data:image/jpeg;base64,{b64}",
                })
                if len(frames) >= max_frames:
                    break
    except Exception:
        return []
    return frames


def inspect_and_prepare_video(
    raw: bytes,
    file_name: str = "video.mp4",
    mime_type: Optional[str] = None,
    client_frames: Optional[List[str]] = None,
) -> Tuple[List[Dict[str, str]], Dict[str, Any]]:
    """Build video metadata + sampled JPEG keyframes and optional native video payload."""
    ext = os.path.splitext(file_name.lower())[1] or ".mp4"
    vid_mime = mime_type if (mime_type and mime_type.startswith("video/")) else {
        ".webm": "video/webm",
        ".mov": "video/quicktime",
        ".avi": "video/x-msvideo",
        ".mkv": "video/x-matroska",
    }.get(ext, "video/mp4")

    meta: Dict[str, Any] = {"format": ext.lstrip("."), "mime_type": vid_mime, "size_mb": round(len(raw) / (1024 * 1024), 2)}
    if ext in (".mp4", ".mov", ".m4v"):
        meta.update(_inspect_mp4_metadata(raw))

    media_items: List[Dict[str, str]] = []
    # Accept verified client-extracted JPEG/PNG keyframes first
    for cf in (client_frames or [])[:4]:
        if isinstance(cf, str) and cf.startswith("data:image/") and ";base64," in cf and len(cf) < 1_500_000:
            mime_hdr = cf.split(";")[0].split(":", 1)[1]
            media_items.append({"kind": "image", "mime_type": mime_hdr, "data_url": cf})

    if not media_items:
        media_items.extend(_extract_video_keyframes_ffmpeg(raw, ext, max_frames=3))

    meta["keyframe_count"] = len(media_items)
    if 0 < len(raw) <= MAX_NATIVE_VIDEO_BYTES:
        media_items.append({
            "kind": "video",
            "mime_type": vid_mime,
            "data_url": f"data:{vid_mime};base64,{base64.b64encode(raw).decode('ascii')}",
        })
        meta["native_video_attached"] = True
    else:
        meta["native_video_attached"] = False

    return media_items, meta


def process_uploaded_media(
    file_bytes: bytes,
    file_name: str,
    file_type: str = "file",
    mime_type: Optional[str] = None,
    client_frames: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """
    Extract text, container metadata, and multimodal AI payloads from any uploaded
    document, code file, spreadsheet, image, or video.
    """
    ext = os.path.splitext((file_name or "").lower())[1]
    norm_type = (file_type or "").lower().strip()
    if ext in IMAGE_EXTENSIONS or (mime_type or "").startswith("image/"):
        norm_type = "image"
    elif ext in VIDEO_EXTENSIONS or (mime_type or "").startswith("video/"):
        norm_type = "video"
    elif norm_type not in ("image", "video"):
        norm_type = "file"

    if norm_type == "image":
        data_url, meta = prepare_image_data_url(file_bytes, file_name, mime_type=mime_type)
        media_items = (
            [{"kind": "image", "mime_type": data_url.split(";")[0].split(":", 1)[1], "data_url": data_url}]
            if data_url
            else []
        )
        return {
            "attachment_type": "image",
            "extracted_text": "",
            "meta": meta,
            "media_items": media_items,
        }

    if norm_type == "video":
        media_items, meta = inspect_and_prepare_video(
            file_bytes,
            file_name=file_name,
            mime_type=mime_type,
            client_frames=client_frames,
        )
        return {
            "attachment_type": "video",
            "extracted_text": "",
            "meta": meta,
            "media_items": media_items,
        }

    # Document / Spreadsheet / Presentation / Code / Text
    extracted_text = ""
    meta: Dict[str, Any] = {"format": ext.lstrip(".") or "file", "size_bytes": len(file_bytes)}
    media_items: List[Dict[str, str]] = []

    try:
        if ext == ".pdf" or file_bytes.startswith(b"%PDF"):
            extracted_text, meta, media_items = _extract_pdf(file_bytes)
        elif ext == ".docx":
            extracted_text, meta = _extract_docx(file_bytes)
        elif ext == ".xlsx":
            extracted_text, meta = _extract_xlsx(file_bytes)
        elif ext == ".pptx":
            extracted_text, meta = _extract_pptx(file_bytes)
        elif ext in TEXT_CODE_EXTENSIONS or (mime_type or "").startswith("text/"):
            extracted_text = _decode_text_bytes(file_bytes)[:MAX_EXTRACTED_CHARS]
        else:
            # Best-effort printable text check for unknown extensions
            sample = file_bytes[:4096]
            if sample and b"\x00" not in sample:
                extracted_text = _decode_text_bytes(file_bytes)[:MAX_EXTRACTED_CHARS]
    except Exception as exc:
        meta["extraction_warning"] = str(exc)

    return {
        "attachment_type": "file",
        "extracted_text": extracted_text.strip(),
        "meta": meta,
        "media_items": media_items,
    }
