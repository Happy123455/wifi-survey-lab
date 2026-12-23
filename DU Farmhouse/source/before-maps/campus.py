"""Darshan University • Hadala campus. Run inside Blender 5.x. Local X along the entrance avenue, Z up.
Coordinates are metres in a rectified campus frame, approximate origin 22.43061 N, 70.78447 E."""

import bpy, math, os, sys, random
from math import sin, cos, pi, sqrt, hypot, atan2, radians
from mathutils import Vector, Matrix, geometry
from contextlib import contextmanager
from pathlib import Path

root = Path(__file__).resolve().parent.parent
random.seed(904)
R = random.uniform
choose = random.choice
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.unit_settings.system = "METRIC"
sc["Approximate reference"] = "22.43061 N, 70.78447 E. Local Y is 11.6 degrees west of true north."
sc["Scope"] = "Visual study | inferred heights and G Block interior | not a survey"
sc.render.engine = "CYCLES"
sc.render.resolution_percentage = 100
sc.render.resolution_x = 1920
sc.render.resolution_y = 1200
sc.cycles.samples = 12
sc.cycles.max_bounces = 3
sc.cycles.use_denoising = True
sc.view_settings.view_transform = "AgX"
sc.view_settings.look = "AgX - Medium High Contrast"
sc.render.image_settings.file_format = "PNG"
colors = {}


def mat(name, hexval, rough=0.82, metal=0):
    m = bpy.data.materials.new(name)
    c = [int(hexval[j : j + 2], 16) / 255 for j in (0, 2, 4)]
    rgba = tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1,)
    m.diffuse_color = rgba
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = rgba
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    colors[name] = m
    return name


stone = mat("Pearl grey granite", "bcb8af")
granite = mat("Honed granite", "a4a09a")
edge = mat("Silver coping", "ddd9ce")
white = mat("Limestone", "f5f1df")
chalk = mat("Porcelain", "fdfcf3")
roof = mat("Flat roof", "d5cbb7")
wheat = mat("Buff masonry", "e2d2b4")
red = mat("Terracotta", "ae4633")
oxide = mat("Dark sandstone", "81392d")
gold = mat("Ochre", "d89432")
frame = mat("Bronze window frame", "483632", 0.56)
dark = mat("Charcoal", "30363d")
shadow = mat("Recess", "353437")
glass = [
    mat("Smoke glass " + str(i), v, 0.31, 0.28)
    for i, v in enumerate(["3c5059", "35434a", "485964", "566770", "354851"])
]
silver = mat("Aluminium", "bdc4c4", 0.35, 0.35)
pv = mat("Solar cells", "304b64", 0.28, 0.32)
road = mat("Concrete pavers", "d5c9b6")
line = mat("Paving joints", "b2a691")
pave = mat("Pink sandstone", "c68d73")
slate = mat("Edge of model", "8b877b")
parking = mat("Gravel", "b9ae97")
asphalt = mat("Tar", "757675")
sand = mat("Playing field", "d5b47f")
soil = mat("Garden soil", "786546")
lawn = mat("Garden grass", "83a854")
grass = mat("Mown lawn", "7da052")
turf = mat("Cricket field", "699653")
swath = mat("Cut grass", "739c56")
shrub = mat("Privet", "486832")
hedge = mat("Hedge", "608138")
lime = mat("Fresh hedge", "95ae36")
maroon = mat("Copperleaf", "984f38")
fol = [
    mat("Canopy " + str(i), v)
    for i, v in enumerate(["446a39", "588040", "658940", "365c39", "56804a", "6f9147", "78994d"])
]
frond = [mat("Palm " + str(i), v) for i, v in enumerate(["28603d", "508242", "376f43", "71983e"])]
wood = mat("Wood", "796044")
trunk = mat("Palm bark", "998269")
aqua = mat("Fountain pool", "62a6a7", 0.21)
yellow = mat("University bus yellow", "ffb921")
navy = mat("Indigo", "1c3f79")
saffron = mat("Saffron", "ff8b1c")
green = mat("India green", "15844d")
blue = mat("Court blue", "4d95ae")
terra = mat("Court clay", "ba6b4a")
teal = mat("Court green", "48816a")
collections = {}


def group(name):
    global col
    if name not in collections:
        col = bpy.data.collections.new(name)
        sc.collection.children.link(col)
        collections[name] = col
    col = collections[name]


V = []
F = []
M = []
objs = []


def batch(name):
    global objname
    flush()
    objname = name


def flush():
    if not V:
        return
    mesh = bpy.data.meshes.new(objname)
    mesh.from_pydata(V, [], F)
    mesh.update()
    obj = bpy.data.objects.new(objname, mesh)
    active_col.objects.link(obj)
    objs.append(obj)
    mats = list(dict.fromkeys(M))
    index = {s: i for i, s in enumerate(mats)}
    for s in mats:
        mesh.materials.append(colors[s])
    mesh.polygons.foreach_set("material_index", [index[s] for s in M])
    # Place the origin near the edited geometry, including tree and building groups.
    bounds = obj.bound_box
    center = 0.5 * (Vector(bounds[0]) + Vector(bounds[6]))
    center.z = 0
    mesh.transform(Matrix.Translation(-center))
    obj.location = center
    V.clear()
    F.clear()
    M.clear()


def start(section, name):
    global active_col, objname
    flush()
    group(section)
    active_col = col
    objname = name


T = Matrix.Identity(4)


@contextmanager
def local(x=0, y=0, ang=0, z=0):
    global T
    old = T
    T = old @ Matrix.Translation((x, y, z)) @ Matrix.Rotation(radians(ang), 4, "Z")
    try:
        yield
    finally:
        T = old


def mesh(verts, faces, m):
    i = len(V)
    V.extend(tuple(T @ Vector(p)) for p in verts)
    F.extend(tuple(i + j for j in f) for f in faces)
    M.extend([m] * len(faces))


def face(v, m):
    mesh(v, [tuple(range(len(v)))], m)


def prism(coords, z, h, m):
    p = list(coords)
    if sum(a[0] * b[1] - a[1] * b[0] for a, b in zip(p, p[1:] + p[:1])) < 0:
        p.reverse()
    n = len(p)
    fs = [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    fs.extend((i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n))
    mesh([(x, y, l) for l in (z, z + h) for x, y in p], fs, m)


def box(x, y, z, w, d, h, m):
    a = w * 0.5
    b = d * 0.5
    prism([(x - a, y - b), (x + a, y - b), (x + a, y + b), (x - a, y + b)], z, h, m)


def rect(x1, y1, x2, y2, z, h, m):
    box((x1 + x2) / 2, (y1 + y2) / 2, z, abs(x2 - x1), abs(y2 - y1), h, m)


def disk(x, y, z, r, h, m, n=24, sy=1):
    prism([(x + r * cos(i * 2 * pi / n), y + sy * r * sin(i * 2 * pi / n)) for i in range(n)], z, h, m)


def beam(a, b, r, m, n=7, r2=None):
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    u = d.orthogonal().normalized()
    v = d.cross(u)
    ring = [u * cos(j * 2 * pi / n) + v * sin(j * 2 * pi / n) for j in range(n)]
    mesh(
        [p + q * k for p, k in [(a, r), (b, r if r2 is None else r2)] for q in ring],
        [tuple(reversed(range(n))), tuple(range(n, n * 2))]
        + [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)],
        m,
    )


def strip(a, b, w, z, h, m):
    dx = b[0] - a[0]
    dy = b[1] - a[1]
    l = hypot(dx, dy)
    u = -dy / l * w / 2
    v = dx / l * w / 2
    prism(
        [(a[0] - u, a[1] - v), (b[0] - u, b[1] - v), (b[0] + u, b[1] + v), (a[0] + u, a[1] + v)], z, h, m
    )


def loop(p, w, z, h, m):
    for a, b in zip(p, p[1:] + p[:1]):
        strip(a, b, w, z, h, m)


def rim(x, y, z, r, w, h, m, n=36, sy=1):
    p = [(x + r * cos(i * 2 * pi / n), y + sy * r * sin(i * 2 * pi / n)) for i in range(n)]
    loop(p, w, z, h, m)


def text(s, x, y, z, size, m, ang=-90, bold=False):
    # faces local -X when angle is -90
    data = bpy.data.curves.new("Lettering", "FONT")
    data.body = s
    data.align_x = "CENTER"
    data.align_y = "CENTER"
    data.size = size
    data.extrude = 0.016
    data.resolution_u = 4
    if bold:
        data.offset = 0.008
    ob = bpy.data.objects.new(s, data)
    active_col.objects.link(ob)
    ob.data.materials.append(colors[m])
    ob.matrix_world = (
        T
        @ Matrix.Translation((x, y, z))
        @ Matrix.Rotation(radians(ang), 4, "Z")
        @ Matrix.Rotation(pi / 2, 4, "X")
    )
    objs.append(ob)


def pairs(lo, hi, n):
    return [lo + (hi - lo) * (i + 0.5) / n for i in range(n)]


def bed(x, y, w, d, height=0.7, c=hedge, z=0.05):
    box(x, y, z, w + 0.32, d + 0.32, 0.24, granite)
    box(x, y, z + 0.24, w, d, height, c)


def hedge_line(a, b, w=1, h=0.77, c=hedge):
    strip(a, b, w + 0.23, 0.04, 0.18, granite)
    strip(a, b, w, 0.22, h, c)


def stairs(x, y, w, n=6):
    for j in range(n):
        box(x - 0.36 * (j + 0.5), y, 0.042, 0.358, w + 0.21 * j, 0.148 * (n - j), edge)
        box(x - 0.36 * (j + 1), y, 0.016 + 0.148 * (n - j), 0.035, w + 0.21 * j, 0.028, gold)


def plinth(pts, h=12.1):
    prism(pts, 0.015, h, stone)
    loop(pts, 0.21, 0.035, 0.57, granite)
    prism(pts, h + 0.015, 0.09, roof)
    loop(pts, 0.3, h + 0.09, 0.68, stone)
    loop(pts, 0.38, h + 0.77, 0.12, edge)


def window(x, y, z, w=1.95, h=1.75, framed=False, detail=True):
    box(x - 0.033, y, z, 0.11, w + 0.22, h + 0.2, shadow)
    box(x - 0.091, y, z + 0.065, 0.058, w + 0.06, h + 0.065, frame)
    box(x - 0.127, y, z + 0.14, 0.024, w - 0.12, h - 0.08, choose(glass))
    if detail:
        for d in (-0.22, 0.22):
            box(x - 0.146, y + w * d, z + 0.12, 0.035, 0.06, h - 0.04, frame)
        box(x - 0.15, y, z + h - 0.24, 0.038, w, 0.055, frame)
        box(x - 0.149, y, z - 0.013, 0.33, w + 0.26, 0.095, granite)
    if framed:
        for s in [-1, 1]:
            box(x - 0.275, y + s * (w / 2 + 0.29), z - 0.003, 0.592, 0.32, h + 0.207, white)
        for a in [z - 0.28, z + h + 0.19]:
            box(x - 0.275, y, a, 0.6, w + 0.9, 0.28, white)


def wall(x, y, ang, length, n, floors=3, featured=(), wide=1.97, pitch=3.70, detail=True):
    with local(x, y, ang):
        for j, u in enumerate(pairs(-length / 2, length / 2, n)):
            for i in range(floors):
                window(0, u, 1.48 + pitch * i, wide, 1.75, j in featured and i < 2, detail)
        if featured:
            box(-0.09, 0, 11.94, 0.27, length, 0.16, edge)
            for j in featured:
                u = pairs(-length / 2, length / 2, n)[j]
                box(-0.19, u, 8.02, 0.4, 4.2, 0.17, granite)
                for s in [-1, 1]:
                    box(-0.155, u + 2.04 * s, 0.63, 0.32, 0.19, 7.46, granite)


def panels(x, y, w, d, angle=-11):
    with local(x, y, angle):
        n = int(d / 2.25)
        for k in range(n):
            v = (k - (n - 1) * 0.5) * 2.27
            box(0, v, 13.05, w, 1.99, 0.09, silver)
            box(0, v, 13.141, w - 0.09, 1.90, 0.045, pv)
            for t in pairs(-w / 2, w / 2, max(2, int(w / 1.25))):
                box(t, v, 13.186, 0.026, 1.9, 0.016, silver)
            box(0, v, 13.19, w - 0.1, 0.025, 0.01, silver)
            for t in [-w * 0.4, 0, w * 0.4]:
                box(t, v, 12.15, 0.12, 0.15, 0.93, granite)


def service(x, y, z=12.11, w=5, d=5):
    box(x, y, z, w, d, 2.7, stone)
    box(x, y, z + 2.69, w + 0.4, d + 0.4, 0.19, edge)
    box(x - w / 2 - 0.03, y, z + 0.03, 0.07, 1, 2.14, frame)
    for s in [-1, 1]:
        disk(x + w * 0.23, y + d * 0.23 * s, z + 2.88, 0.93, 1.58, dark, 12)
        disk(x + w * 0.23, y + d * 0.23 * s, z + 4.46, 0.63, 0.12, shadow, 12)


def shadehouse(x, y, w, d, z=12.12):
    box(x, y, z, w, d, 0.18, edge)
    mesh(
        [(x + i * w / 2, y + j * d / 2, z + 0.18) for i, j in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
        + [(x, y, z + 1.9)],
        [(i, (i + 1) % 4, 4) for i in range(4)],
        white,
    )


# Core campus. All dimensions in metres, grade 0.04
start("01  Site", "Perimeter • ground and cut edge")
foot = [
    (-186, -112),
    (-185, -90),
    (-179, 94),
    (-64, 94),
    (-64, 185),
    (89, 194),
    (91, 200),
    (269, 223),
    (269, 98),
    (232, 97),
    (238, -110),
    (43, -122),
    (-65, -111),
    (-98, -106),
]
prism(foot, -3, 2.65, slate)
prism(foot, -0.35, 0.375, road)
prism(
    [(-186, -112), (-186, -104), (-101, -97), (-90, -100), (-65, -103), (-64, -111), (-98, -106)],
    0.028,
    0.018,
    asphalt,
)
strip((-183, -107.4), (-99, -100.5), 0.16, 0.048, 0.015, white)
batch("Boundary • low masonry")
for i, (a, b) in enumerate(zip(foot, foot[1:] + foot[:1])):
    if i in [0, 9, 12, 13]:
        continue
    strip(a, b, 0.38, 0.02, 1.72, edge)
    strip(a, b, 0.46, 1.74, 0.1, white)
    n = int(math.dist(a, b) / 5)
    for j in range(n):
        t = j / n
        box(a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t, 0.028, 0.48, 0.48, 1.97, granite)
strip((-85, -105), (-65, -110.9), 0.38, 0.03, 1.8, edge)
strip((-185, -103), (-105, -96), 0.38, 0.03, 1.8, edge)
start("02  A   •   Administration", "A | Granite envelope")
with local(14, -3):
    plinth([(0, -32.4), (24.6, -32.4), (24.6, 32.4), (0, 32.4)])
    for s in [-1, 1]:
        wall(0, 20.9 * s, 0, 22.6, 5, featured=(1, 3), wide=1.77)
        wall(12.3, 32.4 * s, -90 * s, 24.6, 5)
        # raised intervals in the parapet
        for yy in [16.3, 25.4]:
            box(-0.11, s * yy, 12.02, 0.52, 4.8, 1.63, stone)
            box(-0.11, s * yy, 13.63, 0.59, 4.9, 0.1, edge)
    wall(24.6, 0, 180, 64.8, 15)
    batch("A | Recessed curtain wall and entrance")
    box(-0.12, 0, 0.04, 0.32, 17.4, 13.91, granite)
    box(-0.32, 0, 0.83, 0.12, 14, 11.8, wheat)
    for j in range(12):
        for k in range(6):
            box(
                -0.412,
                (j - 5.5) * 1.08,
                0.90 + 1.53 * k,
                0.09,
                1.055,
                1.505,
                glass[(j // 3 + k // 3) % 3],
            )
    for j in (-1, 1):
        box(-1.04, j * 7.77, 0.035, 2.14, 1.45, 14, granite)
        box(-0.51, j * 0.89, 0.899, 0.085, 1.74, 2.7, glass[0])
        box(-0.58, j * 0.19, 1.7, 0.05, 0.059, 1.05, silver)
    box(-1.04, 0, 11.81, 2.15, 16.98, 2.28, granite)
    box(-1.03, 0, 14.08, 2.26, 17.06, 0.13, edge)
    text("Darshan", -2.15, -0.55, 13.29, 1.12, chalk, bold=True)
    text("U N I V E R S I T Y", -2.15, -0.55, 12.45, 0.51, chalk)
    # Raised emblem at the side of the wordmark
    for i in range(3):
        box(-2.16, 2.59, 13.42 - i * 0.135, 0.063, 1.33, 0.089, chalk)
    text("DU", -2.175, 2.58, 12.84, 0.69, chalk, bold=True)
    for j in range(12):
        a = j * pi / 12
        b = a + pi / 12
        beam(
            (-2.159, 2.58 + 0.62 * cos(a), 12.74 - 0.51 * sin(a)),
            (-2.159, 2.58 + 0.62 * cos(b), 12.74 - 0.51 * sin(b)),
            0.071,
            chalk,
            6,
        )
    box(-4.47, 0, 0.049, 8.04, 10, 0.847, stone)
    stairs(-8.49, 0, 9.6)
    for side in (-1, 1):
        for x in (-1.19, -10.59):
            box(x, side * 5.15, 0.048, 0.96, 0.94, 5.71, red)
        box(-5.83, side * 5.15, 5.76, 10.42, 0.91, 1.26, red)
    box(-5.75, 0, 5.73, 10.59, 10.98, 0.19, white)
    box(-10.61, 0, 5.751, 0.978, 11.24, 1.28, red)
    box(-5.76, 0, 5.94, 9.4, 9.41, 0.08, granite)
    box(-5.79, 0, 7.03, 10.84, 11.39, 0.087, edge)
    for v in range(-4, 5, 2):
        disk(-6, v, 5.69, 0.18, 0.04, white, 12)
    for i in range(11):
        box(-10.66 - i * 0.71, 0, 0.033, 0.25, 11.7, 0.011, granite)
    for s in (-1, 1):
        bed(-1.33, s * 19.3, 1.8, 25.9, 0.68, shrub)
        for j in range(6):
            bed(-2.41, s * (8.12 + j * 4.32), 0.75, 3.85, 0.39, maroon if j % 2 else lime)
    batch("A | Photovoltaic banks and terrace")
    for s in (-1, 1):
        panels(12.5, 21 * s, 21, 12.2)
        service(9.6, 6.8 * s, 12.13, 4.5, 3.8)
        shadehouse(16.6, s * 5.4, 5.3, 5.3)
        box(9.8, 32.53 * s, 11.58, 8, 4.6, 1.71, stone)
        box(9.8, 32.53 * s, 13.29, 8.47, 4.92, 0.15, edge)


# Repeated L wings, open to a different quadrant in each court.
def elbow(code, title, x, y, a, solar):
    start("03  " + code + "   •   " + title, code + " | Corner plan")
    with local(x, y, a):
        shape = [(0, 15), (15, 15), (15, 0), (36, 0), (36, 36), (0, 36)]
        plinth(shape)
        wall(36, 18, 180, 36, 8)
        wall(18, 36, -90, 36, 8)
        wall(0, 25.5, 0, 21, 5, featured=(1,))
        wall(25.5, 0, 90, 21, 5, featured=(3,))
        wall(5, 15, 90, 10, 2, featured=(0,))
        wall(15, 5, 0, 10, 2, featured=(1,))
        batch(code + " | Tall recessed portal and stair")
        for j in range(3):
            window(15, 11.4, 1.46 + 3.7 * j, 1.17, 1.67)
            with local(11.4, 15, 90):
                window(0, 0, 1.46 + 3.7 * j, 1.17, 1.67)
        with local(12.65, 12.65, 45):
            box(0.5, 0, 0.06, 2.83, 4.59, 12.46, stone)
            box(-0.94, 0, 0.53, 0.13, 4.37, 3.03, glass[0])
            for v in [-1.53, -0.54, 0.54, 1.53]:
                box(-0.974, v, 3.97, 0.16, 0.54, 7.69, glass[1])
            for s in (-1, 1):
                box(-0.985, 2.16 * s, 0.82, 0.21, 0.13, 2.92, silver)
            box(-1.04, 0, 3.65, 0.36, 4.68, 0.19, white)
            # high lintel spanning the internal angle
            for s in (-1, 1):
                box(-1.36, 5.42 * s, 0.03, 3.52, 1.33, 11.54, stone)
            box(-1.33, 0, 11.57, 3.57, 12.17, 2.01, stone)
            box(-1.38, 0, 13.58, 3.73, 12.37, 0.13, edge)
            box(-1.98, 0, 13.97, 0.19, 3.4, 0.89, white)
            text("BLOCK - " + code, -2.1, 0, 14.45, 0.54, navy, bold=True)
            for s in [-1, 1]:
                box(-1.98, s * 0.87, 13.69, 0.12, 0.12, 0.33, silver)
            box(-2.31, 0, 0.05, 4.43, 7.03, 0.83, edge)
            stairs(-4.53, 0, 7.04)
            for j in range(6):
                box(-7.23 - j * 1.35, 0, 0.049, 0.19, 9.18, 0.021, granite)
            if code != "E":
                bed(-10.8, 0, 2.72, 5.31, 0.58, lime)
        for j in (1.8, 6.1):
            bed(j, 13.95, 3.7, 1.2, 0.55, maroon)
            bed(13.95, j, 1.2, 3.7, 0.55, shrub)
        batch(code + " | Terrace")
        if solar:
            panels(8.6, 25.36, 13.1, 17.3, -11.6 - a % 90)
            panels(25.3, 9.5, 16.86, 13.6, -11.6)
        service(29.9, 29.9)
        shadehouse(21, 21, 6.18, 6.18)
        for u, v in [(30, 17), (17, 30)]:
            box(u, v, 12.14, 3.4, 2.4, 1.21, edge)


elbow("C", "Computer science", 1, 41, 0, False)
elbow("B", "Mechanical engineering", 3, -46, -90, True)
elbow("E", "Management", -23, -47, 180, True)


# North academic court
exec((root/"source"/"courts.py").read_text())
start("04  H   •   Computer applications", "H | Four connected wings")
with local(62, 171):
    plinth(
        [
            (-22, -15),
            (-5, -15),
            (-5, -12),
            (5, -12),
            (5, -15),
            (22, -15),
            (22, 15),
            (6, 15),
            (6, 12),
            (-6, 12),
            (-6, 15),
            (-22, 15),
        ],
        16.01,
    )
    for s in [-1, 1]:
        wall(22 * s, 0, 90 + 90 * s, 30, 7, 4, (1, 5))
        for t in [-1, 1]:
            wall(s * 13.6, t * 15, -90 * t, 17, 4, 4, (1,))
            box(12.3 * s, 9 * t, 16.1, 16.8, 14.5, 1.16, granite)
            box(12.3 * s, 9 * t, 17.26, 17.21, 14.94, 0.2, edge)
            for j in range(10):
                box(s * 12.3 + j * 1.6 - 7.2, t * 9, 17.47, 0.071, 14.5, 0.071, stone)
        service(s * 6.4, 0.2, 16.17, 4.37, 4.7)
    box(0, -12.2, 1, 9.95, 0.59, 14.74, glass[1])
    for j in range(7):
        box(j * 1.34 - 4, -12.54, 1, 0.1, 0.1, 14.8, silver)
    for j in range(4):
        box(0, -12.56, 1.04 + j * 3.77, 10.1, 0.22, 0.22, silver)
    box(0, -15.62, 5.52, 11.4, 6.5, 0.59, red)
    for s in (-1, 1):
        box(5.1 * s, -18.42, 0.04, 0.6, 0.6, 5.6, red)
    with local(0, -12, 90):
        box(-2.08, 0, 0.04, 4.3, 9.67, 0.84, stone)
        stairs(-4.23, 0, 9)
    text("BLOCK  H", 0, -12.58, 14.29, 0.87, white, 0)


# Arch roof, workshop and utility structures
def shed(x, y, w, d, h, arch=1.3, m=white):
    with local(x, y):
        box(0, 0, 0.034, w, d, h, stone)
        steps = 16
        for i in range(steps):
            a, b = pi * i / steps, pi * (i + 1) / steps
            y1, y2 = (d / 2 + 0.46) * cos(a), (d / 2 + 0.46) * cos(b)
            z1, z2 = h + 0.04 + arch * sin(a), h + 0.04 + arch * sin(b)
            face(
                [
                    (-w / 2 - 0.5, y2, z2),
                    (w / 2 + 0.5, y2, z2),
                    (w / 2 + 0.5, y1, z1),
                    (-w / 2 - 0.5, y1, z1),
                ],
                m,
            )
            for s in [-1, 1]:
                xx = s * w / 2
                face([(xx, y2, h), (xx, y1, h), (xx, y1, z1), (xx, y2, z2)][::s], edge)
        for u in pairs(-w / 2, w / 2, round(w / 4)):
            for s in (-1, 1):
                box(u, s * (d / 2 + 0.09), h * 0.53, 2.58, 0.2, h * 0.28, glass[3])
                box(u - 1.74, s * (d / 2 + 0.16), 0.02, 0.34, 0.38, h + 0.03, edge)
        for s in [-1, 1]:
            box(w / 2 * s, 0, 0.04, 0.29, 5.4, h * 0.72, granite)
            for j in range(9):
                box(w / 2 * s, 0, 0.31 + j * h * 0.071, 0.34, 5.35, 0.06, silver)


start("05  Workshop and canteens", "W | Barrel vault")
shed(28.4, -99.4, 47.1, 23.5, 6.4, 3.21)
batch("C1 | North canteen and upper floors")
with local(-44.5, 164.4):
    plinth([(-9.7, -11.8), (9.7, -11.8), (9.7, 11.8), (-9.7, 11.8)])
    for t in [-1, 1]:
        wall(t * 9.7, 0, 90 * (1 + t), 23.6, 5, featured=(1, 3))
        wall(0, t * 11.8, -90 * t, 19.4, 4)
    prism([(-3, -2), (3, -2), (0, 4)], 12.13, 0.5, white)
    prism([(-2.6, -1.7), (2.6, -1.7), (0, 3.4)], 12.63, 0.08, glass[3])
    box(9.86, 0, 0.06, 0.19, 4.51, 3.18, glass[0])
    text("CANTEEN", 10, 0, 3.93, 0.52, frame, 90)
batch("C2 | South canteen")
shed(-23, -100.8, 17, 9.5, 4.14, 0.68)
batch("Service buildings")
for x, y, w, d, h in [
    (-157, 84, 10, 10, 3.8),
    (-169, 78, 8, 6, 3.1),
    (-107, 84, 15, 7, 3.4),
    (-72, 87, 10, 8, 3.1),
    (-9, -107, 9, 6, 3.31),
    (129, 91, 7, 5, 3.1),
    (153, 87, 7, 5, 3.2),
]:
    box(x, y, 0.04, w, d, h, stone)
    box(x, y, h + 0.04, w + 0.47, d + 0.47, 0.27, white)
    wall(x, y - d * 0.5, 90, w, max(1, int(w / 4)), 1, wide=1.41)


# Residence halls. Upper storey counts and fenestration are estimates.
def residence(x, y, ang, label, levels=11):
    start("06  Residences", label + " | Residential wings")
    with local(x, y, ang):
        h = levels * 3.12 + 0.78
        plinth([(-19.7, -8.2), (19.7, -8.2), (19.7, 8.2), (-19.7, 8.2)], h)
        for side in (-1, 1):
            wall(side * 19.7, 0, 90 * (1 + side), 16.4, 3, levels, wide=1.64, pitch=3.12, detail=False)
            for v in [-13, 0, 13]:
                box(v, side * 8.76, 0.04, 4.44, 1.47, h + 0.49, edge)
                box(v, side * 9.51, 1, 3.01, 0.19, h - 1.77, granite)
                for j in range(levels):
                    box(v, side * 9.62, 1.32 + j * 3.12, 2.74, 0.21, 1.86, glass[2])
                    box(v, side * 9.84, 1.24 + j * 3.12, 3.72, 0.69, 0.66, white)
                    for a in [-1.68, 1.68]:
                        box(v + a, side * 9.69, 0.61 + j * 3.12, 0.25, 0.62, 3.13, edge)
            for offset in (-17.39, -6.56, 6.56, 17.39):
                wall(
                    offset,
                    side * 8.2,
                    -90 * side,
                    4.2 if abs(offset) > 10 else 8.16,
                    1 if abs(offset) > 10 else 2,
                    levels,
                    wide=2.12,
                    pitch=3.12,
                    detail=False,
                )
            service(9 * side, 4.31, h + 0.11, 4.5, 5.6)
            for s in [-1, 1]:
                box(10.41 * s, side * 8.39, 0.52, 0.61, 0.44, h - 0.2, red)
        box(0, -9.82, 0.28, 3.2, 0.57, 2.88, glass[1])
        box(0, -11.25, 3.64, 7.27, 4.9, 0.49, red)
        for s in [-1, 1]:
            box(s * 3.12, -13.24, 0.04, 0.5, 0.5, 3.62, granite)
        service(0, 0, h + 0.11, 6.41, 6.73)


residence(121, 185, 5, "North hall • west")
residence(239, 201, 5, "North hall • east")
residence(174, -90, 4, "South-east hall")
# Approximate mass under construction. Unfinished faces retained.
start("06  Residences", "North works | Inferred partial structure")
rect(96, 105, 159, 158, 0.035, 0.054, parking)
for k in range(4):
    z = 0.11 + k * 3.28
    box(114, 128, z, 32, 46, 0.32, granite)
    for v in pairs(105, 151, 9):
        for u in [99, 106, 122, 129]:
            box(u, v, z + 0.32, 0.54, 0.54, 2.97, stone)
    if k < 3:
        box(113.8, 128, z + 0.32, 29.63, 42, 2.96, stone)
        if k == 0:
            wall(99, 128, 0, 40, 9, 1, wide=1.36, detail=False)
for x in [99, 129]:
    for y in pairs(105, 151, 11):
        box(x, y, 13.25, 0.41, 0.41, 1.24, red)
box(114, 128, 13.24, 24, 38, 0.21, edge)
for x in [98.3, 130.1]:
    for t in range(14):
        y = 106.8 + t * 3.21
        beam((x, y, 0.1), (x, y, 13.85), 0.048, red, 5)
        if t < 13:
            beam((x, y, 0.1), (x, y + 3.21, 3.37), 0.04, red, 5)
    for z in [1.69, 4.9, 8.12, 11.33, 13.82]:
        beam((x, 106.8, z), (x, 148.53, z), 0.054, red, 5)


# Botanical library. Seeded branching, irregular compound crowns and arched fronds.
def crown(x, y, z, r, c, stretch=1, n=7):
    a = R(0, 6.28)
    p = [(x, y, z - r * stretch * 0.76)]
    for k in range(2):
        for j in range(n):
            b = a + (j + 0.39 * k) * 2 * pi / n
            t = r * R(0.79, 1.13) * (1 - 0.11 * k)
            p.append(
                (x + cos(b) * t, y + sin(b) * t, z + r * stretch * ((k - 0.5) * 0.79 + R(-0.21, 0.21)))
            )
    p.append((x + R(-0.3, 0.3) * r, y + R(-0.3, 0.3) * r, z + r * stretch * R(0.8, 1.15)))
    fs = []
    for j in range(n):
        i = j + 1
        k = (j + 1) % n + 1
        fs.extend([(0, k, i), (i, k, i + n), (i + n, k, k + n), (i + n, k + n, n * 2 + 1)])
    mesh(p, fs, c)


def tree(x, y, r=2.75, shape=1):
    h = r * R(1.49, 1.97)
    beam((x, y, 0.03), (x, y, h), 0.11 * r, wood, 7, 0.051 * r)
    offset = R(0, 6.28)
    for i in range(3):
        a = i * 2 * pi / 3 + offset
        xx = x + 0.49 * r * cos(a)
        yy = y + 0.49 * r * sin(a)
        zz = h + R(-0.15, 0.28) * r
        beam((x, y, h * 0.45), (xx, yy, zz), 0.056 * r, wood, 5, 0.03 * r)
        crown(xx, yy, zz, r * 0.73, choose(fol[:6]), shape)
    crown(x, y, h + 0.52 * r, r * 0.8, choose(fol[1:]), shape)


def avenue(a, b, spacing=5.2, r=2.7, shape=1):
    n = max(1, round(math.dist(a, b) / spacing))
    for j in range(n):
        t = (j + 0.47) / n
        tree(
            a[0] + (b[0] - a[0]) * t + R(-0.5, 0.5),
            a[1] + (b[1] - a[1]) * t + R(-0.4, 0.4),
            r * R(0.79, 1.08),
            shape,
        )


def palm(x, y, h=8.7):
    a = R(0, 6.28)
    scale = h / 8.7
    with local(x, y, a * 180 / pi):
        beam((0, 0, 0.05), (0, 0, 1.18), 0.37, red, 10, 0.263)
        beam((0, 0, 1.18), (0, 0, 1.8), 0.263, white, 10, 0.216)
        beam((0, 0, 1.8), (0.23, 0, h - 0.93), 0.218, trunk, 9, 0.157)
        beam((0.23, 0, h - 0.93), (0.27, 0, h), 0.22, shrub, 8, 0.17)
        for j in range(14):
            theta = j * 2.4
            a = Vector((cos(theta), sin(theta), 0))
            b = Vector((-sin(theta), cos(theta), 0))
            L = scale * R(2.55, 3.99) * (1 if j < 10 else 0.68)
            end = R(-2.37, -0.34) if j < 10 else R(0.64, 1.8)
            m = choose(frond)

            def pos(t):
                return Vector((0.26, 0, h + scale * (4.65 * t * (1 - t) + end * t))) + a * t * L

            for k in range(6):
                t = k / 6
                t1 = (k + 1) / 6
                P = pos(t)
                Q = pos(t1)
                wid = (0.11 + 0.42 * sin(pi * t)) * scale
                wid2 = (0.09 + 0.43 * sin(pi * t1)) * scale
                for s in (-1, 1):
                    A = P + b * wid * s + a * wid * 0.34 - Vector((0, 0, 0.52 * wid))
                    B = Q + b * wid2 * s + a * wid2 * 0.18 - Vector((0, 0, 0.65 * wid2))
                    face([P, Q, B, A][::s], m)
                    if h > 7.8 and k > 0:
                        face([A, A + b * s * 0.14 + a * 0.21 - Vector((0, 0, 0.22)), B][::-s], m)


def bush(x, y, r, c=shrub, z=0.25):
    beam((x, y, 0.03), (x, y, z + 0.6 * r), 0.084, wood, 6)
    crown(x, y, z + 0.67 * r, r, c, 1.23, 8)


def flowerbed(x, y, w, d):
    bed(x, y, w, d, 0.38, hedge)
    n = max(2, int(max(w, d) / 0.55))
    for j in range(n):
        t = (j + 0.5) / n - 0.5
        crown(
            x + (t * w if w > d else 0),
            y + (t * d if w <= d else 0),
            0.8,
            0.35,
            choose([maroon, lime, gold, maroon]),
            0.69,
            5,
        )


def island(x1, y1, x2, y2, z=0.025, c=lawn):
    rect(x1, y1, x2, y2, z + 0.01, 0.18, granite)
    rect(x1 + 0.32, y1 + 0.32, x2 - 0.32, y2 - 0.32, z + 0.19, 0.044, c)


def curb(a, b, w=0.22):
    n = max(1, int(math.dist(a, b) / 1))

    def point(t):
        return tuple(x + (y - x) * t / n for x, y in zip(a, b))

    for j in range(n):
        strip(point(j), point(j + 1), w, 0.031, 0.15, white if j % 2 else yellow)


def lamp(x, y, h=5.35):
    disk(x, y, 0.03, 0.21, 0.42, granite, 8)
    beam((x, y, 0.45), (x, y, h), 0.088, dark, 8, 0.057)
    disk(x, y, h, 0.22, 0.4, white, 8)
    disk(x, y, h + 0.4, 0.32, 0.085, dark, 8)


def fountain(x, y):
    disk(x, y, 0.27, 2.67, 0.71, red, 48)
    disk(x, y, 0.98, 2.7, 0.091, wheat, 48)
    disk(x, y, 1.071, 2.41, 0.02, aqua, 48)
    disk(x, y, 1.08, 0.52, 0.27, edge)
    for j in range(8):
        a = j * pi / 4
        for k in range(6):

            def p(t):
                return (
                    x + cos(a) * (0.24 + 1.72 * t),
                    y + sin(a) * (0.24 + 1.72 * t),
                    1.34 + 2 * t * (1 - t) - 0.25 * t,
                )

            beam(p(k / 6), p((k + 1) / 6), 0.022, white, 5)


def flag(x, y):
    beam((x, y, 1.06), (x, y, 14.65), 0.092, silver, 10, 0.049)
    disk(x, y, 14.61, 0.104, 0.14, gold, 12)

    def point(u, v):
        return (x + 0.27 * sin(2.23 * u), y + u, 14.42 - v + 0.095 * sin(u * 3) - 0.094 * u)

    for i, c in enumerate([saffron, white, green]):
        for j in range(16):
            a = j * 0.211
            b = a + 0.211
            face(
                [
                    point(a, i * 0.75),
                    point(b, i * 0.75),
                    point(b, (i + 1) * 0.75),
                    point(a, (i + 1) * 0.75),
                ],
                c,
            )
    for j in range(24):
        a = j * 2 * pi / 24
        b = a + pi / 12

        def chakra(t, r):
            pt = point(1.68 + r * cos(t), 1.125 + r * sin(t))
            return (pt[0] - 0.012, pt[1], pt[2])

        beam(chakra(a, 0.32), chakra(b, 0.32), 0.018, navy, 4)
        beam(chakra(a, 0), chakra(a, 0.32), 0.009, navy, 4)


start("07  Gardens", "Central garden 1 | Terraces and platform")
island(-52, -19, -1, 18)
rect(-9.51, -18.4, -1.31, 17.5, 0.264, 0.032, pave)
for side in [-1,1]:
    y = -.5+side*9.5
    rect(-8.7,y-3.44,-2,y+3.44,.296,.015,wheat)
    fountain(-5.37,y)
    for i in range(4):
        box(-5.39,-.5+side*(4.28+i*.34),.313,4.7,.337,(4-i)*.184,edge)
    for u in [14,15.18,16.36]:
        for v in [-7.9,-2.9]:
            bush(v,-.5+side*u,.52,hedge,.4)
box(-5.39,-.5,.31,6.91,8,.78,granite)
box(-5.39,-.5,1.09,7.12,8.23,.09,edge)
flag(-4.04,-.5)
# Paving flecks and garden border
for y in [-19.41, 18.44]:
    strip((-52, y), (-0.7, y), 0.19, 0.031, 0.021, line)
for x in [-52.4, -0.55]:
    strip((x, -19.52), (x, 18.52), 0.19, 0.031, 0.017, line)
batch("Central garden 1 | Royal palms")
for s in (-1, 1):
    y = -0.5 + s * 16.51
    for x in pairs(-51.2, -9.6, 8):
        palm(x, y, R(7.65, 9.81))
    for x in pairs(-51.2, -9.6, 16):
        bush(x, y - s * 1.05, R(0.8, 1.08), choose([shrub, hedge]), 0.42)
for y in [-12.5, 11.5]:
    palm(-11.36, y, 8.21)
for y in pairs(-10.8, 9.8, 8):
    bush(-10.7, y, 0.92, shrub, 0.53)
for y in [-16, 15]:
    for x in [1.2, -53.6]:
        lamp(x, y)
batch("Core | South greens and median")
island(-32, -44, -1.5, -31.05)
for y in (-42, -33):
    bush(-29.4, y, 1.58)
for x in [-21, -6]:
    palm(x, -37.55, 6.05)
hedge_line((-32, -27.16), (-6, -27.16), 1.14, 0.62)
hedge_line((-18, -53), (-17, -74), 1.05, 0.66)
hedge_line((-9.8, -53), (-9.2, -74), 1.05, 0.66)
for s in (-1, 1):
    for v in range(4):
        bush(10.32, -3 + s * (9 + v * 5.11), 0.97, hedge, 0.5)
        bush(9.87, -3 + s * (10.4 + v * 5.11), 0.74, lime, 0.42)
for x, y in [(1, 34), (-49, -25), (-41, -26), (-4, -65), (-20, -80), (-25, 29), (-23, 48), (-53, 23)]:
    lamp(x, y)
island(-33, 25, -3, 36)
island(-33, 35, -19, 58)
for y in [32, 39, 47, 53]:
    tree(-26, y, 3.46)
for y in [-34, 5]:
    curb((8, y), (8, y + 23))
for x, y in [(-55, 77), (-47, 80), (-33, 81), (-22, 78), (-2, 72), (-3, 63)]:
    tree(x, y, 3.9)
island(-57, 73, -26, 87)
# Garden 2 fan and the twin shaded paths
batch("Central garden 2 | Fan lawn and paths")
fan = [(-4, 106), (35, 94)]
for j in range(12):
    a = radians(-19 + j * 38 / 11)
    fan.append((-27 + 67 * cos(a), 118 + 67 * sin(a)))
fan.extend([(35, 142),(-4, 130)])
prism(fan, 0.042, 0.157, granite)
prism(fan, 0.2, 0.072, lawn)
loop(fan, 0.37, 0.27, 0.13, edge)
for j in range(11):
    a = radians(-19 + j * 38 / 10)
    bush(-27 + 65 * cos(a), 118 + 65 * sin(a), 0.86, shrub, 0.36)
# Twin cantilever shelters looking across the fan lawn
for s in (-1, 1):
    with local(1.5, 118 + s * 21.9, 180):
        box(0, 0, 0.039, 15, 8.29, 0.095, edge)
        for y in [-3.93, 3.93]:
            hedge_line((-7.4, y), (7.4, y), 0.48, 0.58)
        for t in (-2.64, 2.64):
            beam((4.54, t, 0.13), (-0.36, t, 5.44), 0.22, oxide, 4)
            for x in [-4.54, -1.98, 1.08]:
                box(x, t * 0.69, 0.48, 0.56, 2.78, 0.113, wood)
                for dy in [-1, 1]:
                    box(x, t * 0.69 + dy, 0.12, 0.4, 0.22, 0.36, granite)
        for v in [-3.95, 3.95]:
            beam((-6.87, v, 4.05), (6.87, v, 5.88), 0.18, oxide, 4)
        for j in range(30):
            v = -4 + j * 0.27
            beam((-6.91, v, 4.13), (6.91, v, 5.96), 0.197, edge if j % 3 else silver, 4)
        for x in [-6.89, 6.89]:
            box(x, 0, 4.031 + x * 0.133 + 0.79, 8 * 0.031, 8.25, 0.48, edge)
        for x in [-8, 8]:
            palm(x, -1.06 * s, 6.58)
    with local(18, 118 + s * 20, s * 18):
        hedge_line((-9, 0), (11, 0), 1.29, 0.85)
        for v in [-6, 3, 10]:
            palm(v, s * 1.44, 6.86)
# Round planter in front of D, terraced red seating edge
disk(-12.3, 118.4, 0.043, 2.1, 0.51, stone, 28)
disk(-12.3, 118.4, 0.553, 1.95, 0.09, soil)
for i in range(10):
    bush(-12.3 + cos(i * 0.628) * 1.36, 118.4 + sin(i * 0.628) * 1.36, 0.52, shrub, 0.63)
palm(-12.3, 118.4, 4.5)
rect(-6.7, 107.5, 1.25, 129.4, 0.04, 0.21, edge)
rect(-6.31, 108, 1, 128.91, 0.25, 0.083, pave)
for i in range(3):
    box(-0.42 + i * 0.78, 118.25, 0.31, 0.79, 21.52, 0.34 * (i + 1), granite)
for y in [94, 101, 134, 141]:
    palm(-19.3, y, 8.97)
    palm(-22.2, y + 2, 8.43)
for x, y in [(-15, 107), (-15, 130), (8, 150), (-16, 150), (23, 150), (-51, 148), (34, 148), (37, 90)]:
    palm(x, y, 7.7)
for y in [98, 130, 142]:
    lamp(-12, y)
for t in [-1, 1]:
    for i in range(4):
        bush(-20.36, 118 + t * (9.2 + i * 4.65), 1.23, hedge, 0.3)
for x in [12, 18, 23, 27]:
    bush(x, 153, 1.16)
start("08  Sports", "Cricket | Outfield and wicket")
prism([(51, -10), (161, -10), (157, 87), (47, 92)], 0.035, 0.041, grass)
with local(104, 40, 2):
    disk(0, 0, 0.077, 53.7, 0.044, turf, 100, 0.902)
    # Mower stripes clipped to the ellipse
    for j in range(-5, 6):
        coords = []
        for dx in [-2.12, 2.12]:
            xx = j * 8.47 + dx
            yy = 0.902 * sqrt(53.6**2 - xx**2)
            coords.append((xx, -yy))
        prism(
            [*coords, (coords[1][0], -coords[1][1]), (coords[0][0], -coords[0][1])], 0.121, 0.006, swath
        )
    rim(0, 0, 0.127, 51.8, 0.168, 0.029, white, 104, 0.902)
    box(0, 1, 0.132, 29, 9.75, 0.023, sand)
    box(0, 1, 0.155, 24, 3.48, 0.017, wheat)
    for s in [-1, 1]:
        for xx in [8.844, 10.06]:
            box(xx * s, 1, 0.173, 0.075, 3.97, 0.016, chalk)
        for sy in [-1, 1]:
            box(10 * s, 1 + sy * 1.32, 0.173, 2.3, 0.078, 0.015, chalk)
        for k in [-1, 0, 1]:
            disk(10.06 * s, 1 + k * 0.093, 0.18, 0.022, 0.713, wood, 6)
        box(10.06 * s, 1, 0.89, 0.045, 0.26, 0.036, wood)


def flood(x, y):
    beam((x, y, 0.08), (x, y, 15.92), 0.19, silver, 8, 0.095)
    for j in range(3):
        box(x + 0.42 * (j - 1), y, 15.44, 0.42, 0.22, 0.64, dark)
        box(x + 0.42 * (j - 1), y - 0.12, 15.47, 0.36, 0.08, 0.59, white)


def court(x, y, w, d, color, kind):
    box(x, y, 0.087, w + 3, d + 3, 0.042, color)
    box(x, y, 0.13, w, d, 0.02, blue if kind == "net" else terra)
    loop(
        [(x - w / 2, y - d / 2), (x + w / 2, y - d / 2), (x + w / 2, y + d / 2), (x - w / 2, y + d / 2)],
        0.095,
        0.153,
        0.013,
        white,
    )
    box(x, y, 0.153, w, 0.09, 0.013, white)
    for s in (-1, 1):
        if kind == "net":
            box(x, y + s * 3, 0.153, w, 0.082, 0.021, white)
            beam((x + s * (w / 2 + 0.48), y, 0.08), (x + s * (w / 2 + 0.48), y, 2.64), 0.065, dark)
        else:
            v = y + s * (d / 2 - 2.88)
            loop(
                [(x - 2.42, v - 2.88), (x + 2.42, v - 2.88), (x + 2.42, v + 2.88), (x - 2.42, v + 2.88)],
                0.08,
                0.154,
                0.012,
                white,
            )
            rim(x, y + s * (d / 2 - 5.76), 0.09, 1.8, 0.083, 0.079, white, 24)
            box(x, y + s * (d / 2 + 1), 0.05, 0.19, 0.19, 3.4, silver)
            box(x, y + s * d / 2, 3.37, 0.14, 2.26, 0.16, silver)
            box(x, y + s * (d / 2 - 1), 2.95, 1.86, 0.11, 1.09, white)
            rim(x, y + s * (d / 2 - 1.4), 3.05, 0.28, 0.046, 0.053, red, 14)
    if kind == "net":
        for i in range(7):
            box(x, y, 1.46 + i * 0.16, w + 0.92, 0.035, 0.024, dark if i < 6 else white)
        for v in pairs(x - w / 2, x + w / 2, 28):
            box(v, y, 1.46, 0.02, 0.034, 0.96, dark)
    else:
        rim(x, y, 0.15, 1.86, 0.08, 0.02, white, 27)


for x, y in [(48, 80), (48, -5), (160, -5), (157, 78), (97, -14), (104, 96), (177, -54)]:
    flood(x, y)
batch("Sport courts | Central, north and east")
rect(-64, 25, -34, 61, 0.04, 0.023, sand)
for x in [-56, -42]:
    box(x, 43, 0.082, 9, 18, 0.015, sand)
    loop([(x - 4.5, 34), (x + 4.5, 34), (x + 4.5, 52), (x - 4.5, 52)], 0.075, 0.099, 0.016, white)
    for side in (-1, 1):
        beam((x + side * 5.14, 43, 0.08), (x + side * 5.14, 43, 2.55), 0.068, white)
    for v in range(6):
        box(x, 43, 1.51 + v * 0.2, 10.33, 0.022, 0.026, dark if v < 5 else white)
rect(45, 101, 88, 145, 0.041, 0.03, parking)
court(57, 123, 15, 28, teal, "basket")
court(76.5, 122, 9, 18, terra, "net")
# The open dirt ground is distinct from the fenced pitch between the two halls.
rect(166, 107, 260, 165, 0.043, 0.03, sand)
for x in [166, 255]:
    for y in [107, 163]:
        lamp(x, y, 8.7)
strip((93, 163), (259, 177), 7, 0.05, 0.04, asphalt)
strip((161, 101), (161, 169), 5.3, 0.05, 0.035, asphalt)
with local(181, 188, 5):
    box(0, 0, 0.042, 42, 17, 0.045, teal)
    box(-16.5, 0, 0.089, 8.8, 16.84, 0.052, blue)
    box(-16.5, 0, 0.142, 8.7, 4.4, 0.037, terra)
    for y in [-8.5, 8.5]:
        for x in range(-21, 22, 3):
            box(x, y, 0.14, 0.11, 0.11, 6.4, silver)
        for z in [1.14, 3.72, 6.52]:
            box(0, y, z, 42, 0.12, 0.099, silver)
    for x in [-21, -12, 21]:
        for j in range(-8, 9, 4):
            box(x, j, 0.14, 0.12, 0.12, 6.4, silver)
        for z in [1.14, 3.72, 6.52]:
            box(x, 0, z, 0.12, 17, 0.099, silver)
    for j in range(35):
        box(j * 1.23 - 21, 0, 6.42, 0.041, 17, 0.034, shrub)
    for j in range(15):
        box(0, j * 1.2 - 8.4, 6.45, 42, 0.036, 0.043, shrub)
# Eastern yards and southeast green
rect(165, -8, 225, 87, 0.04, 0.045, parking)
rect(216, -4, 228, 88, 0.09, 0.05, grass)
# Secondary practice field
batch("South playing field | Open practice ground")
rect(56, -103, 143, -22, 0.044, 0.071, sand)
for y in [-57, -76]:
    box(97, y, 0.12, 23, 3.27, 0.02, wheat)
    for x in [87, 107]:
        box(x, y, 0.14, 0.094, 4.3, 0.04, white)
        for s in [-0.11, 0, 0.11]:
            disk(x, y + s, 0.18, 0.03, 0.75, wood, 5)
disk(123, -27, 0.12, 4.3, 4.18, wheat, 36)
disk(123, -27, 4.3, 4.54, 0.21, edge, 36)
disk(123, -27, 4.51, 0.78, 0.28, granite)
rect(149, -105, 224, -21, 0.04, 0.045, asphalt)
prism([(163, -21), (186, -21), (186, -70)], 0.086, 0.034, grass)
island(188, -58, 223, -23)
rect(191, -54, 207, -28, 0.27, 0.04, lawn)
rect(196, -100, 221, -74, 0.096, 0.06, parking)
for x in range(199, 221, 4):
    box(x, -87, 0.166, 2.13, 18, 0.2, granite)
    for y in range(-95, -78, 3):
        box(x, y, 0.366, 1.69, 2.48, 0.14, hedge)
# Bus depot and approach axis
start("09  Arrival", "Gate | Red arch and cylindrical lodge")
with local(-95, -94, 90):
    for y in [-6.45, 6.45]:
        disk(0, y, 0.04, 1.78, 5.44, stone, 28)
        for t in [-0.67, 0, 0.67]:
            with local(0, y, t * 60):
                box(-1.772, 0, 1.32, 0.11, 0.73, 1.24, frame)
                box(-1.84, 0, 1.43, 0.056, 0.61, 1.04, glass[0])
    box(0, 0, 5.48, 5.52, 17, 0.85, red)
    box(0, 0, 6.33, 5.75, 17.17, 0.094, edge)
    box(-2.82, -8.68, 0.05, 0.73, 4.62, 7.44, red)
    box(-3.21, -8.68, 2.96, 0.098, 3.86, 3.7, white)
    text("Darshan", -3.32, -8.68, 5.11, 0.75, red, bold=True)
    text("U N I V E R S I T Y", -3.32, -8.68, 4.44, 0.335, dark)
    for s in [-1, 1]:
        box(0, 10 * s, 0.04, 0.48, 4.8, 1.44, red)
        bed(-0.95, s * 10.13, 1.27, 4.9, 0.6)
        palm(-1.15, 11.53 * s, 5.74)
        box(2.47, s * 5.63, 0.05, 0.48, 0.48, 2.18, granite)
        box(2.51, s * 7.86, 1.21, 0.11, 4.41, 0.14, dark)
batch("Arrival | Flower median and turning circle")
for y1, y2 in [(-84, -63), (-61, -39), (-37, -13)]:
    flowerbed(-95, (y1 + y2) / 2, 1.39, y2 - y1)
for x in [-103.2, -86.8]:
    hedge_line((x, -87), (x, -12), 1.61, 0.79)
    curb((x + (-1 if x > -95 else 1), -86), (x + (-1 if x > -95 else 1), -11))
    for y in pairs(-86, -12, 12):
        palm(x, y, R(7.85, 9.69))
    for y in pairs(-83, -15, 4):
        lamp(x + (-1 if x < -95 else 1) * 1.22, y, 7.55)
disk(-95, -4, 0.032, 10, 0.032, edge, 48)
disk(-95, -4, 0.075, 4.16, 0.34, granite, 36)
disk(-95, -4, 0.415, 3.94, 0.12, lawn, 36)
rim(-95, -4, 0.55, 3.32, 1.04, 0.68, shrub)
beam((-95, -4, 0.55), (-95, -4, 15.87), 0.164, silver, 10, 0.058)
disk(-95, -4, 15.87, 1.09, 0.19, granite, 12)
for j in range(5):
    disk(-95 + 0.75 * cos(j * 1.257), -4 + 0.75 * sin(j * 1.257), 15.6, 0.24, 0.27, white, 8)
for x1, x2 in [(-166, -110), (-82, -66)]:
    for y in [-12, 4.66]:
        hedge_line((x1, y), (x2, y), 1.48, 0.81)
for s in (1, -1):
    for x in pairs(-166, -106, 8):
        palm(x, -4 + s * 8.65, R(6.48, 8.31))
batch("P2 | Covered two-wheeler parking")
for x in [-87, -80, -73]:
    for y in pairs(11, 66, 11):
        for s in [-1, 1]:
            box(x + s * 2.62, y, 0.04, 0.12, 0.12, 3.21, silver)
    box(x, 38, 3.25, 6.75, 56, 0.24, edge)
    box(x, 38, 3.49, 6.71, 55.9, 0.09, white)
    for y in range(11, 66, 2):
        box(x, y, 3.58, 6.63, 0.074, 0.046, silver)


def bus(x, y, a):
    with local(x, y, a):
        box(0, 0, 0.52, 10.16, 2.43, 2.48, yellow)
        box(0, 0, 3, 10.05, 2.39, 0.16, wheat)
        box(0.8, 0, 3.16, 2.94, 1.29, 0.13, edge)
        for s in [-1, 1]:
            box(0, s * 1.23, 1.79, 9.84, 0.068, 0.99, dark)
            for t in pairs(-4.89, 4.89, 10):
                box(t, s * 1.263, 1.86, 0.873, 0.062, 0.81, glass[2])
            box(0, s * 1.23, 1.09, 10.03, 0.08, 0.14, dark)
            box(s * 5.1, 0, 1.53, 0.11, 2.19, 1.26, glass[0])
            box(s * 5.1, 0, 0.48, 0.19, 2.44, 0.25, dark)
            for u in [-3.24, 3.29]:
                beam((u, s * 1.04, 0.56), (u, s * 1.31, 0.56), 0.55, dark, 11)
                beam((u, s * 1.314, 0.56), (u, s * 1.34, 0.56), 0.23, silver, 9)
            box(5.13, s * 0.85, 0.86, 0.16, 0.42, 0.29, white)
            box(-5.1, s * 0.98, 0.92, 0.15, 0.28, 0.47, red)
        box(5.182, 0, 1.56, 0.056, 0.063, 1.22, dark)


def car(x, y, angle):
    with local(x, y, angle):
        c = choose([white, edge, glass[3], red, silver, white])
        box(0, 0, 0.29, 4.3, 1.82, 0.78, c)
        box(-0.12, 0, 1.07, 2.51, 1.69, 0.63, glass[1])
        box(-0.13, 0, 1.7, 2.33, 1.74, 0.09, c)
        for s in [-1, 1]:
            for u in [-1.39, 1.39]:
                beam((u, 0.79 * s, 0.4), (u, 0.985 * s, 0.4), 0.35, dark, 8)


batch("P1 | Bus bays • north")
rect(-162, 8, -107, 71, 0.032, 0.04, parking)
rect(-166, -83, -107, -15, 0.036, 0.039, parking)
for i, x in enumerate([-154, -135, -116]):
    for j, y in enumerate(pairs(8, 69, 15)):
        box(x, y - 1.84, 0.079, 11.2, 0.11, 0.016, white)
        if j in [[3, 7, 8, 12], [2, 5, 6], [1, 13]][i]:
            continue
        bus(x + R(-0.75, 0.75), y, 180 if i == 2 else 0)
batch("P1 | Bus bays • south")
for i, x in enumerate([-156, -137, -117]):
    for j, y in enumerate(pairs(-66, -16, 12)):
        box(x, y - 1.88, 0.078, 11.45, 0.12, 0.016, white)
        if j > 10 - i * 2 or j in [2, 6]:
            continue
        bus(x + R(-0.6, 0.6), y, 180 if i == 2 else 0)
batch("P3 | Cars")
for y in [-72, -80]:
    for x in pairs(-162, -109, 19):
        box(x - 1.31, y, 0.082, 0.093, 5.02, 0.015, white)
        if R(0, 1) > 0.35:
            car(x, y, 90)
rect(-82, -86, -68, -15, 0.032, 0.043, parking)
for y in pairs(-85, -16, 23):
    box(-78, y - 1.37, 0.078, 5, 0.07, 0.016, white)
    if R(0, 1) > 0.41:
        car(-78, y, 0)
# Shelter belts. Preserve the openings along the approach.
start("10  Landscape", "West shelter belts")
for a, b, r in [
    ((-174, -87), (-172, 73), 3.73),
    ((-171, 89), (-117, 89), 3.98),
    ((-162, 75), (-112, 75), 3.05),
    ((-105, 8), (-105, 70), 2.56),
    ((-95, 10), (-95, 73), 2.78),
    ((-69, -86), (-69, -18), 2.76),
    ((-162, -88), (-107, -88), 2.73),
    ((-167, -96), (-107, -91), 3.58),
    ((-82, -94), (-31, -94), 3.47),
]:
    avenue(a, b, r * 1.68, r)
batch("North perimeter")
for a, b in [
    ((-61, 79), (-61, 182)),
    ((-60, 182), (84, 191)),
    ((91, 196), (265, 220)),
    ((265, 218), (265, 101)),
    ((267, 100), (168, 100)),
    ((88, 146), (89, 188)),
]:
    avenue(a, b, 5.31, 3.17)
batch("Cricket and south perimeter")
for a, b in [
    ((45, 94), (181, 94)),
    ((45, 89), (45, -83)),
    ((54, -14), (159, -15)),
    ((54, -19), (54, -108)),

    ((230, -106), (57, -115)),
    ((-40, -107), (2, -114)),
]:
    avenue(a, b, 4.84, 2.73, 1.27)
for a, b in [
    ((159, 4), (159, 86)),
    ((48, 98), (82, 98)),
    ((94, 104), (254, 104)),
    ((189, -61), (221, -61)),
    ((188, -68), (163, -21)),
    ((80, -108), (110, -108)),
]:
    hedge_line(a, b, 1.62, 1.21)
batch("Residence walks")
for x1, x2, y in [(99, 140, 166), (216, 258, 180), (153, 192, -105)]:
    for x in pairs(x1, x2, 7):
        palm(x, y + (x - x1) * 0.087, 6.71)
for y in [18, 33, 48, 63]:
    palm(-65, y, 6.8)
for i in range(5):
    x = 136 + i * 5.38
    tree(x, 88, 2.13)
start("11  Paths", "Pavers and garden edging")
# Contrasting paving at the courts and main drive
for x in [-104, -86]:
    strip((x, -87), (x, -10), 0.16, 0.029, 0.011, line)
for y in [-13, 5]:
    strip((-167, y), (-109, y), 0.13, 0.029, 0.011, line)
for x in [-58, -55, -1, 7.7]:
    for y1, y2 in [(-17, 17)] if x < 0 else [(-38, -11), (5, 35)]:
        strip((x, y1), (x, y2), 0.095, 0.028, 0.014, line)
for y in [-30, -24, -20, 19, 24]:
    strip((-53, y), (-4, y), 0.105, 0.03, 0.014, line)
for y in [-36, 37, 83, 150]:
    strip((-23, y), (35, y), 0.124, 0.031, 0.012, line)
for y in range(-89, -10, 3):
    box(-95, y, 0.029, 17.71, 0.039, 0.011, line)
for y in range(-31, 34, 3):
    box(3.83, y, 0.027, 8.09, 0.038, 0.01, line)
for x in range(-52, -1, 3):
    for y in [-22, 21]:
        box(x, y, 0.028, 0.048, 5.68, 0.011, line)
for a, b in [
    ((-63, 66), (-38, 66)),
    ((-54, -42), (-37, -42)),
    ((-12, 77), (-12, 93)),
    ((-7, 41), (-7, 56)),
    ((-42, 68), (-37, 68)),
    ((41, 39), (41, 76)),
    ((-19, 86), (-19, 95)),
    ((31, 153), (44, 153)),
    ((80, 150), (85, 150)),
]:
    hedge_line(a, b, 1.09, 0.7, hedge)
for x, y in [
    (-27, 67),
    (-45, 66),
    (-7, 42),
    (36, 36),
    (-18, -39),
    (-24, 81),
    (-14, 84),
    (-42, -42),
    (42, 63),
    (41, 48),
    (-15, 137),
]:
    bush(x, y, 1.41, shrub, 0.52)
for y in [-30, -24, -18, -12, 6, 12, 18, 24]:
    flowerbed(9.01, y, 0.62, 3.39)
for x, y, a in [
    (-16, 25, 0),
    (-12, 25, 0),
    (-22, -32, 180),
    (-17, -32, 180),
    (-13, 97, 0),
    (19, 100, 10),
    (9, 140, -10),
]:
    with local(x, y, a):
        box(0, 0, 0.5, 2.3, 0.51, 0.12, wood)
        box(0, 0.26, 0.58, 2.3, 0.095, 0.53, wood)
        for t in [-0.87, 0.87]:
            box(t, 0, 0.035, 0.15, 0.45, 0.49, dark)
exec((root / "source" / "finish.py").read_text())
