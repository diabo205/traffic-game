"""Karachi W-11 Express Bus (Mazda T3500 / Hino Kazay-style coach in full
Karachi truck art & ornate 5-piece Taj crown) procedural 3D builder for
Blender 5.3+ CLI & Python.

Exports:
  - public/models/minibus.glb (game-ready GLB conforming to VehicleFactory.ts)
  - Optional .blend project file (--blend)
  - Optional Cycles studio verification PNG renders (--render)

Game contract (match src/render/VehicleFactory.ts, src/render/NpcTrafficBatch.ts,
src/render/TyreFx.ts, src/render/Renderer.ts, src/render/GarageScene.ts):
  - Blender +Y = vehicle front -> glTF/Three.js -Z; +X = right (RHD driver);
    -X = left (kerb doors); +Z = up; metres.
  - Tyres rest flush on Z = 0; wheelbase 4.10 m (front +2.35, rear -1.75);
    half-track 0.86 m; wheel radius 0.42 m.
  - Top-level objects only (obj.parent is None):
      * wheel_FL, wheel_FR, wheel_RL, wheel_RR (origin strictly at hub center)
      * head_1_L, head_1_R (outer main lamps, single material, created FIRST)
      * head_2_in_L, head_2_in_R (inner high-beam lamps, single material)
      * head_3_fog_L, head_3_fog_R (bumper fog lamps, single material)
      * brake_L, brake_R, brake_hmsl (single material)
      * hazard_fL, hazard_fR, hazard_mL, hazard_mR, hazard_rL, hazard_rR (single material)
  - Dynamic materials:
      * "paint", "cream", "red"
      * "art_side", "art_top", "art_rear", "art_screen" (all UVs in [0, 1])
  - Hardpoints:
      * Route board housing framing (0.0, +3.58, 2.74)
      * Kerb-side recessed doorways centered at Y = +1.62 and Y = -2.62 on -X
      * Roof rack seating zone Y in [-1.35, +1.35] clear of luggage
      * Exhaust tip exiting at (-0.75, -3.62, 0.42)
      * Total height <= 3.47 m

Usage:
  blender --background --factory-startup --python-exit-code 1 --python tools/blender/minibus.py -- \\
      --out public/models/minibus.glb --blend tools/blender/w11_express_bus.blend
"""

import argparse
import math
import os
import sys

import bpy  # must precede bmesh / mathutils
import bmesh
from mathutils import Vector


# ---------------------------------------------------------------------------
# Key Dimensions (metres, Blender Z-up, +Y forward)
# ---------------------------------------------------------------------------

HW = 1.08            # body half-width
L2 = 3.55            # body half-length
Z_BOT = 0.58         # lower body skirt height
Z_BELT = 1.48        # window sill / beltline height
Z_WIN_TOP = 2.34     # upper window frame height
Z_ROOF_EDGE = 2.62   # cant-rail roof edge height
Z_ROOF_CROWN = 2.755 # center roof crown height

FRONT_AXLE = 2.35
REAR_AXLE = -1.75
R_WHEEL = 0.42
TYRE_W_F = 0.24
TYRE_W_R = 0.195     # each tyre of the rear dually pair
TRACK = 0.86

# Kerb-side (-X) doorway openings matching VehicleFactory.ts rider anchors
DOORS = (
    (1.62, 0.76),    # front conductor/passenger door
    (-2.62, 0.72),   # rear passenger door
)


# ---------------------------------------------------------------------------
# CLI & Scene Setup
# ---------------------------------------------------------------------------

def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = argv[1:] if len(argv) > 1 and argv[1].endswith(".glb") else []

    default_out = os.path.abspath(
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "models", "minibus.glb")
    )
    if len(argv) == 1 and argv[0].endswith(".glb") and not argv[0].startswith("-"):
        return argparse.Namespace(out=os.path.abspath(argv[0]), blend=None, render=None)

    parser = argparse.ArgumentParser(description="Build Karachi W-11 Express Bus 3D model")
    parser.add_argument("--out", default=default_out, help="Output .glb path")
    parser.add_argument("--blend", default=None, help="Optional .blend save path")
    parser.add_argument("--render", default=None, help="Optional directory for studio PNG renders")
    args, _ = parser.parse_known_args(argv)
    args.out = os.path.abspath(args.out)
    if args.blend:
        args.blend = os.path.abspath(args.blend)
    if args.render:
        args.render = os.path.abspath(args.render)
    return args


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


# ---------------------------------------------------------------------------
# Color & Material Helpers (Blender 5.3 safe)
# ---------------------------------------------------------------------------

def srgb_to_linear(hex_str):
    h = hex_str.lstrip("#")
    vals = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in vals)


def make_mat(name, hex_color, rough=0.5, metal=0.0, coat=0.0, coat_rough=0.1, spec=0.5):
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*srgb_to_linear(hex_color), 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = spec
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    if "Coat Roughness" in bsdf.inputs:
        bsdf.inputs["Coat Roughness"].default_value = coat_rough
    return m


# ---------------------------------------------------------------------------
# Math & Geometry Primitives
# ---------------------------------------------------------------------------

def lerp(a, b, t):
    return a + (b - a) * t


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def interp(points, y):
    """Fritsch-Carlson monotone cubic spline through (y, value) control points."""
    pts = sorted(points)
    xs = [p[0] for p in pts]
    vs = [p[1] for p in pts]
    if y <= xs[0]:
        return vs[0]
    if y >= xs[-1]:
        return vs[-1]
    n = len(pts)
    d = [(vs[i + 1] - vs[i]) / (xs[i + 1] - xs[i]) for i in range(n - 1)]
    m = [d[0]] + [0.0 if d[i - 1] * d[i] <= 0 else (d[i - 1] + d[i]) * 0.5 for i in range(1, n - 1)] + [d[-1]]
    for i in range(n - 1):
        if d[i] == 0.0:
            m[i] = m[i + 1] = 0.0
        else:
            a, b = m[i] / d[i], m[i + 1] / d[i]
            h = a * a + b * b
            if h > 9.0:
                t = 3.0 / math.sqrt(h)
                m[i], m[i + 1] = t * a * d[i], t * b * d[i]
    i = max(k for k in range(n - 1) if xs[k] <= y)
    hgt = xs[i + 1] - xs[i]
    t = (y - xs[i]) / hgt
    t2, t3 = t * t, t * t * t
    return (
        (2 * t3 - 3 * t2 + 1) * vs[i]
        + (t3 - 2 * t2 + t) * hgt * m[i]
        + (-2 * t3 + 3 * t2) * vs[i + 1]
        + (t3 - t2) * hgt * m[i + 1]
    )


def resample_xz(pts, n):
    """Resample 2D polyline by arc length to exactly n points."""
    seg = [math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]
    total = sum(seg)
    if total < 1e-8:
        return [pts[0]] * n
    out = []
    for i in range(n):
        s = total * i / (n - 1)
        j = 0
        while j < len(seg) - 1 and s > seg[j]:
            s -= seg[j]
            j += 1
        t = 0.0 if seg[j] == 0.0 else min(1.0, s / seg[j])
        out.append((lerp(pts[j][0], pts[j + 1][0], t), lerp(pts[j][1], pts[j + 1][1], t)))
    return out


def link_obj(obj):
    bpy.context.collection.objects.link(obj)
    return obj


def shade_angle(obj, deg=34.0):
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(deg))
    obj.select_set(False)


def add_bevel(obj, width, segments=2):
    if width <= 0:
        return
    bv = obj.modifiers.new("bv", "BEVEL")
    bv.width = width
    bv.segments = segments
    bv.limit_method = "ANGLE"
    bv.angle_limit = math.radians(30.0)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier="bv")


def make_box(name, loc, size, material, bevel=0.0, rot=(0.0, 0.0, 0.0), segments=1, smooth=True):
    bpy.ops.mesh.primitive_cube_add(size=1.0)
    o = bpy.context.active_object
    o.name = name
    o.data.name = name
    o.location = loc
    o.rotation_euler = rot
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    o.data.materials.append(material)
    add_bevel(o, bevel, segments)
    for p in o.data.polygons:
        p.use_smooth = smooth or bevel > 0
    if bevel > 0:
        shade_angle(o, 40.0)
    o.select_set(False)
    return o


def make_cyl(name, loc, radius, depth, material, verts=16, rot=(0.0, math.pi / 2, 0.0), scale=(1.0, 1.0, 1.0), bevel=0.0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth)
    o = bpy.context.active_object
    o.name = name
    o.data.name = name
    o.location = loc
    o.rotation_euler = rot
    o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    o.data.materials.append(material)
    add_bevel(o, bevel, 1)
    shade_angle(o, 44.0)
    o.select_set(False)
    return o


def make_bar(name, a, b, radius, material, verts=8, cap_ends=True):
    ax, ay, az = a
    bx, by, bz = b
    dx, dy, dz = bx - ax, by - ay, bz - az
    length = math.sqrt(dx * dx + dy * dy + dz * dz)
    if length < 1e-6:
        raise ValueError(f"Zero-length bar {name}")
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=verts,
        radius=radius,
        depth=length,
        end_fill_type="NGON" if cap_ends else "NOTHING",
        location=((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5),
    )
    o = bpy.context.active_object
    o.name = name
    o.data.name = name
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = Vector((0.0, 0.0, 1.0)).rotation_difference(Vector((dx, dy, dz)))
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    o.data.materials.append(material)
    for p in o.data.polygons:
        p.use_smooth = True
    shade_angle(o, 45.0)
    o.select_set(False)
    return o


def make_mesh_from_bmesh(name, bm, material, smooth=True, angle=36.0):
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    link_obj(o)
    me.materials.append(material)
    for p in me.polygons:
        p.use_smooth = smooth
    if smooth:
        shade_angle(o, angle)
    return o


def join_objects(objs, name, origin=None):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    res = bpy.context.active_object
    res.name = name
    res.data.name = name
    if origin is not None:
        ox, oy, oz = origin
        for v in res.data.vertices:
            v.co.x -= ox
            v.co.y -= oy
            v.co.z -= oz
        res.location = (ox, oy, oz)
    bpy.ops.object.select_all(action="DESELECT")
    return res


def merge_static_by_material(keep_names, max_verts=2000):
    """Join static non-light, non-wheel meshes by material into <=max_verts buckets.

    Keeping each bucket <= 2000 vertices reduces glTF node/accessor overhead
    while staying safely below optimize_models.mjs's 3000-vertex simplifier threshold.
    """
    groups = {}
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH" or o.name in keep_names:
            continue
        if len(o.data.materials) != 1 or o.data.materials[0] is None:
            continue
        mname = o.data.materials[0].name
        groups.setdefault(mname, []).append(o)

    for mname, objs in sorted(groups.items()):
        buckets = []
        cur_bucket = []
        cur_verts = 0
        for o in objs:
            vc = len(o.data.vertices)
            if cur_bucket and cur_verts + vc > max_verts:
                buckets.append(cur_bucket)
                cur_bucket = [o]
                cur_verts = vc
            else:
                cur_bucket.append(o)
                cur_verts += vc
        if cur_bucket:
            buckets.append(cur_bucket)

        prefix = mname if mname.startswith("art_") else f"part_{mname}"
        for idx, bucket in enumerate(buckets):
            bname = prefix if len(buckets) == 1 else f"{prefix}_{idx}"
            if len(bucket) == 1:
                bucket[0].name = bname
                bucket[0].data.name = bname
            else:
                join_objects(bucket, bname)


def apply_bool_diff(target, cutter, solver="EXACT"):
    bpy.context.view_layer.objects.active = target
    mod = target.modifiers.new("bool_diff", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.solver = solver
    mod.object = cutter
    bpy.ops.object.modifier_apply(modifier="bool_diff")
    bpy.data.objects.remove(cutter, do_unlink=True)
    bpy.context.view_layer.update()


def build_loft(name, stations, section_fn, material, y_warp_fn=None, angle=32.0):
    """Build closed manifold bmesh loft from Y stations and half-section generator."""
    bm = bmesh.new()
    rings = []
    for y in stations:
        half = section_fn(y)
        full = [(x, z) for x, z in half] + [(-x, z) for x, z in reversed(half[1:-1])]
        ring = []
        for x, z in full:
            yy = y + y_warp_fn(x, y, z) if y_warp_fn else y
            ring.append(bm.verts.new((x, yy, z)))
        rings.append(ring)

    n = len(rings[0])
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        for k in range(n):
            k2 = (k + 1) % n
            bm.faces.new((a[k], a[k2], b[k2], b[k]))

    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    obj = make_mesh_from_bmesh(name, bm, material, smooth=True, angle=angle)
    bpy.context.view_layer.update()
    return obj


# ---------------------------------------------------------------------------
# Body Shell Profile, Wheel Arches & Door Cutters
# ---------------------------------------------------------------------------

def hw_bus(y):
    w = HW
    if y > 3.22:
        t = (y - 3.22) / (L2 - 3.22)
        w -= 0.085 * (t ** 1.85)
    elif y < -3.28:
        t = (-3.28 - y) / (L2 - 3.28)
        w -= 0.080 * (t ** 1.8)
    return w


def bus_y_warp(x, y, z):
    """Gentle cab-over plan bow and authentic forward windscreen rake."""
    hw_cur = max(0.35, hw_bus(y))
    nx = min(1.0, abs(x) / hw_cur)
    if y > 2.90:
        tf = smoothstep(2.90, L2, y)
        bow = 0.055 * tf * math.cos(nx * math.pi * 0.5)
        # Rake upper windscreen gently back from beltline (1.48) to visor (2.48)
        rake = -0.14 * tf * smoothstep(Z_BELT - 0.04, 2.48, z)
        return bow + rake
    if y < -3.05:
        tr = smoothstep(-3.05, -L2, y)
        bow = -0.032 * tr * math.cos(nx * math.pi * 0.5)
        rake = 0.045 * tr * smoothstep(Z_BELT, Z_ROOF_EDGE, z)
        return bow + rake
    return 0.0


def bus_section(y, n=32):
    """Continuous half cross-section with rocker tuck, rub-rail swell, and coach roof crown."""
    hw = hw_bus(y)
    zb = Z_BOT
    if y > 3.32:
        zb += 0.025 * smoothstep(3.32, L2, y)
    elif y < -3.32:
        zb += 0.025 * smoothstep(-3.32, -L2, y)

    # Sidewall contour from bottom floor pan up to crowned coach roof
    pts = [
        (0.0, zb),
        (max(0.15, hw - 0.14), zb),
        (hw - 0.048, zb + 0.012),
        (hw - 0.032, zb + 0.085),
        (hw + 0.012, 1.04),          # crisp mid-body rub-rail swell
        (hw + 0.004, Z_BELT),        # beltline sill
        (hw - 0.032, 1.92),          # upper window tumblehome
        (hw - 0.068, 2.48),          # upper cant-rail start
    ]
    # Rounded cant-rail shoulder into crowned roof
    rx_center = hw - 0.068 - 0.14
    rz_center = 2.48
    for k in range(1, 5):
        a = k * (math.pi * 0.5) / 4.0
        pts.append((rx_center + 0.14 * math.cos(a), rz_center + 0.16 * math.sin(a)))

    pts.append((0.46, Z_ROOF_CROWN - 0.028))
    pts.append((0.0, Z_ROOF_CROWN))
    return resample_xz(pts, n)


def arch_profile_yz(y_center, r_arch=0.515, n_side=4, n_arc=12):
    """Commercial rounded wheel-arch cutout profile in (Y, Z)."""
    z_base = 0.42
    pts = []
    for i in range(n_side):
        t = i / n_side
        pts.append((y_center - r_arch * 1.03, lerp(0.28, z_base, t)))
    for i in range(n_arc + 1):
        ang = lerp(math.pi, 0.0, i / n_arc)
        pts.append((y_center + math.cos(ang) * r_arch, z_base + math.sin(ang) * r_arch))
    for i in range(1, n_side + 1):
        t = i / n_side
        pts.append((y_center + r_arch * 1.03, lerp(z_base, 0.28, t)))
    return pts


def make_arch_cutter(name, y_center):
    prof = arch_profile_yz(y_center)
    loop_yz = prof + [(y_center + 0.56, 0.12), (y_center - 0.56, 0.12)]
    bm = bmesh.new()
    v_left = [bm.verts.new((-1.40, y, z)) for y, z in loop_yz]
    v_right = [bm.verts.new((1.40, y, z)) for y, z in loop_yz]
    m = len(loop_yz)
    for i in range(m):
        j = (i + 1) % m
        bm.faces.new((v_left[i], v_left[j], v_right[j], v_right[i]))
    bm.faces.new(list(reversed(v_left)))
    bm.faces.new(v_right)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link_obj(bpy.data.objects.new(name, me))


# ---------------------------------------------------------------------------
# Surface-Projection & UV-Mapped Panel Helpers
# ---------------------------------------------------------------------------

def ray_project_uv_panel(target_obj, name, u0_world, u1_world, z0, z1, facing, material, lift, nu=8, nz=4, clamp_uv=True):
    """Project a curved rectangular panel onto target_obj with clean [0, 1] UVs.

    Viewer orientation (from outside looking toward the bus):
      facing '+x': right side, u goes -Y -> +Y (u0_world < u1_world)
      facing '-x': left side,  u goes +Y -> -Y (u0_world > u1_world)
      facing '+y': front face, u goes +X -> -X (u0_world > u1_world)
      facing '-y': rear face,  u goes -X -> +X (u0_world < u1_world)
      v always runs 0 (bottom z0) -> 1 (top z1).
    """
    bpy.context.view_layer.update()
    ray_dirs = {
        "+x": Vector((-1.0, 0.0, 0.0)),
        "-x": Vector((1.0, 0.0, 0.0)),
        "+y": Vector((0.0, -1.0, 0.0)),
        "-y": Vector((0.0, 1.0, 0.0)),
    }
    ray_dir = ray_dirs[facing]
    out_nrm = -ray_dir

    def proj(a, z):
        if facing == "+x":
            orig = Vector((2.6, a, z))
            fallback = Vector((HW, a, z))
        elif facing == "-x":
            orig = Vector((-2.6, a, z))
            fallback = Vector((-HW, a, z))
        elif facing == "+y":
            orig = Vector((a, 5.2, z))
            fallback = Vector((a, L2, z))
        else:
            orig = Vector((a, -5.2, z))
            fallback = Vector((a, -L2, z))
        ok, loc, nrm, _ = target_obj.ray_cast(orig, ray_dir)
        if not ok:
            _, loc, nrm, _ = target_obj.closest_point_on_mesh(fallback)
        n_dir = nrm.normalized() if nrm.length > 1e-6 else out_nrm
        if n_dir.dot(out_nrm) < 0.25:
            n_dir = out_nrm
        return loc + n_dir * lift

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    grid = []
    for iz in range(nz + 1):
        vz = iz / nz
        z_val = lerp(z0, z1, vz)
        row = []
        for iu in range(nu + 1):
            uu = iu / nu
            a_val = lerp(u0_world, u1_world, uu)
            row.append((bm.verts.new(proj(a_val, z_val)), uu, vz))
        grid.append(row)

    for iz in range(nz):
        for iu in range(nu):
            v00, u00, w00 = grid[iz][iu]
            v10, u10, w10 = grid[iz][iu + 1]
            v11, u11, w11 = grid[iz + 1][iu + 1]
            v01, u01, w01 = grid[iz + 1][iu]
            f = bm.faces.new((v00, v10, v11, v01))
            for loop, (lu, lv) in zip(f.loops, ((u00, w00), (u10, w10), (u11, w11), (u01, w01))):
                if clamp_uv:
                    lu = max(0.0, min(1.0, lu))
                    lv = max(0.0, min(1.0, lv))
                loop[uv_layer].uv = (lu, lv)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        if f.normal.dot(out_nrm) < 0:
            f.normal_flip()

    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    link_obj(o)
    me.materials.append(material)
    for p in me.polygons:
        p.use_smooth = True
    shade_angle(o, 36.0)
    return o


def ray_project_strip(target_obj, name, pts_2d, width_z, facing, material, lift):
    """Project a clean horizontal belt/trim ribbon onto target_obj."""
    bpy.context.view_layer.update()
    ray_dirs = {"+x": Vector((-1.0, 0.0, 0.0)), "-x": Vector((1.0, 0.0, 0.0))}
    ray_dir = ray_dirs[facing]
    out_nrm = -ray_dir
    bm = bmesh.new()
    top_v, bot_v = [], []
    hw = width_z * 0.5
    for y_pt, z_pt in pts_2d:
        for z_off, arr in ((-hw, bot_v), (hw, top_v)):
            orig = Vector((2.6 if facing == "+x" else -2.6, y_pt, z_pt + z_off))
            ok, loc, nrm, _ = target_obj.ray_cast(orig, ray_dir)
            if not ok:
                _, loc, nrm, _ = target_obj.closest_point_on_mesh(
                    Vector((HW if facing == "+x" else -HW, y_pt, z_pt + z_off))
                )
            n_dir = nrm.normalized() if nrm.length > 1e-6 else out_nrm
            arr.append(bm.verts.new(loc + n_dir * lift))
    for i in range(len(pts_2d) - 1):
        bm.faces.new((bot_v[i], bot_v[i + 1], top_v[i + 1], top_v[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        if f.normal.dot(out_nrm) < 0:
            f.normal_flip()
    return make_mesh_from_bmesh(name, bm, material, smooth=True, angle=38.0)


def ray_project_vseam(target_obj, name, y_val, z_pts, width_y, facing, material, lift):
    """Project a vertical shut-line seam onto target_obj (offset in Y, never Z)."""
    bpy.context.view_layer.update()
    ray_dirs = {"+x": Vector((-1.0, 0.0, 0.0)), "-x": Vector((1.0, 0.0, 0.0))}
    ray_dir = ray_dirs[facing]
    out_nrm = -ray_dir
    bm = bmesh.new()
    left_v, right_v = [], []
    hy = width_y * 0.5
    for z_pt in z_pts:
        for y_off, arr in ((-hy, left_v), (hy, right_v)):
            orig = Vector((2.6 if facing == "+x" else -2.6, y_val + y_off, z_pt))
            ok, loc, nrm, _ = target_obj.ray_cast(orig, ray_dir)
            if not ok:
                _, loc, nrm, _ = target_obj.closest_point_on_mesh(
                    Vector((HW if facing == "+x" else -HW, y_val + y_off, z_pt))
                )
            n_dir = nrm.normalized() if nrm.length > 1e-6 else out_nrm
            arr.append(bm.verts.new(loc + n_dir * lift))
    for i in range(len(z_pts) - 1):
        bm.faces.new((left_v[i], right_v[i], right_v[i + 1], left_v[i + 1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        if f.normal.dot(out_nrm) < 0:
            f.normal_flip()
    return make_mesh_from_bmesh(name, bm, material, smooth=True, angle=38.0)


def make_chrome_arch_flare(name, sx, y_center, body_obj, material):
    """Sweep polished chrome wheel-arch lip hugging the commercial wheel cutout."""
    bpy.context.view_layer.update()
    prof = arch_profile_yz(y_center, r_arch=0.515, n_side=4, n_arc=12)
    prof = [(y, max(0.45, z)) for y, z in prof]
    center = Vector((0.0, y_center, 0.42))

    sec = [
        (-0.022, 0.000),
        (-0.022, 0.042),
        (0.024, 0.045),
        (0.042, 0.032),
        (0.042, 0.010),
        (0.026, -0.004),
    ]

    bm = bmesh.new()
    rings = []
    for i, (py, pz) in enumerate(prof):
        p_prev = Vector((0.0, prof[max(0, i - 1)][0], prof[max(0, i - 1)][1]))
        p_next = Vector((0.0, prof[min(len(prof) - 1, i + 1)][0], prof[min(len(prof) - 1, i + 1)][1]))
        tang = (p_next - p_prev).normalized()
        rad = Vector((0.0, -tang.z, tang.y)).normalized()
        if rad.dot(Vector((0.0, py, pz)) - center) < 0:
            rad = -rad

        probe_yz = Vector((0.0, py, pz)) + rad * 0.026
        ok, loc, _, _ = body_obj.ray_cast(
            Vector((sx * 1.9, probe_yz.y, max(0.48, probe_yz.z))),
            Vector((-sx, 0.0, 0.0)),
        )
        surf_x = abs(loc.x) if ok else HW

        ring = []
        for dx, dr in sec:
            x = sx * (surf_x + dx)
            p = Vector((x, py, pz)) + rad * dr
            ring.append(bm.verts.new(p))
        rings.append(ring)

    m = len(sec)
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        for k in range(m):
            k2 = (k + 1) % m
            bm.faces.new((a[k], a[k2], b[k2], b[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    return make_mesh_from_bmesh(name, bm, material, smooth=True, angle=42.0)


# ---------------------------------------------------------------------------
# Heavy-Duty Commercial Wheels (Front Single & Rear Twin Dually)
# ---------------------------------------------------------------------------

def build_bus_tyre_ring(name, x_offset, hw, tyre_mat):
    """Build one commercial highway tyre mesh centered at (x_offset, 0, 0) in wheel local frame."""
    r_outer = R_WHEEL - 0.004
    r_shld = R_WHEEL - 0.017
    r_rim = 0.245
    lathe_prof = [
        (x_offset - hw * 0.80, r_rim),
        (x_offset - hw * 0.96, r_rim + 0.035),
        (x_offset - hw * 1.02, r_rim + 0.095),
        (x_offset - hw * 0.94, r_shld),
        (x_offset - hw * 0.78, r_outer),
        (x_offset, r_outer + 0.004),
        (x_offset + hw * 0.78, r_outer),
        (x_offset + hw * 0.94, r_shld),
        (x_offset + hw * 1.02, r_rim + 0.095),
        (x_offset + hw * 0.96, r_rim + 0.035),
        (x_offset + hw * 0.80, r_rim),
    ]
    bm = bmesh.new()
    segs = 18
    rings = []
    for lx, rad in lathe_prof:
        ring = []
        for s in range(segs):
            a = s * 2.0 * math.pi / segs
            ring.append(bm.verts.new((lx, math.cos(a) * rad, math.sin(a) * rad)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for s in range(segs):
            s2 = (s + 1) % segs
            bm.faces.new((rings[i][s], rings[i][s2], rings[i + 1][s2], rings[i + 1][s]))
    for s in range(segs):
        s2 = (s + 1) % segs
        bm.faces.new((rings[-1][s], rings[-1][s2], rings[0][s2], rings[0][s]))
    return make_mesh_from_bmesh(name, bm, tyre_mat, smooth=True, angle=46.0)


def build_front_wheel(name, x, y, tyre_mat, rim_mat, gun_mat, chrome_mat, steel_mat):
    sgn = 1.0 if x >= 0 else -1.0
    parts = [build_bus_tyre_ring(f"{name}_tyre", 0.0, TYRE_W_F * 0.5, tyre_mat)]

    hw = TYRE_W_F * 0.5
    r_rim = 0.245

    # Shoulder tread blocks strictly within R_WHEEL
    for k in range(12):
        a = k * 2.0 * math.pi / 12.0
        for side_s in (-1.0, 1.0):
            ang = a + (0.08 if side_s > 0 else 0.0)
            r_lug = R_WHEEL - 0.011
            parts.append(
                make_box(
                    f"{name}_lug",
                    (side_s * hw * 0.76, math.cos(ang) * r_lug, math.sin(ang) * r_lug),
                    (0.052, 0.044, 0.022),
                    tyre_mat,
                    rot=(ang - math.pi * 0.5, 0.0, 0.0),
                    smooth=False,
                )
            )

    # Commercial steel wheel barrel + brake drum
    parts.append(make_cyl(f"{name}_barrel", (0.0, 0.0, 0.0), r_rim + 0.004, TYRE_W_F * 0.80, gun_mat, verts=16))
    parts.append(make_cyl(f"{name}_drum", (-sgn * 0.03, 0.0, 0.0), 0.175, 0.10, steel_mat, verts=12))

    # Outer commercial steel disc dish + lip
    bpy.ops.mesh.primitive_torus_add(
        major_radius=r_rim - 0.008,
        minor_radius=0.018,
        major_segments=16,
        minor_segments=5,
        location=(sgn * (hw * 0.78), 0.0, 0.0),
        rotation=(0.0, math.pi * 0.5, 0.0),
    )
    lip = bpy.context.active_object
    lip.name = f"{name}_lip"
    lip.data.name = f"{name}_lip"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    lip.data.materials.append(rim_mat)
    for p in lip.data.polygons:
        p.use_smooth = True
    lip.select_set(False)
    parts.append(lip)

    face_x = sgn * (hw * 0.60)
    parts.append(make_cyl(f"{name}_disc", (face_x, 0.0, 0.0), r_rim - 0.018, 0.026, rim_mat, verts=16))
    parts.append(make_cyl(f"{name}_hub", (face_x + sgn * 0.032, 0.0, 0.0), 0.072, 0.056, gun_mat, verts=12))
    parts.append(make_cyl(f"{name}_cap", (face_x + sgn * 0.058, 0.0, 0.0), 0.044, 0.024, chrome_mat, verts=12))
    for k in range(6):
        a = k * 2.0 * math.pi / 6.0
        parts.append(
            make_cyl(
                f"{name}_vent_{k}",
                (face_x + sgn * 0.010, math.cos(a) * 0.165, math.sin(a) * 0.165),
                0.030,
                0.018,
                gun_mat,
                verts=8,
            )
        )
        la = a + math.pi / 6.0
        parts.append(
            make_cyl(
                f"{name}_nut_{k}",
                (face_x + sgn * 0.024, math.cos(la) * 0.095, math.sin(la) * 0.095),
                0.011,
                0.024,
                chrome_mat,
                verts=6,
            )
        )

    wheel_obj = join_objects(parts, name)
    wheel_obj.location = (x, y, R_WHEEL)
    return wheel_obj


def build_rear_dually_wheel(name, x, y, tyre_mat, rim_mat, gun_mat, chrome_mat, steel_mat):
    """Build authentic twin-tyre rear dually commercial wheel centered at (x, y, R_WHEEL)."""
    sgn = 1.0 if x >= 0 else -1.0
    hw = TYRE_W_R * 0.5
    off_in = -sgn * 0.115
    off_out = sgn * 0.115

    parts = [
        build_bus_tyre_ring(f"{name}_tyre_in", off_in, hw, tyre_mat),
        build_bus_tyre_ring(f"{name}_tyre_out", off_out, hw, tyre_mat),
    ]

    r_rim = 0.245
    for k in range(12):
        a = k * 2.0 * math.pi / 12.0
        r_lug = R_WHEEL - 0.011
        ly, lz = math.cos(a) * r_lug, math.sin(a) * r_lug
        for tx in (off_in, off_out):
            parts.append(
                make_box(
                    f"{name}_lug",
                    (tx + sgn * hw * 0.65, ly, lz),
                    (0.044, 0.042, 0.022),
                    tyre_mat,
                    rot=(a - math.pi * 0.5, 0.0, 0.0),
                    smooth=False,
                )
            )

    parts.append(make_cyl(f"{name}_barrel", (0.0, 0.0, 0.0), r_rim + 0.004, 0.36, gun_mat, verts=16))
    parts.append(make_cyl(f"{name}_drum", (-sgn * 0.14, 0.0, 0.0), 0.185, 0.12, steel_mat, verts=12))

    # Deep-dish outer commercial wheel lip + recessed inner flange
    bpy.ops.mesh.primitive_torus_add(
        major_radius=r_rim - 0.008,
        minor_radius=0.018,
        major_segments=16,
        minor_segments=5,
        location=(off_out + sgn * (hw * 0.78), 0.0, 0.0),
        rotation=(0.0, math.pi * 0.5, 0.0),
    )
    lip = bpy.context.active_object
    lip.name = f"{name}_lip"
    lip.data.name = f"{name}_lip"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    lip.data.materials.append(rim_mat)
    for p in lip.data.polygons:
        p.use_smooth = True
    lip.select_set(False)
    parts.append(lip)

    dish_x = off_out - sgn * 0.02
    parts.append(make_cyl(f"{name}_dish", (dish_x, 0.0, 0.0), r_rim - 0.016, 0.028, rim_mat, verts=16))
    parts.append(make_cyl(f"{name}_hub", (dish_x + sgn * 0.065, 0.0, 0.0), 0.082, 0.11, gun_mat, verts=12))
    parts.append(make_cyl(f"{name}_axle_cap", (dish_x + sgn * 0.125, 0.0, 0.0), 0.052, 0.036, chrome_mat, verts=12))
    for k in range(6):
        a = k * 2.0 * math.pi / 6.0
        parts.append(
            make_cyl(
                f"{name}_vent_{k}",
                (dish_x + sgn * 0.010, math.cos(a) * 0.170, math.sin(a) * 0.170),
                0.030,
                0.020,
                gun_mat,
                verts=8,
            )
        )
        la = a + math.pi / 6.0
        parts.append(
            make_cyl(
                f"{name}_nut_{k}",
                (dish_x + sgn * 0.035, math.cos(la) * 0.105, math.sin(la) * 0.105),
                0.011,
                0.028,
                chrome_mat,
                verts=6,
            )
        )

    wheel_obj = join_objects(parts, name)
    wheel_obj.location = (x, y, R_WHEEL)
    return wheel_obj


# ---------------------------------------------------------------------------
# Ornate Karachi "Taj" Crown Builder
# ---------------------------------------------------------------------------

def build_taj_crest(name, cx, cy, z_base, width, height, mat_outer, mat_mid, mat_gem, chrome_mat):
    """Build one sculpted multi-layered Pakistani Taj crest shield + spire tip."""
    def shield_panel(pname, w, h, thickness, y_off, material):
        pts = [
            (-w * 0.48, 0.0),
            (w * 0.48, 0.0),
            (w * 0.50, h * 0.42),
            (w * 0.34, h * 0.74),
            (w * 0.14, h * 0.90),
            (0.0, h),
            (-w * 0.14, h * 0.90),
            (-w * 0.34, h * 0.74),
            (-w * 0.50, h * 0.42),
        ]
        bm = bmesh.new()
        vf = [bm.verts.new((cx + px, cy + y_off + thickness * 0.5, z_base + pz)) for px, pz in pts]
        vb = [bm.verts.new((cx + px, cy + y_off - thickness * 0.5, z_base + pz)) for px, pz in pts]
        m = len(pts)
        for i in range(m):
            j = (i + 1) % m
            bm.faces.new((vf[i], vf[j], vb[j], vb[i]))
        bm.faces.new(vf)
        bm.faces.new(list(reversed(vb)))
        return make_mesh_from_bmesh(pname, bm, material, smooth=True, angle=38.0)

    shield_panel(f"{name}_outer", width, height, 0.030, 0.0, mat_outer)
    shield_panel(f"{name}_mid", width * 0.72, height * 0.74, 0.024, 0.014, mat_mid)
    shield_panel(f"{name}_gem", width * 0.42, height * 0.45, 0.018, 0.026, mat_gem)
    make_cyl(
        f"{name}_boss",
        (cx, cy + 0.036, z_base + height * 0.36),
        width * 0.12,
        0.018,
        chrome_mat,
        verts=12,
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    # Diamond spire finial
    bpy.ops.mesh.primitive_cone_add(
        vertices=4,
        radius1=width * 0.12,
        depth=height * 0.24,
        location=(cx, cy + 0.005, z_base + height + height * 0.10),
    )
    spire = bpy.context.active_object
    spire.name = f"{name}_spire"
    spire.data.name = f"{name}_spire"
    spire.scale = (1.0, 0.28, 1.0)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    spire.data.materials.append(chrome_mat)
    spire.select_set(False)


# ---------------------------------------------------------------------------
# Main Vehicle Assembly
# ---------------------------------------------------------------------------

def build_w11_express_bus():
    # Dynamic materials queried by VehicleFactory.ts & NpcTrafficBatch.ts
    PAINT = make_mat("paint", "#1f4fa8", rough=0.32, metal=0.14, coat=0.35, coat_rough=0.12)
    CREAM = make_mat("cream", "#f2ead5", rough=0.40, metal=0.05)
    RED = make_mat("red", "#c62828", rough=0.35, metal=0.08)
    ART_SIDE = make_mat("art_side", "#d99b26", rough=0.48, metal=0.05)
    ART_TOP = make_mat("art_top", "#0d8a8a", rough=0.48, metal=0.05)
    ART_REAR = make_mat("art_rear", "#c84b31", rough=0.48, metal=0.05)
    ART_SCREEN = make_mat("art_screen", "#8c1d24", rough=0.22, metal=0.10)

    # Supporting materials (all strictly opaque Alpha=1.0 so NpcTrafficBatch renders all of them)
    GLASS = make_mat("glass", "#121b22", rough=0.06, metal=0.18, coat=0.45, coat_rough=0.04)
    TRIM = make_mat("trim", "#16181b", rough=0.66, metal=0.05)
    GUNMETAL = make_mat("gunmetal", "#383e46", rough=0.38, metal=0.62)
    CHROME = make_mat("chrome", "#dce1e6", rough=0.18, metal=0.90)
    STEEL = make_mat("steel", "#8e96a0", rough=0.40, metal=0.78)
    TYRE = make_mat("tyre", "#191a1c", rough=0.88, metal=0.0)
    RIM = make_mat("rim", "#d4d8dd", rough=0.28, metal=0.78)
    PLATE = make_mat("plate", "#f2cf33", rough=0.45, metal=0.0)
    RUST = make_mat("rust", "#7a4d30", rough=0.78, metal=0.20)
    GOLD = make_mat("gold", "#f2b705", rough=0.28, metal=0.65)
    TEAL = make_mat("teal", "#0a9396", rough=0.34, metal=0.15)
    EMERALD = make_mat("emerald", "#1f8a4c", rough=0.34, metal=0.15)
    SACK = make_mat("sack", "#c8b48a", rough=0.88, metal=0.0)
    TARP = make_mat("tarp", "#245c43", rough=0.82, metal=0.0)
    TRUNK = make_mat("trunk", "#2a4e7c", rough=0.48, metal=0.45)

    # Single-material light materials
    HEAD = make_mat("head", "#f4f7ee", rough=0.12, metal=0.0)
    BRAKE = make_mat("brake", "#9e1616", rough=0.22, metal=0.0)
    AMBER = make_mat("hazard", "#dc8516", rough=0.24, metal=0.0)
    LENS = make_mat("lens_clear", "#e5e9ed", rough=0.14, metal=0.0)

    # ------------------------------------------------------------------
    # 1. Sculpted Cab-Over Coach Body Loft ("body_shell", material PAINT)
    # ------------------------------------------------------------------
    stations = []
    for i in range(9):
        stations.append(lerp(L2, 2.85, i / 8.0))
    for i in range(1, 12):
        stations.append(lerp(2.85, -2.95, i / 11.0))
    for i in range(1, 8):
        stations.append(lerp(-2.95, -L2, i / 7.0))

    body_shell = build_loft("body_shell", stations, bus_section, PAINT, y_warp_fn=bus_y_warp, angle=32.0)

    # Cut all 4 wheel arches via EXACT boolean
    for wname, wy in (("arch_cut_F", FRONT_AXLE), ("arch_cut_R", REAR_AXLE)):
        apply_bool_diff(body_shell, make_arch_cutter(wname, wy), solver="EXACT")

    # Cut both kerb-side (-X) recessed doorways cleanly
    for idx, (dy, dw) in enumerate(DOORS):
        door_cut = make_box(
            f"door_cut_{idx}",
            (-HW - 0.10, dy, 1.44),
            (0.68, dw, 1.72),
            PAINT,
            smooth=False,
        )
        apply_bool_diff(body_shell, door_cut, solver="EXACT")

    shade_angle(body_shell, 32.0)
    bpy.context.view_layer.update()

    # Upper-only wheel-well arch liners (strictly >= Z=0.42) & chrome arch flares
    for sx in (-1.0, 1.0):
        tag = "R" if sx > 0 else "L"
        make_chrome_arch_flare(f"arch_flare_F{tag}", sx, FRONT_AXLE, body_shell, CHROME)
        make_chrome_arch_flare(f"arch_flare_R{tag}", sx, REAR_AXLE, body_shell, CHROME)
        for wy, wname, x_in_off in ((FRONT_AXLE, "F", 0.62), (REAR_AXLE, "R", 0.50)):
            bm_ln = bmesh.new()
            r_ln = 0.495
            x_in, x_out = sx * x_in_off, sx * (HW - 0.04)
            n_ln = 12
            v_in, v_out = [], []
            for k in range(n_ln + 1):
                ang = lerp(-0.08, math.pi + 0.08, k / n_ln)
                py = wy + math.cos(ang) * r_ln
                pz = max(0.42, R_WHEEL + math.sin(ang) * r_ln)
                v_in.append(bm_ln.verts.new((x_in, py, pz)))
                v_out.append(bm_ln.verts.new((x_out, py, pz)))
            for k in range(n_ln):
                bm_ln.faces.new((v_in[k], v_in[k + 1], v_out[k + 1], v_out[k]))
            c_in = bm_ln.verts.new((x_in, wy, 0.42))
            for k in range(n_ln):
                bm_ln.faces.new((v_in[k + 1], v_in[k], c_in))
            make_mesh_from_bmesh(f"liner_{wname}{tag}", bm_ln, TRIM, smooth=True, angle=46.0)

    # Kerb-side (-X) doorway step wells, open folded doors, steps & grab poles
    for idx, (dy, dw) in enumerate(DOORS):
        x_back = -HW + 0.24
        # Dark recessed interior door bay backing & inner jambs
        make_box(f"door_well_back_{idx}", (x_back, dy, 1.44), (0.04, dw + 0.02, 1.66), TRIM, smooth=False)
        make_box(f"door_well_top_{idx}", (-HW + 0.12, dy, 2.27), (0.28, dw + 0.02, 0.04), TRIM, smooth=False)
        make_box(f"door_well_bot_{idx}", (-HW + 0.12, dy, 0.58), (0.28, dw + 0.02, 0.04), TRIM, smooth=False)
        make_box(f"door_jamb_f_{idx}", (-HW + 0.12, dy + dw * 0.49, 1.44), (0.26, 0.03, 1.66), TRIM, smooth=False)
        make_box(f"door_jamb_r_{idx}", (-HW + 0.12, dy - dw * 0.49, 1.44), (0.26, 0.03, 1.66), TRIM, smooth=False)
        # Inner tread steps & outer lower conductor step (trim rear step width so it clears rear arch flare)
        step_y = dy - 0.03 if idx == 1 else dy
        step_w = dw - 0.08 if idx == 1 else dw
        make_box(f"door_step_in_{idx}", (-HW + 0.12, dy, 0.78), (0.22, dw - 0.06, 0.035), STEEL, smooth=False)
        make_box(f"door_step_out_{idx}", (-HW - 0.07, step_y, 0.48), (0.20, step_w, 0.042), CHROME, smooth=False)
        make_box(f"door_step_lip_{idx}", (-HW - 0.17, step_y, 0.48), (0.024, step_w, 0.055), TRIM, smooth=False)
        # Folded open door leaf tucked neatly on the rear jamb edge
        make_box(f"door_leaf_{idx}", (-HW + 0.11, dy - dw * 0.44, 1.44), (0.20, 0.045, 1.60), PAINT, smooth=False)
        make_box(f"door_leaf_glass_{idx}", (-HW + 0.11, dy - dw * 0.44, 1.88), (0.14, 0.052, 0.62), GLASS, smooth=False)
        # Twin vertical stainless conductor grab rails along doorway edges
        for sy_off, gname in ((dw * 0.43, "f"), (-dw * 0.43, "r")):
            gy = dy + sy_off
            make_bar(f"door_grab_{idx}_{gname}", (-HW - 0.035, gy, 0.66), (-HW - 0.035, gy, 2.22), 0.017, CHROME, verts=8)
            make_bar(f"door_grab_b_{idx}_{gname}", (-HW + 0.03, gy, 0.72), (-HW - 0.035, gy, 0.72), 0.014, CHROME, verts=6)
            make_bar(f"door_grab_t_{idx}_{gname}", (-HW + 0.03, gy, 2.16), (-HW - 0.035, gy, 2.16), 0.014, CHROME, verts=6)

    # ------------------------------------------------------------------
    # 2. Surface-Projected Truck Art Panels, Windows & Body Moldings
    # ------------------------------------------------------------------
    def side_segments(y_start, y_end, skip_doors):
        segs = [(y_start, y_end)]
        if not skip_doors:
            return segs
        out = []
        cuts = sorted((c - w * 0.5 - 0.07, c + w * 0.5 + 0.07) for c, w in DOORS)
        for s0, s1 in segs:
            cur = s0
            for c0, c1 in cuts:
                if c1 <= s0 or c0 >= s1:
                    continue
                if c0 > cur + 0.14:
                    out.append((cur, c0))
                cur = max(cur, c1)
            if cur < s1 - 0.14:
                out.append((cur, s1))
        return out

    skirt_spans = [
        (-3.26, REAR_AXLE - 0.62),
        (REAR_AXLE + 0.62, FRONT_AXLE - 0.62),
        (FRONT_AXLE + 0.62, 3.22),
    ]

    for sx in (-1.0, 1.0):
        facing = "+x" if sx > 0 else "-x"
        tag = "R" if sx > 0 else "L"
        skip_doors = sx < 0

        # Upper frieze art band above windows (art_top)
        for i, (ya, yb) in enumerate(side_segments(-3.26, 3.16, False)):
            u0, u1 = (ya, yb) if sx > 0 else (yb, ya)
            ray_project_uv_panel(
                body_shell, f"art_top_{tag}_{i}", u0, u1, 2.37, 2.57, facing, ART_TOP, 0.016, nu=6, nz=3
            )

        # Mid-body art band below beltline (art_side) — skips kerb doors
        for i, (ya, yb) in enumerate(side_segments(-3.26, 3.22, skip_doors)):
            u0, u1 = (ya, yb) if sx > 0 else (yb, ya)
            ray_project_uv_panel(
                body_shell, f"art_side_mid_{tag}_{i}", u0, u1, 1.11, 1.44, facing, ART_SIDE, 0.010, nu=5, nz=1
            )

        # Lower skirt art panels & lower red accent stripe ONLY between wheel arches & doors
        for j, (sa, sb) in enumerate(skirt_spans):
            for k, (ya, yb) in enumerate(side_segments(sa, sb, skip_doors)):
                u0, u1 = (ya, yb) if sx > 0 else (yb, ya)
                ray_project_uv_panel(
                    body_shell, f"art_side_low_{tag}_{j}_{k}", u0, u1, 0.67, 1.00, facing, ART_SIDE, 0.010, nu=4, nz=1
                )
                stripe_pts = [(lerp(ya, yb, m / 3.0), 0.635) for m in range(4)]
                ray_project_strip(body_shell, f"stripe_red_{tag}_{j}_{k}", stripe_pts, 0.040, facing, RED, 0.014)

        # Cream beltline molding & chrome rub-rail (both strictly above wheel arches!)
        belt_pts = [(lerp(-3.34, 3.28, i / 12.0), Z_BELT) for i in range(13)]
        if not skip_doors:
            ray_project_strip(body_shell, f"belt_{tag}", belt_pts, 0.056, facing, CREAM, 0.016)
            ray_project_strip(body_shell, f"rub_chrome_{tag}", [(y, 1.05) for y, _ in belt_pts], 0.036, facing, CHROME, 0.016)
        else:
            for idx_s, (ya, yb) in enumerate(side_segments(-3.34, 3.28, True)):
                pts = [(lerp(ya, yb, k / 4.0), Z_BELT) for k in range(5)]
                ray_project_strip(body_shell, f"belt_{tag}_{idx_s}", pts, 0.056, facing, CREAM, 0.016)
                ray_project_strip(body_shell, f"rub_chrome_{tag}_{idx_s}", [(y, 1.05) for y, _ in pts], 0.036, facing, CHROME, 0.016)

        # Side sliding coach windows (bay pitch 0.78 m from Y = 3.16 back to -3.08)
        win_y = 3.16
        bay_idx = 0
        while win_y > -3.05:
            bay_w = 0.78
            y0, y1 = win_y - bay_w, win_y
            yc = (y0 + y1) * 0.5
            in_door = skip_doors and any(y1 > c - w * 0.5 - 0.04 and y0 < c + w * 0.5 + 0.04 for c, w in DOORS)
            if not in_door:
                u0, u1 = (y0 + 0.04, y1 - 0.04) if sx > 0 else (y1 - 0.04, y0 + 0.04)
                fu0, fu1 = (y0 + 0.015, y1 - 0.015) if sx > 0 else (y1 - 0.015, y0 + 0.015)
                ray_project_uv_panel(
                    body_shell, f"win_frame_{tag}_{bay_idx}", fu0, fu1, Z_BELT + 0.04, Z_WIN_TOP - 0.01, facing, TRIM, 0.008, nu=2, nz=1
                )
                ray_project_uv_panel(
                    body_shell, f"win_glass_{tag}_{bay_idx}", u0, u1, Z_BELT + 0.065, Z_WIN_TOP - 0.035, facing, GLASS, 0.013, nu=2, nz=1
                )
                ray_project_strip(
                    body_shell, f"win_sash_{tag}_{bay_idx}", [(y0 + 0.04, 1.98), (yc, 1.98), (y1 - 0.04, 1.98)], 0.024, facing, TRIM, 0.016
                )
                ray_project_vseam(
                    body_shell, f"pillar_{tag}_{bay_idx}", y0, [Z_BELT + 0.02, 1.92, Z_WIN_TOP + 0.02], 0.065, facing, CREAM, 0.015
                )
                if not (sx > 0 and bay_idx == 0):
                    for k in (1, 2, 3):
                        by = lerp(y0 + 0.06, y1 - 0.06, k / 4.0)
                        ray_project_vseam(
                            body_shell, f"winbar_{tag}_{bay_idx}_{k}", by, [Z_BELT + 0.07, 1.72, 1.97], 0.016, facing, CHROME, 0.018
                        )
            win_y -= bay_w
            bay_idx += 1

        # Frontmost cab A-pillar cream edge + fuel cap on driver right side
        ray_project_vseam(body_shell, f"a_pillar_trim_{tag}", 3.22, [Z_BELT, 1.92, Z_WIN_TOP + 0.08], 0.08, facing, CREAM, 0.016)
        if sx > 0:
            make_box("fuel_cap_plate", (HW + 0.006, 0.10, 0.85), (0.014, 0.24, 0.20), TRIM, smooth=False)
            make_cyl("fuel_cap", (HW + 0.016, 0.10, 0.85), 0.042, 0.016, CHROME, verts=12)

    # ------------------------------------------------------------------
    # 3. Iconic Karachi Front Fascia, Raked Split Windscreen, Grille, Lamps & Taj
    # ------------------------------------------------------------------
    # Windscreen spans [-0.84, +0.84] safely inside the 0.927m upper nose width (zero corner poke-through!)
    ray_project_uv_panel(body_shell, "windscreen_frame", 0.87, -0.87, 1.49, 2.41, "+y", TRIM, 0.012, nu=12, nz=6)
    ray_project_uv_panel(body_shell, "windscreen_low", 0.84, -0.84, 1.52, 1.89, "+y", GLASS, 0.018, nu=12, nz=4)
    ray_project_uv_panel(body_shell, "art_screen", 0.84, -0.84, 1.88, 2.38, "+y", ART_SCREEN, 0.020, nu=12, nz=4)
    for mx, mname in ((0.0, "center"), (-0.865, "L"), (0.865, "R")):
        y_bot, y_top = (3.600, 3.472) if mname == "center" else (3.57, 3.44)
        make_bar(f"windscreen_post_{mname}", (mx, y_bot, 1.49), (mx, y_top, 2.41), 0.028, CREAM, verts=8)
    for wx in (-0.40, 0.36):
        make_box(f"wiper_arm_{wx}", (wx, 3.595, 1.56), (0.44, 0.022, 0.016), TRIM, rot=(-0.15, 0.0, 0.14), smooth=False)

    # Overhanging sculpted cab sun visor + 3 clearance lamps + flush route-board brow bezel
    make_box("sun_visor", (0.0, 3.525, 2.495), (1.94, 0.24, 0.105), PAINT, bevel=0.025, rot=(-0.18, 0.0, 0.0))
    make_box("sun_visor_lip", (0.0, 3.61, 2.455), (1.92, 0.042, 0.030), CHROME, smooth=False)
    for cx in (-0.45, 0.0, 0.45):
        make_box(f"visor_marker_{cx}", (cx, 3.63, 2.51), (0.08, 0.022, 0.030), AMBER, smooth=False)

    # Route-board housing framing VehicleFactory.ts board at (0.0, +3.58, 2.74) with solid roof bridge
    make_box("route_hood_back", (0.0, 3.495, 2.74), (1.24, 0.11, 0.30), TRIM, smooth=False)
    make_box("route_hood_top", (0.0, 3.54, 2.89), (1.26, 0.20, 0.035), CHROME, smooth=False)
    make_box("route_hood_bot", (0.0, 3.54, 2.59), (1.26, 0.20, 0.032), CHROME, smooth=False)
    for sx in (-1.0, 1.0):
        make_box(f"route_hood_side_{sx}", (sx * 0.61, 3.54, 2.74), (0.04, 0.20, 0.32), CHROME, smooth=False)

    # Ornate 5-piece Multi-Layered Pakistani "Taj" Crown (max Z <= 3.45)
    TAJ_Y = 3.45
    TAJ_Z = 2.755
    build_taj_crest("taj_center", 0.0, TAJ_Y, TAJ_Z, 0.68, 0.56, RED, GOLD, TEAL, CHROME)
    for sx in (-1.0, 1.0):
        tag = "R" if sx > 0 else "L"
        build_taj_crest(f"taj_mid_{tag}", sx * 0.54, TAJ_Y - 0.02, TAJ_Z - 0.01, 0.44, 0.42, TEAL, EMERALD, GOLD, CHROME)
        build_taj_crest(f"taj_out_{tag}", sx * 0.88, TAJ_Y - 0.05, TAJ_Z - 0.03, 0.30, 0.32, RED, GOLD, EMERALD, CHROME)
        make_bar(f"taj_whip_{tag}", (sx * 0.84, TAJ_Y - 0.16, TAJ_Z - 0.02), (sx * 0.94, TAJ_Y - 0.02, 3.40), 0.009, CHROME, verts=6)
        make_bar(f"taj_whip_in_{tag}", (sx * 0.36, TAJ_Y - 0.14, TAJ_Z), (sx * 0.42, TAJ_Y - 0.02, 3.42), 0.008, CHROME, verts=6)
    make_bar("taj_brace_rail", (-0.88, TAJ_Y - 0.06, TAJ_Z + 0.16), (0.88, TAJ_Y - 0.06, TAJ_Z + 0.16), 0.016, CHROME, verts=8)

    # Twin chrome roof air-horns & front roof vent hatch
    for sx in (-1.0, 1.0):
        make_cyl(f"air_horn_{sx}", (sx * 0.48, 2.98, 2.81), 0.036, 0.44, CHROME, verts=10, rot=(math.pi * 0.5, 0.0, 0.0))
        make_cyl(f"air_horn_bell_{sx}", (sx * 0.48, 3.19, 2.81), 0.054, 0.06, CHROME, verts=10, rot=(math.pi * 0.5, 0.0, 0.0))
    make_box("roof_vent_hatch", (0.0, 1.98, 2.775), (0.64, 0.56, 0.055), CREAM, bevel=0.010)

    # Front nose truck-art banner (art_side) above radiator grille
    ray_project_uv_panel(body_shell, "art_nose", 0.82, -0.82, 1.13, 1.44, "+y", ART_SIDE, 0.014, nu=10, nz=2)

    # Wide slatted chrome radiator grille + dark mesh + red/gold crest badge
    make_box("grille_back", (0.0, 3.575, 0.935), (0.98, 0.045, 0.30), TRIM, smooth=False)
    make_box("grille_top_bar", (0.0, 3.605, 1.085), (1.02, 0.032, 0.028), CHROME, smooth=False)
    make_box("grille_bot_bar", (0.0, 3.605, 0.785), (1.02, 0.032, 0.028), CHROME, smooth=False)
    for sx in (-1.0, 1.0):
        make_box(f"grille_side_bar_{sx}", (sx * 0.495, 3.605, 0.935), (0.030, 0.032, 0.32), CHROME, smooth=False)
    for gz in (0.845, 0.905, 0.965, 1.025):
        make_box(f"grille_slat_{gz:.3f}", (0.0, 3.602, gz), (0.95, 0.024, 0.018), CHROME, smooth=False)
    make_box("grille_badge_bg", (0.0, 3.620, 0.935), (0.14, 0.018, 0.085), RED, smooth=False)
    make_box("grille_badge_gold", (0.0, 3.628, 0.935), (0.09, 0.012, 0.045), GOLD, smooth=False)

    # Quad front headlamps (head_1_* outer created FIRST, head_2_in_* inner, head_3_fog_* lower)
    for sx in (-1.0, 1.0):
        tag = "R" if sx > 0 else "L"
        hx = sx * 0.755
        yaw = sx * -0.08
        make_box(f"head_surround_{tag}", (hx, 3.535, 0.935), (0.42, 0.070, 0.21), TRIM, smooth=False, rot=(0.0, 0.0, yaw))
        make_box(f"head_bezel_{tag}", (hx, 3.562, 0.935), (0.40, 0.032, 0.19), CHROME, smooth=False, rot=(0.0, 0.0, yaw))
        make_box(f"head_bezel_div_{tag}", (hx, 3.582, 0.935), (0.026, 0.030, 0.17), CHROME, smooth=False, rot=(0.0, 0.0, yaw))
        # Outer main headlamp (created first -> lights.head[0] attaches beam/pool here!)
        make_box(f"head_1_{tag}", (sx * 0.845, 3.572, 0.935), (0.150, 0.028, 0.132), HEAD, smooth=False, rot=(0.0, 0.0, yaw))

    for sx in (-1.0, 1.0):
        tag = "R" if sx > 0 else "L"
        yaw = sx * -0.08
        make_box(f"head_2_in_{tag}", (sx * 0.660, 3.582, 0.935), (0.142, 0.028, 0.132), HEAD, smooth=False, rot=(0.0, 0.0, yaw))

    for sx in (-1.0, 1.0):
        tag = "R" if sx > 0 else "L"
        yaw = sx * -0.12
        make_box(f"head_bezel_fog_{tag}", (sx * 0.78, 3.655, 0.585), (0.165, 0.036, 0.095), TRIM, smooth=False, rot=(0.0, 0.0, yaw))
        make_box(f"head_3_fog_{tag}", (sx * 0.78, 3.672, 0.585), (0.135, 0.024, 0.072), HEAD, smooth=False, rot=(0.0, 0.0, yaw))
        # Corner amber front indicators
        make_box(f"hazard_f{tag}", (sx * 0.97, 3.495, 0.935), (0.068, 0.085, 0.165), AMBER, smooth=False, rot=(0.0, 0.0, sx * -0.32))

    # Wrap-around front steel bumper, red stripe, yellow plate, jhanjhar chains & chrome bull-bar
    make_box("bumper_f", (0.0, 3.595, 0.585), (2.12, 0.16, 0.185), CHROME, bevel=0.020)
    for sx in (-1.0, 1.0):
        make_box(f"bumper_f_wing_{sx}", (sx * 0.99, 3.44, 0.585), (0.15, 0.28, 0.180), CHROME, bevel=0.016, rot=(0.0, 0.0, sx * -0.16))
    make_box("bumper_f_red", (0.0, 3.678, 0.640), (1.28, 0.016, 0.055), RED, smooth=False)
    make_box("plate_f", (0.0, 3.682, 0.565), (0.42, 0.018, 0.105), PLATE, smooth=False)

    # Decorative front bumper hanging jhanjhar diamond chains (strictly >= Z=0.25)
    for bx in (-0.64, -0.32, 0.0, 0.32, 0.64):
        make_bar(f"chain_link_{bx:.2f}", (bx, 3.635, 0.49), (bx, 3.635, 0.41), 0.008, CHROME, verts=6)
        make_box(f"chain_drop_{bx:.2f}", (bx, 3.635, 0.365), (0.070, 0.016, 0.070), CHROME, rot=(0.0, math.pi * 0.25, 0.0), smooth=False)
        make_box(f"chain_tip_{bx:.2f}", (bx, 3.635, 0.285), (0.044, 0.018, 0.044), GOLD, rot=(0.0, math.pi * 0.25, 0.0), smooth=False)

    # Welded chrome tubular bull-bar & brush guards
    for bz in (0.64, 0.84, 1.04):
        make_bar(f"bullbar_h_{bz:.2f}", (-0.98, 3.74, bz), (0.98, 3.74, bz), 0.022, CHROME, verts=8)
    for bx in (-0.98, -0.42, 0.42, 0.98):
        make_bar(f"bullbar_v_{bx:.2f}", (bx, 3.74, 0.55), (bx, 3.74, 1.07), 0.024, CHROME, verts=8)
        make_bar(f"bullbar_st_{bx:.2f}", (bx, 3.74, 0.58), (bx, 3.60, 0.58), 0.020, CHROME, verts=8)

    # Angled corner bumper flag marker rods + west-coast truck mirrors + side markers
    for sx in (-1.0, 1.0):
        tag = "R" if sx > 0 else "L"
        make_bar(f"flag_rod_{tag}", (sx * 1.01, 3.46, 0.67), (sx * 1.08, 3.55, 1.38), 0.011, GOLD, verts=6)
        make_cyl(f"flag_tip_{tag}", (sx * 1.08, 3.55, 1.40), 0.022, 0.045, RED, verts=10, rot=(0.0, 0.0, 0.0))

        # Dual-arm west-coast wing mirrors
        make_bar(f"mirror_arm_top_{tag}", (sx * (HW - 0.04), 3.32, 2.26), (sx * 1.28, 3.48, 2.22), 0.014, CHROME, verts=8)
        make_bar(f"mirror_arm_bot_{tag}", (sx * (HW - 0.02), 3.36, 1.62), (sx * 1.28, 3.48, 1.72), 0.014, CHROME, verts=8)
        make_bar(f"mirror_arm_post_{tag}", (sx * 1.28, 3.48, 1.70), (sx * 1.28, 3.48, 2.24), 0.014, CHROME, verts=8)
        make_box(f"mirror_main_{tag}", (sx * 1.30, 3.51, 2.02), (0.048, 0.145, 0.30), CHROME, bevel=0.012, rot=(0.0, 0.0, sx * -0.18))
        make_box(f"mirror_glass_{tag}", (sx * 1.30, 3.445, 2.02), (0.11, 0.014, 0.25), GLASS, rot=(0.0, 0.0, sx * -0.18), smooth=False)
        make_cyl(f"mirror_spot_{tag}", (sx * 1.29, 3.51, 1.79), 0.058, 0.032, TRIM, verts=12, rot=(math.pi * 0.5, 0.0, sx * -0.18))
        # Mid-body / fender amber indicator
        make_box(f"hazard_m{tag}", (sx * (HW + 0.012), 2.86, 1.12), (0.024, 0.105, 0.042), AMBER, bevel=0.005)

    # ------------------------------------------------------------------
    # 4. Roof Carrier Rack, Rear Luggage Cargo, Rear Fascia & Ladder
    # ------------------------------------------------------------------
    RACK_DECK_Z = 2.86
    RACK_TOP_Z = 3.04
    RACK_X = 0.94
    RACK_YF, RACK_YR = 2.76, -3.22

    # Longitudinal rack base & guard rails + curved stanchions into roof gutters
    for sx in (-1.0, 1.0):
        make_bar(f"rack_bot_{sx}", (sx * RACK_X, RACK_YF, RACK_DECK_Z), (sx * RACK_X, RACK_YR, RACK_DECK_Z), 0.020, RUST, verts=8)
        make_bar(f"rack_top_{sx}", (sx * RACK_X, RACK_YF, RACK_TOP_Z), (sx * RACK_X, RACK_YR, RACK_TOP_Z), 0.022, RUST, verts=8)
        make_bar(f"rack_front_post_{sx}", (sx * RACK_X, RACK_YF, RACK_DECK_Z), (sx * RACK_X, RACK_YF, RACK_TOP_Z), 0.020, RUST, verts=8)
        make_bar(f"rack_rear_post_{sx}", (sx * RACK_X, RACK_YR, RACK_DECK_Z), (sx * RACK_X, RACK_YR, RACK_TOP_Z), 0.020, RUST, verts=8)
    make_bar("rack_front_rail", (-RACK_X, RACK_YF, RACK_TOP_Z), (RACK_X, RACK_YF, RACK_TOP_Z), 0.020, RUST, verts=8)
    make_bar("rack_rear_rail", (-RACK_X, RACK_YR, RACK_TOP_Z), (RACK_X, RACK_YR, RACK_TOP_Z), 0.020, RUST, verts=8)
    make_bar("rack_front_bot", (-RACK_X, RACK_YF, RACK_DECK_Z), (RACK_X, RACK_YF, RACK_DECK_Z), 0.018, RUST, verts=8)
    make_bar("rack_rear_bot", (-RACK_X, RACK_YR, RACK_DECK_Z), (RACK_X, RACK_YR, RACK_DECK_Z), 0.018, RUST, verts=8)

    # Crossbars & stanchion legs (every ~0.54 m) + longitudinal deck strips
    for i in range(12):
        ry = lerp(RACK_YF, RACK_YR, i / 11.0)
        make_bar(f"rack_cross_{i}", (-RACK_X, ry, RACK_DECK_Z), (RACK_X, ry, RACK_DECK_Z), 0.015, RUST, verts=6)
        for sx in (-1.0, 1.0):
            make_bar(f"rack_leg_{i}_{sx}", (sx * 0.90, ry, 2.58), (sx * RACK_X, ry, RACK_DECK_Z), 0.014, RUST, verts=6)
            if i % 2 == 0:
                make_bar(f"rack_side_post_{i}_{sx}", (sx * RACK_X, ry, RACK_DECK_Z), (sx * RACK_X, ry, RACK_TOP_Z), 0.014, RUST, verts=6)
    for dx in (-0.64, -0.32, 0.0, 0.32, 0.64):
        make_box(f"rack_slat_{dx:.2f}", (dx, (RACK_YF + RACK_YR) * 0.5, RACK_DECK_Z + 0.016), (0.09, RACK_YF - RACK_YR - 0.10, 0.016), RUST, smooth=False)

    # Rear roof cargo strictly behind Y = -1.48 so Y in [-1.35, +1.35] stays clear for roof riders
    make_box("cargo_trunk", (-0.42, -2.55, RACK_DECK_Z + 0.21), (0.76, 0.92, 0.38), TRUNK, bevel=0.025)
    make_box("cargo_sack_1", (0.42, -2.15, RACK_DECK_Z + 0.17), (0.78, 0.98, 0.30), SACK, bevel=0.075)
    make_box("cargo_tarp", (0.36, -2.90, RACK_DECK_Z + 0.15), (0.82, 0.56, 0.26), TARP, bevel=0.055)
    make_box("cargo_bundle_front", (-0.40, -1.78, RACK_DECK_Z + 0.13), (0.68, 0.48, 0.22), SACK, bevel=0.055)
    for ry in (-1.80, -2.45, -2.92):
        make_bar(f"cargo_strap_{ry:.2f}", (-RACK_X, ry, RACK_DECK_Z + 0.05), (RACK_X, ry, RACK_DECK_Z + 0.05), 0.010, TRIM, verts=6)

    # Rear Fascia: art panels, recessed barred window, tail lamps, HMSL, bumper, plate, mudflaps & ladder
    ray_project_uv_panel(body_shell, "art_rear", -0.90, 0.90, 0.80, 1.72, "-y", ART_REAR, 0.012, nu=8, nz=3)
    ray_project_uv_panel(body_shell, "art_rear_top", -0.88, 0.88, 2.38, 2.60, "-y", ART_TOP, 0.012, nu=8, nz=1)
    ray_project_uv_panel(body_shell, "rear_win_frame", -0.76, 0.76, 1.80, 2.32, "-y", TRIM, 0.008, nu=6, nz=2)
    ray_project_uv_panel(body_shell, "rear_win_glass", -0.72, 0.72, 1.83, 2.29, "-y", GLASS, 0.013, nu=6, nz=2)
    for kx in (-0.36, 0.0, 0.36):
        make_bar(f"rear_win_bar_{kx:.2f}", (kx, -3.57, 1.84), (kx, -3.53, 2.28), 0.012, CHROME, verts=6)

    # High-mount center stop lamp
    make_box("brake_hmsl_bezel", (0.0, -3.485, 2.35), (0.34, 0.025, 0.048), TRIM, smooth=False)
    make_box("brake_hmsl", (0.0, -3.498, 2.35), (0.28, 0.018, 0.028), BRAKE, smooth=False)

    # Triple-cluster vertical tail lamps (brake_L/R, hazard_rL/R, reverse lens_clear)
    for sx in (-1.0, 1.0):
        tag = "R" if sx > 0 else "L"
        tx = sx * 0.935
        ty = -3.535
        yaw = sx * 0.14
        make_box(f"tail_housing_{tag}", (tx, ty, 1.12), (0.14, 0.055, 0.44), TRIM, smooth=False, rot=(0.0, 0.0, yaw))
        make_box(f"hazard_r{tag}", (tx, ty - 0.022, 1.26), (0.105, 0.026, 0.10), AMBER, smooth=False, rot=(0.0, 0.0, yaw))
        make_box(f"brake_{tag}", (tx, ty - 0.022, 1.12), (0.105, 0.026, 0.14), BRAKE, smooth=False, rot=(0.0, 0.0, yaw))
        make_box(f"tail_rev_{tag}", (tx, ty - 0.022, 0.97), (0.105, 0.026, 0.085), LENS, smooth=False, rot=(0.0, 0.0, yaw))

    # Rear channel bumper + warning chevrons + yellow plate + mudflaps
    make_box("bumper_r", (0.0, -3.575, 0.565), (2.10, 0.14, 0.155), GUNMETAL, bevel=0.016)
    for ix, sx in enumerate((-0.82, -0.58, 0.58, 0.82)):
        mat_chev = RED if ix % 2 == 0 else CREAM
        make_box(f"bumper_r_chev_{ix}", (sx, -3.645, 0.565), (0.16, 0.016, 0.105), mat_chev, smooth=False)
    make_box("plate_r", (-0.12, -3.650, 0.575), (0.42, 0.018, 0.105), PLATE, smooth=False)
    for sx in (-1.0, 1.0):
        make_box(f"mudflap_r_{sx}", (sx * TRACK, REAR_AXLE - 0.58, 0.34), (0.42, 0.028, 0.34), TRIM, smooth=False)
        make_box(f"mudflap_r_bar_{sx}", (sx * TRACK, REAR_AXLE - 0.595, 0.21), (0.38, 0.014, 0.036), CHROME, smooth=False)

    # Rear chrome roof-access ladder on rear right (+X)
    for lx in (0.46, 0.78):
        make_bar(f"ladder_rail_{lx:.2f}", (lx, -3.65, 0.66), (lx, -3.58, 2.48), 0.018, CHROME, verts=8)
        make_bar(f"ladder_top_{lx:.2f}", (lx, -3.58, 2.48), (lx, -3.22, RACK_TOP_Z), 0.018, CHROME, verts=8)
        make_bar(f"ladder_st_b_{lx:.2f}", (lx, -3.65, 0.74), (lx, -3.54, 0.74), 0.014, CHROME, verts=6)
        make_bar(f"ladder_st_m_{lx:.2f}", (lx, -3.61, 1.72), (lx, -3.49, 1.72), 0.014, CHROME, verts=6)
    for k in range(7):
        t = k / 6.0
        lz = lerp(0.84, 2.38, t)
        ly = lerp(-3.64, -3.58, t)
        make_bar(f"ladder_rung_{k}", (0.46, ly, lz), (0.78, ly, lz), 0.013, CHROME, verts=6)

    # ------------------------------------------------------------------
    # 5. Underbody Commercial Chassis, Tanks, Spare & Exact Exhaust Tip
    # ------------------------------------------------------------------
    for sx in (-1.0, 1.0):
        make_box(f"chassis_rail_{sx}", (sx * 0.40, 0.0, 0.44), (0.09, 6.45, 0.14), TRIM, smooth=False)
    for cy in (2.8, 1.4, 0.0, -1.2, -2.5):
        make_box(f"chassis_cross_{cy}", (0.0, cy, 0.44), (0.80, 0.08, 0.10), TRIM, smooth=False)
    make_bar("rear_axle_housing", (-0.64, REAR_AXLE, 0.42), (0.64, REAR_AXLE, 0.42), 0.055, TRIM, verts=12)
    make_cyl("rear_diff", (0.0, REAR_AXLE, 0.42), 0.14, 0.22, TRIM, verts=14, rot=(0.0, 0.0, 0.0))
    # Right-side diesel fuel tank & left-side air tanks
    make_cyl("fuel_tank", (0.66, 0.10, 0.45), 0.18, 0.96, GUNMETAL, verts=14, rot=(math.pi * 0.5, 0.0, 0.0), bevel=0.02)
    make_cyl("air_tank", (-0.58, 0.15, 0.43), 0.10, 0.62, TRIM, verts=12, rot=(math.pi * 0.5, 0.0, 0.0), bevel=0.01)
    # Underslung spare tyre (strictly above Z=0.32)
    make_cyl("spare_tyre", (0.0, -2.62, 0.42), 0.36, 0.20, TYRE, verts=16, rot=(0.0, 0.0, 0.0), bevel=0.02)
    # Diesel exhaust pipe & chrome tip exiting cleanly at (-0.75, -3.62, 0.42)
    make_bar("exhaust_pipe", (-0.36, -1.55, 0.41), (-0.75, -3.45, 0.42), 0.032, STEEL, verts=10)
    make_cyl("exhaust_tip", (-0.75, -3.55, 0.42), 0.046, 0.15, CHROME, verts=12, rot=(math.pi * 0.5, 0.0, 0.0), bevel=0.004)

    # ------------------------------------------------------------------
    # 6. Commercial Wheels (wheel_FL, wheel_FR, wheel_RL, wheel_RR)
    # ------------------------------------------------------------------
    build_front_wheel("wheel_FL", -TRACK, FRONT_AXLE, TYRE, RIM, GUNMETAL, CHROME, STEEL)
    build_front_wheel("wheel_FR", TRACK, FRONT_AXLE, TYRE, RIM, GUNMETAL, CHROME, STEEL)
    build_rear_dually_wheel("wheel_RL", -TRACK, REAR_AXLE, TYRE, RIM, GUNMETAL, CHROME, STEEL)
    build_rear_dually_wheel("wheel_RR", TRACK, REAR_AXLE, TYRE, RIM, GUNMETAL, CHROME, STEEL)

    keep_names = {
        "body_shell",
        "wheel_FL", "wheel_FR", "wheel_RL", "wheel_RR",
        "head_1_L", "head_1_R", "head_2_in_L", "head_2_in_R", "head_3_fog_L", "head_3_fog_R",
        "brake_L", "brake_R", "brake_hmsl",
        "hazard_fL", "hazard_fR", "hazard_mL", "hazard_mR", "hazard_rL", "hazard_rR",
    }
    merge_static_by_material(keep_names, max_verts=2000)
    bpy.context.view_layer.update()


# ---------------------------------------------------------------------------
# Contract Verification & Export
# ---------------------------------------------------------------------------

def verify_contract():
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    assert all(o.parent is None for o in objs), "All meshes must be top-level scene children"

    names = {o.name: o for o in objs}
    for wn, expected in (
        ("wheel_FL", (-TRACK, FRONT_AXLE, R_WHEEL)),
        ("wheel_FR", (TRACK, FRONT_AXLE, R_WHEEL)),
        ("wheel_RL", (-TRACK, REAR_AXLE, R_WHEEL)),
        ("wheel_RR", (TRACK, REAR_AXLE, R_WHEEL)),
    ):
        assert wn in names, f"Missing wheel {wn}"
        loc = names[wn].location
        assert (loc - Vector(expected)).length < 1e-4, f"{wn} origin {loc} != {expected}"

    single_mat_lights = [
        "head_1_L", "head_1_R",
        "head_2_in_L", "head_2_in_R",
        "head_3_fog_L", "head_3_fog_R",
        "brake_L", "brake_R", "brake_hmsl",
        "hazard_fL", "hazard_fR", "hazard_mL", "hazard_mR", "hazard_rL", "hazard_rR",
    ]
    for ln in single_mat_lights:
        assert ln in names, f"Missing light object {ln}"
        assert len(names[ln].data.materials) == 1, f"Light {ln} must have exactly 1 material"

    head_active = [
        o.name for o in bpy.context.scene.objects
        if o.name.lower().startswith("head")
        and not o.name.lower().startswith(("head_bezel", "head_surround", "head_reflector"))
    ]
    assert head_active and head_active[0].startswith("head_1_"), f"Unexpected head order: {head_active}"

    for req_mat in ("paint", "cream", "red", "art_side", "art_top", "art_rear", "art_screen"):
        assert req_mat in bpy.data.materials, f"Missing required material '{req_mat}'"

    # Verify every art_* object has valid [0, 1] UVs and opaque materials
    for o in objs:
        for m in o.data.materials:
            if m and m.name.startswith("art_"):
                assert len(o.data.uv_layers) > 0, f"Art mesh {o.name} missing UVMap"
                uv_data = o.data.uv_layers[0].data
                for loop_uv in uv_data:
                    u, v = loop_uv.uv.x, loop_uv.uv.y
                    assert -1e-4 <= u <= 1.0 + 1e-4 and -1e-4 <= v <= 1.0 + 1e-4, (
                        f"Art mesh {o.name} UV out of [0,1]: ({u:.3f}, {v:.3f})"
                    )

    deps = bpy.context.evaluated_depsgraph_get()
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    tri_count = 0
    for o in objs:
        eo = o.evaluated_get(deps)
        me = eo.to_mesh()
        me.calc_loop_triangles()
        tri_count += len(me.loop_triangles)
        for v in me.vertices:
            w = eo.matrix_world @ v.co
            mins.x = min(mins.x, w.x)
            mins.y = min(mins.y, w.y)
            mins.z = min(mins.z, w.z)
            maxs.x = max(maxs.x, w.x)
            maxs.y = max(maxs.y, w.y)
            maxs.z = max(maxs.z, w.z)
        eo.to_mesh_clear()

    print(
        f"VERIFIED: {len(objs)} meshes, {tri_count} tris | "
        f"X:[{mins.x:.3f}, {maxs.x:.3f}] Y:[{mins.y:.3f}, {maxs.y:.3f}] Z:[{mins.z:.3f}, {maxs.z:.3f}]"
    )
    assert abs(mins.z) < 0.01, f"Tyres must rest on Z=0, got Z_min={mins.z:.4f}"
    assert maxs.z <= 3.47, f"Bus height {maxs.z:.3f} exceeds GarageScene limit 3.47 m"


def export_outputs(args):
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=args.out,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
    )
    size_kb = os.path.getsize(args.out) / 1024.0
    print(f"WROTE_GLB: {args.out} ({size_kb:.1f} kB)")

    if args.blend:
        os.makedirs(os.path.dirname(args.blend), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=args.blend)
        print(f"WROTE_BLEND: {args.blend}")


# ---------------------------------------------------------------------------
# Studio Verification Renders (Executed ONLY after .glb/.blend export)
# ---------------------------------------------------------------------------

def render_previews(render_dir):
    os.makedirs(render_dir, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.045, 0.052, 0.068, 1.0)
    bg.inputs["Strength"].default_value = 0.90

    bpy.ops.mesh.primitive_plane_add(size=36.0, location=(0.0, 0.0, 0.0))
    floor = bpy.context.active_object
    floor.data.materials.append(make_mat("studio_floor", "#2c313a", rough=0.62, metal=0.05))

    for mat_name, col, strength in (
        ("head", (1.0, 0.98, 0.90, 1.0), 3.0),
        ("brake", (1.0, 0.10, 0.08, 1.0), 2.5),
        ("hazard", (1.0, 0.55, 0.05, 1.0), 1.8),
    ):
        m = bpy.data.materials.get(mat_name)
        if m and m.node_tree:
            bsdf = m.node_tree.nodes.get("Principled BSDF")
            if bsdf and "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = col
                bsdf.inputs["Emission Strength"].default_value = strength

    def add_area(name, loc, target, energy, size, color=(1.0, 1.0, 1.0)):
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.size = size
        ldata.color = color
        lobj = link_obj(bpy.data.objects.new(name, ldata))
        lobj.location = loc
        direction = Vector(target) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    add_area("Key", (7.5, 7.5, 6.6), (0.0, 0.0, 1.4), 1900.0, 5.5, (1.0, 0.96, 0.90))
    add_area("Fill", (-7.5, 5.5, 4.4), (0.0, 0.0, 1.4), 900.0, 6.0, (0.84, 0.91, 1.0))
    add_area("Rim", (-5.5, -7.8, 5.4), (0.0, 0.0, 1.5), 1400.0, 5.0, (0.92, 0.96, 1.0))
    add_area("TopSoft", (0.0, 0.2, 9.2), (0.0, 0.0, 1.5), 480.0, 9.0, (1.0, 1.0, 1.0))

    cam_data = bpy.data.cameras.new("StudioCam")
    cam_obj = link_obj(bpy.data.objects.new("StudioCam", cam_data))
    scene.camera = cam_obj

    views = [
        ("front_34.png", (6.8, 7.6, 2.95), (0.0, 0.20, 1.55), 40.0),
        ("rear_34.png", (-6.8, -7.6, 2.95), (0.0, -0.20, 1.55), 40.0),
        ("side.png", (11.8, 0.0, 1.75), (0.0, 0.0, 1.65), 45.0),
        ("front.png", (0.0, 11.2, 1.80), (0.0, 0.50, 1.68), 42.0),
    ]
    for fname, loc, target, lens in views:
        cam_data.lens = lens
        cam_obj.location = loc
        cam_obj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(render_dir, fname)
        bpy.ops.render.render(write_still=True)
        print(f"RENDERED: {scene.render.filepath}")


def main():
    args = parse_args()
    reset_scene()
    build_w11_express_bus()
    verify_contract()
    export_outputs(args)
    if args.render:
        render_previews(args.render)


if __name__ == "__main__":
    main()
