#!/usr/bin/env python3
"""`import kicadboard` -- a KiCad board of the project, ready for model.py to place.

    board = kicadboard.load("kicad/amp.kicad_pcb")

    def parts():
        return {**board.records("amp", at=cq.Location((40, 0, 5))), ...}

`load` asks the hub's KiCad sidecar (`src/kicadcli.py`) for two exports of the
board, side by side, on every build, with nothing kept between builds:

  * a GLB of the board as KiCad renders it (`GLB_FLAGS`): every fitted part
    with its 3D model, named by reference, and the board's own layers -- solder
    mask, copper (tracks, zones, pads, vias) and silkscreen. KiCad's own board
    body in it is dropped: the laminate below replaces it;
  * a STEP of the bare laminate (`--board-only`), a solid the gates see. It is
    rebuilt from its top face (`_laminate`) with the drills of the fitted parts'
    plated pads closed and every other hole kept.

THE BOARD FRAME is KiCad's STEP frame, in mm: x = KiCad x, y = -KiCad y, z = 0
on the laminate's bottom face and `thickness` on its top. The GLB (metres, Y
up, glTF z = KiCad y) is turned into it; KiCad 10.0.6 puts the GLB's body on
exactly the STEP laminate and a part's model origin 0.085 mm outside its side's
face.

The layers are kept as the faces a viewer sees and no more (`_outer`,
`_merged`): KiCad writes copper, pads and vias as 35-40 um slabs whose inner
faces lie ON the laminate's, coplanar with it, and those inner faces and the
slabs' walls are dropped; mask and silkscreen are flat already. Each layer's
coincident vertices are then merged. The board's edge cuts the copper as
milling cuts a board (`_on_board`): what KiCad draws past the outline or in a
cut-out of it -- a pad in the air, the ring of a hole the edge goes through --
is dropped, cut along the edge where it crosses it; a drill is no edge. Of a
plated hole's barrel, a tube KiCad draws through the laminate, the copper
keeps the inner face, where the hole is open in the laminate (`_walls`), cut
along the edge too, so a half-hole keeps the half on the board. The
parts are kept as KiCad tessellated them, each CAD face with its own
vertices, grouped into one mesh a colour on 16 levels a channel
(`_quantised`), their colours turned from the linear light the GLB carries
them in to sRGB first (`_srgb`); the layers' are sRGB already.

`footprints` is read from the `.kicad_pcb` itself, so it holds every footprint,
those with no 3D model (a mounting hole) and DNP ones too; `bounds` is what says
whether its part is in the GLB.

`solder`, when `load` is asked for it, is drawn from the two (`kicadsolder`): a
fillet on each pasted SMD pad of a part in the GLB, up to where its terminal
stands on the pad, and a ring round each of its through-hole pins on the side
opposite its own. It costs seconds a board, so a model that does not show it
does not pay for it.

A board that cannot be exported -- kicad-cli refuses it, the sidecar does not
answer, or no sidecar is named (`KICAD_URL`) -- fails the build with a
`BuildError` naming the board and why.

In a hub build the exports are kept for that build alone (`KICAD_EXPORT_CACHE`,
`kicadcli.export_cached`): the check units' workers import model.py again,
and a `load` there takes the build process's exports instead of asking again.
"""

import dataclasses
import json
import math
import os
import re
import struct
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .. import kicadcli
from .errors import BuildError
from .geometry import location_matrix
from .hubspec import MAX_PARTS, MEMBER_RE
from .paths import project_root

GLB_FLAGS = ("--subst-models", "--no-dnp", "--include-tracks", "--include-pads",
             "--include-zones", "--include-silkscreen", "--include-soldermask")
STEP_FLAGS = ("--board-only",)

# KiCad's default solder mask green, the colour a board is seen in, for the
# laminate solid, which the STEP carries no colour for.
PCB_COLOR = "#143324"
# The solder's colour: Boger's, linear (0.45, 0.48, 0.52), in sRGB.
SOLDER_COLOR = "#b3b8bf"

# What counts as ON a laminate face: the GLB is float32 metres, the STEP mm.
FACE_TOL = 1e-3
# A face is flat when its normal is this close to the board's: `_outer`.
FLAT = 0.9
# The grid a layer's vertices are merged on, in mm: 0.1 um, the step the view
# files round coordinates to.
MERGE_GRID = 1e-4
# How near a laminate hole is to a pad's drill to be that drill, in mm: the
# STEP and the board file give both to the micrometre.
HOLE_TOL = 0.01
# How closely the cut of the copper follows an arc of the board's edge, in mm
# (`_edge`): its straight lines it follows exactly.
EDGE_DEFLECTION = 1e-3
# The side of a cell of the grid that tells the copper's triangles well inside
# the board and well outside it from those near its edge, which alone are cut
# (`_on_board`), in mm.
EDGE_CELL = 0.5
# How far off a line, in mm, a point of the cut is still on it.
EDGE_EPS = 1e-9
# How far in front of a barrel's wall and behind it, in mm, `_walls` looks
# for the hole and for the laminate: past the plating (KiCad's is 25 um) and
# the laminate's hole wall as the edge follows it (an arc's chords at most
# EDGE_DEFLECTION inside it), and short of the far wall of a 0.1 mm drill. A
# piece of a wall that holds neither end of its chord is judged at its
# middle, which on KiCad's barrel of 24 facets lies up to (R - 0.025)(1 -
# cos 7.5 deg) inside the drill's arc: behind it the laminate is found for a
# drill up to 5.9 mm.
WALL_FRONT = 0.05
# How wide, in mm, the flat strip is that closes a barrel's plating at its
# top and bottom where the edge cuts the pad's copper at the hole's wall
# (`_walls`): over the plating, 25 um, and the way a facet's chord lies
# inside the drill's arc (WALL_FRONT), onto the pad's copper for a drill up
# to 5.9 mm.
WALL_RIM = 0.05
# How many points or triangles near the edge are taken at once, sorted by y,
# against the segments of the edge their band reaches (`_within`,
# `_on_board`): the whole edge against each would cost seconds on a board of
# a few thousand segments.
EDGE_CHUNK = 256
# The parts are grouped by their sRGB colour on this many levels a channel:
# KiCad's models come in near-identical colours, and exact colours would give
# each a record of its own.
COLOR_LEVELS = 16

# The kind of a board layer is the end of its glTF mesh's name
# (`<board>_copper`).
LAYER_KIND = re.compile(r"_([A-Za-z]+)(?:_\d+)*$")
# Which record each kind of layer goes into; None is the body, dropped.
LAYER_RECORDS = {"soldermask": "mask", "copper": "copper", "pad": "copper",
                 "via": "copper", "silkscreen": "silk", "PCB": None}
# The kinds KiCad writes as slabs on the laminate, cut to their outer faces.
SLAB_KINDS = ("copper", "pad", "via")
# What `Board.records` keeps of the copper record: all of it, the pads alone
# (their faces and the walls of the open plated holes), or none.
COPPER_CHOICES = ("all", "pads", "none")
# The kind whose colour a record takes: pads are grey in KiCad's GLB, and the
# copper record is painted as its tracks.
RECORD_COLOR_KIND = {"mask": "soldermask", "copper": "copper",
                     "silk": "silkscreen"}
# The name OCCT gives a shape KiCad left unnamed: a layer, not a part.
LABEL_TAG = re.compile(r"^=>\[[\d:]*\]$")

# A KiCad s-expression, token by token; a string escapes `"` and `\`.
TOKEN = re.compile(r'\(|\)|"(?:[^"\\]|\\.)*"|[^\s()"]+')
ESCAPED = re.compile(r"\\(.)")

# kicad-cli's line for a part whose model it did not find.
MISSING_MODEL = "Could not add 3D model"

# A glTF accessor's numbers, by its componentType and type.
COMPONENT_TYPES = {5121: "<u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
WIDTHS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
# The keys of a glTF node that move it.
NODE_TRANSFORMS = frozenset(("matrix", "translation", "rotation", "scale"))


@dataclasses.dataclass(frozen=True)
class Pad:
    """A pad's centre in the board frame, and its net's name or None."""
    x: float
    y: float
    net: str | None


@dataclasses.dataclass(frozen=True)
class Footprint:
    """One footprint of the board.

    `x`, `y` in the board frame, `angle` KiCad's (degrees, counter-clockwise
    seen from the top), `side` "F" or "B". `location` takes the footprint's own
    frame -- its library drawing, Z out of the side it sits on, origin on that
    side's face of the laminate -- into the board frame. `pads` by pad number
    (a number several pads share keeps the first). `bounds` is the box of its
    part's 3D model in the board frame, (xmin, ymin, zmin, xmax, ymax, zmax),
    or None when the GLB has none (no model, or DNP).
    """
    reference: str
    x: float
    y: float
    angle: float
    side: str
    location: object
    pads: dict
    bounds: tuple | None


@dataclasses.dataclass(frozen=True)
class Board:
    """A loaded board. `records()` is what goes into parts()."""
    path: str
    thickness: float
    footprints: dict
    # The laminate (a cq.Shape) and the meshes, in the board frame:
    # {name: (vertices, faces, normals, "#rrggbb")}, `name` being
    # `parts_<rrggbb>` (the quantised colour), `mask`, `copper` or `silk`.
    laminate: object = dataclasses.field(repr=False)
    meshes: dict = dataclasses.field(repr=False)
    # What `records(copper="pads")` is cut from, or None when the GLB has no
    # pads: (the pads' outer faces and their through-faces, both as `_scene`
    # left them, the board's edge, the edge of the laminate the build keeps).
    pads: tuple | None = dataclasses.field(default=None, repr=False)
    # The solder on the pads of each fitted part (`kicadsolder`), in the board
    # frame: {reference: (vertices, faces, normals)}; empty unless `load` was
    # asked for it. A recipe leaves a part's out or moves it with
    # `dataclasses.replace(board, solder=...)`.
    solder: dict = dataclasses.field(default_factory=dict, repr=False)

    def records(self, prefix, at=None, copper="all"):
        """The catalogue entries of this board, all moved by `at` (a
        cq.Location, the identity by default):

          `<prefix>_pcb`             the laminate, `hardware`, solder mask green;
          `<prefix>_mask`, `<prefix>_copper`, `<prefix>_silk`
                                     the board's layers, `mock`, KiCad's colours;
          `<prefix>_parts_<rrggbb>`  the fitted parts, merged by colour, `mock`;
          `<prefix>_solder`          the solder of every part in `solder`,
                                     `mock`, none when it is empty.

        `copper` is what `<prefix>_copper` keeps: "all" the pads, tracks, zones
        and vias; "pads" the pads alone, with the walls of their open plated
        holes; "none" no such record. The last two leave the board's routing
        out. A board with no copper has no such record whatever `copper` is.

        `at` moves the laminate and every mesh.
        """
        if copper not in COPPER_CHOICES:
            raise BuildError(
                f"kicadboard: {self.path}: records({prefix!r}, copper={copper!r}): "
                f"copper is one of {', '.join(map(repr, COPPER_CHOICES))}")
        import cadquery as cq
        import numpy as np
        import trimesh

        at = cq.Location() if at is None else at
        matrix = np.array(location_matrix(at))
        rotation, shift = matrix[:3, :3], matrix[:3, 3]
        out = {f"{prefix}_pcb": {"shape": self.laminate.moved(at),
                                 "kind": "hardware", "color": PCB_COLOR}}
        meshes = self.meshes
        if "copper" in meshes and copper != "all":
            meshes = dict(meshes)
            if copper == "none" or self.pads is None:
                del meshes["copper"]
            else:
                meshes["copper"] = self._pad_copper(meshes["copper"][3])
        if self.solder:
            meshes = {**meshes, "solder": (*_joined(list(self.solder.values())), SOLDER_COLOR)}
        for name, (vertices, faces, normals, color) in meshes.items():
            mesh = trimesh.Trimesh(vertices=vertices @ rotation.T + shift,
                                   faces=faces,
                                   vertex_normals=normals @ rotation.T,
                                   process=False)
            out[f"{prefix}_{name}"] = {"mesh": mesh, "kind": "mock",
                                       "color": color}
        bad = [key for key in out if not MEMBER_RE.match(key)]
        if bad:
            raise BuildError(
                f"kicadboard: {self.path}: records({prefix!r}) would name "
                f"parts {bad[0]!r}, which is not a catalogue key (letters, "
                f"digits, dot, dash and underscore, a letter or digit first, "
                f"up to 128 characters); choose another prefix")
        if len(out) > MAX_PARTS:
            raise BuildError(
                f"kicadboard: {self.path}: {len(out)} records, over the "
                f"{MAX_PARTS} the hub takes from one build")
        return out

    def _pad_copper(self, color):
        """The copper record of the pads alone: their outer faces cut by the
        board's edge, and the walls of the open plated holes from their
        through-faces, as `load` builds the whole record."""
        outer, through, edge, kept = self.pads
        walls = _walls(*_merged(*through), kept, edge)
        return (*_joined([_on_board(*_merged(*outer), edge), walls]), color)


def load(path, solder=False):
    """The board at `path`, relative to the project root, exported now; with
    its `solder` drawn when `solder` is true, else none."""
    url = os.environ.get(kicadcli.URL_ENV)
    if not url:
        raise BuildError(
            f"kicadboard: {path}: a board is exported by the hub's KiCad "
            f"service, and none is configured here ({kicadcli.URL_ENV} is not set)")
    source = project_root() / path
    with ThreadPoolExecutor(max_workers=2) as pool:
        glb_job = pool.submit(_export, source, "glb", GLB_FLAGS, url)
        step_job = pool.submit(_export, source, "step", STEP_FLAGS, url)
        try:
            (glb, said, glb_seconds) = glb_job.result()
            (step, _, step_seconds) = step_job.result()
        except kicadcli.KicadError as error:
            raise BuildError(f"kicadboard: {path}: {error}") from None
    for line in said:
        if MISSING_MODEL in line:
            print(f"kicadboard: {path}: {line.strip()}")

    import cadquery as cq
    import numpy as np

    from . import kicadsolder

    started = time.monotonic()
    with tempfile.TemporaryDirectory(prefix="kicadboard-") as scratch:
        (Path(scratch) / "board.step").write_bytes(step)
        laminate = cq.importers.importStep(str(Path(scratch) / "board.step")).val()
    thickness = laminate.BoundingBox().zlen
    meshes, bounds, through, pads, metal = _scene(glb, thickness)
    tree = _sexpr(source.read_text(encoding="utf-8", errors="replace"))
    footprints, filled, holes, fitted = {}, [], [], []
    for found in _footprints(tree):
        drills = found.pop("drills")
        holes += drills + found.pop("unplated")
        package, every = found.pop("package"), found.pop("every")
        if bounds.get(found["reference"]) is not None:
            filled += drills
            if found["reference"] not in footprints:
                fitted.append((found["reference"], found["side"], package, every))
        footprints.setdefault(found["reference"], Footprint(
            location=_location(found, thickness),
            bounds=bounds.get(found["reference"]), **found))
    drawn, said_solder = {}, ""
    if solder:
        soldering = time.monotonic()
        nothing = (np.zeros((0, 3)), np.zeros((0, 3), dtype=int))
        made, wanted, skipped = kicadsolder.solder(
            fitted, metal, pads[0][:2] if pads else nothing, thickness,
            *(meshes[layer][:2] if layer in meshes else nothing for layer in ("copper", "mask")))
        drawn = {reference: _joined(pieces) for reference, pieces in made.items()}
        said_solder = (f"; solder on {wanted - len(skipped)} of {wanted} pads "
                       f"({len(skipped)} skipped) in {time.monotonic() - soldering:.1f} s")
    kept = edge = None
    if "copper" in meshes:
        *copper, color = meshes["copper"]
        edge = _edge(laminate, thickness, holes)
        kept = _edge(laminate, thickness, filled)
        walls = _walls(*through, kept, edge)
        # Joined, not merged: where a wall meets a pad's face, each keeps its
        # own vertices and normals, and the edge between them stays sharp.
        meshes["copper"] = (*_joined([_on_board(*copper, edge), walls]), color)
    laminate = _laminate(laminate, thickness, filled)
    exported = ("GLB and STEP from this build's cache"
                if glb_seconds is None and step_seconds is None else
                f"GLB {_took(glb_seconds)} and STEP {_took(step_seconds)}, "
                f"exported side by side")
    print(f"kicadboard: {path}: {len(bounds)} parts; {exported}; processed in "
          f"{time.monotonic() - started:.1f} s{said_solder}")
    return Board(str(path), thickness, footprints, laminate, meshes,
                 None if pads is None else (*pads, edge, kept), drawn)


def _export(source, fmt, flags, url):
    """One export, timed: (bytes, kicad-cli's lines, seconds, or None when
    this build had it already)."""
    started = time.monotonic()
    data, said, cached = kicadcli.export_cached(
        source, fmt, flags, url=url, cache=os.environ.get(kicadcli.CACHE_ENV))
    return data, said, None if cached else time.monotonic() - started


def _took(seconds):
    return "from this build's cache" if seconds is None else f"{seconds:.1f} s"


def _location(found, thickness):
    """The footprint's own frame into the board frame (see `Footprint`)."""
    import cadquery as cq

    turn = cq.Location(cq.Vector(), cq.Vector(0, 0, 1), found["angle"])
    if found["side"] == "F":
        return cq.Location(cq.Vector(found["x"], found["y"], thickness)) * turn
    # Flipped to the bottom: KiCad mirrors the drawing top to bottom, which
    # with Z turned down is half a turn about X.
    return (cq.Location(cq.Vector(found["x"], found["y"], 0)) * turn
            * cq.Location(cq.Vector(), cq.Vector(1, 0, 0), 180))


def _laminate(step, thickness, filled):
    """The laminate the build keeps: the STEP's top face, its outline and the
    holes that stay open, extruded down through the thickness.

    The STEP has every plated hole; the drill of a plated pad whose footprint
    has its 3D model in the GLB (`filled`) is closed -- its part's leads fill
    it -- because on a board of a hundred such holes their walls are most of
    the laminate's faces, its view and its clearance checks. Every other hole
    stays: an unplated one, a cut-out of the outline, and a plated one of a
    footprint with no model (a mounting hole, a DNP part), which a screw or a
    wire may pass through."""
    import cadquery as cq

    solids = []
    for face in step.Faces():
        if face.geomType() != "PLANE" or abs(face.Center().z - thickness) > FACE_TOL:
            continue
        kept = [wire for wire in face.innerWires() if not _filled(wire, filled)]
        solids.append(cq.Solid.extrudeLinear(face.outerWire(), kept,
                                             cq.Vector(0, 0, -thickness)))
    if not solids:
        return step
    return solids[0] if len(solids) == 1 else cq.Compound.makeCompound(solids)


def _filled(wire, filled):
    """Whether the hole `wire` is one of the `filled` drills: on its centre,
    and no larger."""
    box = wire.BoundingBox()
    return any(abs(box.center.x - x) < HOLE_TOL and abs(box.center.y - y) < HOLE_TOL
               and max(box.xlen, box.ylen) <= size + HOLE_TOL for x, y, size in filled)


def _edge(step, thickness, drills):
    """The board's edge in the board plane as straight segments, an (n, 4)
    array of x0, y0, x1, y1: the outline and the cut-outs of the STEP's top
    faces, an arc followed to `EDGE_DEFLECTION`. A hole that is one of the
    pads' `drills` (`_filled`, plated or not) is no edge: the copper round a
    drill stays as KiCad drew it. A drill the outline runs through, a plated
    half-hole's or a mouse bite's, is the outline's own."""
    import numpy as np
    from OCP.BRep import BRep_Tool
    from OCP.BRepAdaptor import BRepAdaptor_Curve
    from OCP.GCPnts import GCPnts_QuasiUniformDeflection
    from OCP.TopExp import TopExp

    segments = []
    for face in step.Faces():
        if face.geomType() != "PLANE" or abs(face.Center().z - thickness) > FACE_TOL:
            continue
        cut = [wire for wire in face.innerWires() if not _filled(wire, drills)]
        for wire in (face.outerWire(), *cut):
            for edge in wire.Edges():
                points = GCPnts_QuasiUniformDeflection(BRepAdaptor_Curve(edge.wrapped),
                                                       EDGE_DEFLECTION)
                xy = [(points.Value(i).X(), points.Value(i).Y())
                      for i in range(1, points.NbPoints() + 1)]
                # The ends are the edge's vertices, which the next edge of the
                # wire shares, so every ring closes exactly: the curve's own
                # ends may miss them by OCCT's tolerance, and a gap there would
                # miscount `_within` for a point level with it.
                for at, vertex in ((0, TopExp.FirstVertex_s(edge.wrapped)),
                                   (-1, TopExp.LastVertex_s(edge.wrapped))):
                    point = BRep_Tool.Pnt_s(vertex)
                    xy[at] = (point.X(), point.Y())
                segments += [(*a, *b) for a, b in zip(xy, xy[1:])]
    return np.array(segments, dtype=float).reshape(-1, 4)


def _on_board(vertices, faces, normals, edge):
    """The copper record (`_merged`'s) without what lies off the board, past
    the outline or in a cut-out (`edge`, `_edge`): a triangle wholly off it
    dropped, one the edge crosses cut along it, its pieces on the board kept
    on the triangle's height, with its turn and its normal, and merged again.
    The very arrays given when nothing lies off the board.

    Only the triangles near the edge pay for the cut. A grid of `EDGE_CELL`
    marks the cells the edge passes through and those around them; the other
    cells fall into regions the edge bounds, each wholly on or off the board,
    as one point of it is. A triangle whose box meets no marked cell lies in
    one such region and is kept or dropped whole; of the rest, those a
    segment of the edge meets are cut (`_cut`), the others go as their
    centre does."""
    import numpy as np
    from scipy import ndimage

    if not len(faces) or not len(edge):
        return vertices, faces, normals
    corners = vertices[:, :2][faces]
    ends = edge.reshape(-1, 2)
    low = np.minimum(corners.min(axis=(0, 1)), ends.min(axis=0)) - EDGE_CELL
    high = np.maximum(corners.max(axis=(0, 1)), ends.max(axis=0)) + EDGE_CELL
    size = tuple(np.ceil((high - low) / EDGE_CELL).astype(np.int64) + 1)

    def cell(points):
        return np.floor((points - low) / EDGE_CELL).astype(np.int64)

    # The edge walked in steps no longer than a cell, so it passes through no
    # cell but those of its steps and their neighbours.
    steps = np.maximum(1, np.ceil(np.hypot(*(edge[:, 2:] - edge[:, :2]).T)
                                  / EDGE_CELL)).astype(np.int64)
    which = np.repeat(np.arange(len(edge)), steps + 1)
    fraction = ((np.arange(len(which)) - np.repeat(np.cumsum(steps + 1) - steps - 1, steps + 1))
                / np.repeat(steps, steps + 1))[:, None]
    near = np.zeros(size, dtype=bool)
    near[tuple(cell(edge[which, :2] + (edge[which, 2:] - edge[which, :2]) * fraction).T)] = True
    near = ndimage.binary_dilation(near, np.ones((3, 3), dtype=bool))
    regions, _ = ndimage.label(~near)
    labels, first = np.unique(regions, return_index=True)
    on = np.zeros(labels.max() + 1, dtype=bool)
    on[labels] = _within(low + (np.column_stack(np.unravel_index(first, size)) + 0.5)
                         * EDGE_CELL, edge)
    lo, hi = cell(corners.min(axis=1)), cell(corners.max(axis=1)) + 1
    table = np.zeros((size[0] + 1, size[1] + 1), dtype=np.int64)
    table[1:, 1:] = near.cumsum(0).cumsum(1)
    marked = (table[hi[:, 0], hi[:, 1]] - table[lo[:, 0], hi[:, 1]]
              - table[hi[:, 0], lo[:, 1]] + table[lo[:, 0], lo[:, 1]])
    keep = (marked == 0) & on[regions[lo[:, 0], lo[:, 1]]]

    # Each triangle near the edge against the segments whose box meets its
    # own, found a band of y at a time (`EDGE_CHUNK`). Those no segment meets
    # (`_meets`) lie on one side of the edge, as their centre does; only the
    # rest are cut.
    candidates = np.flatnonzero(marked)
    triangles = corners[candidates]
    tri_low, tri_high = triangles.min(axis=1) - EDGE_EPS, triangles.max(axis=1) + EDGE_EPS
    seg_low = np.minimum(edge[:, :2], edge[:, 2:])
    seg_high = np.maximum(edge[:, :2], edge[:, 2:])
    order = np.argsort(tri_low[:, 1], kind="stable")
    pairs = [np.zeros((0, 2), dtype=np.int64)]
    for start in range(0, len(order), EDGE_CHUNK):
        chunk = order[start:start + EDGE_CHUNK]
        reach = np.flatnonzero(np.all((seg_low <= tri_high[chunk].max(axis=0))
                                      & (seg_high >= tri_low[chunk].min(axis=0)), axis=1))
        hit = np.argwhere(np.all((seg_low[reach] <= tri_high[chunk, None])
                                 & (seg_high[reach] >= tri_low[chunk, None]), axis=2))
        pairs.append(np.column_stack([chunk[hit[:, 0]], reach[hit[:, 1]]]))
    pairs = np.vstack(pairs)
    pairs = pairs[np.lexsort((pairs[:, 1], pairs[:, 0]))]
    pairs = pairs[_meets(triangles[pairs[:, 0]], edge[pairs[:, 1]])]
    crossed = np.zeros(len(candidates), dtype=bool)
    crossed[pairs[:, 0]] = True
    keep[candidates[~crossed]] = _within(triangles[~crossed].mean(axis=1), edge)

    rows, firsts = np.unique(pairs[:, 0], return_index=True)
    pieces, owners = [], []
    for row, segments in zip(rows, np.split(pairs[:, 1], firsts[1:])):
        split = _cut(triangles[row].tolist(), edge[segments].tolist())
        pieces += split
        owners += [row] * len(split)
    owners = np.array(owners, dtype=np.int64)
    inside = _within(np.array([[sum(c) / len(piece) for c in zip(*piece)]
                               for piece in pieces]).reshape(-1, 2), edge)
    # A triangle all of whose pieces are on the board is kept whole, one with
    # none dropped, and one with some gives way to those.
    count = np.bincount(owners, minlength=len(candidates))
    held = np.bincount(owners, weights=inside, minlength=len(candidates))
    keep[candidates[(count > 0) & (held == count)]] = True
    if keep.all():
        return vertices, faces, normals
    new_vertices, new_faces, new_normals = [], [], []
    start = len(vertices)
    for piece, row, kept in zip(pieces, owners, inside):
        if not kept or held[row] == count[row]:
            continue
        corner = faces[candidates[row], 0]
        new_vertices += [(x, y, vertices[corner, 2]) for x, y in piece]
        new_normals += [normals[corner]] * len(piece)
        new_faces += [(start, start + i, start + i + 1) for i in range(1, len(piece) - 1)]
        start += len(piece)
    return _merged(np.vstack([vertices, np.array(new_vertices).reshape(-1, 3)]),
                   np.vstack([faces[keep], np.array(new_faces, dtype=np.int64).reshape(-1, 3)]),
                   np.vstack([normals, np.array(new_normals).reshape(-1, 3)]))


def _cut(triangle, segments):
    """`triangle` ([x, y] three times) in convex pieces no segment of the
    edge ([x0, y0, x1, y1] each) crosses, so each lies wholly on the board or
    off it: a piece is split along the line of every segment that runs
    through its inside. The pieces keep the triangle's turn; it comes back
    alone when no segment crosses it. In plain floats: a triangle and its few
    segments are too small for numpy's per-call cost to pay."""
    pieces = [triangle]
    for x0, y0, x1, y1 in segments:
        length = math.hypot(x1 - x0, y1 - y0)
        if length <= EDGE_EPS:
            continue
        ax, ay = (x1 - x0) / length, (y1 - y0) / length
        out = []
        for piece in pieces:
            side = [(y - y0) * ax - (x - x0) * ay for x, y in piece]
            if min(side) > -EDGE_EPS or max(side) < EDGE_EPS:
                out.append(piece)
                continue
            # Split only if the segment itself runs where the line goes
            # through the piece: its chord, along the segment.
            left, right, line = _halves(piece, side)
            chord = [(x - x0) * ax + (y - y0) * ay for x, y in line]
            if min(max(chord), length) - max(min(chord), 0.0) <= EDGE_EPS:
                out.append(piece)
            else:
                out += [left, right]
        pieces = out
    return pieces


def _meets(triangles, segments):
    """Which of `segments` (n x 4) meet their `triangles` (n x 3 x 2), give
    or take EDGE_EPS: corners of the triangle on both sides of the segment's
    line, and no edge of the triangle with both ends of the segment beyond
    it. A segment that does not meet a triangle runs through no piece of it
    (`_cut`)."""
    import numpy as np

    starts, ends = segments[:, :2], segments[:, 2:]
    along = ends - starts
    across = (np.column_stack([-along[:, 1], along[:, 0]])
              / np.maximum(np.hypot(*along.T), EDGE_EPS)[:, None])
    side = ((triangles - starts[:, None]) * across[:, None]).sum(axis=2)
    meets = (side.min(axis=1) <= -EDGE_EPS) & (side.max(axis=1) >= EDGE_EPS)
    turned = np.roll(triangles, -1, axis=1) - triangles
    inner = np.stack([-turned[..., 1], turned[..., 0]], axis=2)
    inner *= np.sign(((np.roll(triangles, 1, axis=1) - triangles) * inner).sum(axis=2))[..., None]
    margin = -EDGE_EPS * np.hypot(inner[..., 0], inner[..., 1])
    beyond = [((end[:, None] - triangles) * inner).sum(axis=2) < margin for end in (starts, ends)]
    return meets & ~(beyond[0] & beyond[1]).any(axis=1)


def _halves(piece, side):
    """The convex `piece` split by a line it crosses, `side` each corner's
    signed distance from it: (the half on the left, the half on the right,
    the points on the line), the halves in the piece's turn, each with the
    points on the line. A corner within EDGE_EPS of the line is on it."""
    left, right, line = [], [], []
    for (x, y), here, (u, v), there in zip(piece, side, piece[1:] + piece[:1],
                                           side[1:] + side[:1]):
        if here >= -EDGE_EPS:
            left.append((x, y))
        if here <= EDGE_EPS:
            right.append((x, y))
        if abs(here) <= EDGE_EPS:
            line.append((x, y))
        elif here * there < 0 and abs(there) > EDGE_EPS:
            t = here / (here - there)
            crossing = (x + (u - x) * t, y + (v - y) * t)
            left.append(crossing)
            right.append(crossing)
            line.append(crossing)
    return left, right, line


def _within(points, edge):
    """Which of `points` (n x 2) lie on the board: inside an odd number of
    the edge's rings, the outline's and the cut-outs', so crossing an odd
    number of its segments on the way to +x. Taken a band of y at a time
    (`EDGE_CHUNK`), against the segments that reach the band."""
    import numpy as np

    inside = np.zeros(len(points), dtype=bool)
    order = np.argsort(points[:, 1], kind="stable")
    low, high = np.minimum(edge[:, 1], edge[:, 3]), np.maximum(edge[:, 1], edge[:, 3])
    for start in range(0, len(order), EDGE_CHUNK):
        rows = order[start:start + EDGE_CHUNK]
        x, y = points[rows, :1], points[rows, 1:]
        x0, y0, x1, y1 = edge[(high >= y.min()) & (low <= y.max())].T
        crosses = (y0 > y) != (y1 > y)
        with np.errstate(divide="ignore", invalid="ignore"):
            at = x0 + (y - y0) * (x1 - x0) / (y1 - y0)
        inside[rows] = (crosses & (x < at)).sum(axis=1) % 2 == 1
    return inside


def _walls(vertices, faces, normals, laminate, board):
    """The walls of the plated holes a viewer sees, out of the pads' and
    vias' faces that run through the laminate (`_scene`), merged, and the
    strips that close their plating at its ends, merged apart.

    KiCad draws a barrel as a tube: its outer face on the laminate's hole
    wall, its inner face the plating's thickness inside it. A point of a
    wall is kept where the hole is open just in front of it and the laminate
    is just behind it (`WALL_FRONT` each way, along the normal its turn
    gives), `laminate` being the edge of the laminate the build keeps. So
    the inner face of a hole that laminate keeps open is kept; the outer
    face, which would show through the laminate's own hole wall, is not, nor
    a via's or that of a drill a fitted part fills, holes it does not have.
    Of a half-hole's inner face the half on the board is kept, cut where the
    laminate behind it ends; of a slot KiCad draws as overlapping drills,
    each barrel's arcs along the slot's wall, not those across its opening.

    A wall is vertical, and is cut in its own plane: along its chord, the
    line it stands on, and up. A triangle goes as the ends of its chord do;
    one whose ends differ is split where the chord, moved in front of it and
    behind it, crosses the edge, and each piece goes as the end it holds.

    Where `board`, the edge the pads' copper is cut along (`_on_board`),
    runs round the hole -- one that is no single pad's drill: a slot of
    overlapping drills, a half-hole's arc --, the pad's copper ends at the
    hole's wall, the plating's thickness behind the kept face. There a flat
    strip `WALL_RIM` wide runs behind each kept piece along its top and its
    bottom edge, facing up and down: the end of the plating, which would
    otherwise show as a gap. At an end of a facet's chord it runs back along
    the barrel's normal there, the facets' summed, so the strips of
    neighbouring facets meet, with no wedge between them; where a piece was
    cut, along the facet's own, so it ends on the edge the piece was cut at
    or short of it. Round a drill the pad's copper covers it."""
    import numpy as np

    def kept(points, out):
        return (~_within(points + WALL_FRONT * out, laminate)
                & _within(points - WALL_FRONT * out, laminate))

    corners = vertices[faces]
    out = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])[:, :2]
    out /= np.linalg.norm(out, axis=1)[:, None]
    along = np.column_stack([-out[:, 1], out[:, 0]])
    s = (corners[:, :, :2] * along[:, None]).sum(axis=2)
    s -= s.min(axis=1)[:, None]
    length = s.max(axis=1)
    rows = np.arange(len(faces))
    head, tail = faces[rows, s.argmin(axis=1)], faces[rows, s.argmax(axis=1)]
    start = vertices[head, :2]
    ends = kept(np.vstack([start, start + along * length[:, None]]),
                np.vstack([out, out])).reshape(2, -1)
    crossed = np.flatnonzero(ends[0] != ends[1])
    # The barrel's normal at each column of its vertices, the sum of the
    # facets' whose kept end is there, so that two facets meeting at a column
    # agree on it and a face dropped there does not turn it: KiCad's own,
    # where two barrels' faces share a vertex, is one barrel's.
    _, columns = np.unique(np.round(vertices[:, :2] / MERGE_GRID).astype(np.int64), axis=0,
                           return_inverse=True)
    columns = columns.reshape(-1)
    bend = np.zeros((columns.max(initial=-1) + 1, 2))
    for end, at in zip(ends, (head, tail)):
        np.add.at(bend, columns[at[end]], out[end])
    bends = bend[columns[head]], bend[columns[tail]]

    # The top and bottom edges of the kept pieces: (row, from, to, height, up).
    rims = []
    whole = np.flatnonzero(ends[0] & ends[1])
    level = corners[whole, :, 2]
    for height, up in ((level.max(axis=1), True), (level.min(axis=1), False)):
        on = np.abs(level - height[:, None]) <= EDGE_EPS
        pair = on.sum(axis=1) == 2
        span = np.where(on, s[whole], np.nan)[pair]
        rims += [(row, low, high, z, up) for row, low, high, z in zip(
            whole[pair], np.nanmin(span, axis=1), np.nanmax(span, axis=1), height[pair])]
    pieces, owners, held = [], [], []
    p, d = laminate[:, :2], laminate[:, 2:] - laminate[:, :2]
    for row in crossed:
        # Where the chord moved each way, a + t * along, meets a segment of
        # the edge, p + v * d.
        w = p - (start[row] + np.multiply.outer((WALL_FRONT, -WALL_FRONT), out[row]))[:, None]
        u = along[row]
        turn = u[0] * d[:, 1] - u[1] * d[:, 0]
        with np.errstate(divide="ignore", invalid="ignore"):
            t = (w[..., 0] * d[:, 1] - w[..., 1] * d[:, 0]) / turn
            v = (w[..., 0] * u[1] - w[..., 1] * u[0]) / turn
        meets = ((np.abs(turn) > EDGE_EPS) & (v >= -EDGE_EPS) & (v <= 1 + EDGE_EPS)
                 & (t > EDGE_EPS) & (t < length[row] - EDGE_EPS))
        # The triangle in its plane, (t, z) a corner, split at each crossing.
        split = [list(zip(s[row].tolist(), corners[row, :, 2].tolist()))]
        for at in sorted(t[meets]):
            split = [half for piece in split
                     for half in (_halves(piece, [a - at for a, _ in piece])[:2]
                                  if min(a for a, _ in piece) < at < max(a for a, _ in piece)
                                  else [piece])]
        for piece in split:
            low, high = min(a for a, _ in piece), max(a for a, _ in piece)
            first, last = low <= EDGE_EPS, high >= length[row] - EDGE_EPS
            held.append(ends[0, row] if first and not last else ends[1, row] if last and not first
                        else kept((start[row] + u * (low + high) / 2)[None], out[row])[0])
            pieces.append([(*(start[row] + u * a), z) for a, z in piece])
            owners.append(row)
            if held[-1]:
                top, bottom = corners[row, :, 2].max(), corners[row, :, 2].min()
                rims += [(row, min(a, b), max(a, b), z, z == top)
                         for (a, z), (b, y) in zip(piece, piece[1:] + piece[:1])
                         if z == y and a != b and z in (top, bottom)]
    new_vertices, new_faces, new_normals = [], [], []
    begin = len(vertices)
    for piece, row, keep in zip(pieces, owners, held):
        if not keep:
            continue
        new_vertices += piece
        new_normals += [normals[faces[row, 0]]] * len(piece)
        new_faces += [(begin, begin + i, begin + i + 1) for i in range(1, len(piece) - 1)]
        begin += len(piece)
    walls = _merged(np.vstack([vertices, np.array(new_vertices).reshape(-1, 3)]),
                    np.vstack([faces[whole], np.array(new_faces, dtype=np.int64).reshape(-1, 3)]),
                    np.vstack([normals, np.array(new_normals).reshape(-1, 3)]))

    # A strip only where the pad's copper is cut: where the hole in front of
    # the rim's middle is off `board` too.
    row, low, high, height, up = (np.array(column) for column in zip(*rims)) if rims else (
        np.zeros(0, dtype=np.int64), *np.zeros((3, 0)), np.zeros(0, dtype=bool))
    middle = start[row] + along[row] * ((low + high) / 2)[:, None]
    need = ~_within(middle + WALL_FRONT * out[row], board)
    row, low, high, height, up = row[need], low[need], high[need], height[need], up[need]

    def rim(at):
        """The point `at` along each rim's chord and the point behind it: at
        an end of the chord along the barrel's normal there, which the facet
        next to it shares; where the piece was cut, along the facet's own,
        so on the edge it was cut at or short of it."""
        toward = np.where((at <= EDGE_EPS)[:, None], bends[0][row],
                          np.where((at >= length[row] - EDGE_EPS)[:, None], bends[1][row], out[row]))
        toward = toward + EDGE_EPS * out[row]
        point = start[row] + along[row] * at[:, None]
        return point, point - WALL_RIM * toward / np.linalg.norm(toward, axis=1)[:, None]

    (a, a_behind), (b, b_behind) = rim(low), rim(high)
    # a, b and the points behind them turn counter-clockwise seen from above.
    quad = np.stack([a, b, b_behind, a_behind], axis=1)
    strips = np.concatenate([quad, np.repeat(height[:, None, None], 4, axis=1)], axis=2)
    count = np.arange(len(row))[:, None] * 4
    strip_faces = (np.where(up[:, None, None], [[0, 1, 2], [0, 2, 3]], [[0, 2, 1], [0, 3, 2]])
                   + count[:, None])
    return _joined([walls, _merged(strips.reshape(-1, 3), strip_faces.reshape(-1, 3),
                                   np.repeat(np.where(up, 1.0, -1.0), 4)[:, None] * [0, 0, 1])])


def _scene(glb, thickness):
    """The GLB's parts and layers in the board frame.

    -> ({name: (vertices, faces, normals, "#rrggbb")}, {reference: bounds},
    the copper's faces that run through the laminate (`_through`) or None
    when the GLB has no copper, the pads' alone: their outer faces
    (`_outer`) and their through-faces, neither merged, or None when it has
    no pads, and {reference: [(vertices, faces), ...]}, the part's pieces
    whose material is metal (`kicadsolder.is_metal_color`), for the solder).
    A layer's colour is its material's as KiCad wrote it, which is what its
    own 3D viewer shows; a part's is its material's turned from linear light
    to sRGB (`_srgb`) and put on `COLOR_LEVELS`, so the parts of
    near-identical colours share one record. The GLB is read straight from its buffer (`_gltf`): a board
    is tens of thousands of small meshes, and building an object for each is
    what took the time.
    """
    import numpy as np

    from .kicadsolder import is_metal_color

    gltf, blob = _gltf(glb)
    nodes = gltf.get("nodes", [])
    tops = gltf["scenes"][gltf.get("scene", 0)]["nodes"]
    above = np.eye(4)
    while len(tops) == 1:
        only = nodes[tops[0]]
        if LABEL_TAG.match(only.get("name", "")) or not only.get("children"):
            break
        above = _placed(above, only)
        tops = only["children"]
    # glTF to the board frame: x stays, y = -glTF z, z = glTF y; mm.
    axes = np.array([[1.0, 0, 0], [0, 0, -1.0], [0, 1.0, 0]])
    layers, parts, extent, colors, metal = {}, {}, {}, {}, {}
    materials = [_color(material) for material in gltf.get("materials", [])]
    metals = [is_metal_color(material.get("pbrMetallicRoughness", {}).get(
        "baseColorFactor", (1.0, 1.0, 1.0, 1.0))) for material in gltf.get("materials", [])]
    stack = [(index, nodes[index].get("name", ""), _placed(above, nodes[index]))
             for index in tops]
    while stack:
        index, top, matrix = stack.pop()
        node = nodes[index]
        stack.extend((child, top, _placed(matrix, nodes[child]))
                     for child in node.get("children", ()))
        if "mesh" not in node:
            continue
        mesh = gltf["meshes"][node["mesh"]]
        name = mesh.get("name", "")
        kind = None
        if LABEL_TAG.match(top):
            kind = LAYER_KIND.search(name)
            kind = kind.group(1) if kind else name
            if kind not in LAYER_RECORDS:
                raise BuildError(
                    f"kicadboard: the board's GLB has a layer {name!r} of a "
                    f"kind this does not know ({', '.join(LAYER_RECORDS)})")
            if LAYER_RECORDS[kind] is None:
                continue
        turn = axes @ matrix[:3, :3]
        shift = axes @ matrix[:3, 3]
        for primitive in mesh["primitives"]:
            attributes = primitive["attributes"]
            vertices = (_accessor(gltf, blob, attributes["POSITION"]) @ turn.T
                        + shift) * 1000.0
            normals = _accessor(gltf, blob, attributes["NORMAL"]) @ turn.T
            faces = (_accessor(gltf, blob, primitive["indices"]).reshape(-1, 3)
                     if "indices" in primitive
                     else np.arange(len(vertices)).reshape(-1, 3)).astype(np.int64)
            color = (materials[primitive["material"]]
                     if "material" in primitive else _color({}))
            piece = (vertices, faces, normals)
            if kind is not None:
                colors.setdefault(kind, color)
                layers.setdefault(kind, []).append(piece)
                continue
            if "material" in primitive and metals[primitive["material"]]:
                metal.setdefault(top, []).append((vertices, faces))
            color = _quantised(_srgb(color))
            record = f"parts_{color[1:]}"
            colors[record] = color
            parts.setdefault(record, []).append(piece)
            low, high = vertices.min(axis=0), vertices.max(axis=0)
            if top in extent:
                low = np.minimum(low, extent[top][0])
                high = np.maximum(high, extent[top][1])
            extent[top] = (low, high)
    meshes = {record: (*_joined(found), colors[record])
              for record, found in parts.items()}
    joined, kinds, through, pads = {}, {}, [], None
    for kind, found in layers.items():
        record = LAYER_RECORDS[kind]
        piece = _joined(found)
        if kind in SLAB_KINDS:
            through.append(_through(*piece, thickness))
            piece = _outer(*piece, thickness)
            if kind == "pad":
                pads = (piece, through[-1])
        joined.setdefault(record, []).append(piece)
        kinds.setdefault(record, []).append(kind)
    for record, found in joined.items():
        color = colors.get(RECORD_COLOR_KIND[record], colors[kinds[record][0]])
        meshes[record] = (*_merged(*_joined(found)), color)
    bounds = {reference: tuple(float(c) for c in (*low, *high))
              for reference, (low, high) in extent.items()}
    return (meshes, bounds, _merged(*_joined(through)) if through else None,
            pads, metal)


def _srgb(color):
    """A part's "#rrggbb" from linear light to sRGB. kicad-cli writes the
    board's layers in KiCad's sRGB colours but a part's STEP colour in linear
    light, as glTF has it; shown as it is, a connector's grey body (linear
    0.07) comes out black and gold comes out brown."""
    out = []
    for i in (1, 3, 5):
        c = int(color[i:i + 2], 16) / 255
        c = 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055
        out.append("%02x" % int(round(min(max(c, 0.0), 1.0) * 255)))
    return "#" + "".join(out)


def _quantised(color):
    """"#rrggbb" on `COLOR_LEVELS`: each channel to the nearest multiple of 17."""
    step = 255 // (COLOR_LEVELS - 1)
    return "#" + "".join("%02x" % (round(int(color[i:i + 2], 16) / step) * step)
                         for i in (1, 3, 5))


def _joined(pieces):
    """(vertices, faces, normals) pieces as one, the faces renumbered."""
    import numpy as np

    counts = np.array([len(v) for v, _, _ in pieces])
    starts = np.concatenate([[0], np.cumsum(counts)[:-1]])
    faces = np.vstack([f for _, f, _ in pieces])
    faces = faces + np.repeat(starts, [len(f) for _, f, _ in pieces])[:, None]
    return (np.vstack([v for v, _, _ in pieces]), faces,
            np.vstack([n for _, _, n in pieces]))


def _outer(vertices, faces, normals, thickness):
    """A slab layer cut to its outer faces: the flat faces off the laminate.
    Its inner faces lie on the laminate's, and its walls stand on them."""
    import numpy as np

    corners = vertices[faces]
    normal = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    z = corners[:, :, 2].mean(axis=1)
    keep = ((np.abs(normal[:, 2]) > FLAT * np.linalg.norm(normal, axis=1))
            & ((z > thickness + FACE_TOL) | (z < -FACE_TOL)))
    return vertices, faces[keep], normals


def _through(vertices, faces, normals, thickness):
    """A slab layer cut to the faces that run through the laminate, from
    under its bottom face to over its top: the barrels KiCad draws in the
    pads' and vias' meshes (`_walls`). A slab's own walls stay on one side."""
    z = vertices[faces][:, :, 2]
    through = (z.min(axis=1) < -FACE_TOL) & (z.max(axis=1) > thickness + FACE_TOL)
    return vertices, faces[through], normals


def _merged(vertices, faces, normals):
    """A layer with its coincident vertices made one, on `MERGE_GRID`, and
    no vertex no face uses; a face merged to a line is dropped."""
    import numpy as np

    used = faces.reshape(-1)
    grid = np.round(vertices[used] / MERGE_GRID).astype(np.int64)
    # np.unique(axis=0) sorts rows as records, several times slower than this.
    order = np.lexsort(grid.T[::-1])
    ranked = grid[order]
    new = np.ones(len(order), dtype=bool)
    new[1:] = (ranked[1:] != ranked[:-1]).any(axis=1)
    inverse = np.empty(len(order), dtype=np.int64)
    inverse[order] = np.cumsum(new) - 1
    faces = inverse.reshape(-1, 3)
    whole = ((faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2])
             & (faces[:, 0] != faces[:, 2]))
    return ranked[new] * MERGE_GRID, faces[whole], normals[used[order[new]]]


def _gltf(data):
    """A GLB's JSON and its binary chunk."""
    _, _, length = struct.unpack_from("<4sII", data, 0)
    found, offset = {}, 12
    while offset < length:
        size, kind = struct.unpack_from("<I4s", data, offset)
        found[kind] = data[offset + 8:offset + 8 + size]
        offset += 8 + size
    return json.loads(found[b"JSON"]), found.get(b"BIN\x00", b"")


def _accessor(gltf, blob, index):
    """A glTF accessor as an (count, width) array, read in place."""
    import numpy as np

    accessor = gltf["accessors"][index]
    view = gltf["bufferViews"][accessor["bufferView"]]
    dtype = np.dtype(COMPONENT_TYPES[accessor["componentType"]])
    width = WIDTHS[accessor["type"]]
    return np.ndarray(
        (accessor["count"], width), dtype, blob,
        view.get("byteOffset", 0) + accessor.get("byteOffset", 0),
        (view.get("byteStride", dtype.itemsize * width), dtype.itemsize))


def _color(material):
    """A glTF material's base colour as "#rrggbb", white when it has none."""
    rgba = material.get("pbrMetallicRoughness", {}).get(
        "baseColorFactor", (1.0, 1.0, 1.0, 1.0))
    return "#%02x%02x%02x" % tuple(
        int(round(min(max(c, 0.0), 1.0) * 255)) for c in rgba[:3])


def _placed(parent, node):
    """`parent`, the transform above `node`, times the node's own: most of a
    board's nodes have none, and are spared the product."""
    if not NODE_TRANSFORMS.intersection(node):
        return parent
    return parent @ _matrix(node)


def _matrix(node):
    """A glTF node's own transform, 4 x 4: `matrix`, or T * R * S."""
    import numpy as np

    if "matrix" in node:
        return np.array(node["matrix"], dtype=float).reshape(4, 4).T
    x, y, z, w = node.get("rotation", (0.0, 0.0, 0.0, 1.0))
    rotation = np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    matrix = np.eye(4)
    matrix[:3, :3] = rotation * np.asarray(node.get("scale", (1.0, 1.0, 1.0)))
    matrix[:3, 3] = node.get("translation", (0.0, 0.0, 0.0))
    return matrix


def _sexpr(text):
    """A KiCad s-expression file as nested lists of strings, unquoted."""
    stack, current = [], []
    for token in TOKEN.findall(text):
        if token == "(":
            stack.append(current)
            current = []
        elif token == ")":
            done, current = current, stack.pop()
            current.append(done)
        else:
            current.append(ESCAPED.sub(r"\1", token[1:-1])
                           if token.startswith('"') else token)
    return current[0]


def _children(node, name):
    return [item for item in node
            if isinstance(item, list) and item and item[0] == name]


def _footprints(tree):
    """Each footprint of a parsed board as the fields of a `Footprint`, minus
    `location` and `bounds`, plus `drills`, its plated holes as (x, y, the
    drill's larger size) in the board frame, `unplated`, its unplated ones
    alike, `package`, its library item's name, and `every`, all its pads for
    the solder (`kicadsolder`): number, kind (`smd`, `thru_hole`...), shape,
    x, y, size (KiCad's, in the pad's own frame), layers and drill (its first
    size, 0 without one). The reference is the `Reference` property, or the
    `fp_text reference` of a KiCad 6/7 file."""
    for node in _children(tree, "footprint"):
        at = _children(node, "at")[0]
        x, y = float(at[1]), float(at[2])
        angle = float(at[3]) if len(at) > 3 else 0.0
        layer = _children(node, "layer")[0][1]
        reference = ([item[2] for item in _children(node, "property")
                      if item[1] == "Reference"]
                     + [item[2] for item in _children(node, "fp_text")
                        if item[1] == "reference"])[0]
        # A pad's offset is in the footprint's unturned frame, KiCad's y down.
        cos, sin = math.cos(math.radians(angle)), math.sin(math.radians(angle))
        pads, drills, unplated, every = {}, [], [], []
        for pad in _children(node, "pad"):
            local = _children(pad, "at")[0]
            px, py = float(local[1]), float(local[2])
            net = _children(pad, "net")
            centre = (x + px * cos + py * sin, -(y - px * sin + py * cos))
            pads.setdefault(pad[1], Pad(*centre, (net[0][-1] or None) if net else None))
            drill = _children(pad, "drill")
            # `(drill 1)` or `(drill oval 1.2 2)`, and maybe an `(offset ...)`.
            sizes = [float(atom) for atom in (drill[0][1:] if drill else ())
                     if isinstance(atom, str) and atom != "oval"]
            if pad[2] in ("thru_hole", "np_thru_hole") and sizes:
                (drills if pad[2] == "thru_hole" else unplated).append((*centre, max(sizes)))
            size = _children(pad, "size")
            layers = _children(pad, "layers")
            every.append({"number": pad[1], "kind": pad[2], "shape": pad[3],
                          "x": centre[0], "y": centre[1],
                          "size": (float(size[0][1]), float(size[0][2])) if size else (0.0, 0.0),
                          "layers": tuple(layers[0][1:]) if layers else (),
                          "drill": sizes[0] if sizes else 0.0})
        yield {"reference": reference, "x": x, "y": -y, "angle": angle,
               "side": "B" if layer.startswith("B.") else "F", "pads": pads,
               "drills": drills, "unplated": unplated,
               "package": node[1].rsplit(":", 1)[-1], "every": every}
