#!/usr/bin/env python3
"""Rebuild FluentEdge launcher, app-icon, splash, and notification PNGs from the brand SVGs."""

from pathlib import Path

import cairosvg
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
BRAND = ROOT / "brand"
CORAL = (229, 72, 77, 255)

IOS_ICONS = {
    "Icon-App-20x20@2x.png": 40,
    "Icon-App-20x20@3x.png": 60,
    "Icon-App-29x29@2x.png": 58,
    "Icon-App-29x29@3x.png": 87,
    "Icon-App-40x40@2x.png": 80,
    "Icon-App-40x40@3x.png": 120,
    "Icon-App-60x60@2x.png": 120,
    "Icon-App-60x60@3x.png": 180,
    "Icon-App-1024.png": 1024,
}
ANDROID_ICONS = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}
NOTIFICATION_ICONS = {
    "drawable-mdpi": 24,
    "drawable-hdpi": 36,
    "drawable-xhdpi": 48,
    "drawable-xxhdpi": 72,
    "drawable-xxxhdpi": 96,
}


def render(svg: Path, size: int) -> Image.Image:
    png = cairosvg.svg2png(url=str(svg), output_width=size, output_height=size)
    from io import BytesIO

    return Image.open(BytesIO(png)).convert("RGBA")


def save_rgb(image: Image.Image, path: Path, background=CORAL) -> None:
    canvas = Image.new("RGBA", image.size, background)
    canvas.alpha_composite(image)
    canvas.convert("RGB").save(path, "PNG", optimize=True)


def save_rgba(image: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, "PNG", optimize=True)


def main() -> None:
    icon = BRAND / "fluentedge-icon.svg"
    round_icon = BRAND / "fluentedge-round.svg"
    mark = BRAND / "fluentedge-mark.svg"
    mono = BRAND / "fluentedge-mark-mono.svg"

    save_rgb(render(icon, 1024), ROOT / "icon.png")

    ios_dir = ROOT / "ios/FluentEdge/Images.xcassets/AppIcon.appiconset"
    for name, size in IOS_ICONS.items():
        save_rgb(render(icon, size), ios_dir / name)

    ios_splash = ROOT / "ios/FluentEdge/Images.xcassets/SplashIcon.imageset"
    save_rgba(render(mark, 400), ios_splash / "SplashIcon@2x.png")
    save_rgba(render(mark, 600), ios_splash / "SplashIcon@3x.png")

    android_res = ROOT / "android/app/src/main/res"
    for folder, size in ANDROID_ICONS.items():
        save_rgb(render(icon, size), android_res / folder / "ic_launcher.png")
        save_rgba(render(round_icon, size), android_res / folder / "ic_launcher_round.png")

    for folder, size in NOTIFICATION_ICONS.items():
        image = render(mono, size)
        white = Image.new("RGBA", image.size, (255, 255, 255, 255))
        white.putalpha(image.getchannel("A"))
        save_rgba(white, android_res / folder / "ic_notification.png")

    save_rgba(render(mark, 512), android_res / "drawable-nodpi/splash_icon.png")


if __name__ == "__main__":
    main()
