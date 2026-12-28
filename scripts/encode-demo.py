"""Encode the Playwright demo frames. Pillow is a development-only tool."""
import sys
from pathlib import Path

from PIL import Image

frames = Path(sys.argv[1])
output = Path(sys.argv[2])
images = [Image.open(frames / f"frame-{index}.png").convert("RGB") for index in (1, 2, 3)]
output.parent.mkdir(parents=True, exist_ok=True)
images[0].save(
    output, format="GIF", save_all=True, append_images=images[1:],
    duration=[1900, 2200, 2400], loop=0, optimize=True, disposal=2,
)
with Image.open(output) as result:
    assert result.n_frames == 3
    assert result.size == (800, 390)
print(f"{output}: {output.stat().st_size} bytes")
