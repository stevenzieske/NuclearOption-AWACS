# Draws the wheel's icons into icons.png, one square each in the order of NAMES: python3 mod/icons.py (needs rsvg-convert).
import subprocess
from pathlib import Path

S = 96
# Each on a 24 x 24 grid: white strokes; <path d> strings, and whole elements where a path will not do.
ICONS = {
    'bogey': 'M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5M12 12l8-8M17 4h3v3',
    'declare': 'M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.500 1.200-1.500 2.400M12 17.500v.01M12 2l10 10-10 10L2 12z',
    'picture': 'M3 5h18v14H3zM7 14l2-3 2 3M13 11l2-3 2 3M14 16h4',
    'voice': 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3M8 21h8',
    'calls': 'M4 5h16v11H11l-5 4v-4H4zM8 9h8M8 12h5',
    'scope': 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 3v18M3 12h18M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8',
    'power': 'M12 3v9M7 6a8 8 0 1 0 10 0',
    'gender': 'M10 9a5 5 0 1 0 0 10a5 5 0 1 0 0-10M13.500 10.500L20 4M15 4h5v5',
    'volup': 'M4 9h4l5-4v14l-5-4H4zM16 12h6M19 9v6',
    'voldown': 'M4 9h4l5-4v14l-5-4H4zM16 12h6',
    'urgent': 'M13 2L5 14h6l-1 8 9-13h-6z',
    'chat': 'M3 4h13v9H9l-4 3v-3H3zM18 9h3v9h-2v3l-4-3h-5v-2',
    'threat': 'M12 3l10 18H2zM12 10v5M12 18v.01',
    'tripwire': 'M3 17h18M3 13v8M21 13v8M12 3v10M8 9l4 4 4-4',
    'sam': 'M5 21h14M8 21l4-8 4 8M12 13V9M12 9l7-6M19 3v5M19 3h-5',
    'checkin': 'M4 4h16v16H4zM8 12l3 3 6-7',
    'tower': 'M9 21l1-10h4l1 10M7 11h10l-1-5H8zM12 6V3M6 21h12',
    'ground': 'M3 14h18l-2 5H5zM7 14v-4h8v4M15 11h6',
    'zoomin': 'M10 4a6 6 0 1 0 0 12a6 6 0 1 0 0-12M14.500 14.500L21 21M7 10h6M10 7v6',
    'zoomout': 'M10 4a6 6 0 1 0 0 12a6 6 0 1 0 0-12M14.500 14.500L21 21M7 10h6',
    'centre': 'M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10M12 2v5M12 17v5M2 12h5M17 12h5',
    'bullseye': 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10M12 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2',
    'panel': 'M3 4h18v16H3zM13 7h5M13 10h5M13 13h3',
    'back': 'M10 6l-6 6 6 6M4 12h11a5 5 0 0 1 5 5v1',
    'close': 'M6 6l12 12M18 6L6 18',
    'home': 'M3 11l9-8 9 8M5 9v12h14V9M10 21v-6h4v6',
    'again': 'M20 12a8 8 0 1 1-2.3-5.6M20 3v5h-5',
    'loadmaster': 'M3 10a9 7 0 0 1 18 0zM3 10l7 6M21 10l-7 6M9 16h6v5H9z',
}
NAMES = list(ICONS)
paths = ''.join(f'<path transform="translate({i * S + 8} 8) scale({(S - 16) / 24})" d="{d}"/>' for i, d in enumerate(ICONS.values()))
svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{S * len(ICONS)}" height="{S}" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">{paths}</svg>'
subprocess.run(['rsvg-convert', '-o', str(Path(__file__).with_name('icons.png'))], input=svg.encode(), check=True)
# The mod finds an icon by its place in this list.
print(', '.join(f'"{name}"' for name in NAMES))
