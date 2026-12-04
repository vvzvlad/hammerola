"""The solder `kicadboard.load` draws on a board: a fillet on each pasted SMD
pad of a fitted part, from the pad's edge up to where the part's terminal
stands on it, and a ring round each plated through-hole pin on the side its
lead comes out of.

Evgeny Boger's pcb-visualizer (github.com/wirenboard/pcb-visualizer,
`pcbviz/solder.py`), ported to the board frame (mm, z up) and to whole arrays:

  * A pad's outline is its face in the pad layer KiCad exported (`_lands`),
    whatever its shape, a hair inside (`MARGIN`); its copper's height is
    measured from the same faces, one for each side.
  * Where the terminal stands: the part's metal (`is_metal_color`) is cut by a
    plane at each of `HEIGHTS` over the pad (`_section`), and a cut that
    covers `CONTACT_SHARE` of the outline is a contact. The lowest has to be
    no higher than `FIRST_CONTACT`; a lead climbs to the highest contact still
    `LEAD_SHARE` of the lowest's area, a chip's end cap to the highest under
    `END_CAP_SHARE` of the highest contact's height (`_choose`).
  * The fillet covers the outline outside the contact, in bands growing from
    it (`BANDS`), its height H (a / (a + c))^2 at a point a from the outline's
    edge and c from the contact: H at the terminal, nothing at the pad's edge.
  * A through-hole pin gets Boger's ring (`_rings`): from the pad's edge at
    nothing up to the pin, concave, on the side opposite its footprint's.
"""

import math

import numpy as np
import shapely

# The heights over the pad's copper, in mm, at which the part's metal is cut,
# lowest first.
HEIGHTS = (0.004, 0.01, 0.025, 0.04, 0.06, 0.10, 0.15, 0.21, 0.28, 0.36, 0.44)
# A cut is a contact when it covers this share of the pad's outline.
CONTACT_SHARE = 0.006
# A terminal whose lowest contact is higher than this, in mm, stands off its
# pad, and the pad gets no fillet.
FIRST_CONTACT = 0.15
# A lead's fillet climbs to the highest contact that still covers this share
# of the lowest contact's area; no fillet climbs past this share of its pad's
# smaller side.
LEAD_SHARE, CLIMB = 0.78, 0.52
# A chip's end cap is wettable up its side: its fillet climbs to the highest
# contact under this share of the highest one.
END_CAP_SHARE = 0.6
# The footprints whose terminals are end caps: two-pad parts whose reference
# starts with this, the package named so, and the packages named from these.
END_CAP_PREFIX = "R"
END_CAP_PACKAGE = "4X0603"
END_CAP_PACKAGES = ("R_Array_Convex_", "R_Array_Concave_")
# How far inside the pad's edge its outline is: this, in mm, or this share of
# the pad's smaller side if that is less.
MARGIN, MARGIN_SHARE = 0.018, 0.025
# The grid the cuts' points are put on, in mm, so the segments of one loop
# meet end to end.
SECTION_GRID = 3
# A loop the cut leaves open is closed into an area when it is at least this,
# in mm2.
SECTION_AREA = 1e-5
# A fillet whose pad the contact covers to less than this, in mm2, is left out.
FILLET_AREA = 1e-4
# The fillet's bands, as shares of the pad's larger side the contact is grown
# by, inner first; the last reaches the pad's edge. Boger's seven, (0.025,
# 0.06, 0.12, 0.22, 0.38, 0.6, 1.5), made 389 000 triangles on Wiren Board 8's
# main board; these four, with the step below, 158 000, and the fillets keep
# their shape on close renders.
BANDS = (0.05, 0.15, 0.4, 1.5)
# The fillet's edges are split this fine, in mm: the pad's smaller side over
# STEP_SHARE, within STEP_MIN..STEP_MAX (Boger's 8, 0.035..0.08). Along a long
# thin pad the fillet hardly changes, and his step put most of its points there.
STEP_MIN, STEP_MAX, STEP_SHARE = 0.1, 0.2, 6
# The grid the fillet's points are put on, in mm, before it is triangulated.
FILLET_GRID = 1e-5
# A point this near the contact, in mm, is on it, at the full height.
TOUCH = 1e-7
# A cut's segment shorter than this, in mm, is a point and is dropped.
SEGMENT_MIN = 1e-7
# The step, in mm, of the differences the fillet's normals are taken from.
SLOPE_STEP = 0.002
# How far over the pad's copper the fillet starts, in mm.
LIFT = 0.003
# A ring: its radius this share of the pad's smaller side, its hole this
# share of the drill or RING_HOLE_SHARE of its radius if that is less, its
# height this share of its radius up to RING_HEIGHT mm.
RING_SHARE, RING_DRILL_SHARE, RING_HOLE_SHARE = 0.46, 0.34, 0.6
RING_HEIGHT_SHARE, RING_HEIGHT = 0.8, 0.7
# A ring's profile from the pad's edge to the pin in this many points, turned
# round the pin in this many (Boger's 9 and 24).
RING_POINTS, RING_SIDES = 6, 16


def is_metal_color(color):
    """Whether a glTF material's linear base colour is a terminal's metal:
    neutral grey, or gold. A STEP model says what its leads are made of only
    by their colour; dark moulding and coloured ceramic are not metal."""
    color = np.asarray(color)[:3]
    neutral = color.min() >= 0.18 and np.ptp(color) <= 0.115
    # KiCad's glTF exporter turns a STEP's sRGB gold into linear light.
    gold = (color[0] > 0.26 and color[1] > 0.083 > color[2]) or (
        color[0] > 0.55 and color[1] > 0.32 > color[2])
    return bool(neutral or gold)


def solder(fitted, metal, copper, thickness):
    """The solder of the `fitted` footprints, in the board frame.

    `fitted` is (reference, side, package, pads) of each footprint whose part
    is in the GLB, `pads` all of its pads as `kicadboard._footprints` reads
    them; `metal` {reference: [(vertices, faces), ...]}, the metal of its part;
    `copper` (vertices, faces), the pad layer's outer faces.

    -> ({reference: [(vertices, faces, normals), ...]}, the number of pads
    that should have solder, [(reference, pad number)] of those that got
    none). Pads of one footprint on one outline (`_lands`) count as one.
    """
    levels, lands = _lands(*copper, thickness)
    pieces, wanted, skipped = {}, 0, []
    for side, sign in (("F", 1), ("B", -1)):
        smd = [(reference, package, len(every), pad) for reference, _, package, every
               in fitted for pad in every if _pasted(pad) == side]
        tht = [(reference, pad) for reference, footprint_side, _, every in fitted
               for pad in every if pad["kind"] == "thru_hole" and footprint_side != side]
        if side not in levels:
            wanted += len(smd) + len(tht)
            skipped += [(reference, pad["number"]) for reference, *_, pad in smd]
            skipped += [(reference, pad["number"]) for reference, pad in tht]
            continue
        outlines, tree = lands[side]
        centres = np.array([(pad["x"], pad["y"]) for *_, pad in smd]).reshape(-1, 2)
        found = dict(zip(*tree.query(shapely.points(centres), predicate="intersects").tolist()))
        parts = {}
        for index, (reference, package, count, pad) in enumerate(smd):
            at = found.get(index)
            if at is None:
                wanted += 1
                skipped.append((reference, pad["number"]))
            elif at not in parts.setdefault(reference, {}):
                wanted += 1
                parts[reference][at] = (outlines[at], package, count, pad)
        for reference, found_lands in parts.items():
            made, missed = _fillets(list(found_lands.values()), metal.get(reference, []),
                                    levels[side], sign, reference)
            if made:
                pieces.setdefault(reference, []).extend(made)
            skipped += [(reference, number) for number in missed]
        wanted += len(tht)
        for reference, ring in _rings(tht, levels[side], sign):
            pieces.setdefault(reference, []).append(ring)
    return pieces, wanted, skipped


def _pasted(pad):
    """The side ("F" or "B") of an SMD pad with copper and paste on it, or None."""
    if pad["kind"] != "smd":
        return None
    for side in ("F", "B"):
        if f"{side}.Cu" in pad["layers"] and f"{side}.Paste" in pad["layers"]:
            return side
    return None


def _lands(vertices, faces, thickness):
    """The pads' copper on each side, from the pad layer's outer faces:
    ({side: its height}, {side: (its outlines, an STRtree of them)}), the
    faces of a side unioned, so pads that overlap are one outline."""
    corners = vertices[faces]
    z = corners[:, :, 2].mean(axis=1)
    edge = corners[:, 1:, :2] - corners[:, :1, :2]
    area = edge[:, 0, 0] * edge[:, 1, 1] - edge[:, 0, 1] * edge[:, 1, 0]
    levels, lands = {}, {}
    for side, on in (("F", z > thickness), ("B", z < 0)):
        on &= area != 0
        if not on.any():
            continue
        heights = corners[on][:, :, 2]
        levels[side] = float(heights.max() if side == "F" else heights.min())
        outlines = shapely.get_parts(shapely.union_all(shapely.polygons(corners[on][:, :, :2])))
        lands[side] = (outlines, shapely.STRtree(outlines))
    return levels, lands


def _fillets(lands, pieces, level, sign, reference):
    """The fillets of one part's pads on one side: ([(vertices, faces,
    normals)], [the numbers of the pads that got none]).

    `lands` is (outline, package, the footprint's pad count, pad) for each
    pad, `pieces` the part's metal, `level` the copper's height there and
    `sign` 1 over the top, -1 under the bottom."""
    outlines, sizes, end_cap = np.empty(len(lands), dtype=object), [], []
    for row, (outline, package, count, pad) in enumerate(lands):
        if pad["shape"] == "custom":
            low_x, low_y, high_x, high_y = outline.bounds
            sizes.append((high_x - low_x, high_y - low_y))
        else:
            sizes.append(pad["size"])
        outlines[row] = outline
        end_cap.append((reference.startswith(END_CAP_PREFIX) and count == 2)
                       or package == END_CAP_PACKAGE or package.startswith(END_CAP_PACKAGES))
    margins = np.minimum(MARGIN, np.min(sizes, axis=1) * MARGIN_SHARE)
    outlines = shapely.buffer(outlines, -margins, join_style="mitre")
    areas = shapely.area(outlines)
    triangles = _near(pieces, outlines, sizes, level, sign)
    contacts = np.empty((len(lands), len(HEIGHTS)), dtype=object)
    covered = np.zeros(contacts.shape)
    for column, height in enumerate(HEIGHTS):
        if height > FIRST_CONTACT and not (covered > areas[:, None] * CONTACT_SHARE).any():
            break
        contacts[:, column] = shapely.intersection(
            _section(triangles, level + sign * height), outlines)
        covered[:, column] = shapely.area(contacts[:, column])
    made, missed = [], []
    for row, (outline, size, cap, (*_, pad)) in enumerate(zip(outlines, sizes, end_cap, lands)):
        chosen = _choose(covered[row] > areas[row] * CONTACT_SHARE, covered[row], size, cap)
        if chosen is None:
            missed.append(pad["number"])
            continue
        contact = contacts[row, chosen]
        if shapely.area(shapely.difference(outline, contact)) < FILLET_AREA:
            missed.append(pad["number"])
            continue
        made.append(_fillet(outline, contact, HEIGHTS[chosen], size, level, sign))
    return made, missed


def _near(pieces, outlines, sizes, level, sign):
    """The part's metal triangles (n x 3 x 3) that the cuts over these pads
    can meet: between the lowest and the highest cut, and over a pad or
    within its larger side of it."""
    if not pieces:
        return np.zeros((0, 3, 3))
    corners = np.concatenate([vertices[faces] for vertices, faces in pieces])
    z = corners[:, :, 2] * sign
    low, high = level * sign + HEIGHTS[0], level * sign + HEIGHTS[-1]
    corners = corners[(z.max(axis=1) > low) & (z.min(axis=1) < high)]
    reach = shapely.buffer(shapely.envelope(outlines), [max(size) for size in sizes],
                           join_style="mitre")
    boxes = shapely.box(*corners[:, :, :2].min(axis=1).T, *corners[:, :, :2].max(axis=1).T)
    hit = shapely.STRtree(reach).query(boxes, predicate="intersects")[0]
    return corners[np.unique(hit)]


def _section(triangles, level):
    """Where the plane z = `level` cuts `triangles` (n x 3 x 3), as an area:
    each loop the cut closes, and each chain it leaves open closed on its own
    -- a chip's plated end cap is a shell open where it meets the ceramic --,
    separate terminals never joined."""
    below = triangles[:, :, 2] < level
    crossed = below != np.roll(below, -1, axis=1)
    rows = crossed.any(axis=1)
    start, crossed = triangles[rows], crossed[rows]
    end = np.roll(start, -1, axis=1)
    rise = np.where(crossed, end[:, :, 2] - start[:, :, 2], 1.0)
    at = start[:, :, :2] + (end[:, :, :2] - start[:, :, :2]) * (
        (level - start[:, :, 2]) / rise)[:, :, None]
    segments = np.round(at[crossed].reshape(-1, 2, 2), SECTION_GRID)
    segments = segments[np.hypot(*(segments[:, 1] - segments[:, 0]).T) > SEGMENT_MIN]
    if not len(segments):
        return shapely.Polygon()
    joined = shapely.union_all(shapely.linestrings(segments))
    regions = list(shapely.get_parts(shapely.polygonize(shapely.get_parts(joined))))
    for line in shapely.get_parts(shapely.line_merge(joined)):
        coords = shapely.get_coordinates(line)
        if len(coords) >= 3:
            region = shapely.Polygon(coords)
            if region.is_valid and region.area > SECTION_AREA:
                regions.append(region)
    return shapely.union_all(regions)


def _choose(contact, area, size, end_cap):
    """Which of `HEIGHTS` the fillet climbs to, given which are contacts and
    the area of each, or None when the terminal does not stand on the pad."""
    heights = np.flatnonzero(contact)
    if not len(heights) or HEIGHTS[heights[0]] > FIRST_CONTACT:
        return None
    limit = min(size) * CLIMB
    if end_cap:
        top = min(HEIGHTS[heights[-1]] * END_CAP_SHARE, limit)
        kept = [at for at in heights if HEIGHTS[at] <= top]
    else:
        kept = [at for at in heights if area[at] >= area[heights[0]] * LEAD_SHARE
                and HEIGHTS[at] <= min(HEIGHTS[-1], limit)]
    return kept[-1] if kept else heights[0]


def _fillet(outline, contact, height, size, level, sign):
    """The fillet over `outline` round `contact`, climbing to `height`: its
    (vertices, faces, normals), facing away from the board."""
    step = max(STEP_MIN, min(STEP_MAX, min(size) / STEP_SHARE))
    grown = shapely.intersection(
        shapely.buffer(contact, max(size) * np.array(BANDS), quad_segs=4), outline)
    inner = np.empty(len(BANDS), dtype=object)
    inner[0], inner[1:] = contact, grown[:-1]
    bands = shapely.difference(grown, inner)
    bands = shapely.set_precision(shapely.segmentize(bands, step), FILLET_GRID)
    triangles = shapely.get_parts(shapely.constrained_delaunay_triangles(bands))
    rings = shapely.get_exterior_ring(triangles)
    corners = shapely.get_coordinates(rings).reshape(-1, 4, 2)[:, :3]
    points, faces = np.unique(corners.reshape(-1, 2), axis=0, return_inverse=True)
    faces = faces.reshape(-1, 3)
    edge = shapely.boundary(outline)

    def rise(at):
        """The fillet's height over each of `at` (n x 2), and whether it is on
        the contact."""
        where = shapely.points(at)
        off = shapely.distance(where, contact)
        inside = shapely.distance(where, edge)
        return height * (inside / np.maximum(inside + off, 1e-9)) ** 2, off < TOUCH

    count = len(points)
    shifts = np.array([[0, 0], [SLOPE_STEP, 0], [-SLOPE_STEP, 0], [0, SLOPE_STEP],
                       [0, -SLOPE_STEP]])
    heights, touching = rise((points[None] + shifts[:, None]).reshape(-1, 2))
    heights = heights.reshape(5, count)
    up = np.where(touching[:count], height, heights[0])
    normals = np.column_stack([(heights[2] - heights[1]) / (2 * SLOPE_STEP),
                               (heights[4] - heights[3]) / (2 * SLOPE_STEP),
                               np.full(count, float(sign))])
    normals /= np.linalg.norm(normals, axis=1)[:, None]
    vertices = np.column_stack([points, level + sign * (LIFT + up)])
    a, b, c = (points[faces[:, i]] for i in range(3))
    turn = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    faces[turn * sign < 0] = faces[turn * sign < 0, ::-1]
    return vertices, faces, normals


def _rings(group, level, sign):
    """Boger's ring round each through-hole pin of `group` ((reference, pad)
    each) on the copper at `level`, `sign` 1 over the top and -1 under the
    bottom: [(reference, (vertices, faces, normals))].

    Its profile runs from the pad's edge, at the copper, to the pin, at its
    height, as r = hole + (radius - hole)(1 - t)^2, z = height t^2. Only that
    surface is drawn: the ring's foot lies on the pad's copper and its inner
    wall in the pin."""
    sizes = np.array([pad["size"] for _, pad in group]).reshape(-1, 2)
    centres = np.array([(pad["x"], pad["y"]) for _, pad in group]).reshape(-1, 2)
    radius = sizes.min(axis=1) * RING_SHARE
    hole = np.minimum(np.array([pad["drill"] for _, pad in group]) * RING_DRILL_SHARE,
                      radius * RING_HOLE_SHARE)
    height = np.minimum(RING_HEIGHT, radius * RING_HEIGHT_SHARE)
    t = np.linspace(0, 1, RING_POINTS)
    angle = np.linspace(0, 2 * math.pi, RING_SIDES, endpoint=False)
    across = hole[:, None] + (radius - hole)[:, None] * (1 - t) ** 2
    up = height[:, None] * t ** 2
    # The profile's normal, (dz/dt, -dr/dt), out of the ring.
    out = 2 * height[:, None] * t
    lift = 2 * (radius - hole)[:, None] * (1 - t)
    length = np.hypot(out, lift)
    cos, sin = np.cos(angle), np.sin(angle)
    vertices = np.stack([
        centres[:, 0, None, None] + across[:, :, None] * cos,
        centres[:, 1, None, None] + across[:, :, None] * sin,
        np.broadcast_to((level + sign * up)[:, :, None], across.shape + (RING_SIDES,))],
        axis=-1)
    normals = np.stack([(out / length)[:, :, None] * cos, (out / length)[:, :, None] * sin,
                        np.broadcast_to((sign * lift / length)[:, :, None],
                                        out.shape + (RING_SIDES,))], axis=-1)
    here = (np.arange(RING_POINTS - 1)[:, None] * RING_SIDES + np.arange(RING_SIDES)).ravel()
    beside = (np.arange(RING_POINTS - 1)[:, None] * RING_SIDES
              + (np.arange(RING_SIDES) + 1) % RING_SIDES).ravel()
    # Along the turn, then along the profile: out of the ring over the top.
    faces = np.vstack([np.column_stack([here, beside, here + RING_SIDES]),
                       np.column_stack([beside, beside + RING_SIDES, here + RING_SIDES])])
    if sign < 0:
        faces = faces[:, ::-1]
    return [(reference, (vertices[i].reshape(-1, 3), faces, normals[i].reshape(-1, 3)))
            for i, (reference, _) in enumerate(group)]

