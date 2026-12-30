#!/usr/bin/env python3
"""Download and optimize landmark quiz photos into same-origin static assets."""
import io
import json
import pathlib
import time
import urllib.error
import urllib.request
from PIL import Image, ImageOps

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "landmarks"
OUT.mkdir(parents=True, exist_ok=True)
items = [
  (680, "https://commons.wikimedia.org/wiki/Special:FilePath/Prague%20-%20Prague%20Castle.jpg"),
  (681, "https://commons.wikimedia.org/wiki/Special:FilePath/Prag%2C%20Karlsbr%C3%BCcke%20--%202019%20--%206694.jpg"),
  (682, "https://commons.wikimedia.org/wiki/Special:FilePath/Eiffel%20Tower%2001.jpg"),
  (683, "https://commons.wikimedia.org/wiki/Special:FilePath/Colosseo%20-%20panoramica%20-%20Scuba%20Beer.jpg"),
  (684, "https://commons.wikimedia.org/wiki/Special:FilePath/Taj-Mahal.jpg"),
  (685, "https://commons.wikimedia.org/wiki/Special:FilePath/Great%20Pyramid%20Giza.jpg"),
  (686, "https://commons.wikimedia.org/wiki/Special:FilePath/Stonehenge_Closeup.jpg"),
  (687, "https://commons.wikimedia.org/wiki/Special:FilePath/Great_wall_of_china-mutianyu_4.JPG"),
  (688, "https://commons.wikimedia.org/wiki/Special:FilePath/Bigben.jpg"),
  (689, "https://commons.wikimedia.org/wiki/Special:FilePath/Parthenon.jpg"),
  (690, "https://commons.wikimedia.org/wiki/Special:FilePath/MC%20Sydney%20Opera%20House.jpg"),
  (691, "https://commons.wikimedia.org/wiki/Special:FilePath/Evening%20view%20of%20Angkor%20Wat%20Temple%2C%20Angkor%2C%20Cambodia.jpg"),
]
for question_id, url in items:
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": "MOZKOVNA/1.0 (public quiz photo asset builder; https://mozkovna.pages.dev/)",
            "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        },
    )
    raw = None
    for attempt in range(6):
        try:
            # Commons asks clients to avoid burst traffic; space requests out.
            time.sleep(2.5)
            with urllib.request.urlopen(request, timeout=60) as response:
                raw = response.read(20 * 1024 * 1024 + 1)
            break
        except urllib.error.HTTPError as error:
            if error.code != 429 or attempt == 5:
                raise
            retry_after = error.headers.get("Retry-After")
            wait = int(retry_after) if retry_after and retry_after.isdigit() else 8 * (attempt + 1)
            print(f"Wikimedia rate limit for {question_id}; waiting {wait}s before retry.")
            time.sleep(wait)
    if raw is None:
        raise RuntimeError(f"Could not download image for question {question_id}")
    if len(raw) > 20 * 1024 * 1024:
        raise RuntimeError(f"Image for question {question_id} exceeds 20 MB")
    try:
        image = Image.open(io.BytesIO(raw))
        image = ImageOps.exif_transpose(image).convert("RGB")
        image.thumbnail((1280, 960), Image.Resampling.LANCZOS)
        target = OUT / f"{question_id}.webp"
        image.save(target, "WEBP", quality=78, method=6)
    except Exception as exc:
        raise RuntimeError(f"Invalid image for question {question_id}: {url}") from exc
    if target.stat().st_size > 450_000:
        raise RuntimeError(f"Optimized image for question {question_id} is unexpectedly large")
    print(f"{target.relative_to(ROOT)}: {target.stat().st_size} bytes")
print("All 12 landmark photos downloaded, validated and optimized.")
