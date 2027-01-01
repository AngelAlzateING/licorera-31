import io
import os
import random
import sys
import urllib.request
from collections import deque
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance, ImageOps

"""
Procesador rapido de imagen de estudio (3:4 fondo negro obsidiana + bokeh dorado).
Uso:
  python studio_frame.py --url <IMAGE_URL> --out <OUT_JPG> [--wide] [--crop-right 0.76]
  python studio_frame.py --file <LOCAL_IMG> --out <OUT_JPG>
"""


def make_studio_backdrop(w=750, h=1000, seed=42):
    rng = random.Random(seed)
    bg = Image.new("RGBA", (w, h), (13, 12, 11, 255))

    glow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    cx, cy = w // 2, int(h * 0.48)
    for r in range(360, 20, -18):
        alpha = int(14 * (1 - r / 370) ** 1.6)
        gdraw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(212, 175, 55, alpha))
    bg = Image.alpha_composite(bg, glow)

    bokeh = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    bdraw = ImageDraw.Draw(bokeh)
    for _ in range(22):
        bx = rng.randint(35, w - 35)
        by = rng.randint(120, int(h * 0.78))
        br = rng.randint(8, 34)
        alpha = rng.randint(18, 60)
        bdraw.ellipse((bx - br, by - br, bx + br, by + br), fill=(212, 175, 55, alpha))
    bg = Image.alpha_composite(bg, bokeh.filter(ImageFilter.GaussianBlur(radius=8)))

    floor_y = int(h * 0.84)
    floor = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    fdraw = ImageDraw.Draw(floor)
    for y in range(floor_y, h):
        t = (y - floor_y) / max(1, h - floor_y)
        c = int(28 - 12 * t)
        fdraw.line([(0, y), (w, y)], fill=(c, c - 1, c - 2, 255))
    fdraw.line([(0, floor_y), (w, floor_y)], fill=(75, 65, 42, 120), width=2)
    return Image.alpha_composite(bg, floor)


def remove_white_bg(img, thresh=240):
    rgba = img.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    transparent_count = sum(
        1 for y in range(0, h, 4) for x in range(0, w, 4) if px[x, y][3] < 200
    )
    total_sampled = ((h + 3) // 4) * ((w + 3) // 4)
    if transparent_count > total_sampled * 0.08:
        return rgba

    visited = bytearray(w * h)
    q = deque()

    def is_bg(r, g, b):
        return r >= thresh and g >= thresh and b >= thresh and (max(r, g, b) - min(r, g, b)) <= 20

    for x in range(w):
        for y in (0, h - 1):
            if is_bg(*px[x, y][:3]) and not visited[y * w + x]:
                visited[y * w + x] = 1
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if is_bg(*px[x, y][:3]) and not visited[y * w + x]:
                visited[y * w + x] = 1
                q.append((x, y))

    while q:
        x, y = q.popleft()
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx] and is_bg(*px[nx, ny][:3]):
                    visited[idx] = 1
                    q.append((nx, ny))

    mask = Image.new("L", (w, h), 255)
    mp = mask.load()
    for y in range(h):
        row = y * w
        for x in range(w):
            if visited[row + x]:
                mp[x, y] = 0
    mask = mask.filter(ImageFilter.GaussianBlur(radius=0.7))
    rgba.putalpha(mask)
    return rgba


def main():
    args = sys.argv[1:]
    url = None
    local_file = None
    out_path = None
    wide = False
    crop_right = 1.0

    i = 0
    while i < len(args):
        if args[i] == "--url":
            url = args[i + 1]
            i += 2
        elif args[i] == "--file":
            local_file = args[i + 1]
            i += 2
        elif args[i] == "--out":
            out_path = args[i + 1]
            i += 2
        elif args[i] == "--wide":
            wide = True
            i += 1
        elif args[i] == "--crop-right":
            crop_right = float(args[i + 1])
            i += 2
        else:
            i += 1

    if not out_path or (not url and not local_file):
        print("Usage: studio_frame.py --url <URL>|--file <PATH> --out <OUT.jpg>", file=sys.stderr)
        sys.exit(1)

    if url:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            im = Image.open(io.BytesIO(resp.read()))
        if crop_right < 0.99:
            w, h = im.size
            im = im.crop((0, 0, int(w * crop_right), h))
        cutout = remove_white_bg(im)
        bbox = cutout.getbbox()
        if bbox:
            cutout = cutout.crop(bbox)
        W, H = 750, 1000
        bg = make_studio_backdrop(W, H, seed=hash(url) & 0xFFFF)
        cw, ch = cutout.size
        scale = min((W * (0.85 if wide else 0.72)) / cw, (H * (0.74 if wide else 0.78)) / ch)
        nw, nh = max(1, int(cw * scale)), max(1, int(ch * scale))
        prod = cutout.resize((nw, nh), Image.Resampling.LANCZOS)
        floor_y = int(H * 0.885)
        bg.paste(prod, ((W - nw) // 2, floor_y - nh), prod)
        bg.convert("RGB").save(out_path, "JPEG", quality=86, optimize=True)
    else:
        im = ImageOps.exif_transpose(Image.open(local_file)).convert("RGB")
        W, H = 750, 1000
        im = ImageOps.fit(im, (W, H), method=Image.Resampling.LANCZOS)
        im = ImageEnhance.Contrast(im).enhance(1.1)
        im = ImageEnhance.Sharpness(im).enhance(1.12)
        rgba = im.convert("RGBA")
        vig = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        vdraw = ImageDraw.Draw(vig)
        for k in range(110):
            alpha = int(165 * ((1 - k / 110) ** 2.2))
            vdraw.rectangle([k, k, W - 1 - k, H - 1 - k], outline=(9, 8, 7, alpha))
        Image.alpha_composite(rgba, vig).convert("RGB").save(
            out_path, "JPEG", quality=86, optimize=True
        )

    print("OK:", out_path, os.path.getsize(out_path))


if __name__ == "__main__":
    main()
