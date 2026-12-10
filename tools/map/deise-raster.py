#!/usr/bin/env python3
"""THE DÉISE: paints the Map's raster layers from the plan tools/map/deise-house.ts drew.

  client/public/map/ink-f1.webp, ink-f2.webp    the wall's etched ink: the plan's every line, its small
                                                words included, in brown ink on clear (WallMapFloor.tsx)
  client/public/map/flat-f1.webp, flat-f2.webp  the signed-in Map's floor: the same ink on parchment
                                                inside the house, clear outside it
  client/public/map/rooms/<id>.webp             each room's close-up, cut from its floor

usage: bun tools/map/deise-house.ts && python3 tools/map/deise-raster.py
needs: Python 3 with Pillow (webp) and Playwright, and a Chrome at /usr/bin/google-chrome
"""
import json
import os
import re
from io import BytesIO

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SIZE = 2048
SCALE = SIZE / 1067
INK = '#3a2213'
PAPER = '#f2e6cc'

rooms = json.load(open('/tmp/deise-rooms.json'))
plan_src = open(os.path.join(ROOT, 'server/modules/map/plan.ts')).read()
plan = json.loads(plan_src[plan_src.index('{'):plan_src.rindex('} as const') + 1])


def render(svg: str, page) -> Image.Image:
    page.set_content(f'<html><body style="margin:0;background:transparent">{svg}</body></html>')
    return Image.open(BytesIO(page.screenshot(omit_background=True, clip={'x': 0, 'y': 0, 'width': SIZE, 'height': SIZE}))).convert('RGBA')


def ink_svg(floor: int) -> str:
    svg = open(f'/tmp/deise-etch-f{floor}.svg').read()
    svg = re.sub(r'<rect x="0" y="0" width="1067" height="1067" fill="#f7f1e6"/>\n', '', svg, count=1)
    svg = re.sub(r'stroke="#[0-9a-f]{6}"', f'stroke="{INK}"', svg)
    svg = re.sub(r'fill="#[0-9a-f]{6}"', f'fill="{INK}"', svg)
    return svg.replace('width="1067" height="1067"', f'width="{SIZE}" height="{SIZE}"', 1)


def house_svg(floor: int) -> str:
    """The parchment the house stands on: every room of the floor but the yard."""
    shapes = []
    for rid, room in plan['rooms'].items():
        if room['floor'] != floor or rid == 'yard':
            continue
        pts = ' '.join(f"{p['x']},{p['y']}" for p in room['polygon'])
        shapes.append(f'<polygon points="{pts}" fill="{PAPER}" stroke="{PAPER}" stroke-width="6"/>')
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{SIZE}" height="{SIZE}" viewBox="0 0 1067 1067">{"".join(shapes)}</svg>'


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    page = browser.new_page(viewport={'width': SIZE, 'height': SIZE})
    for floor in (1, 2):
        ink = render(ink_svg(floor), page)
        ink.save(os.path.join(ROOT, f'client/public/map/ink-f{floor}.webp'), 'WEBP', quality=82, alpha_quality=80)
        flat = render(house_svg(floor), page)
        flat.alpha_composite(ink)
        flat.save(os.path.join(ROOT, f'client/public/map/flat-f{floor}.webp'), 'WEBP', quality=85, alpha_quality=85)
        for room in rooms:
            if room['floor'] != floor:
                continue
            c = room['crop']
            box = tuple(round(v * SCALE) for v in (c['x'], c['y'], c['x'] + c['w'], c['y'] + c['h']))
            flat.crop(box).save(os.path.join(ROOT, f"client/public/map/rooms/{room['id']}.webp"), 'WEBP', quality=85)
    browser.close()

keep = {f"{r['id']}.webp" for r in rooms}
for name in os.listdir(os.path.join(ROOT, 'client/public/map/rooms')):
    if name.endswith('.webp') and name not in keep:
        os.remove(os.path.join(ROOT, 'client/public/map/rooms', name))
print('wrote ink-f1/f2, flat-f1/f2 and', len(rooms), 'room close-ups')
