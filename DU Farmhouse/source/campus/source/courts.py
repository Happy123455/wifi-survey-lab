"""North court. Local Y from the front doors towards the rear of the building."""

cream = mat("Ivory plaster", "fff0d3")
oak = mat("Library walnut", "684535")
tile = mat("Polished floor tile", "d8d1c5", 0.36)
rail = mat("Brushed steel handrail", "91989b", 0.32, 0.25)
blueblack = mat("Directory blue", "172f42")
books = [
    mat("Binding " + str(i), c)
    for i, c in enumerate(["ce6131", "568584", "d2ac60", "698299", "714047", "f2dfc2"])
]
levels = [0.93, 6.13, 10.09, 14.05]


def rails(a, b, z, up=0):
    n = math.ceil(math.dist(a, b) / 0.86)
    for u in range(n + 1):
        t = u / n
        x, y = [h + (k - h) * t for h, k in zip(a, b)]
        disk(x, y, z + t * up - 0.12, 0.026, 1.14, rail, 8)
    for h in (0.32, 0.68, 1.02):
        beam((*a, z + h), (*b, z + h + up), 0.036 if h == 1.02 else 0.019, rail, 8)


def exterior(code):
    inside = code == "G"
    box(0, 12, 0.03, 56.8, 24, 0.718 if inside else 0.90, granite if inside else stone)
    if not inside:
        box(0, 12, 0.93, 56.7, 23.86, 13.1, stone)
    for s in [-1, 1]:
        box(17.05 * s, 0.14, 0.74, 22.7, 0.28, 13.31, stone)
        box(28.26 * s, 12, 0.72, 0.28, 24, 13.33, stone)
        # Alternating projected double window bays
        box(18.32 * s, -0.64, 0.03, 8.5, 1.38, 14.93, stone)
        box(18.32 * s, -0.66, 14.96, 8.62, 1.55, 0.14, edge)
        for xx in [7.94, 11.98, 16.56, 20.08, 24.28, 27.12]:
            with local(s * xx, -1.33 if 14 < xx < 22 else 0, 90):
                for j, z in enumerate(levels[:-1]):
                    window(0, 0, z + 0.87, 1.67 if xx > 22 else 1.94, 1.63, j == 1 and xx in [11.98, 24.28])
        with local(28.4 * s, 12, 180 if s > 0 else 0):
            for v in pairs(-12, 12, 6):
                for z in levels[:-1]:
                    window(0, v, z + 0.88, 1.92, 1.62)
        service(17.6 * s, 13, 14.05, 4, 4)
        bed(16.9 * s, -2.52, 21, 1.4, 0.39, shrub)
    box(0, 23.86, 0.81, 56.8, 0.28, 13.26, stone)
    with local(0, 24, -90):
        for v in pairs(-28.4, 28.4, 14):
            for z in levels[:-1]:
                window(0, v, z + 0.88)
    p = [(-28.4, 0), (28.4, 0), (28.4, 24), (-28.4, 24)]
    loop(p, 0.3, 14.05, 0.62, stone)
    loop(p, 0.4, 14.67, 0.12, edge)
    if not inside:
        box(0, 12, 14.03, 56.8, 24, 0.03, roof)
    batch(code + " | Six lights over portico")
    box(0, -1.85, 0.035, 9.35, 3.84, 0.895, wheat)
    with local(0, -3.77, 90):
        stairs(0, 0, 9.2)
    for s in (-1, 1):
        box(5.26 * s, -1.45, 0.03, 1.24, 3.48, 7.96, stone)
        box(5.26 * s, -1.45, 0.03, 1.31, 3.58, 0.71, granite)
        box(3.28 * s, -0.12, 0.93, 2.67, 0.32, 5.87, glass[1] if inside else wheat)
        for u in (2, 3.3, 4.6):
            box(s * u, -0.31, 0.93, 0.081, 0.10, 5.9, frame)
        box(s * 3, -0.61, 0.93, 0.63, 0.78, 3.7, red if inside else wheat)
        bed(s * 5.81, -4.97, 1.18, 2.6, 0.55, shrub)
    box(0, -0.12, 4.36, 4.91, 0.32, 2.48, glass[1])
    box(0, -0.28, 6.75, 9.37, 0.6, 1.32, wheat)
    box(0, -0.58, 4.31, 6.61, 0.87, 0.62, red if inside else wheat)
    box(0, -1.45, 7.37, 11.76, 3.48, 8.23, stone)
    box(0, -1.45, 15.6, 11.95, 3.68, 0.14, edge)
    box(0, -1.45, 15.74, 10.4, 2.56, 0.44, stone)
    for j in range(6):
        u = (j - 2.5) * 1.35
        box(u, -3.21, 8.54, 0.64, 0.11, 4.26, shadow)
        box(u, -3.27, 8.62, 0.53, 0.035, 4.13, glass[1])
    for j in range(8):
        box(0, -3.194, 7.52 + j * 0.955, 11.69, 0.013, 0.018, granite)
    for s in [-1, 1]:
        box(1.15 * s, -2.05, 16.14, 0.11, 0.10, 0.50, frame)
    box(0, -2.05, 16.54, 3.97, 0.22, 1.03, white)
    text("BLOCK - " + code, 0, -2.19, 17.04, 0.56, navy, 0, True)
    text("G   B L O C K" if inside else "D   B L O C K", 0, -1.037, 4.63, 0.31, white, 0)
    for j in range(5):
        box(0, -6.4 - j * 1.23, 0.042, 10.18, 0.32, 0.018, granite)


def flight(x, y, sgn, z, h, w):
    dz = h / 14
    for j in range(14):
        q = z + (j + 1) * dz
        t = y + sgn * (j + 0.5) * 0.3
        box(x, t, q - dz - 0.18, w, 0.302, dz + 0.15, edge)
        box(x, t, q - 0.036, w + 0.018, 0.32, 0.036, tile)
        box(x, t - sgn * 0.135, q - 0.007, w, 0.025, 0.01, wood)
        for s in [-1, 1]:
            box(x + s * (w * 0.5 - 0.079), t, q - 0.038, 0.146, 0.306, 0.042, gold)
    for s in (-1, 1):
        rails((x + s * (w * 0.5 - 0.06), y), (x + s * (w * 0.5 - 0.06), y + 4.2 * sgn), z + 0.09, h)


def nameplate(label, x, y, z, rot=-90, w=2.58):
    with local(x, y, rot):
        box(0, 0, z, w, 0.095, 0.46, blueblack)
        text(label, 0, -0.061, z + 0.228, min(0.225, w * 1.38 / len(label)), white, 0)


def seat(x, y, z, w=1.65):
    box(x, y, z + 0.73, w, 0.62, 0.07, trunk)
    box(x, y, z + 0.18, w - 0.15, 0.11, 0.59, oak)
    box(x, y - 0.59, z + 0.4, w - 0.22, 0.43, 0.065, blueblack)
    for s in [-1, 1]:
        box(x + s * (w * 0.5 - 0.2), y - 0.59, z, 0.063, 0.32, 0.4, frame)


def classroom(s, j, k, z, H, label):
    # four equal depth bays along the western lobby and eastern gallery
    y = 0.29 + j * 5.87
    x = 10 * s
    box(19.1 * s, y, z, 18.1, 0.15, H, cream)
    box(x, y + 4.15, z, 0.21, 3.45, H, cream)
    box(x, y + 0.39, z, 0.21, 0.75, H, cream)
    box(x, y + 1.6, z + 2.4, 0.21, 1.88, H - 2.4, cream)
    for off in [0.76, 2.41]:
        box(x, y + off, z, 0.31, 0.14, 2.43, oak)
    box(x, y + 1.59, z + 2.32, 0.32, 1.73, 0.13, oak)
    box(x - 0.12 * s, y + 4.14, z + 0.86, 0.07, 2.51, 1.34, oak)
    box(x - 0.17 * s, y + 4.14, z + 0.92, 0.06, 2.38, 1.22, glass[3])
    nameplate(label, x - 0.16 * s, y + 1.56, z + 2.58, -90 * s)
    if "AUDITORIUM" in label or "LECTURE" in label:
        with local(10.6 * s, y + 2.9, s * 90):
            for i in range(7):
                box(0, -4 - i * 1.82, z, 5.45, 1.82, 0.16 * (i + 1), stone)
                for u in [-1.22, 1.22]:
                    seat(u, -4 - i * 1.82, z + 0.16 * (i + 1), 2.15)
            box(0, -1, z + 1.32, 4.36, 0.1, 2.27, teal)
    else:
        for v in [13.5, 17, 20.5, 24]:
            for t in [1.95, 4.24]:
                seat(v * s, y + t, z, 2.32)
                if "LAB" in label:
                    box(v * s, y + t, z + 0.8, 0.085, 0.12, 0.23, rail)
                    box(v * s, y + t, z + 0.99, 0.63, 0.076, 0.42, dark)
                    box(v * s, y + t - 0.04, z + 1.02, 0.58, 0.014, 0.36, blue)


def library(z, H):
    box(19, 14.1, z, 18, 0.2, H, cream)
    for a, b in [(0.26, 1.69), (4.92, 6.32), (9.52, 14.13)]:
        box(10, (a + b) / 2, z, 0.22, b - a, H, oak)
    box(10, 6.49, z + 2.79, 0.24, 12.8, H - 2.79, oak)
    for y in (1.74, 4.87, 6.38, 9.46):
        box(10, y, z, 0.26, 0.1, 2.8, silver)
    nameplate("CENTRAL  LIBRARY", 9.81, 3.29, z + 3.01, -90, 3.82)
    nameplate("PERIODICALS", 9.81, 7.94, z + 3.01, -90, 2.55)
    for x in (12.75, 16.8):
        for y in (2.4, 5.55, 8.7, 11.65):
            seat(x, y, z, 3)
    for x in (19.25, 21.9, 24.53, 27.09):
        for y in (3.4, 10.3):
            box(x, y, z, 0.52, 4.73, 2.2, white)
            for k in range(5):
                box(x, y, z + 0.10 + k * 0.4, 0.81, 4.78, 0.05, chalk)
                for i, b in enumerate(pairs(y - 2.31, y + 2.31, 17)):
                    box(
                        x - 0.27,
                        b,
                        z + 0.15 + k * 0.4,
                        0.23,
                        0.238,
                        0.236 + (0.027 * (i % 4)),
                        books[(i * 5 + k) % 6],
                    )
    box(19, 19, z, 18, 0.2, H, cream)
    nameplate("READING  HALL", 9.86, 17, z + 2.42)


def insideG():
    box(0, 12, 0.75, 56.25, 23.6, 0.18, tile)
    for k, z in enumerate(levels[:-1]):
        H = levels[k + 1] - z
        batch("G | Level " + str(k + 1) + " • open court galleries")
        top = levels[k + 1]
        for s in (-1, 1):
            rect(s * 5, 0.23, s * 28.2, 23.78, top - 0.25, 0.25, roof if k == 2 else tile)
        for a, b in [(0, 5), (11.24, 12), (18, 24)] if k < 2 else [(0, 12), (18, 24)]:
            rect(-5, a, 5, b, top - 0.25, 0.25, roof if k == 2 else tile)
        for s in (-1, 1):
            if k < 2:
                box(s * 4.56, 8.12, top - 0.25, 0.88, 6.24, 0.25, tile)
                rails((s * 4.22, 5), (s * 4.22, 11.19), top)
            for y in [1, 5, 11.75, 18.21]:
                box(5.28 * s, y, z, 0.51, 0.52, H, cream)
                box(5.28 * s, y, z, 0.55, 0.56, 0.18, stone)
            if k:
                rails((5 * s, 12), (5 * s, 18), z)
                rails((-5, 15 + s * 3), (5, 15 + s * 3), z)
            if k == 2:
                rails((-5, 15 + s * 3), (5, 15 + s * 3), top)
            for y in [1, 5, 11.75, 18.21]:
                box(7.63 * s, y, top - 0.61, 4.72, 0.4, 0.39, cream)
            for y in [3, 8, 15, 20]:
                box(7.53 * s, y, top - 0.292, 1.29, 0.31, 0.046, chalk)
            box(5.28 * s, 5, z + 0.89, 0.57, 0.59, 1.75, blueblack)
            text(str(k + 1).zfill(2), s * 5.28, 4.68, z + 1.87, 0.364, white, 0)
            text("FLOOR", s * 5.28, 4.68, z + 1.53, 0.102, white, 0)
        if k < 2:
            batch("G | Split stair " + str(k + 1) + " to " + str(k + 2))
            flight(0, 5, 1, z, H / 2, 3.3)
            for s in [-1, 1]:
                flight(2.89 * s, 9.2, -1, z + H / 2, H / 2, 2.32)
            box(0, 10.22, z + H / 2 - 0.24, 8.12, 2.04, 0.24, tile)
            rails((-4, 11.15), (4, 11.15), z + H / 2)
            for s in (-1, 1):
                rails((s * 4, 9.2), (s * 4, 11.15), z + H / 2)
            rails((-1.64, 5), (1.64, 5), top)
            nameplate("LEVEL   0" + str(k + 2), 0, 11.07, z + H / 2 + 0.32, 0, 2.19)
        if k:
            box(0, 0.14, z, 11.56, 0.26, H, cream)
            for i in range(-2, 3):
                box(i * 1.93, 0.31, z + 0.78, 1.24, 0.06, 1.92, glass[3])
        batch("G | Level " + str(k + 1) + " • west lobby and rooms")
        for j, label in enumerate(
            ["STEPPED LECTURE", "AUDITORIUM", "STAFF ROOM", "COMPUTER LAB"]
            if not k
            else [
                "CLASSROOM  0" + str(k + 1) + "1",
                "CLASSROOM  0" + str(k + 1) + "2",
                "STAFF ROOM",
                "COMPUTER LAB",
            ]
        ):
            classroom(-1, j, k, z, H, label)
        box(-4, 21.06, z, 11.83, 0.2, H, cream)
        box(-9.87, 22.33, z, 0.22, 2.76, H, cream)
        box(1.86, 23.33, z, 0.2, 0.79, H, cream)
        box(-4, 20.91, z + 0.97, 6.7, 0.15, 1.32, glass[2])
        nameplate("FACULTY HALL", -3.98, 20.86, z + 2.48, 0, 3)
        for x in [-7, -3, 0]:
            seat(x, 22.6, z, 2.3)
        batch("G | Level " + str(k + 1) + " • east")
        if k == 0:
            library(z, H)
        else:
            for j in range(4):
                classroom(1, j, k, z, H, "CLASSROOM  " + str(k + 1) + str(j + 3))
    batch("G | Open-to-sky light well")
    box(0, 15, 0.93, 9.65, 5.72, 0.38, edge)
    box(0, 15, 1.31, 9.37, 5.45, 0.05, lawn)
    for x in [-3, 0, 3]:
        disk(x, 15, 1.34, 1.17, 0.35, shrub)
        disk(x, 15, 1.69, 0.83, 0.32, hedge)
    for i in range(21):
        box(i - 10, 2.6, 0.93, 0.011, 4.72, 0.001, stone)
    for y in (1, 2, 3, 4):
        box(0, y, 0.93, 19.8, 0.012, 0.001, stone)


start("04  D   •   Diploma studies", "D | North court facade")
with local(-25.4, 118.4, 90):
    exterior("D")
start("04  G   •   Library and auditoriums", "G | North court facade")
with local(2, 158):
    exterior("G")
    insideG()
