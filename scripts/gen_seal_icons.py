#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
山河志 · 印章图标生成器
================================================================
源图：Design/单色去水印版.png（朱文方印，山峦 + 河流）
输出：favicon 全尺寸 + PWA 图标 + 反白版

处理要点
--------
1. 朱色掩膜分离印面，天然滤掉右下角的 AI 水印（水印是浅灰，不满足 R>>G,B）
2. 掩膜内取中位色作为印泥色，避免把原图纯红照搬
3. 掩膜做 1 像素级轻微羽化，保留拓印边缘的毛涩感，同时保证缩放不锯齿
4. 按掩膜真实外边界做正方形裁切并统一留边，各尺寸构图一致
5. 小尺寸（16/32）反色为深墨底上的朱色 —— 浅色浏览器标签栏下
   大面积白色会让印章消失，深墨底才有轮廓
"""
import os
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.environ.get("ICON_ROOT", "/Users/jiejiang/Desktop/dev/Claude/his-map/jiangshan-map")
SRC_SEAL = os.environ.get("SEAL_SRC", "/Users/jiejiang/Downloads/单色去水印版.png")
SRC_REVERSE = os.environ.get("SEAL_SRC_REV", "/Users/jiejiang/Downloads/反白去水印版.png")

ICONS = os.path.join(ROOT, "assets", "icons")
DESIGN = os.path.join(ROOT, "assets", "design")

PAPER = (245, 241, 232)
INK = (26, 22, 19)
VERM = (184, 67, 44)


# ----------------------------------------------------------------- 核心
def extract_seal(path, pad_ratio=0.055):
    """从朱色印图提取 alpha 掩膜 + 印泥色，返回 (RGBA印面, 归一化矩形)"""
    im = Image.open(path).convert("RGB")
    a = np.asarray(im).astype(np.int16)
    h, w, _ = a.shape

    # 朱色判定：R 明显高于 G、B，且足够亮
    r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    mask = (r - g > 40) & (r - b > 40) & (r > 80)

    ys, xs = np.nonzero(mask)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()

    # 正方形裁切（以较长边为准，居中）
    cw, ch = x1 - x0 + 1, y1 - y0 + 1
    side = max(cw, ch)
    align = int(side * pad_ratio)
    side_pad = side + align * 2
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    left, top = cx - side_pad // 2, cy - side_pad // 2
    box = (left, top, left + side_pad, top + side_pad)

    # 掩膜 → 图像（越界补 0）
    m = Image.fromarray((mask * 255).astype(np.uint8), "L")
    canvas = Image.new("L", (w, h), 0)
    canvas.paste(m, (0, 0))
    m = canvas.crop(box)

    # 印泥色：掩膜内像素的中位色
    ink_px = a[mask]
    ink = tuple(int(v) for v in np.median(ink_px, axis=0))
    # 略微加深，印泥比屏幕纯色更沉
    ink = tuple(max(0, int(c * 0.94)) for c in ink)

    # 1px 级羽化：保留拓印毛边，同时抗锯齿
    m = m.filter(ImageFilter.GaussianBlur(m.width / 1100.0))

    rgba = Image.new("RGBA", m.size, ink + (0,))
    rgba.putalpha(m)
    return rgba, ink


def on_paper(seal, size, bg=PAPER, radius_ratio=0.20, pad_ratio=0.055, square=False):
    """把印面居中放在宣纸上，圆角裁切"""
    n = size * 4
    canvas = Image.new("RGBA", (n, n), bg + (255,))
    inner = int(n * (1 - pad_ratio * 2))
    s = seal.resize((inner, inner), Image.LANCZOS)
    off = (n - inner) // 2
    canvas.paste(s, (off, off), s)

    if square:
        return canvas.resize((size, size), Image.LANCZOS).convert("RGB")
    mk = Image.new("L", (n, n), 0)
    from PIL import ImageDraw
    ImageDraw.Draw(mk).rounded_rectangle([0, 0, n - 1, n - 1], radius=int(n * radius_ratio), fill=255)
    mk = mk.resize((size, size), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(canvas.resize((size, size), Image.LANCZOS), (0, 0), mk)
    return out


def invert_for_small(seal, ink, size, pad_ratio=0.045):
    """小尺寸反色：深墨底 + 朱色印面，保证在浅色标签栏有轮廓"""
    n = size * 8
    canvas = Image.new("RGBA", (n, n), INK + (255,))
    inner = int(n * (1 - pad_ratio * 2))
    s = seal.resize((inner, inner), Image.LANCZOS)
    # alpha 掩膜 → 朱色填充
    verm = Image.new("RGBA", s.size, VERM + (0,))
    verm.putalpha(s.split()[3])
    off = (n - inner) // 2
    canvas.paste(verm, (off, off), verm)

    from PIL import ImageDraw
    mk = Image.new("L", (n, n), 0)
    ImageDraw.Draw(mk).rounded_rectangle([0, 0, n - 1, n - 1], radius=int(n * 0.20), fill=255)
    mk = mk.resize((size, size), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(canvas.resize((size, size), Image.LANCZOS), (0, 0), mk)
    return out


def main():
    print("山河志 · 印章图标生成")
    os.makedirs(ICONS, exist_ok=True)
    os.makedirs(DESIGN, exist_ok=True)

    seal, ink = extract_seal(SRC_SEAL)
    print(f"  印泥色 {ink}  印面 {seal.size}")

    # 主图标
    jobs = [
        ("icon-512.png", 512, 0.20, False, 0.055),
        ("icon-192.png", 192, 0.20, False, 0.055),
        ("icon-512-maskable.png", 512, 0.0, True, 0.135),   # 安全区内缩更多
        ("apple-touch-icon.png", 180, 0.20, False, 0.075),
    ]
    for name, sz, rad, sq, pad in jobs:
        on_paper(seal, sz, radius_ratio=rad, pad_ratio=pad, square=sq).save(
            os.path.join(ICONS, name), "PNG", optimize=True)
        print("  ✓", name)

    # favicon —— 三种尺寸全部走深墨底朱印
    # 实测：浅底方案在 32px 起边框与山形即糊成一片；深墨底到 16px 仍可辨轮廓
    for sz in (16, 32, 48):
        invert_for_small(seal, ink, sz, pad_ratio=0.045).save(
            os.path.join(ICONS, f"favicon-{sz}.png"), "PNG", optimize=True)
        print("  ✓", f"favicon-{sz}.png")

    # 浅底版另存，供需要「纸上印章」质感的场景（OG 图、分享卡）取用
    on_paper(seal, 512, radius_ratio=0, pad_ratio=0.05, square=True).save(
        os.path.join(ICONS, "seal-on-paper-512.png"), "PNG", optimize=True)
    print("  ✓ seal-on-paper-512.png")

    # 反白版（深色环境 / 深色主题）
    rev = Image.open(SRC_REVERSE).convert("RGB")
    rev.save(os.path.join(ICONS, "seal-reverse.png"), "PNG", optimize=True)
    print("  ✓ seal-reverse.png")

    # 设计源文件归档
    seal.save(os.path.join(DESIGN, "seal-alpha.png"), "PNG", optimize=True)
    print("  ✓ design/seal-alpha.png")


if __name__ == "__main__":
    main()
