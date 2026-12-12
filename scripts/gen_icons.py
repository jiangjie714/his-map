#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
山河志 · 中国风图标生成器（v5 · 定稿）
构图：朱日当空 + 三层远山近水 + 朱文方印
技法：刃脊山形（非圆丘）、浓淡递进、宣纸纤维底、印泥斑驳
"""
import os, math, random
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageChops

ROOT = os.environ.get("ICON_ROOT", "/Users/jiejiang/Desktop/dev/Claude/his-map/jiangshan-map")
ICONS = os.path.join(ROOT, "assets", "icons")
SERIF = "/System/Library/Fonts/Supplemental/Songti.ttc"

PAPER = (245, 241, 232)
CREAM = (251, 246, 236)
INK_NEAR = (28, 23, 19)
INK_MID = (64, 56, 47)
INK_FAR = (148, 140, 128)
VERM = (183, 62, 40)
VERM_DEEP = (142, 41, 25)

S = 4  # 超采样


# ------------------------------------------------------------------ 纸
def noise(w, h, seed, cell, lo, hi):
    rnd = random.Random(seed)
    sw, sh = max(2, w // cell), max(2, h // cell)
    sm = Image.new("L", (sw, sh))
    px = sm.load()
    for y in range(sh):
        for x in range(sw):
            px[x, y] = rnd.randint(lo, hi)
    return sm.resize((w, h), Image.BICUBIC)


def paper_bg(w, h):
    bg = Image.new("RGB", (w, h), PAPER).convert("RGBA")
    # 纤维纹理：细密 + 轻微拉丝
    fib = noise(w, h, 5, 22, 104, 172)
    fib = fib.resize((w, int(h * 0.55)), Image.BICUBIC).resize((w, h), Image.BICUBIC)
    ov = Image.new("RGB", (w, h), (124, 114, 100)).convert("RGBA")
    ov.putalpha(fib.point(lambda v: max(0, int((v - 128) * 0.14))))
    bg = Image.alpha_composite(bg, ov)
    # 天光：左上偏亮，营造宣纸透光
    glow = Image.new("L", (w, h), 0)
    ImageDraw.Draw(glow).ellipse([-w * 0.15, -h * 0.35, w * 0.95, h * 0.75], fill=52)
    glow = glow.filter(ImageFilter.GaussianBlur(w * 0.18))
    return Image.composite(Image.new("RGB", (w, h), (255, 253, 246)).convert("RGBA"), bg, glow)


def serif(size):
    return ImageFont.truetype(SERIF, size, index=0)


# ------------------------------------------------------------------ 山
def ridge(f, x0, x1, n=420):
    return [(x0 + (x1 - x0) * i / n, f(x0 + (x1 - x0) * i / n)) for i in range(n + 1)]


def peak(t, freq, phase, sharp=2.6, skew=1.0):
    """刃脊峰：asin 取模得到三角波，峰尖谷缓；skew 让山峰左右不对称"""
    s = (t * freq + phase) / math.pi          # 周期内相位
    tri = abs(((s + skew * 0.15) % 2.0) - 1.0) # 0..1 三角波（峰=1）
    return tri ** sharp


def mountain_layer(img, W, H, f, bottom, color, alpha, blur):
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    d.polygon(ridge(f, -W * 0.05, W * 1.05) + [(W * 1.05, bottom), (-W * 0.05, bottom)],
              fill=color + (alpha,))
    if blur > 0:
        lay = lay.filter(ImageFilter.GaussianBlur(blur))
    return Image.alpha_composite(img, lay)


def draw_icon(size, maskable=False, simple=False):
    W = H = size * S
    img = paper_bg(W, H)
    k = 0.78 if maskable else 1.0
    cx = cy = W / 2

    def X(x):
        return cx + (x - 0.5) * W * k

    def Y(y):
        return cy + (y - 0.5) * H * k

    span = X(1.0) - X(0.0)

    def T(x):
        return (x - X(0)) / span

    # ---- 朱日（居中偏右，压在山后） ----
    sun = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sun)
    sc = (X(0.700), Y(0.352))
    sr = W * 0.104 * k
    # 手工做径向渐变：由外到内叠 26 环，越内越深
    steps = 26
    for i in range(steps):
        r = sr * (1 - i / steps)
        f_ = i / steps
        col = tuple(int(VERM[j] * (1 - f_) + VERM_DEEP[j] * f_) for j in range(3))
        sd.ellipse([sc[0] - r, sc[1] - r, sc[0] + r, sc[1] + r], fill=col + (255,))
    img = Image.alpha_composite(img, sun)

    # ---- 三层山：手绘轮廓（绝对坐标，归一化 0..1），刻意的峰-谷节奏 ----
    # 每层：[峰(高), 谷, 峰, 谷, ...] 交替，形成"高远"纵深
    def ridge_pts(spec, base_y):
        """spec: [(x, y, kind)] kind='P' 峰尖 / 'V' 谷底 / 'B' 坡点。
        自动补出 尖顶两侧的陡坡，让峰是尖的而不是圆肩。"""
        out = []
        for x, y, kind in spec:
            out.append((x, y))
        return out

    LAYERS = [
        # 远山：最阔最矮，雾里一层，峰位错开
        dict(c=INK_FAR, al=185, blur=0.0045, base=0.95,
             pts=[(0.00, 0.588), (0.050, 0.558),
                  (0.085, 0.530), (0.118, 0.514), (0.152, 0.538),
                  (0.225, 0.574),
                  (0.290, 0.544), (0.328, 0.518), (0.362, 0.498), (0.396, 0.522),
                  (0.462, 0.558),
                  (0.522, 0.530), (0.558, 0.506), (0.592, 0.486), (0.628, 0.512),
                  (0.692, 0.552),
                  (0.752, 0.526), (0.788, 0.504), (0.822, 0.488), (0.860, 0.516),
                  (0.928, 0.548), (1.00, 0.528)]),
        # 中山：双峰 0.205 / 0.660，比远山高一截
        dict(c=INK_MID, al=250, blur=0.0026, base=0.90,
             pts=[(0.00, 0.672), (0.045, 0.628), (0.090, 0.586),
                  (0.115, 0.564), (0.148, 0.534), (0.172, 0.512),
                  (0.186, 0.500), (0.200, 0.500), (0.228, 0.536),
                  (0.288, 0.578), (0.340, 0.608), (0.398, 0.628),
                  (0.455, 0.638), (0.508, 0.624), (0.556, 0.596),
                  (0.604, 0.562), (0.636, 0.534), (0.652, 0.516),
                  (0.665, 0.504), (0.679, 0.522), (0.708, 0.558),
                  (0.754, 0.596), (0.806, 0.624), (0.868, 0.644),
                  (0.932, 0.654), (1.00, 0.648)]),
        # 近山：主峰 0.585 在中央偏右，右侧再接一座矮峰；左侧长坡没入画外
        dict(c=INK_NEAR, al=255, blur=0.0016, base=1.58,
             pts=[(0.00, 0.660), (0.038, 0.700), (0.076, 0.738),
                  (0.114, 0.762), (0.152, 0.780), (0.192, 0.792),
                  (0.232, 0.796),
                  (0.272, 0.786), (0.312, 0.772), (0.352, 0.752),
                  (0.392, 0.726), (0.428, 0.700), (0.458, 0.676),
                  (0.490, 0.638), (0.506, 0.606), (0.518, 0.578),
                  (0.527, 0.560), (0.536, 0.584), (0.554, 0.622),
                  (0.578, 0.664), (0.606, 0.706),
                  (0.640, 0.762), (0.686, 0.800), (0.736, 0.830),
                  (0.790, 0.852), (0.848, 0.864), (0.906, 0.868),
                  (0.954, 0.864), (1.00, 0.858)]),
    ]

    for L in LAYERS:
        lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        d = ImageDraw.Draw(lay)
        poly = [(X(x), Y(y)) for x, y in L["pts"]]
        ext = 0.30 if maskable else 0.02
        poly = [(X(-ext), poly[0][1])] + poly + [(X(1 + ext), poly[-1][1]),
                                                 (X(1 + ext), Y(L["base"])), (X(-ext), Y(L["base"]))]
        d.polygon(poly, fill=L["c"] + (L["al"],))
        if L["blur"] > 0:
            lay = lay.filter(ImageFilter.GaussianBlur(W * L["blur"]))
        img = Image.alpha_composite(img, lay)

    # ---- 水波（三道，压在近山脚下的纸白处） ----
    wave = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    wd = ImageDraw.Draw(wave)
    for i, (yy, th, al) in enumerate([(0.948, 0.0115, 175), (0.982, 0.0085, 115)]):
        amp = 0.0115 * H * k * (1 - i * 0.18)
        pts = [(X(t / 240), Y(yy) + math.sin(t / 240 * math.pi * 2.6 + i * 1.2) * amp) for t in range(241)]
        wd.line(pts, fill=INK_MID + (al,), width=max(3, int(th * H)), joint="curve")
    img = Image.alpha_composite(img, wave.filter(ImageFilter.GaussianBlur(W * 0.0013)))

    if simple:
        return img

    # ---- 朱文方印（左上角，竖排三字，印面近方） ----
    sw_ = 0.132 * W * k          # 印面宽
    sh_ = sw_ * 1.70             # 三字竖排 → 略长于方
    sx_ = X(0.108) - sw_ / 2
    sy_ = Y(0.250) - sh_ / 2

    seal = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(seal).rectangle([sx_, sy_, sx_ + sw_, sy_ + sh_], fill=VERM + (255,))
    img = Image.alpha_composite(img, seal)

    txt = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    td = ImageDraw.Draw(txt)
    f = serif(int(sw_ * 0.78))
    pad = sh_ * 0.038
    cell = (sh_ - pad * 2) / 3.0
    for i, ch in enumerate("山河志"):
        bb = f.getbbox(ch)
        cw, chh = bb[2] - bb[0], bb[3] - bb[1]
        td.text((sx_ + sw_ / 2 - cw / 2 - bb[0],
                 sy_ + pad + i * cell + (cell - chh) / 2 - bb[1]), ch, font=f, fill=CREAM + (255,))
    img = Image.alpha_composite(img, txt.filter(ImageFilter.GaussianBlur(W * 0.0008)))

    # 印泥斑驳（只在印面内，低对比）
    holes = noise(W, H, 31, max(6, W // 110), 0, 255).point(lambda v: 110 if v > 206 else 0)
    holes = holes.filter(ImageFilter.GaussianBlur(W * 0.0012))
    m = Image.new("L", (W, H), 0)
    ImageDraw.Draw(m).rectangle([sx_, sy_, sx_ + sw_, sy_ + sh_], fill=255)
    img = Image.composite(Image.new("RGBA", (W, H), VERM + (0,)), img, ImageChops.multiply(holes, m))

    return img


def render(size, radius_ratio=0.225, round_corner=True):
    img = draw_icon(size, maskable=not round_corner)
    n = size
    if not round_corner:
        return img.resize((n, n), Image.LANCZOS).convert("RGB")
    m = Image.new("L", (size * 4, size * 4), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size * 4 - 1, size * 4 - 1],
                                        radius=int(size * 4 * radius_ratio), fill=255)
    m = m.resize((size, size), Image.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(img.resize((size, size), Image.LANCZOS), (0, 0), m)
    return canvas


def main():
    print("山河志 · 图标生成")
    jobs = [
        ("icon-512.png", 512, 0.225, True),
        ("icon-192.png", 192, 0.225, True),
        ("icon-512-maskable.png", 512, 0, False),
        ("apple-touch-icon.png", 180, 0.225, True),
    ]
    for name, sz, r, rc in jobs:
        render(sz, r, rc).save(os.path.join(ICONS, name), "PNG", optimize=True)
        print("  ✓", name)

    # favicon 小尺寸：去掉印章，保证 16/32 下仍可辨
    for sz in (16, 32):
        im = draw_icon(sz * 8, simple=True).resize((sz, sz), Image.LANCZOS)
        m = Image.new("L", (sz * 4, sz * 4), 0)
        ImageDraw.Draw(m).rounded_rectangle([0, 0, sz * 4 - 1, sz * 4 - 1], radius=int(sz * 4 * 0.20), fill=255)
        m = m.resize((sz, sz), Image.LANCZOS)
        canvas = Image.new("RGBA", (sz, sz), (0, 0, 0, 0))
        canvas.paste(im, (0, 0), m)
        canvas.save(os.path.join(ICONS, f"favicon-{sz}.png"), "PNG", optimize=True)
        print("  ✓", f"favicon-{sz}.png")


if __name__ == "__main__":
    main()
