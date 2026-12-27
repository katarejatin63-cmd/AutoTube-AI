from pathlib import Path
import struct
from PIL import Image

BRAND = Path(__file__).resolve().parent.parent / "assets" / "branding"
TMP = BRAND / ".tmp-raster"

# 1. Build true multi-resolution PNG-compressed Windows ICO (16,24,32,48,64,128,256)
sizes = [16, 24, 32, 48, 64, 128, 256]
entries = []
payloads = []
offset = 6 + 16 * len(sizes)

for sz in sizes:
    p = TMP / f"icon-{sz}.png"
    data = p.read_bytes()
    with Image.open(p) as im:
        assert im.size == (sz, sz), f"Expected {(sz, sz)}, got {im.size}"
    w_byte = 0 if sz == 256 else sz
    h_byte = 0 if sz == 256 else sz
    entry = struct.pack("<BBBBHHII", w_byte, h_byte, 0, 0, 1, 32, len(data), offset)
    entries.append(entry)
    payloads.append(data)
    offset += len(data)

ico_path = BRAND / "icon.ico"
ico_bytes = struct.pack("<HHH", 0, 1, len(sizes)) + b"".join(entries) + b"".join(payloads)
ico_path.write_bytes(ico_bytes)

# 2. Convert installer header (150x57) and sidebar (164x314) to 24-bit RGB Windows BMP
for name, expected in [("installerHeader", (150, 57)), ("installerSidebar", (164, 314))]:
    src = TMP / f"{name}.png"
    dst = BRAND / f"{name}.bmp"
    with Image.open(src) as im:
        rgb = im.convert("RGB")
        assert rgb.size == expected, f"{name}: expected {expected}, got {rgb.size}"
        rgb.save(dst, format="BMP")

# Cleanup temp raster dir
for f in TMP.iterdir():
    f.unlink()
TMP.rmdir()

print(f"ICO_SIZE={ico_path.stat().st_size}")
for p in [BRAND / "logo.png", BRAND / "splash.png", BRAND / "installerHeader.bmp", BRAND / "installerSidebar.bmp"]:
    print(f"{p.name}={p.stat().st_size}")
