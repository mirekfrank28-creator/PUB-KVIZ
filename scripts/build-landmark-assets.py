#!/usr/bin/env python3
"""Build optimized same-origin WebP assets from Wikimedia Commons photos."""
import io
import json
import pathlib
import time
import urllib.error
import urllib.parse
import urllib.request
from PIL import Image, ImageOps

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "landmarks"
OUT.mkdir(parents=True, exist_ok=True)
items = [
    (680, "Prague - Prague Castle.jpg"),
    (681, "Prag, Karlsbrücke -- 2019 -- 6694.jpg"),
    (682, "Eiffel Tower 01.jpg"),
    (683, "Colosseo - panoramica - Scuba Beer.jpg"),
    (684, "Taj-Mahal.jpg"),
    (685, "Great Pyramid Giza.jpg"),
    (686, "Stonehenge 2007.jpg"),
    (687, "20210502 Great Wall of China at Mutianyu.jpg"),
    (688, "Bigben.jpg"),
    (689, "Parthenon.jpg"),
    (690, "MC Sydney Opera House.jpg"),
    (691, "Evening view of Angkor Wat Temple, Angkor, Cambodia.jpg"),
]
headers = {
    "User-Agent": "MOZKOVNA/1.0 (public quiz photo asset builder; https://mozkovna.pages.dev/)",
    "Accept": "application/json,image/*,*/*;q=0.8",
}

def get_bytes(url, limit):
    request = urllib.request.Request(url, headers=headers)
    for attempt in range(6):
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                data = response.read(limit + 1)
            if len(data) > limit:
                raise RuntimeError(f"Download exceeded {limit} bytes: {url}")
            return data
        except urllib.error.HTTPError as error:
            if error.code != 429 or attempt == 5:
                raise
            retry_after = error.headers.get("Retry-After")
            wait = int(retry_after) if retry_after and retry_after.isdigit() else 8 * (attempt + 1)
            print(f"Wikimedia rate limit; waiting {wait}s before retry.")
            time.sleep(wait)
    raise RuntimeError(f"Download failed: {url}")

# Resolve all file names in one Commons API request rather than issuing a
# burst of Special:FilePath redirects.
titles = "|".join("File:" + name for _, name in items)
api = "https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode({
    "action": "query", "format": "json", "prop": "imageinfo",
    "iiprop": "url", "iiurlwidth": "1280", "titles": titles,
})
metadata = json.loads(get_bytes(api, 2_000_000))
resolved = {}
for page in metadata.get("query", {}).get("pages", {}).values():
    info = page.get("imageinfo") or []
    if info:
        resolved[page["title"]] = info[0].get("thumburl") or info[0].get("url")

for question_id, filename in items:
    title = "File:" + filename
    url = resolved.get(title)
    if not url:
        raise RuntimeError(f"Wikimedia Commons has no image for {title}")
    time.sleep(1.0)
    raw = get_bytes(url, 20 * 1024 * 1024)
    try:
        image = Image.open(io.BytesIO(raw))
        image = ImageOps.exif_transpose(image).convert("RGB")
        image.thumbnail((1280, 960), Image.Resampling.LANCZOS)
        target = OUT / f"{question_id}.webp"
        image.save(target, "WEBP", quality=78, method=6)
    except Exception as exc:
        raise RuntimeError(f"Invalid image for question {question_id}: {title}") from exc
    if target.stat().st_size > 450_000:
        raise RuntimeError(f"Optimized image for question {question_id} is unexpectedly large")
    print(f"{target.relative_to(ROOT)}: {target.stat().st_size} bytes")
print("All 12 landmark photos downloaded, validated and optimized.")
