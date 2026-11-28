"""Subset the Fusion Pixel 12px font to the characters the game actually uses.

Subsetting counts as a modification under the SIL OFL 1.1, so the output is renamed "WWD Pixel".

Usage: python3 scripts/subset-font.py <full-font.woff2>
Writes src/ui/fonts/wwd-pixel-12.woff2. Re-run after adding new Chinese text outside the common set.
Needs: pip install fonttools brotli
"""
import pathlib, re, sys
from fontTools import subset

root = pathlib.Path(__file__).resolve().parent.parent
chars = set(chr(c) for c in range(0x20, 0x7F))
chars |= set('，。！？：；、（）「」…·—“”‘’《》×←→↑↓♪♫')
# The 3,755 most common characters (GB2312 level 1), so player-typed names render in pixels too.
for hi in range(0xB0, 0xD8):
    for lo in range(0xA1, 0xFF):
        try:
            chars.add(bytes([hi, lo]).decode('gb2312'))
        except UnicodeDecodeError:
            pass
for f in list((root / 'src').rglob('*.ts')) + [root / 'index.html']:
    chars |= set(ch for ch in f.read_text(encoding='utf-8') if ord(ch) > 0x7F)
out = root / 'src' / 'ui' / 'fonts' / 'wwd-pixel-12.woff2'
opts = subset.Options()
opts.flavor = 'woff2'
opts.layout_features = ['*']
font = subset.load_font(sys.argv[1], opts)
s = subset.Subsetter(opts)
s.populate(text=''.join(sorted(chars)))
s.subset(font)
# The OFL reserves the name "Fusion Pixel" for unmodified copies, so the subset gets its own name.
for rec in font['name'].names:
    if rec.nameID in (1, 3, 4, 6, 16, 17):
        val = rec.toUnicode()
        val = val.replace('Fusion Pixel Font', 'WWD Pixel').replace('Fusion Pixel', 'WWD Pixel').replace('FusionPixel', 'WWDPixel')
        rec.string = val
subset.save_font(font, str(out), opts)
print(f'{len(chars)} chars -> {out} ({out.stat().st_size} bytes)')
