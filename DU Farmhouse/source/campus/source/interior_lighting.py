"""Soft ceiling panels and interior viewing positions for the Blender study."""

import bpy
from mathutils import Matrix, Vector


def light_g(scene, transform=Matrix.Identity(4)):
    collection = bpy.data.collections.new("G • lighting and interior cameras")
    scene.collection.children.link(collection)
    for i, (floor, ceiling) in enumerate([(0.93, 6.13), (6.13, 10.09), (10.09, 14.05)]):
        for x, y, size, watts in [
            (2, 160.4, 4, 410),
            (2, 166.1, 4, 260),
            (-5.38, 161, 3, 186),
            (9.45, 161, 3, 172),
            (-5.35, 173, 3.44, 172),
            (9.51, 173, 3.44, 172),
            (2, 177.6, 2.43, 154),
            (17, 162, 4, 410),
            (23, 167, 4, 380),
            (-16, 162, 3, 195),
            (-15, 173, 4, 245),
        ]:
            light = bpy.data.lights.new("G ceiling " + str(i + 1), "AREA")
            light.shape = "DISK"
            light.size = size
            light.energy = watts * (1.48 if i == 0 else 1)
            light.color = (1, 0.91, 0.786) if x <= 9.5 else (0.865, 0.932, 1)
            obj = bpy.data.objects.new(light.name, light)
            collection.objects.link(obj)
            obj.location = transform @ Vector((x, y, ceiling - 0.53))
    for name, at, target, lens in [
        ("G Stair", (2, 157.28, 2.52), (3.02, 164.92, 3.5), 16),
        ("G Library", (7.9, 161.19, 2.61), (16, 161.28, 2.8), 18),
        ("G Gallery", (1.7, 174.02, 12.59), (2.53, 165.89, 7.6), 14),
    ]:
        cam = bpy.data.cameras.new(name)
        cam.lens = lens
        cam.clip_start = 0.018
        obj = bpy.data.objects.new(name, cam)
        collection.objects.link(obj)
        obj.location = transform @ Vector(at)
        obj.rotation_euler = (transform @ Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()
