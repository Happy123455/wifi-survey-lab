from pathlib import Path
p=Path('source')
s=(p/'before-maps/patch_private.py').read_text()
exec(s[s.index("s=(p/'prior/page.html'"):])
