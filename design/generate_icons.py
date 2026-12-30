#!/usr/bin/env python3
"""Генератор иконок OpenWrt Dashboard.

Рисует тёмную squircle-иконку с бирюзово-синим Wi-Fi и роутером.
Запуск из корня проекта:

    python design/generate_icons.py

Обновляет mobile/assets/icon.png, android-icon-{foreground,background,
monochrome}.png, favicon.png, splash-icon.png и artifacts/icon-preview.png.
"""
from __future__ import annotations

import math
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "mobile", "assets")
ARTIFACTS = os.path.join(ROOT, "artifacts")

BASE = 1024
SS = 3  # supersampling для гладких краёв
N = BASE * SS
SYMBOL_CY = 574.5  # центр исходного символа по Y (в координатах 1024)

WIFI_CY = 650.0
WIFI_RADII = (150.0, 245.0, 340.0)
WIFI_STROKE = 62.0
WIFI_DOT_RADIUS = 48.0
WIFI_TOP = np.array([127, 246, 216], dtype=np.float32)  # mint
WIFI_BOTTOM = np.array([73, 178, 255], dtype=np.float32)  # cyan-blue

ROUTER_BODY = (17, 36, 51, 255)
ROUTER_BORDER = (104, 205, 208, 115)
ANTENNA = (58, 92, 112, 255)
LEDS = ((89, 226, 189, 255), (121, 186, 255, 255), (255, 204, 102, 255))
LED_XS = (428.0, 512.0, 596.0)
LED_Y = 812.0
LED_RADIUS = 11.0


def mapper(scale: float, cx: float = 512.0, cy: float = 512.0):
    """Переводит координаты символа (1024) в координаты холста N."""
    def point(x: float, y: float) -> tuple[float, float]:
        return (
            (cx + (x - 512.0) * scale) * SS,
            (cy + (y - SYMBOL_CY) * scale) * SS,
        )

    def length(value: float) -> float:
        return value * scale * SS

    return point, length


def rounded_cap(draw: ImageDraw.ImageDraw, x: float, y: float, radius: float, fill) -> None:
    draw.ellipse([x - radius, y - radius, x + radius, y + radius], fill=fill)


def wifi_mask_n(scale: float, cx: float = 512.0, cy: float = 512.0) -> Image.Image:
    mask = Image.new("L", (N, N), 0)
    draw = ImageDraw.Draw(mask)
    point, length = mapper(scale, cx, cy)
    stroke = length(WIFI_STROKE)
    for radius in WIFI_RADII:
        left, top = point(512.0 - radius, WIFI_CY - radius)
        right, bottom = point(512.0 + radius, WIFI_CY + radius)
        draw.arc([left, top, right, bottom], 225, 315, fill=255, width=int(round(stroke)))
        for angle in (225, 315):
            ex = 512.0 + radius * math.cos(math.radians(angle))
            ey = WIFI_CY + radius * math.sin(math.radians(angle))
            px, py = point(ex, ey)
            rounded_cap(draw, px, py, stroke / 2.0, 255)
    px, py = point(512.0, WIFI_CY)
    radius = length(WIFI_DOT_RADIUS)
    draw.ellipse([px - radius, py - radius, px + radius, py + radius], fill=255)
    return mask


def router_layer_n(scale: float, cx: float = 512.0, cy: float = 512.0) -> Image.Image:
    layer = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    point, length = mapper(scale, cx, cy)

    # Антенны
    ant_w = int(round(length(12.0)))
    for ax in (344.0, 680.0):
        x0, y0 = point(ax, 770.0)
        x1, y1 = point(ax, 704.0)
        draw.line([(x0, y0), (x1, y1)], fill=ANTENNA, width=ant_w)
        rounded_cap(draw, x0, y0, ant_w / 2.0, ANTENNA)
        rounded_cap(draw, x1, y1, ant_w / 2.0, ANTENNA)

    # Корпус роутера
    x0, y0 = point(300.0, 760.0)
    x1, y1 = point(724.0, 860.0)
    radius = length(36.0)
    draw.rounded_rectangle([x0, y0, x1, y1], radius=radius, fill=ROUTER_BODY)
    draw.rounded_rectangle(
        [x0, y0, x1, y1],
        radius=radius,
        outline=ROUTER_BORDER,
        width=max(2, int(round(length(5.0)))),
    )

    # Светодиоды
    led_r = length(LED_RADIUS)
    for lx, color in zip(LED_XS, LEDS):
        px, py = point(lx, LED_Y)
        draw.ellipse([px - led_r, py - led_r, px + led_r, py + led_r], fill=color)
    return layer


def downsample_rgba(layer: Image.Image) -> Image.Image:
    return layer.resize((BASE, BASE), Image.LANCZOS)


def wifi_rgba(scale: float, cx: float = 512.0, cy: float = 512.0) -> Image.Image:
    mask = wifi_mask_n(scale, cx, cy).resize((BASE, BASE), Image.LANCZOS)
    mask_arr = np.asarray(mask, dtype=np.float32) / 255.0
    ys = np.linspace(0.0, 1.0, BASE, dtype=np.float32)[:, None]
    # Цветовой переход привязан к вертикальному диапазону символа.
    t = np.clip((ys - 0.24) / (0.70 - 0.24), 0.0, 1.0)
    rgb = WIFI_TOP[None, None, :] * (1.0 - t[..., None]) + WIFI_BOTTOM[None, None, :] * t[..., None]
    rgb = np.broadcast_to(rgb, (BASE, BASE, 3)).astype(np.uint8)
    alpha = (mask_arr * 255.0).round().astype(np.uint8)
    return Image.fromarray(np.dstack([rgb, alpha]), "RGBA")


def symbol_rgba(scale: float, cx: float = 512.0, cy: float = 512.0) -> Image.Image:
    wifi = wifi_rgba(scale, cx, cy)
    router = downsample_rgba(router_layer_n(scale, cx, cy))
    return Image.alpha_composite(wifi, router)


def symbol_alpha(scale: float, cx: float = 512.0, cy: float = 512.0) -> Image.Image:
    wifi = wifi_mask_n(scale, cx, cy).resize((BASE, BASE), Image.LANCZOS)
    router = router_layer_n(scale, cx, cy).resize((BASE, BASE), Image.LANCZOS)
    wifi_a = np.asarray(wifi, dtype=np.float32) / 255.0
    router_a = np.asarray(router.getchannel("A"), dtype=np.float32) / 255.0
    combined = np.clip(np.maximum(wifi_a, router_a), 0.0, 1.0)
    return Image.fromarray((combined * 255.0).astype(np.uint8), "L")


def background(scale: float, glow: float = 1.0) -> Image.Image:
    yy, xx = np.mgrid[0:BASE, 0:BASE].astype(np.float32)
    tx = xx / BASE
    ty = yy / BASE
    t = ty * 0.72 + tx * 0.28
    top = np.array([6, 17, 28], dtype=np.float32)
    bottom = np.array([13, 37, 52], dtype=np.float32)
    img = top[None, None, :] * (1.0 - t[..., None]) + bottom[None, None, :] * t[..., None]

    def radial(cx: float, cy: float, sigma: float) -> np.ndarray:
        return np.exp(-(((xx - cx) ** 2 + (yy - cy) ** 2) / (2.0 * sigma * sigma)))

    img += radial(512.0, 455.0, 250.0)[..., None] * np.array([35, 210, 165], dtype=np.float32) * 0.23 * glow
    img += radial(512.0, 800.0, 230.0)[..., None] * np.array([50, 120, 255], dtype=np.float32) * 0.11 * glow

    # Мягкое свечение вокруг символа.
    alpha = symbol_alpha(scale)
    blurred = alpha.filter(ImageFilter.GaussianBlur(34))
    a = np.asarray(blurred, dtype=np.float32) / 255.0
    img += a[..., None] * np.array([86, 220, 210], dtype=np.float32) * 0.42 * glow

    # Тонкие концентрические окружности для «технологичного» фона.
    overlay = Image.new("RGBA", (BASE, BASE), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(overlay)
    for radius, alpha_ring in ((410, 26), (515, 14)):
        odraw.ellipse([512 - radius, 512 - radius, 512 + radius, 512 + radius], outline=(120, 225, 220, alpha_ring), width=2)
    ring = np.asarray(overlay, dtype=np.float32)
    ring_rgb = ring[..., :3]
    ring_a = ring[..., 3:4] / 255.0
    img = img * (1.0 - ring_a) + ring_rgb * ring_a

    # Лёгкая виньетка по углам.
    r = np.sqrt(((xx - 512.0) / 512.0) ** 2 + ((yy - 512.0) / 512.0) ** 2)
    vignette = 1.0 - 0.26 * np.clip((r - 0.55) / 0.65, 0.0, 1.0)
    img *= vignette[..., None]

    # Совсем мелкий шум против бандинга градиента.
    rng = np.random.default_rng(20261231)
    img += rng.normal(0.0, 0.9, size=img.shape).astype(np.float32)

    return Image.fromarray(np.clip(img, 0.0, 255.0).round().astype(np.uint8), "RGB")


def monochrome(scale: float, cx: float = 512.0, cy: float = 512.0) -> Image.Image:
    point, length = mapper(scale, cx, cy)
    mask = Image.new("L", (N, N), 0)
    draw = ImageDraw.Draw(mask)

    # Wi-Fi
    stroke = length(WIFI_STROKE)
    for radius in WIFI_RADII:
        left, top = point(512.0 - radius, WIFI_CY - radius)
        right, bottom = point(512.0 + radius, WIFI_CY + radius)
        draw.arc([left, top, right, bottom], 225, 315, fill=255, width=int(round(stroke)))
        for angle in (225, 315):
            ex = 512.0 + radius * math.cos(math.radians(angle))
            ey = WIFI_CY + radius * math.sin(math.radians(angle))
            px, py = point(ex, ey)
            rounded_cap(draw, px, py, stroke / 2.0, 255)
    px, py = point(512.0, WIFI_CY)
    radius = length(WIFI_DOT_RADIUS)
    draw.ellipse([px - radius, py - radius, px + radius, py + radius], fill=255)

    # Антенны и корпус
    ant_w = int(round(length(12.0)))
    for ax in (344.0, 680.0):
        x0, y0 = point(ax, 770.0)
        x1, y1 = point(ax, 704.0)
        draw.line([(x0, y0), (x1, y1)], fill=255, width=ant_w)
        rounded_cap(draw, x0, y0, ant_w / 2.0, 255)
        rounded_cap(draw, x1, y1, ant_w / 2.0, 255)
    x0, y0 = point(300.0, 760.0)
    x1, y1 = point(724.0, 860.0)
    draw.rounded_rectangle([x0, y0, x1, y1], radius=length(36.0), fill=255)

    small = mask.resize((BASE, BASE), Image.LANCZOS)
    white = Image.new("RGBA", (BASE, BASE), (255, 255, 255, 255))
    white.putalpha(small)
    return white


def build_preview(icon: Image.Image, foreground: Image.Image, background_img: Image.Image) -> Image.Image:
    W, H = 1400, 760
    sheet = Image.new("RGB", (W, H), (10, 16, 23))
    # Тёмная и светлая подложки для проверки читаемости.
    draw = ImageDraw.Draw(sheet)
    draw.rectangle([0, 0, W // 2, H], fill=(10, 16, 23))
    draw.rectangle([W // 2, 0, W, H], fill=(238, 243, 247))

    big = icon.resize((420, 420), Image.LANCZOS)
    sheet.paste(big, (70, 90))

    # Adaptive: фон + foreground под круглой и squircle-маской.
    adaptive = Image.alpha_composite(background_img.convert("RGBA"), foreground)
    circle_mask = Image.new("L", (420, 420), 0)
    ImageDraw.Draw(circle_mask).ellipse([0, 0, 419, 419], fill=255)
    circle = adaptive.resize((420, 420), Image.LANCZOS)
    sheet.paste(circle, (520, 90), circle_mask)

    for size, pos in ((96, (1010, 90)), (64, (1130, 90)), (48, (1230, 90)), (32, (1118, 210)), (24, (1180, 216))):
        small = icon.resize((size, size), Image.LANCZOS)
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=max(4, size // 5), fill=255)
        sheet.paste(small, pos, mask)
    # На светлой половине — маленькие размеры.
    for size, pos in ((96, (760, 540)), (64, (900, 560)), (48, (1010, 568)), (32, (1110, 578)), (24, (1170, 584))):
        small = icon.resize((size, size), Image.LANCZOS)
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=max(4, size // 5), fill=255)
        sheet.paste(small, pos, mask)
    return sheet


def main() -> None:
    os.makedirs(ASSETS, exist_ok=True)
    os.makedirs(ARTIFACTS, exist_ok=True)

    icon_scale = 1.08
    adaptive_scale = 0.86

    icon_bg = background(icon_scale)
    icon = Image.alpha_composite(icon_bg.convert("RGBA"), symbol_rgba(icon_scale)).convert("RGB")

    adapt_bg = background(adaptive_scale, glow=0.92)
    adapt_fg = symbol_rgba(adaptive_scale)
    mono = monochrome(adaptive_scale)
    splash = symbol_rgba(adaptive_scale)

    icon.save(os.path.join(ASSETS, "icon.png"), "PNG", optimize=True)
    adapt_bg.save(os.path.join(ASSETS, "android-icon-background.png"), "PNG", optimize=True)
    adapt_fg.save(os.path.join(ASSETS, "android-icon-foreground.png"), "PNG", optimize=True)
    mono.save(os.path.join(ASSETS, "android-icon-monochrome.png"), "PNG", optimize=True)
    splash.save(os.path.join(ASSETS, "splash-icon.png"), "PNG", optimize=True)
    icon.resize((48, 48), Image.LANCZOS).save(os.path.join(ASSETS, "favicon.png"), "PNG", optimize=True)

    preview = build_preview(icon, adapt_fg, adapt_bg)
    preview.save(os.path.join(ARTIFACTS, "icon-preview.png"), "PNG", optimize=True)

    print("icon.png:", icon.size)
    print("adaptive foreground/background/monochrome: 1024x1024")
    print("preview:", os.path.join(ARTIFACTS, "icon-preview.png"))


if __name__ == "__main__":
    main()
