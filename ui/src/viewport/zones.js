// Where the bodies of the view overlap, drawn over the model for the
// intersections panel (ui/src/overlapsview.js; the numbers are
// ui/src/overlaps/): each overlap volume as a red solid, and around each piece
// of the zone the reader picked, an orange box.
//
// Scenery, like the beds (beds.js): objects in the library's scene beside the
// comment arrows (`scene3d.js` carries the shared half), so not in the tree, the
// pick buffer, a measurement or the cut, and they take no press.
//
// The volumes are opaque and depth-tested against the opaque model only: at
// `FILL_ORDER`, over the library's `OVERLAY_RENDER_ORDER`, depth peeling draws
// them after it has laid the translucent layers over the opaque pass, tested
// against that pass's depth (`depth-peeling.ts`). An opaque part in front hides
// a volume; a translucent one does not wash it out. A volume's faces lie on
// faces of the two bodies it is the common part of, so it is pulled towards the
// eye (`polygonOffset` −1, where the library pushes every part's faces +1,
// `material-factory.ts`) and wins those shared faces instead of striping with
// them. With nothing translucent on screen there is no peeling, and the volume,
// opaque, is drawn before the parts and depth-tested against them as one.
//
// The boxes are lines drawn over everything (no depth test, at `BOX_ORDER`): a
// zone a tenth of a millimetre thick is found by its box.
//
// Both are in the view document's frame, which is the scene's: the library
// stands the document's root where the document puts it, as beds.js relies on.

import { finite3 } from "./math.js";
import { createScene3D, ZONES_ORDER } from "./scene3d.js";

/** The overlap volume's colour. */
const FILL = 0xe0242b;

/** The boxes' colour. */
const EDGE = 0xff8c1a;

/** At or over the library's `OVERLAY_RENDER_ORDER`: drawn after the peeled
 *  translucent layers, the volumes before the boxes. */
const FILL_ORDER = 1004;
const BOX_ORDER = 1005;

/** How much wider than the zone's diagonal the framed view is, and the least it
 *  shows across, mm: closer in, the parts around a small zone are not
 *  recognisable any more. */
const MARGIN = 1.5;
const SPAN_MIN = 30;

/** What a piece answers a ray with: nothing. */
const NO_HIT = () => {};

/**
 * The frame that keeps the direction of `c` (`cameraState`) and aims at the
 * box `min`..`max`: the target on its centre, zoomed so that the canvas's
 * shorter side shows the box's diagonal times `MARGIN`, and never less than
 * `SPAN_MIN` mm. Null when the camera or the box cannot be read.
 *
 * The zoom is the library's under both cameras: under ortho the frustum
 * shrinks by it, under perspective the eye stands `camera_distance / zoom`
 * from the target, where the field of view frames what ortho frames at zoom 1
 * (`Camera._perspectiveFov` in the fork). So the canvas shows `across / zoom`
 * in both.
 */
export function zoneFrame(g, c, min, max) {
  if (!g || !c || !finite3(c.position) || !finite3(c.target)
      || !finite3(min) || !finite3(max)) return null;
  const cam = g.cam;
  let across;
  if (cam.isOrthographicCamera) {
    across = Math.min(cam.top - cam.bottom, cam.right - cam.left);
  } else {
    const high = (2 * g.camera.camera_distance * Math.tan((cam.fov * Math.PI) / 360))
      / (cam.zoom || 1);
    across = Math.min(high, high * cam.aspect);
  }
  if (!(across > 0)) return null;
  const span = Math.max(MARGIN * Math.hypot(max[0] - min[0], max[1] - min[1],
                                            max[2] - min[2]), SPAN_MIN);
  const target = [0, 1, 2].map((i) => (min[i] + max[i]) / 2);
  return {
    position: target.map((t, i) => t + c.position[i] - c.target[i]),
    quaternion: c.quaternion || null,
    target,
    zoom: across / span,
  };
}

export function createZones(vp) {
  const widget = createScene3D(vp, {
    wanted, build, place: () => true, press: () => false, order: ZONES_ORDER, pixels: false,
  });

  // What the interface last asked for: `meshes`, the overlap volumes as the
  // analysis hands them (`{positions, indices}`), and `boxes`, `{min, max}`.
  let list = { meshes: [], boxes: [] };
  // The drawn volume of each mesh asked for, by the mesh object: the same zone
  // asked for again is not built again.
  let solids = new Map();
  // The drawn boxes and what they were built from, by value.
  let frames = [];
  let framed = "[]";

  let three = null;
  let group = null;
  let fill = null;
  let edge = null;

  function wanted() {
    return solids.size + frames.length > 0;
  }

  function build(namespace, grp) {
    three = namespace;
    group = grp;
    // Lit like the parts, and flat: a volume's faces meet at sharp edges, and
    // normals averaged across them would round it into a blob.
    // Double-sided: the analysis's winding is not the reader's business.
    fill = new three.MeshStandardMaterial({
      color: FILL, metalness: 0, roughness: 0.6, flatShading: true,
      side: three.DoubleSide, polygonOffset: true,
      polygonOffsetFactor: -1, polygonOffsetUnits: -1, clippingPlanes: [],
    });
    edge = new three.LineBasicMaterial({
      color: EDGE, transparent: true, depthTest: false, depthWrite: false,
      clippingPlanes: [], toneMapped: false,
    });
    sync();
  }

  function solidOf(mesh) {
    const geometry = new three.BufferGeometry();
    geometry.setAttribute("position", new three.BufferAttribute(mesh.positions, 3));
    geometry.setIndex(new three.BufferAttribute(mesh.indices, 1));
    const solid = new three.Mesh(geometry, fill);
    solid.renderOrder = FILL_ORDER;
    solid.raycast = NO_HIT;
    return solid;
  }

  function boxOf({ min, max }) {
    const size = [0, 1, 2].map((i) => max[i] - min[i]);
    const lines = new three.LineSegments(
      new three.EdgesGeometry(new three.BoxGeometry(...size)), edge);
    lines.position.set(...[0, 1, 2].map((i) => (min[i] + max[i]) / 2));
    lines.renderOrder = BOX_ORDER;
    lines.raycast = NO_HIT;
    return lines;
  }

  /** Bring what is drawn in line with `list`. Returns whether anything changed;
   *  nothing can before the group exists. */
  function sync() {
    if (!group) return false;
    let changed = false;
    const keep = new Map();
    for (const mesh of list.meshes) {
      let solid = solids.get(mesh);
      if (!solid) {
        solid = solidOf(mesh);
        group.add(solid);
        changed = true;
      }
      keep.set(mesh, solid);
    }
    for (const [mesh, solid] of solids) {
      if (keep.has(mesh)) continue;
      group.remove(solid);
      solid.geometry.dispose();
      changed = true;
    }
    solids = keep;
    const wantedBoxes = list.boxes.filter((one) => one && finite3(one.min) && finite3(one.max));
    const from = JSON.stringify(wantedBoxes);
    if (from !== framed) {
      framed = from;
      for (const lines of frames) {
        group.remove(lines);
        lines.geometry.dispose();
      }
      frames = wantedBoxes.map(boxOf);
      for (const lines of frames) group.add(lines);
      changed = true;
    }
    return changed;
  }

  return {
    /** What to draw: `{meshes, boxes}`, or null for nothing; and the frame that
     *  draws it when it changed. */
    setZones(spec) {
      list = {
        meshes: spec && Array.isArray(spec.meshes)
          ? spec.meshes.filter((mesh) => mesh && mesh.positions && mesh.indices) : [],
        boxes: spec && Array.isArray(spec.boxes) ? spec.boxes : [],
      };
      if (sync()) widget.refresh();
    },
    // The two halves of the lifecycle, passed straight through to `show()` in
    // element.js, which knows when a scene is replaced.
    attach: widget.attach,
    detach: widget.detach,
    destroy() {
      widget.destroy();
      // The two inks: `widget.destroy` reaches them only through what is drawn
      // at the time, and that may be nothing.
      if (fill) fill.dispose();
      if (edge) edge.dispose();
      solids = new Map();
      frames = [];
    },
  };
}
