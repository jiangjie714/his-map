#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
山河志 · 印章 SVG 生成器（轮廓描摹）
================================================================
把 assets/design/seal-source-mono.png 描摹成 favicon.svg。

为什么不用手绘 SVG：手绘版凭印象画山，比例与原印差得远
（原印是「朱色实心大块 + 留白细线」，手绘容易画成细线勾边）。
轮廓描摹能 100% 还原山峦走势、河谷弯折、水波间距，
连右下角边框的飞白断口都保留。

依赖：opencv-python、numpy

用法：
    python3 scripts/gen_seal_svg.py
"""
import os
import numpy as np
import cv2
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "assets", "design", "seal-source-mono.png")
OUT = os.path.join(ROOT, "assets", "favicon.svg")

VERM = "#b8432c"
INK_BG = "#1b1613"
TRACE_SIZE = 256      # 描摹分辨率
EPS = 0.6             # 多边形简化容差（像素）
MIN_AREA = 12         # 过滤噪点碎屑
PAD = 4.6             # 图标内边距


def main():
    im = Image.open(SRC).convert("RGB")
    a = np.asarray(im).astype(np.int16)
    r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    # 朱色判定：天然滤掉右下角的浅灰水印
    mask = ((r - g > 40) & (r - b > 40) & (r > 80)).astype(np.uint8) * 255

    ys, xs = np.nonzero(mask)
    crop = mask[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = crop.shape

    s = TRACE_SIZE / max(w, h)
    small = cv2.resize(crop, (int(w * s), int(h * s)), interpolation=cv2.INTER_AREA)
    _, binimg = cv2.threshold(small, 127, 255, cv2.THRESH_BINARY)

    cnts, _ = cv2.findContours(binimg, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)

    scale = (64 - PAD * 2) / TRACE_SIZE
    segs = []
    for c in cnts:
        if cv2.contourArea(c) < MIN_AREA:
            continue
        ap = cv2.approxPolyDP(c, EPS, True)
        if len(ap) < 3:
            continue
        frag = []
        for i, (x, y) in enumerate(ap.reshape(-1, 2).astype(float)):
            frag.append(("%s%.2f %.2f" % ("M" if i == 0 else "L",
                                          x * scale + PAD, y * scale + PAD)))
        segs.append(" ".join(frag) + " Z")

    d = " ".join(segs)

    svg = f'''<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
  <!--
    山河志 · 印章图标（矢量版，浏览器标签页优先加载）
    由 assets/design/seal-source-mono.png 轮廓描摹生成，形态与原印一致。
    重新生成：python3 scripts/gen_seal_svg.py
    深墨底而非宣纸底：深墨底到 16px 仍可辨轮廓，
    宣纸底版到 32px 边框与山形已糊成一片。
  -->
  <defs>
    <clipPath id="card">
      <rect x="0" y="0" width="64" height="64" rx="12.8"/>
    </clipPath>
  </defs>
  <g clip-path="url(#card)">
    <rect width="64" height="64" fill="{INK_BG}"/>
    <path fill="{VERM}" fill-rule="evenodd" d="{d}"/>
  </g>
</svg>
'''
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(svg)
    print(f"gen_seal_svg: wrote {OUT} ({len(svg)} bytes, {len(segs)} paths)")


if __name__ == "__main__":
    main()
