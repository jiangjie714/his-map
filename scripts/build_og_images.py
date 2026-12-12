#!/usr/bin/env python3
"""Generate per-topic social preview cards (1200x630 JPEG) for Chronicles of the Land.

Social crawlers (WeChat / X / Zhihu / Google) do not execute JavaScript, so each
static topic monograph needs its own pre-rendered og:image. The cards reuse the
site's parchment palette and a faint map watermark from assets/og_preview.png.

Usage:
    python3 scripts/build_og_images.py            # write assets/og/topics/*.jpg
    python3 scripts/build_og_images.py --check    # verify every generated page has a card

Requires Pillow (pip3 install Pillow) and a CJK-capable system font. Missing
fonts fall back to the bundled DejaVu font (CJK text will be tofu, so install a
CJK font before publishing).
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "assets" / "og" / "topics"
BASE_IMAGE = ROOT / "assets" / "og_preview.png"
W, H = 1200, 630
# Host printed on the cards; override via env when deploying under a new domain.
OG_URL_HOST = (
    os.environ.get("JIANGSHAN_BASE_URL", "https://map.c2b3.cc.cd")
    .rstrip("/")
    .removeprefix("https://")
    .removeprefix("http://")
)
PARCHMENT = (243, 238, 228, 255)
INK = (45, 38, 28, 255)
MUTED = (105, 93, 74, 255)
SEAL = (181, 69, 47, 255)
BORDER = (176, 158, 122, 255)


def load_brand() -> dict:
    """读取 brand.config.js（UMD，Node 可 require），让卡片文字跟随换名。

    用 node 子进程求值可避免在 Python 里重复维护一份站名。
    """
    js = (
        "const b=require(" + json.dumps(str(ROOT / "brand.config.js")) + ");"
        "process.stdout.write(JSON.stringify({"
        "zh:b.name.zh,en:b.name.en,sealZh:b.seal.zh,sealEn:b.seal.en,brand:b}));"
    )
    try:
        out = subprocess.run(
            ["node", "-e", js], capture_output=True, text=True, check=True, timeout=20
        )
        return json.loads(out.stdout)
    except Exception as exc:  # noqa: BLE001 - 构建期降级，不应中断出图
        print(f"  ! 读取 brand.config.js 失败，沿用默认站名: {exc}")
        return {"zh": "山河志", "en": "Chronicles of the Land", "sealZh": "山河志", "sealEn": "山河"}


BRAND = load_brand()
# 卡片眉题：中文站名 + 英文站名大写
KICKER = f"{BRAND['zh']}  ·  {BRAND['en'].upper()}"
# 右下角印章取站名首字（圆形印章单字最清晰）
SEAL_CHAR_W = BRAND["sealZh"][:1]

FONT_CANDIDATES = [
    "/System/Library/Fonts/Hiragino Sans GB.ttc",
    "/System/Library/Fonts/STHeiti Medium.ttc",
    "/System/Library/Fonts/PingFang.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
]


_FONT_CACHE = {}


def load_font(size: int):
    if size not in _FONT_CACHE:
        # PIL is imported lazily so `python3 build_og_images.py --check` works in CI
        # without Pillow installed; only the generation path reaches this helper.
        from PIL import ImageFont
        font = None
        for path in FONT_CANDIDATES:
            if os.path.exists(path):
                font = ImageFont.truetype(path, size)
                break
        _FONT_CACHE[size] = font or ImageFont.load_default()
    return _FONT_CACHE[size]


def import_pil():
    try:
        from PIL import Image, ImageDraw, ImageFont
    except ImportError:
        sys.exit("Pillow is required to generate cards: pip3 install Pillow")
    return Image, ImageDraw, ImageFont


def load_manifest() -> list[dict]:
    script = (
        "const {generateAllOutputs}=require('./scripts/build_seo_topics');"
        "process.stdout.write(JSON.stringify(generateAllOutputs().allTopicPages.map(p=>({"
        "filename:p.filename,meta:p.meta||{}}))));"
    )
    raw = subprocess.check_output(["node", "-e", script], cwd=str(ROOT))
    return json.loads(raw)


def wrap_cjk(text: str, font, draw, max_width: int, max_lines: int) -> list[str]:
    text = " ".join(str(text or "").split())
    if not text:
        return []
    lines: list[str] = []
    cur = ""
    for ch in text:
        trial = cur + ch
        if cur and draw.textlength(trial, font=font) > max_width:
            lines.append(cur)
            cur = ch
            if len(lines) == max_lines:
                break
        else:
            cur = trial
    if cur and len(lines) < max_lines:
        lines.append(cur)
    if len(lines) == max_lines and draw.textlength(lines[-1], font=font) > 0:
        last = lines[-1]
        while len(last) > 1 and draw.textlength(last + "…", font=font) > max_width:
            last = last[:-1]
        lines[-1] = last.rstrip("，。、；：") + "…"
    return lines


def category_of(slug: str) -> str:
    if slug.startswith("person-"):
        return "历史人物志 · PERSON"
    if slug.startswith("place-"):
        return "名城雄关志 · PLACE"
    if slug.startswith("journey-"):
        return "行迹路线 · JOURNEY"
    if slug.startswith("story-"):
        return "事件沙盘 · STORY"
    if slug.startswith("battle-"):
        return "古战场 · BATTLE"
    if slug in {"index", "persons", "places", "about", "about-en", "embed", "embed-en"}:
        return "专题图志总览 · INDEX"
    return "历代疆域志 · DYNASTY"


def render_card(entry: dict, watermark, pil) -> Image.Image:
    Image, ImageDraw, ImageFont = pil
    slug = Path(entry["filename"]).stem
    meta = entry.get("meta") or {}
    title = meta.get("titleZh") or meta.get("title") or slug
    summary = meta.get("summaryZh") or meta.get("descZh") or meta.get("description") or ""

    img = Image.new("RGBA", (W, H), PARCHMENT)
    if watermark is not None:
        wm = watermark.convert("RGBA")
        wm = wm.crop((0, 80, 850, 520)).resize((W, H))
        wm.putalpha(wm.getchannel("A").point(lambda a: int(a * 0.1)))
        img.alpha_composite(wm)

    d = ImageDraw.Draw(img)
    f_kicker = load_font(24)
    f_cat = load_font(22)
    f_title = load_font(62)
    f_body = load_font(28)
    f_url = load_font(22)

    d.rectangle([18, 18, W - 18, H - 18], outline=BORDER, width=2)
    d.rectangle([18, 18, 28, H - 18], fill=SEAL)

    d.text((64, 52), KICKER, font=f_kicker, fill=SEAL)
    d.text((64, 96), category_of(slug), font=f_cat, fill=MUTED)

    ty = 152
    for line in wrap_cjk(title, f_title, d, W - 150, 2):
        d.text((64, ty), line, font=f_title, fill=INK)
        ty += 76

    by = max(ty + 18, 330)
    for line in wrap_cjk(summary, f_body, d, W - 150, 3):
        d.text((64, by), line, font=f_body, fill=MUTED)
        by += 42

    d.line([(64, H - 78), (W - 64, H - 78)], fill=BORDER, width=1)
    d.text(
        (64, H - 62),
        f"{OG_URL_HOST}/topics/{slug}.html",
        font=f_url,
        fill=MUTED,
    )

    seal_r = 40
    sx, sy = W - 92, H - 76
    d.ellipse([sx - seal_r, sy - seal_r, sx + seal_r, sy + seal_r], fill=SEAL)
    d.text((sx - 14, sy - 24), SEAL_CHAR_W, font=load_font(38), fill=PARCHMENT)
    return img.convert("RGB")


def main() -> int:
    check_only = "--check" in sys.argv
    entries = load_manifest()
    if check_only:
        missing = [e["filename"] for e in entries if not (OUT_DIR / (Path(e["filename"]).stem + ".jpg")).exists()]
        if missing:
            print(f"✗ Missing {len(missing)} OG cards, e.g. {missing[:5]}")
            return 1
        print(f"✓ All {len(entries)} topic OG cards present")
        return 0

    pil = import_pil()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    watermark = pil[0].open(BASE_IMAGE) if BASE_IMAGE.exists() else None
    for entry in entries:
        out = OUT_DIR / (Path(entry["filename"]).stem + ".jpg")
        render_card(entry, watermark, pil).save(out, "JPEG", quality=82, optimize=True, progressive=True)
    print(f"✓ Generated {len(entries)} OG cards in {OUT_DIR.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
