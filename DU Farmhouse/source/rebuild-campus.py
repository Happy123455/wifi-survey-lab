from pathlib import Path
src=Path('../../3d model of collage campus/source/campus.py').read_text()
def drop(start,end):
 global src
 i=src.index(start);src=src[:i]+src[src.index(end,i):]
drop('box(215, -45, 0.27','rect(196, -100')
drop('for y in [8, 14, 20, 26, 32]:\n    tree(220','# Secondary practice field')
src=src.replace('    ((230, 91), (235, -106)),','').replace('if i in [0, 12, 13]:','if i in [0, 9, 12, 13]:')
# Remove the proxy court that lies underneath the surveyed northern field.
drop('rect(170, 44, 213','rect(216, -4,')
Path('source/campus/source/campus.py').write_text(src)
