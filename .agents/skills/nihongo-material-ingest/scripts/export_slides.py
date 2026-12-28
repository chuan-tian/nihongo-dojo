#!/usr/bin/env python3
"""Cross-platform 2D PPTX & PDF Slide Renderer for Nihongo Dojo.
Renders PPTX slides (TEXT_BOX, AUTO_SHAPE, PICTURE, LINE) using python-pptx + Pillow
with authentic Japanese fonts (Yu Gothic / Meiryo / Noto CJK fallback) and renders
PDF grammar handouts using PyMuPDF into crisp 1600px .webp cards.
"""
from __future__ import annotations

import io
import json
import math
import re
import shutil
import subprocess
from functools import lru_cache
from pathlib import Path
from xml.etree import ElementTree as ET

import pymupdf
from PIL import Image, ImageChops, ImageDraw, ImageFont
from pptx import Presentation
from pptx.enum.dml import MSO_COLOR_TYPE, MSO_FILL
from pptx.enum.shapes import MSO_SHAPE, MSO_SHAPE_TYPE
from pptx.enum.text import PP_ALIGN

from common import DATA_DIR, RAW_SLIDES_FILE, SLIDES_DIR, SOURCE_ROOT

POWERPNT_EXE = Path("/mnt/c/Program Files/Microsoft Office/root/Office16/POWERPNT.EXE")
POWERSHELL_EXE = Path("/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe")
WIN_TEMP_ROOT = Path("/mnt/c/Users/chuantian/AppData/Local/Temp/ndojo_ppt_batch")

FONT_CANDIDATES_REGULAR = [
    "/mnt/c/Windows/Fonts/YuGothM.ttc",
    "/mnt/c/Windows/Fonts/meiryo.ttc",
    "/mnt/c/Windows/Fonts/BIZ-UDGothicR.ttc",
    "/mnt/c/Windows/Fonts/msgothic.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
]
FONT_CANDIDATES_BOLD = [
    "/mnt/c/Windows/Fonts/YuGothB.ttc",
    "/mnt/c/Windows/Fonts/meiryob.ttc",
    "/mnt/c/Windows/Fonts/BIZ-UDGothicB.ttc",
    "/mnt/c/Windows/Fonts/msgothic.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
]

GRAMMAR_HANDOUT_PDFS = [
    "Beginner/PPT/てけい.pdf",
    "Beginner/PPT/年齢.pdf",
    "Intermediate/Textbook/とばたら.pdf",
    "Intermediate/Textbook/二重敬語など.pdf",
    "Intermediate/Textbook/他動詞・自動詞.pdf",
    "Intermediate/Textbook/自動詞・他動詞.pdf",
    "Intermediate/Textbook/尊敬語_261118_085110.pdf",
    "Intermediate/Textbook/敬語_261118_085020.pdf",
    "Intermediate/Textbook/謙譲語.pdf",
]


def _pick_font_file(bold: bool) -> str:
    for p in (FONT_CANDIDATES_BOLD if bold else FONT_CANDIDATES_REGULAR):
        if Path(p).exists():
            return p
    raise FileNotFoundError("No Japanese CJK font found")


@lru_cache(maxsize=128)
def get_font(px_size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    px = max(10, min(px_size, 200))
    return ImageFont.truetype(_pick_font_file(bold), px)


def parse_lesson_num(stem: str) -> int | None:
    m = re.match(r"^[Ll](\d+)", stem)
    if m:
        return int(m.group(1))
    m2 = re.search(r"(\d+)課", stem)
    if m2:
        return int(m2.group(1))
    return None


def slugify_deck(rel_path: str) -> str:
    p = Path(rel_path)
    level_prefix = "beg" if "Beginner" in p.parts else "int"
    clean = re.sub(r"[^\w\u3040-\u30ff\u3400-\u9fff\-]+", "_", p.stem.strip()).strip("_")
    return f"{level_prefix}_{clean}"


def resolve_color(color_format, default: tuple[int, int, int] = (20, 20, 20)) -> tuple[int, int, int]:
    try:
        if color_format is None or color_format.type is None:
            return default
        if color_format.type == MSO_COLOR_TYPE.RGB and color_format.rgb is not None:
            rgb = color_format.rgb
            return (rgb[0], rgb[1], rgb[2])
    except Exception:
        pass
    return default


def resolve_fill_rgb(fill) -> tuple[int, int, int] | None:
    try:
        if fill is None or fill.type != MSO_FILL.SOLID:
            return None
        return resolve_color(fill.fore_color, default=(240, 244, 248))
    except Exception:
        return None


def resolve_line_style(shape) -> tuple[tuple[int, int, int] | None, int]:
    try:
        ln = shape.line
        if ln is None:
            return None, 0
        if ln.fill is not None and ln.fill.type == MSO_FILL.BACKGROUND:
            return None, 0
        # Check XML for <a:noFill/> inside <p:spPr><a:ln>
        sp_pr = shape._element.find(".//{http://schemas.openxmlformats.org/drawingml/2006/main}ln")
        if sp_pr is not None:
            if sp_pr.find("{http://schemas.openxmlformats.org/drawingml/2006/main}noFill") is not None:
                return None, 0
        color = resolve_color(ln.color, default=(60, 90, 140))
        width_pt = ln.width.pt if ln.width else 1.5
        return color, max(1, int(round(width_pt * 1.6)))
    except Exception:
        return None, 0


def draw_auto_shape(draw: ImageDraw.ImageDraw, shape, x: int, y: int, w: int, h: int) -> None:
    if w <= 1 or h <= 1:
        return
    fill_rgb = resolve_fill_rgb(shape.fill)
    line_rgb, line_w = resolve_line_style(shape)

    # Check if shape has neither explicit solid fill nor explicit border XML
    sp_pr = shape._element.find("{http://schemas.openxmlformats.org/presentationml/2006/main}spPr")
    has_ln_xml = sp_pr is not None and sp_pr.find("{http://schemas.openxmlformats.org/drawingml/2006/main}ln") is not None
    if fill_rgb is None and not has_ln_xml:
        # PowerPoint default style fallback for auto shapes
        style_el = shape._element.find("{http://schemas.openxmlformats.org/presentationml/2006/main}style")
        if style_el is not None:
            line_rgb = (68, 114, 196)
            line_w = 2

    bbox = [x, y, x + w, y + h]
    try:
        st = shape.auto_shape_type
    except Exception:
        st = None

    if st in (MSO_SHAPE.OVAL,):
        draw.ellipse(bbox, fill=fill_rgb, outline=line_rgb, width=line_w)
    elif st in (MSO_SHAPE.RIGHT_ARROW, MSO_SHAPE.STRIPED_RIGHT_ARROW, MSO_SHAPE.NOTCHED_RIGHT_ARROW):
        head_x = x + int(w * 0.65)
        shaft_top = y + int(h * 0.25)
        shaft_bot = y + int(h * 0.75)
        pts = [
            (x, shaft_top),
            (head_x, shaft_top),
            (head_x, y),
            (x + w, y + h // 2),
            (head_x, y + h),
            (head_x, shaft_bot),
            (x, shaft_bot),
        ]
        draw.polygon(pts, fill=fill_rgb or (68, 114, 196), outline=line_rgb)
    elif st in (MSO_SHAPE.LEFT_ARROW,):
        head_x = x + int(w * 0.35)
        shaft_top = y + int(h * 0.25)
        shaft_bot = y + int(h * 0.75)
        pts = [
            (x + w, shaft_top),
            (head_x, shaft_top),
            (head_x, y),
            (x, y + h // 2),
            (head_x, y + h),
            (head_x, shaft_bot),
            (x + w, shaft_bot),
        ]
        draw.polygon(pts, fill=fill_rgb or (68, 114, 196), outline=line_rgb)
    elif st in (MSO_SHAPE.DOWN_ARROW,):
        head_y = y + int(h * 0.65)
        shaft_l = x + int(w * 0.25)
        shaft_r = x + int(w * 0.75)
        pts = [
            (shaft_l, y),
            (shaft_r, y),
            (shaft_r, head_y),
            (x + w, head_y),
            (x + w // 2, y + h),
            (x, head_y),
            (shaft_l, head_y),
        ]
        draw.polygon(pts, fill=fill_rgb or (68, 114, 196), outline=line_rgb)
    elif st in (MSO_SHAPE.UP_ARROW,):
        head_y = y + int(h * 0.35)
        shaft_l = x + int(w * 0.25)
        shaft_r = x + int(w * 0.75)
        pts = [
            (x + w // 2, y),
            (x + w, head_y),
            (shaft_r, head_y),
            (shaft_r, y + h),
            (shaft_l, y + h),
            (shaft_l, head_y),
            (x, head_y),
        ]
        draw.polygon(pts, fill=fill_rgb or (68, 114, 196), outline=line_rgb)
    elif st in (MSO_SHAPE.ROUNDED_RECTANGLE, MSO_SHAPE.ROUNDED_RECTANGULAR_CALLOUT):
        draw.rounded_rectangle(bbox, radius=min(18, min(w, h) // 4), fill=fill_rgb, outline=line_rgb, width=line_w)
    else:
        if fill_rgb is not None or line_rgb is not None:
            draw.rectangle(bbox, fill=fill_rgb, outline=line_rgb, width=line_w)


def draw_text_frame(
    draw: ImageDraw.ImageDraw,
    shape,
    x: int,
    y: int,
    w: int,
    h: int,
    pt_to_px: float,
    canvas_w: int,
) -> None:
    tf = shape.text_frame
    body_pr = shape._element.find(".//{http://schemas.openxmlformats.org/drawingml/2006/main}bodyPr")
    no_wrap = (body_pr is not None and body_pr.attrib.get("wrap") == "none") or (tf.word_wrap is False)

    pad_x = 6
    pad_y = 2
    max_w = max(80, w - pad_x * 2)
    cur_y = y + pad_y

    for para in tf.paragraphs:
        default_pt = para.font.size.pt if (para.font and para.font.size) else 28.0
        runs = list(para.runs)
        if not runs and para.text:
            font = get_font(int(round(default_pt * pt_to_px)), False)
            draw.text((x + pad_x, cur_y), para.text, fill=(20, 20, 20), font=font)
            cur_y += int(round(default_pt * pt_to_px * 1.24))
            continue

        styled_chars: list[tuple[str, ImageFont.FreeTypeFont, tuple[int, int, int], bool, int]] = []
        last_pt = default_pt
        for r in runs:
            if not r.text:
                continue
            pt = r.font.size.pt if r.font.size else last_pt
            last_pt = pt
            px = max(11, int(round(pt * pt_to_px)))
            bold = bool(r.font.bold)
            underline = bool(r.font.underline)
            color = resolve_color(r.font.color, default=(20, 20, 20))
            fnt = get_font(px, bold)
            for ch in r.text:
                styled_chars.append((ch, fnt, color, underline, px))

        if not styled_chars:
            cur_y += int(round(default_pt * pt_to_px * 0.5))
            continue

        # Respect PowerPoint wrap="none" (never wrap unless hitting actual slide right edge)
        if no_wrap:
            wrap_limit = max(int(max_w * 1.35), canvas_w - x - 12)
        else:
            wrap_limit = min(int(max_w * 1.18), canvas_w - x - 12)

        lines: list[list[tuple[str, ImageFont.FreeTypeFont, tuple[int, int, int], bool, int]]] = []
        curr_line: list[tuple[str, ImageFont.FreeTypeFont, tuple[int, int, int], bool, int]] = []
        curr_w = 0.0

        for item in styled_chars:
            ch, fnt, color, underline, px = item
            if ch == "\n":
                lines.append(curr_line)
                curr_line = []
                curr_w = 0.0
                continue
            cw = fnt.getlength(ch)
            if curr_line and (curr_w + cw > wrap_limit):
                lines.append(curr_line)
                curr_line = [item]
                curr_w = cw
            else:
                curr_line.append(item)
                curr_w += cw
        if curr_line:
            lines.append(curr_line)

        align = para.alignment
        for ln in lines:
            line_max_px = max((it[4] for it in ln), default=int(default_pt * pt_to_px))
            line_total_w = sum(it[1].getlength(it[0]) for it in ln)
            if align == PP_ALIGN.CENTER:
                cx = x + max(0, int((w - line_total_w) / 2))
            elif align == PP_ALIGN.RIGHT:
                cx = x + max(0, int(w - pad_x - line_total_w))
            else:
                cx = x + pad_x

            for ch, fnt, color, underline, px in ln:
                y_offset = cur_y + (line_max_px - px)
                draw.text((int(round(cx)), int(round(y_offset))), ch, fill=color, font=fnt)
                cw = fnt.getlength(ch)
                if underline:
                    uy = int(round(y_offset + px + 2))
                    draw.line([(int(round(cx)), uy), (int(round(cx + cw)), uy)], fill=color, width=2)
                cx += cw

            cur_y += int(round(line_max_px * 1.22))


def render_pptx_deck(pptx_path: Path, deck_slug: str, target_width: int = 1600) -> list[tuple[Path, str]]:
    prs = Presentation(str(pptx_path))
    sw = float(prs.slide_width or 12192000)
    sh = float(prs.slide_height or 6858000)
    pad_top = 28
    pad_side = 20
    inner_w = target_width - pad_side * 2
    inner_h = int(round(inner_w * (sh / sw)))
    target_height = inner_h + pad_top + 16
    scale_x = inner_w / sw
    scale_y = inner_h / sh
    # Match PowerPoint Japanese glyph advance metrics accurately
    pt_to_px = 12700.0 * scale_y * 0.86

    results: list[tuple[Path, str]] = []
    out_dir = SLIDES_DIR / deck_slug
    out_dir.mkdir(parents=True, exist_ok=True)

    for idx, slide in enumerate(prs.slides, start=1):
        bg_rgb = resolve_fill_rgb(slide.background.fill) or (255, 255, 255)
        canvas = Image.new("RGB", (target_width, target_height), bg_rgb)
        draw = ImageDraw.Draw(canvas)
        text_chunks: list[str] = []

        # Pass 1: Pictures & Background Shapes first so opaque white clipart margins never cover text!
        for shape in slide.shapes:
            x = pad_side + int(round((shape.left or 0) * scale_x))
            y = pad_top + int(round((shape.top or 0) * scale_y))
            w = int(round((shape.width or 0) * scale_x))
            h = int(round((shape.height or 0) * scale_y))
            if shape.shape_type == MSO_SHAPE_TYPE.PICTURE:
                try:
                    with Image.open(io.BytesIO(shape.image.blob)) as pim:
                        pim_rgba = pim.convert("RGBA")
                        if w > 1 and h > 1:
                            pim_rgba = pim_rgba.resize((w, h), Image.Resampling.LANCZOS)
                        # Multiply blend on white background so white clipart boxes don't mask neighboring shapes
                        patch_bg = Image.new("RGBA", pim_rgba.size, (*bg_rgb, 255))
                        patch_bg.alpha_composite(pim_rgba)
                        patch_rgb = patch_bg.convert("RGB")
                        # Crop safely within canvas
                        cx0, cy0 = max(0, x), max(0, y)
                        cx1, cy1 = min(target_width, x + patch_rgb.width), min(target_height, y + patch_rgb.height)
                        if cx1 > cx0 and cy1 > cy0:
                            sub_src = patch_rgb.crop((cx0 - x, cy0 - y, cx1 - x, cy1 - y))
                            sub_dst = canvas.crop((cx0, cy0, cx1, cy1))
                            canvas.paste(ImageChops.multiply(sub_dst, sub_src), (cx0, cy0))
                except Exception:
                    pass

        # Pass 2: AutoShapes, Connector Lines, and Crisp Typography on top
        draw = ImageDraw.Draw(canvas)
        for shape in slide.shapes:
            x = pad_side + int(round((shape.left or 0) * scale_x))
            y = pad_top + int(round((shape.top or 0) * scale_y))
            w = int(round((shape.width or 0) * scale_x))
            h = int(round((shape.height or 0) * scale_y))
            st = shape.shape_type

            if st == MSO_SHAPE_TYPE.LINE:
                # Shift line drawing by padding
                color, width = resolve_line_style(shape)
                color = color or (50, 50, 50)
                width = max(2, width)
                x1, y1, x2, y2 = x, y, x + w, y + h
                xfrm = shape._element.find(".//{http://schemas.openxmlformats.org/drawingml/2006/main}xfrm")
                if xfrm is not None:
                    if xfrm.attrib.get("flipH") == "1":
                        x1, x2 = x2, x1
                    if xfrm.attrib.get("flipV") == "1":
                        y1, y2 = y2, y1
                draw.line([(x1, y1), (x2, y2)], fill=color, width=width)
            elif st == MSO_SHAPE_TYPE.AUTO_SHAPE:
                draw_auto_shape(draw, shape, x, y, w, h)

            if shape.has_text_frame:
                txt = "\n".join(p.text.strip() for p in shape.text_frame.paragraphs if p.text.strip())
                if txt:
                    text_chunks.append(txt)
                    draw_text_frame(draw, shape, x, y, w, h, pt_to_px, target_width)

        webp_path = out_dir / f"slide_{idx:02d}.webp"
        canvas.save(webp_path, "WEBP", quality=86, method=4)
        results.append((webp_path, "\n".join(text_chunks)))

    return results


def extract_pptx_slide_texts(pptx_path: Path) -> list[str]:
    prs = Presentation(str(pptx_path))
    texts: list[str] = []
    for slide in prs.slides:
        chunks: list[str] = []
        for shape in slide.shapes:
            if shape.has_text_frame:
                t = "\n".join(p.text.strip() for p in shape.text_frame.paragraphs if p.text.strip())
                if t:
                    chunks.append(t)
        texts.append("\n".join(chunks))
    return texts


def wsl_to_win_path(p: Path) -> str:
    s = p.as_posix()
    if s.startswith("/mnt/") and len(s) > 6 and s[6] == "/":
        drive = s[5].upper()
        rest = s[7:].replace("/", "\\")
        return f"{drive}:\\{rest}"
    raise ValueError(f"Path {p} is not under /mnt/<drive>/")


def batch_export_pptx_via_powerpoint(pptx_jobs: list[tuple[Path, str]]) -> dict[str, list[tuple[Path, str]]]:
    """Exports all PPTX decks pixel-identically using real Microsoft PowerPoint COM automation."""
    shutil.rmtree(WIN_TEMP_ROOT, ignore_errors=True)
    WIN_TEMP_ROOT.mkdir(parents=True, exist_ok=True)

    manifest_items = []
    for idx, (pptx_path, deck_slug) in enumerate(pptx_jobs):
        out_sub = WIN_TEMP_ROOT / f"deck_{idx:03d}"
        out_sub.mkdir(parents=True, exist_ok=True)
        manifest_items.append(
            {
                "idx": idx,
                "slug": deck_slug,
                "in_path": wsl_to_win_path(pptx_path),
                "out_dir": wsl_to_win_path(out_sub),
            }
        )

    manifest_file = WIN_TEMP_ROOT / "jobs.json"
    manifest_file.write_text(json.dumps(manifest_items, ensure_ascii=False, indent=2), encoding="utf-8")
    win_manifest = wsl_to_win_path(manifest_file)

    ps_script = f"""
$ErrorActionPreference = "Stop"
$jobs = Get-Content -LiteralPath '{win_manifest}' -Encoding UTF8 | ConvertFrom-Json
$app = New-Object -ComObject PowerPoint.Application
$app.AutomationSecurity = 3
try {{
    foreach ($j in $jobs) {{
        $pres = $app.Presentations.Open($j.in_path, $true, $false, $false)
        try {{
            $sw = [double]$pres.PageSetup.SlideWidth
            $sh = [double]$pres.PageSetup.SlideHeight
            $w = 1920
            $h = [int][math]::Round(1920.0 * $sh / $sw)
            $pres.Export($j.out_dir, "PNG", $w, $h)
        }} finally {{
            $pres.Close()
        }}
    }}
}} finally {{
    $app.Quit()
}}
Write-Output "BATCH_PPT_OK"
"""
    proc = subprocess.run(
        [str(POWERSHELL_EXE), "-NoProfile", "-NonInteractive", "-Command", ps_script],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        timeout=300,
    )
    if proc.returncode != 0 or "BATCH_PPT_OK" not in proc.stdout:
        raise RuntimeError(f"PowerPoint COM export failed (rc={proc.returncode}): {proc.stderr}\n{proc.stdout}")

    exported: dict[str, list[tuple[Path, str]]] = {}
    for idx, (pptx_path, deck_slug) in enumerate(pptx_jobs):
        raw_texts = extract_pptx_slide_texts(pptx_path)
        png_dir = WIN_TEMP_ROOT / f"deck_{idx:03d}"
        pngs = sorted(
            png_dir.glob("*.PNG"),
            key=lambda f: int(re.search(r"(\d+)", f.stem).group(1)) if re.search(r"(\d+)", f.stem) else 0,
        )
        if not pngs:
            pngs = sorted(
                png_dir.glob("*.png"),
                key=lambda f: int(re.search(r"(\d+)", f.stem).group(1)) if re.search(r"(\d+)", f.stem) else 0,
            )
        out_dir = SLIDES_DIR / deck_slug
        out_dir.mkdir(parents=True, exist_ok=True)
        deck_results: list[tuple[Path, str]] = []
        for s_idx, png_file in enumerate(pngs, start=1):
            webp_path = out_dir / f"slide_{s_idx:02d}.webp"
            with Image.open(png_file) as im:
                im.convert("RGB").save(webp_path, "WEBP", quality=88, method=4)
            txt = raw_texts[s_idx - 1] if s_idx - 1 < len(raw_texts) else ""
            deck_results.append((webp_path, txt))
        exported[deck_slug] = deck_results

    shutil.rmtree(WIN_TEMP_ROOT, ignore_errors=True)
    return exported


def export_pdf_handout(pdf_path: Path, deck_slug: str) -> list[tuple[Path, str]]:
    doc = pymupdf.open(str(pdf_path))
    results: list[tuple[Path, str]] = []
    out_dir = SLIDES_DIR / deck_slug
    out_dir.mkdir(parents=True, exist_ok=True)
    for idx, page in enumerate(doc, start=1):
        pix = page.get_pixmap(dpi=200, alpha=False)
        webp = out_dir / f"page_{idx:02d}.webp"
        with Image.frombytes("RGB", (pix.width, pix.height), pix.samples) as im:
            if im.width > 1920:
                ratio = 1920 / im.width
                im = im.resize((1920, int(im.height * ratio)), Image.Resampling.LANCZOS)
            im.save(webp, "WEBP", quality=88, method=4)
        text = page.get_text("text").strip()
        results.append((webp, text))
    doc.close()
    return results


def main() -> None:
    SLIDES_DIR.mkdir(parents=True, exist_ok=True)
    RAW_SLIDES_FILE.parent.mkdir(parents=True, exist_ok=True)

    pptx_files = sorted(
        list((SOURCE_ROOT / "Beginner" / "PPT").glob("*.pptx"))
        + list((SOURCE_ROOT / "Intermediate" / "PPT").glob("*.pptx"))
    )

    records: list[dict] = []
    pptx_jobs = [(p, slugify_deck(p.relative_to(SOURCE_ROOT).as_posix())) for p in pptx_files]
    ppt_batch: dict[str, list[tuple[Path, str]]] | None = None

    if POWERPNT_EXE.exists() and POWERSHELL_EXE.exists():
        print(f"Exporting {len(pptx_files)} PPTX decks pixel-identically via Microsoft PowerPoint...")
        ppt_batch = batch_export_pptx_via_powerpoint(pptx_jobs)
    else:
        print(f"Rendering {len(pptx_files)} PPTX decks via fallback 2D Pillow canvas...")

    for pptx_path, deck_slug in pptx_jobs:
        rel = pptx_path.relative_to(SOURCE_ROOT).as_posix()
        level = "beginner" if "Beginner" in rel else "intermediate"
        lesson = parse_lesson_num(pptx_path.stem)
        slides = ppt_batch[deck_slug] if ppt_batch is not None else render_pptx_deck(pptx_path, deck_slug)
        for i, (webp, raw_txt) in enumerate(slides, start=1):
            records.append(
                {
                    "id": f"ppt-{deck_slug}-s{i:02d}",
                    "deck_slug": deck_slug,
                    "lesson": lesson,
                    "level": level,
                    "category": "lesson_ppt",
                    "deck_name": pptx_path.stem,
                    "image_path": webp.relative_to(DATA_DIR).as_posix(),
                    "raw_text": raw_txt,
                    "source_file": rel,
                    "page_or_slide": i,
                }
            )

    print(f"Rendering {len(GRAMMAR_HANDOUT_PDFS)} grammar handout PDFs via PyMuPDF...")
    for rel_pdf in GRAMMAR_HANDOUT_PDFS:
        pdf_path = SOURCE_ROOT / rel_pdf
        if not pdf_path.exists():
            continue
        deck_slug = slugify_deck(rel_pdf)
        level = "beginner" if "Beginner" in rel_pdf else "intermediate"
        lesson = parse_lesson_num(pdf_path.stem)
        pages = export_pdf_handout(pdf_path, deck_slug)
        for i, (webp, raw_txt) in enumerate(pages, start=1):
            records.append(
                {
                    "id": f"pdf-{deck_slug}-p{i:02d}",
                    "deck_slug": deck_slug,
                    "lesson": lesson,
                    "level": level,
                    "category": "grammar_handout",
                    "deck_name": pdf_path.stem,
                    "image_path": webp.relative_to(DATA_DIR).as_posix(),
                    "raw_text": raw_txt,
                    "source_file": rel_pdf,
                    "page_or_slide": i,
                }
            )

    RAW_SLIDES_FILE.write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Done! Rendered {len(records)} slide/handout WebP cards -> {RAW_SLIDES_FILE}")


if __name__ == "__main__":
    main()
