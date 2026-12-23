#!/usr/bin/env python3
"""Copy the 3D map into the app's assets, pointing three.js at the bundled copies and adding the survey layer.
Run again whenever 'Marble Bedroom Suite.html' changes."""
import pathlib, re
root = pathlib.Path(__file__).resolve().parents[2]
src = (root / "Marble Bedroom Suite.html").read_text(encoding="utf-8")
out = re.sub(r'https://cdn\.jsdelivr\.net/npm/three@0\.128\.0/[\w/]+/([\w.]+\.js)', r'three/\1', src)
assert 'cdn.jsdelivr' not in out, "unexpected external script left"
# let the compass turn the first-person view too
assert out.count('orbit, focusCam, setHQ') == 1, "window.__room changed"
out = out.replace('orbit, focusCam, setHQ', 'orbit, focusCam, walk, setHQ')
inject = ('<link rel="stylesheet" href="survey.css">\n<link rel="stylesheet" href="compass.css">\n'
          '<script src="compass.js"></script>\n<script src="speed.js"></script>\n<script src="survey.js"></script>\n')
i = out.rfind('</body>')
out = out[:i] + inject + out[i:]
dst = root / "android/app/src/main/assets/map.html"
dst.write_text(out, encoding="utf-8")
print("wrote", dst)
