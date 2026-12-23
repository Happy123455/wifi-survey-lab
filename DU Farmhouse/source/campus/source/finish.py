flush()
# Convert type to geometry for portability
bpy.context.view_layer.update()
deps = bpy.context.evaluated_depsgraph_get()
for obj in list(objs):
    if obj.type != "FONT":
        continue
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(deps))
    new = bpy.data.objects.new(obj.name + " | sign", me)
    obj.users_collection[0].objects.link(new)
    new.matrix_world = obj.matrix_world
    bpy.data.objects.remove(obj, do_unlink=True)
group("12  Cameras and daylight")


def camera(name, pos, at, lens=45, ortho=0):
    data = bpy.data.cameras.new(name)
    ob = bpy.data.objects.new(name, data)
    col.objects.link(ob)
    ob.location = pos
    ob.rotation_euler = (Vector(at) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
    data.lens = lens
    data.clip_end = 2300
    data.clip_start = 0.1
    if ortho:
        data.type = "ORTHO"
        data.ortho_scale = ortho
    return ob


sc.camera = camera("Campus", (-371, -412, 416), (30, 42, 0), ortho=664)
camera("Garden", (-8.8, -23, 2.6), (10, 1, 5.42), 23)
camera("Courtyard", (-103, -115, 95), (-5, 1, 2), 34)
camera("Plan", (41, 50, 620), (41, 50, 0), ortho=595)
camera("Portal", (-14, -4, 4.6), (14, -3, 6.8), 26)
camera("Library", (19, 80, 13), (-12, 135, 5.66), 33)
camera("North", (133, 50, 93), (28, 131, 3), 38)
camera("Entry", (-96, -114, 2.3), (-93, -78, 4.14), 25)
sun = bpy.data.lights.new("Late afternoon", "SUN")
sun.energy = 3.18
sun.angle = 0.115
sun.color = (1, 0.897, 0.758)
ob = bpy.data.objects.new("Late afternoon", sun)
col.objects.link(ob)
ob.rotation_euler = Vector((0.74, 0.44, -1)).to_track_quat("-Z", "Y").to_euler()
world = bpy.data.worlds.new("Exterior")
sc.world = world
world.use_nodes = True
nt = world.node_tree
bg = nt.nodes.get("Background")
bg.inputs[0].default_value = (0.64, 0.79, 1, 1)
bg.inputs[1].default_value = 0.79
light = nt.nodes.new("ShaderNodeLightPath")
mix = nt.nodes.new("ShaderNodeMixShader")
back = nt.nodes.new("ShaderNodeBackground")
back.inputs[0].default_value = (0.79, 0.875, 0.94, 1)
back.inputs[1].default_value = 1.16
nt.links.new(light.outputs["Is Camera Ray"], mix.inputs[0])
nt.links.new(bg.outputs[0], mix.inputs[1])
nt.links.new(back.outputs[0], mix.inputs[2])
nt.links.new(mix.outputs[0], nt.nodes.get("World Output").inputs[0])
group("13  Studio floor • render only")
plane = bpy.data.meshes.new("Studio")
plane.from_pydata(
    [(-2300, -2300, -3.04), (2300, -2300, -3.04), (2300, 2300, -3.04), (-2300, 2300, -3.04)],
    [],
    [(0, 1, 2, 3)],
)
floor = bpy.data.objects.new("Shadow catcher • hide for site only", plane)
col.objects.link(floor)
plane.materials.append(colors[mat("Backdrop", "dce0db")])
floor.hide_set(True)
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == "VIEW_3D":
            sp = area.spaces.active
            sp.clip_end = 3200
            sp.clip_start = 0.12
            sp.overlay.show_overlays = False
            sp.shading.type = "SOLID"
            sp.shading.color_type = "MATERIAL"
            sp.shading.light = "STUDIO"
            sp.shading.studio_light = "paint.sl"
            sp.shading.show_cavity = True
            sp.shading.cavity_type = "WORLD"
            sp.shading.show_shadows = True
            sp.region_3d.view_distance = 400
            sp.region_3d.view_location = (30, 40, 1)
            sp.region_3d.view_rotation = sc.camera.rotation_euler.to_quaternion()
            sp.region_3d.view_perspective = "ORTHO"
exec((root/"source"/"interior_lighting.py").read_text())
light_g(sc)
sc.render.filepath = "//views/"
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(root / "Darshan University.blend"), compress=True)
if "--fast" not in sys.argv:
    bpy.ops.object.select_all(action="DESELECT")
    for c in collections.values():
        for ob in c.objects:
            if ob.type == "MESH" and ob != floor:
                ob.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(root / "Darshan University.glb"),
        export_format="GLB",
        use_selection=True,
        export_texcoords=False,
        export_extras=False,
        export_materials="EXPORT",
        export_yup=True,
        export_cameras=False,
        export_lights=False,
    )
