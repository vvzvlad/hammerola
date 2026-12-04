// The 3D model of a board: the `.glb` KiCad exports, drawn with three. The third
// view of a KiCad design (KicadView.jsx), which keeps it mounted beside the
// schematic and the board and tells it whether it is the one on screen
// (`active`) and which part the design has selected (`selected`).
//
// What it reads of the model — which node is a part and by what designator, and
// how the loader's meshes are merged — is board3d.js, where it is tested.
//
// Props:
//   url       the `.glb`, fetched the first time the view is on screen, so a
//             design opened on its schematic costs nothing until it is looked at
//   bytes     its size, what the bar under `Loading…` fills to (loadbar.jsx)
//   active    on screen: only then is anything drawn
//   selected  a designator or null: that part is lit and the camera moves to it;
//             null puts it out. Never reported back through `onSelect`
//   glide     the camera moves to `selected` keeping its distance and
//             direction, in an animated pan, rather than framing it anew:
//             for a part picked in the other half of the page
//   onSelect  a click: the designator of the part under the pointer, or null
//   onMenu    a right click on a part, which selects it as a click does: its
//             designator and the pointer's page point (`clientX`, `clientY`)
//   onTools   told `{ fit, frame, measure }` once the model is drawn, and
//             again as measuring comes on or goes off: what the page's bar
//             does with this view (DocumentView.jsx); `measure` is `{ on,
//             toggle, hint }`, `hint` what the page toasts as it comes on
//   onFetched told each time the `.glb` has come in or failed to: KicadView.jsx
//             holds the design's other files back for it
//   copper    null until the board's own element has its files, then a call
//             that reads the board's copper from it (`getBoardCopper`, with
//             each layer's colour on the board's panel, KicadView.jsx), made
//             once the model is drawn: from then on the copper is ours
//             (board3dcopper.js) and the `.glb`'s own is hidden
//   net       the name of the net lit on the board and here, or null; drawn in
//             the selection colour, the rest of the copper dimmed
//   onNet     a click on copper: the name of its net; the panel's × and an
//             Escape put it out through the page (null)
//   comment   the page's comments on this model (KicadView.jsx), or none:
//             `on`, the page's Comment tool armed here, so that a left click
//             on a part is the place of a comment (`onPoint` with `partPlace`
//             of board3d.js: the designator, and the point and the normal in
//             the part's own frame) and selects nothing; `marks`, the open
//             comments and the draft, `{ id, part, point, normal, active }`,
//             each an arrow on its part as the model's page draws one
//             (`arrowKit` in viewport/pins.js), `PIN_PX` long on the screen
//             at any zoom (`sizeArrows`), a left
//             click on it named back (`onMarker`), the ids of those whose
//             part the model has none of told (`onLost`) as that changes;
//             `focus`, a part to frame, which then is told done (`onFocused`)
//
// MEASURE, the bar's, measures between two points as the 2D board does: a
// left click on the model places a point on what it hits, snapped to the
// nearest corner or edge of that mesh drawn within 12 px of the pointer and
// in sight (`snapPoint`, board3d.js), or where it hit with Shift held; a
// click on nothing clears the points. The first click places A, the second
// B, a third a new A. A and B are dots; with both, the line from A to B and,
// dashed, its legs along the board's X, its Y and the height, the distance
// and those three lengths labelled beside the line's middle. Drawn over the model
// in the selection's colour on a dark halo, as wide as the 2D board's
// measurement, the dots and the label over the canvas. While measuring a left
// click does nothing else and the cursor is a crosshair; the right button,
// drags and the wheel are as ever. The Comment tool armed here puts measuring
// away; Escape (KicadView.jsx) clears the points, then turns measuring off
// (`escapeMeasure`).
//
// THE BOARD IS DRIVEN AS THE MODEL IS. The camera is turned by the model's own
// trackball (`CADTrackballControls`, board3d.js) at the model's speeds: a left
// drag turns it without tumbling it, a right drag pans, a middle drag zooms.
// The WHEEL is the model page's second layer (ui/src/viewport/wheel.js and
// zoom.js), which is written for that page's viewer and its internals and so
// could not simply be reached for: a two-finger swipe moves the board under the
// fingers, a pinch — a wheel event with Control held — and Control and the
// wheel zoom about the pointer, by the arithmetic the Gerbers' view uses
// (`wheelMove` in gerber.js). The trackball's own wheel zooms to the centre off
// `deltaY` alone, so the event is taken on its way down, on the holder, before
// the canvas it listens on (`Stage.wheel`).
//
// A CLICK ON COPPER lights its net (`onNet`) and selects no part, as a click on
// a track on the board does; the solder mask and the silkscreen over it do not
// stop the click, the board's body does. Copper is pickable only while it is
// drawn: with Isolate on, the lit net's alone.
//
// THE PANEL over the top left of the canvas, drawn as the board's own
// (PcbPanel.jsx) and folding as it does, comes with our copper: the lit net's
// name and a × that puts it out, Isolate (only that net's copper drawn, the
// board and the parts hidden; usable while a net is lit, and off again when it
// goes out) and Stackup separation, a checkbox (board3dcopper.js: the copper
// layers pulled apart, the parts and the board faded, the layers in their
// colours on the board's panel). Its slider shows only while it is ticked,
// from the middle the first time and from where it was left after that, and
// unticked the board is drawn whole.
//
// THE BOARD'S INSETS SHOW IT IN 3D. `scene3d` is the `InsetScene3D` of the
// board element's insets (ecad-viewer/…/insets/types.ts), which KicadView.jsx
// registers there: T in a PCB inset draws this model through an orthographic
// camera built from the inset's (`insetView`, board3dcopper.js) and copies the
// frame into the inset's canvas. Asked to, it fetches the `.glb` with the view
// off screen. Its subscribers hear of every change of what it draws.
//
// Drawing is on demand — a frame when the camera, the size, the selection or
// the measurement changes, none while the view is hidden. Everything three
// holds is freed on unmount, the WebGL context included: a page has few of
// them to give.

import React from 'react';

import {
  behindBoard, designatorOf, disposeModel, exportRoot, frameBox, fromPart, glideFrame, glidePose, layersWriteDepth, light,
  loadThree, measureText, mergeByMaterial, partPlace, partsOf, pickedPart, plainColours, sharedGeometries, snapPoint,
} from './board3d.js';
import {
  bodyTop, COPPER, copperModel, fade, glbLayers, insetView, place, separationLook, stackOffsets,
} from './board3dcopper.js';
import { wheelMove } from './gerber.js';
import { fetchBody, loadBar, meter, painted } from './loadbar.jsx';
import {
  CHECK, FILL, LAYER_PANEL, LAYER_PANEL_BODY, LAYER_PANEL_HEAD, LAYER_PILL, LAYER_PILLS, TAB_ON,
} from './panelstyle.js';
import { CHEVRON, NET_LABEL, NET_NAME } from './PcbPanel.jsx';
import { css, MONO } from './style.jsx';
import { arrowKit, pinDirection } from './viewport/pins.js';
import { throttled } from './viewport/sizing.js';

// The page's 3D canvas colour behind a transparent canvas, so the view follows
// the theme. The canvas goes into HOLDER, which React renders empty and so never
// touches; its `color` is the selection's, read back when a part is lit.
const SHELL = 'position:relative;width:100%;height:100%;overflow:hidden;background:var(--canvas-bg)';
const HOLDER = 'position:absolute;top:0;left:0;width:100%;height:100%;color:var(--accent)';
const CANVAS = 'position:absolute;top:0;left:0;width:100%;height:100%;display:block;outline:none';
const NOTE = `position:absolute;top:0;left:0;padding:24px 28px;font:400 12.5px ${MONO};color:var(--text-muted)`;
// The panel's own rows, after the board panel's (PcbPanel.jsx).
const NET_CLEAR = 'flex:none;padding:0 2px;font:400 14px/1 system-ui;color:var(--text-muted);cursor:pointer';
const PILL_OFF = ';opacity:.4;cursor:default';
const SEPARATION = 'flex:none;display:flex;flex-direction:column;gap:4px;padding:8px 10px 8px';
const SEPARATION_HEAD = 'display:flex;align-items:center;gap:6px;color:var(--text-soft);cursor:pointer;user-select:none';
const SEPARATION_VALUE = `margin-left:auto;font:400 10.5px ${MONO};color:var(--text-muted)`;
const SEPARATION_INPUT = 'width:100%;margin:0;accent-color:var(--accent)';
// The measurement's label, placed over the canvas (`placeLabel`), looking as
// the model page's `.hmr_measure_label` does (HammerolaViewer.jsx), in two
// lines: the distance, then its legs.
const LABEL = 'position:absolute;left:0;top:0;display:none;transform:translate(-50%,-50%);white-space:pre;'
  + 'text-align:center;pointer-events:none;padding:3px 7px;border-radius:4px;background:var(--tooltip-bg);'
  + `color:var(--tooltip-text);font:600 11px ${MONO}`;
// How far the label stands off the measured line, the 2D board's 16 px.
const LABEL_OFF_PX = 16;
// The measurement's lines in screen pixels and the dark halo under them, as
// the 2D board's measure draws its line and, dashed, its legs
// (`viewers/board/measure-tool.ts` of the KiCad viewer), so that they read on
// any part and on the board.
const MEASURE_LINE_PX = 2;
const MEASURE_HALO_PX = 4;
const MEASURE_LEG_PX = 1.5;
const MEASURE_LEG_HALO_PX = 3;
// The halo's colour, a role of static/_v/tokens.css.
const HALO = '--measure-halo';
/** How many dashes, each with the gap after it, the legs' dashing fits into
 *  the line from A to B: a dash is measured in the world, so it is sized by
 *  the measurement. Dash and gap are the 2D board's 4 to 3. */
const MEASURE_DASHES = 24;
// A measured point, A or B, placed over the canvas as the label is: a dot of
// the selection's colour (the holder's `color`) on a dark ring.
const DOT = 'position:absolute;left:0;top:0;display:none;width:6px;height:6px;transform:translate(-50%,-50%);'
  + `border-radius:50%;background:currentColor;border:2px solid var(${HALO});pointer-events:none`;
/** How much nearer than a snapped point, as a share of its distance from the
 *  camera, something has to be to hide it (`seen`): the surface the point
 *  lies on meets the ray at the point itself, give or take rounding. */
const SIGHT_TOLERANCE = 1e-4;

/** What the page toasts as the bar's Measure comes on over a board: here, and
 *  over the 2D board (KicadView.jsx, which hands it on), which measures alike. */
export const MEASURE_HINT = 'Click two points for the distance between them; hold Shift for a point that does not snap';

/** The vertical field of view, degrees. */
const FOV = 35;
/** The board is first seen from above, tilted toward the viewer by 30°: glTF
 *  is Y-up, and KiCad's +Y (down on the board as drawn) is the model's +Z. */
const FIRST_VIEW = [0, Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
/** The board's bounding sphere is loose round a flat board seen tilted, so the
 *  first view frames a little less than all of it. */
const BOARD_MARGIN = 0.85;
/** How much room a framed part gets around it, and at least what share of the
 *  board, so a 0402 still shows its neighbours. */
const PART_MARGIN = 2.5;
const PART_LEAST = 1 / 10;
/** How long the camera glides to a part, and how that time is eased: slow at
 *  both ends, so the eye follows where it goes. The schematic and the board
 *  glide the same (`GLIDE_MS` of the fork's `base/camera-glide.ts`, another
 *  bundle). */
const GLIDE_MS = 400;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
/** How far a pointer may move between press and release and still click; the
 *  controls turn with a left drag and pan with a right one. */
export const CLICK_SLOP = 4;
/** The trackball's speeds as the model's page has them: the library's
 *  defaults, 1.0 each, times its factors for a trackball (`SPEED_FACTORS` in
 *  viewer/src/camera/controls.ts, multiplied in by `_applySpeedFactors`). */
export const TRACKBALL_SPEEDS = { rotateSpeed: 1.0, zoomSpeed: 2.0, panSpeed: 0.22 };
/** Up in glTF, which a comment's arrow with no normal comes down from. */
const GLTF_UP = [0, 1, 0];

/** One loaded model on its canvas: the WebGL half of the view. */
class Stage {
  constructor(lib, host, gltf, handlers) {
    const { THREE, TrackballControls, mergeGeometries, lines } = lib;
    this.THREE = THREE;
    this.lines = lines;
    this.host = host;
    this.handlers = handlers;
    this.active = false;
    this.selected = null;
    this.frame = 0;
    this.glide = 0;

    this.model = gltf.scene;
    plainColours(this.model, gltf.parser);
    this.root = exportRoot(this.model);
    const shared = sharedGeometries(this.root);
    for (const node of [...this.root.children]) mergeByMaterial(THREE, mergeGeometries, node, shared);
    layersWriteDepth(this.root);
    this.parts = partsOf(this.model);
    this.box = new THREE.Box3().setFromObject(this.model);
    this.radius = this.box.getBoundingSphere(new THREE.Sphere()).radius || 1;
    // The board's own layers, by what they are to our copper (`glbLayers`),
    // and the faces of the board an inset pivots on: its own layers' box.
    this.glb = glbLayers(this.root.children.filter((node) => !designatorOf(node)), gltf.parser);
    this.skin = new Set(this.glb.skin);
    const board = new THREE.Box3();
    for (const node of [...this.glb.board, ...this.glb.copper]) board.expandByObject(node);
    this.surface = { top: board.max.y, bottom: board.min.y };
    // Our copper (`setCopper`), and what it is drawn as (`setLook`).
    this.copper = null;
    this.copperLook = { net: null, isolate: false, separation: 0 };
    this.looked = '';
    this.themed = null;

    this.scene = new THREE.Scene();
    this.scene.add(this.model);
    // The comments' arrows, beside the model so they are neither in its box
    // nor among its parts; the comment each node is (`setMarks`).
    this.kit = arrowKit(THREE);
    this.pins = new THREE.Object3D();
    this.scene.add(this.pins);
    this.arrows = new Map();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, this.radius / 100, this.radius * 100);
    this.scene.add(this.camera);
    // Two directional lights: one fixed above the board, one riding with the
    // camera from its upper left, so a face turned to the viewer is never flat.
    this.scene.add(new THREE.AmbientLight(undefined, 1.2));
    const above = new THREE.DirectionalLight(undefined, 1.2);
    above.position.set(0, 1, 0);
    this.scene.add(above);
    const head = new THREE.DirectionalLight(undefined, 1.8);
    head.position.set(-1, 1, 0);
    head.target.position.set(0, 0, -1);
    this.camera.add(head, head.target);
    this.head = head;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(window.devicePixelRatio || 1);
    const canvas = this.renderer.domElement;
    canvas.setAttribute('style', CANVAS);
    host.append(canvas);

    // Measuring (`setMeasuring`, `measurePoint`): whether a left click
    // measures, the points in the world, the lines drawn between them, beside
    // the model as the arrows are, and over the canvas the dots of A and B
    // and the label with the world point it stands at.
    this.measuring = false;
    this.points = [];
    this.measured = new THREE.Group();
    this.scene.add(this.measured);
    this.measureAt = null;
    this.dots = [0, 1].map(() => {
      const dot = document.createElement('div');
      dot.setAttribute('style', DOT);
      host.append(dot);
      return dot;
    });
    this.label = document.createElement('div');
    this.label.setAttribute('style', LABEL);
    host.append(this.label);

    // The model's trackball, with the model's speeds. It moves the camera from
    // its own pointer handlers and says `change` each time, so it needs no
    // frame of its own.
    this.controls = new TrackballControls(this.camera, canvas);
    Object.assign(this.controls, TRACKBALL_SPEEDS);
    this.controls.addEventListener('change', () => this.request());

    // THE WHEEL IS OURS, and it is taken here rather than on the canvas: the
    // trackball listens on the canvas itself, and two listeners on one element
    // run in the order they were added, so only an ancestor's capture listener
    // can be sure of coming first.
    this.onWheel = (event) => this.wheel(event);
    host.addEventListener('wheel', this.onWheel, { capture: true, passive: false });

    // A click with the left button or the right one: `[button, x, y]` of the
    // press. The right one selects as the left does and opens the menu too.
    // While measuring a left one measures and does nothing else. A left one
    // on a comment's arrow names it, and with the Comment tool armed one on a
    // part is a comment's place, selecting nothing; what is nearest decides,
    // so a part in front of an arrow hides it.
    this.raycaster = new THREE.Raycaster();
    // A measuring click's other rays, from the camera toward each point it
    // may snap to (`seen`).
    this.sight = new THREE.Raycaster();
    this.down = null;
    canvas.addEventListener('pointerdown', (event) => {
      this.down = event.button === 0 || event.button === 2 ? [event.button, event.clientX, event.clientY] : null;
    });
    canvas.addEventListener('pointerup', (event) => {
      const down = this.down;
      this.down = null;
      if (!down || event.button !== down[0]
        || Math.hypot(event.clientX - down[1], event.clientY - down[2]) > CLICK_SLOP) return;
      this.aim(event);
      if (down[0] === 0 && this.measuring) {
        const [hit] = this.hits([this.root]);
        this.measurePoint(!hit ? null : event.shiftKey ? hit.point.clone() : this.snap(hit));
        return;
      }
      if (down[0] === 0) {
        const [hit] = this.hits([this.root, this.pins]);
        const mark = hit ? this.markOf(hit.object) : null;
        if (mark !== null) {
          this.handlers.onMarker(mark);
          return;
        }
        if (this.handlers.commenting()) {
          const place = hit && partPlace(THREE, hit, this.root, this.raycaster.ray.direction);
          if (place) this.handlers.onPoint(place);
          return;
        }
      }
      // Copper lights its net and selects no part, as a track on the board does.
      const hits = this.hits([this.root]);
      const net = hits.length && hits[0].object.userData.board3dCopper ? this.copper.nets[this.netAt(hits[0])] || null
        : null;
      const part = net ? null : pickedPart(hits, this.root);
      this.select(part, false);
      this.handlers.onSelect(part);
      if (net) this.handlers.onNet(net);
      if (part && down[0] === 2) this.handlers.onMenu(part, event.clientX, event.clientY);
    });

    // The camera follows every tick: CSS stretches the canvas over the holder
    // at once (CANVAS), and a camera of the old aspect would squash the board.
    // The buffer waits for the throttled `resize`, because each resize
    // reallocates its multisampled buffer (`RESIZE_MS` in viewport/sizing.js).
    this.resized = throttled(() => this.resize());
    this.observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
      this.reshape();
      this.resized();
    }) : null;
    if (this.observer) this.observer.observe(host);
    this.resize();
    this.fit();
  }

  /** Whether the view is on screen: a frame is drawn only while it is. */
  setActive(active) {
    this.active = active;
    this.controls.enabled = active;
    if (active) {
      this.resize();
      this.request();
    } else if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  }

  /** Ask for a frame, drawn on the next animation frame if the view is on screen. */
  request() {
    if (!this.active || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  draw() {
    // The depth range follows the camera, so a close look at a 0402 keeps its
    // precision: with near at a twentieth of the distance, a 24-bit depth
    // buffer tells apart 0.4 µm at 30 cm, and the silkscreen lies 25 µm over the
    // mask. Which of the two shows is the layers' depth writing
    // (`layersWriteDepth` in board3d.js), not this range.
    const distance = this.camera.position.distanceTo(this.controls.target);
    this.camera.near = distance / 20;
    this.camera.far = distance + this.radius * 4;
    this.camera.updateProjectionMatrix();
    this.sizeArrows(this.camera, this.host.clientHeight);
    this.renderer.render(this.scene, this.camera);
    this.placeLabel();
  }

  /**
   * Each comment's arrow `PIN_PX` CSS pixels long on a canvas `height` pixels
   * tall seen through `camera`, as on the model's page (`place` in
   * viewport/pins.js): the world size of a pixel at the arrow's tip, the
   * frustum's height over the canvas's — at the tip's depth under perspective.
   * An arrow on or behind the eye keeps its last size; the near plane cuts it.
   */
  sizeArrows(camera, height) {
    if (!(height > 0) || !this.arrows.size) return;
    camera.updateMatrixWorld();
    const view = camera.getWorldDirection(new this.THREE.Vector3());
    const tip = new this.THREE.Vector3();
    for (const node of this.arrows.keys()) {
      const span = camera.isOrthographicCamera
        ? (camera.top - camera.bottom) / camera.zoom
        : 2 * Math.tan((camera.fov * Math.PI) / 360) / camera.zoom
          * tip.copy(node.position).sub(camera.position).dot(view);
      if (span > 0) node.scale.setScalar(span / height);
    }
  }

  /** The measurement's dots and label over their points as the camera sees
   *  them now; each none with no point or with its point behind the camera. */
  placeLabel() {
    this.dots.forEach((dot, i) => this.placeOver(dot, this.points[i]));
    this.placeOver(this.label, this.measureAt);
    if (this.label.style.display !== 'none') this.labelBeside();
  }

  /** The label moved off the line from A to B as it is drawn, `LABEL_OFF_PX`
   *  clear of it on the side above it on screen (right of an upright line),
   *  as the 2D board sets its label off the line: over the line it would hide
   *  a short measurement, a small hole's, dots and all. */
  labelBeside() {
    const [a, b] = this.points.map((point) => point.clone().project(this.camera));
    const dx = ((b.x - a.x) * this.host.clientWidth) / 2;
    const dy = ((a.y - b.y) * this.host.clientHeight) / 2;
    const length = Math.hypot(dx, dy);
    if (!length) return;
    let [nx, ny] = [-dy / length, dx / length];
    if (ny > 0 || (ny === 0 && nx < 0)) [nx, ny] = [-nx, -ny];
    const off = LABEL_OFF_PX + (Math.abs(nx) * this.label.offsetWidth + Math.abs(ny) * this.label.offsetHeight) / 2;
    this.label.style.left = `${parseFloat(this.label.style.left) + nx * off}px`;
    this.label.style.top = `${parseFloat(this.label.style.top) + ny * off}px`;
  }

  /** An element over the canvas at the world `point`, or hidden (see
   *  `placeLabel`). */
  placeOver(element, point) {
    const at = point && point.clone().project(this.camera);
    if (!at || at.z > 1) {
      element.style.display = 'none';
      return;
    }
    element.style.display = '';
    element.style.left = `${((at.x + 1) / 2) * this.host.clientWidth}px`;
    element.style.top = `${((1 - at.y) / 2) * this.host.clientHeight}px`;
  }

  resize() {
    if (this.reshape()) this.renderer.setSize(this.host.clientWidth, this.host.clientHeight, false);
  }

  /** The camera and the trackball to the holder's size, and a frame; false
   *  while the holder has no size. The canvas's buffer is `resize`'s. */
  reshape() {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    if (!width || !height) return false;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    // The trackball measures a drag against the canvas's box, which it keeps.
    this.controls.handleResize();
    this.request();
    return true;
  }

  /** The camera onto `box`, along `direction`, with `margin` and at least `least`.
   *  Turned to it here: the trackball sets the camera's turn itself and leaves
   *  it as it was on `update`. `lookAt` builds the turn from `camera.up`, so
   *  this also takes a roll a trackball drag has wound in — which is why the
   *  part framing of a selection arrives upright too. */
  look(box, direction, margin, least) {
    this.cancelGlide();
    const { target, position } = frameBox(this.THREE, box, direction, FOV, this.camera.aspect, margin, least);
    this.controls.target.copy(target);
    this.camera.position.copy(position);
    this.camera.lookAt(target);
    this.controls.update();
    this.request();
  }

  /** The board as it was first seen: the bar's Fit. Upright again too, as a
   *  drag on the trackball may have rolled it. */
  fit() {
    this.camera.up.set(0, 1, 0);
    this.look(this.box, new this.THREE.Vector3(...FIRST_VIEW), BOARD_MARGIN, 0);
  }

  /** The frame on screen as a PNG blob: drawn now and read in the same task,
   *  before the context, which keeps no drawing buffer, hands it to the screen.
   *  Not `frame`, which is the handle of the frame asked for. */
  snapshot() {
    this.draw();
    return new Promise((resolve) => this.renderer.domElement.toBlob(resolve, 'image/png'));
  }

  /**
   * A wheel event over the view, taken before the trackball's own handler: a
   * two-finger swipe moves the board under the fingers, a pinch or Control and
   * the wheel zoom about the pointer (`wheelMove` says by how much).
   *
   * The camera is PERSPECTIVE, so a CSS pixel is worth `2·tan(FOV/2)·distance /
   * height` of world at the distance the camera is looking, and that plane is
   * also where the point under the pointer is taken: its offset from the target
   * is the camera's screen axes times the pointer's place in the frame. Moving
   * the camera and the target together by `(1 − scale)` of that offset while
   * the eye shrinks by `scale` leaves the point under the pointer exactly where
   * it was — the model page's law (viewport/zoom.js), with the depth it is
   * exact at being the target's.
   */
  wheel(event) {
    event.preventDefault();
    event.stopPropagation();
    const box = this.renderer.domElement.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const { camera, controls } = this;
    const eye = camera.position.clone().sub(controls.target);
    const halfUp = eye.length() * Math.tan((FOV / 2) * (Math.PI / 180));
    const right = new this.THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new this.THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const move = wheelMove(event);
    if (event.ctrlKey) {
      const across = ((event.clientX - box.left) / box.width) * 2 - 1;
      const down = ((event.clientY - box.top) / box.height) * 2 - 1;
      const off = right.multiplyScalar(across * halfUp * camera.aspect)
        .add(up.multiplyScalar(-down * halfUp));
      const scale = 1 / move.factor;
      controls.target.add(off.multiplyScalar(1 - scale));
      camera.position.copy(controls.target).add(eye.multiplyScalar(scale));
    } else {
      // The board follows the fingers, so the camera and what it looks at go
      // the other way, both by the same vector: a swipe pans, it does not turn.
      const perPixel = (2 * halfUp) / box.height;
      const moved = right.multiplyScalar(-move.dx * perPixel).add(up.multiplyScalar(move.dy * perPixel));
      camera.position.add(moved);
      controls.target.add(moved);
    }
    camera.updateMatrixWorld();
    this.request();
  }

  /** The raycaster through the point of a pointer event. */
  aim(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const at = new this.THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(at, this.camera);
  }

  /** What `raycaster`, the click's unless given, meets among `objects`,
   *  nearest first, of what is drawn and stops a click: nothing hidden, not
   *  the solder mask nor the silkscreen, no copper off the board's body,
   *  which the shader discards, and with Isolate on no copper but the lit
   *  net's. */
  hits(objects, raycaster = this.raycaster) {
    return raycaster.intersectObjects(objects, true).filter((hit) => {
      for (let node = hit.object; node; node = node.parent) {
        if (!node.visible || this.skin.has(node)) return false;
      }
      if (!hit.object.userData.board3dCopper) return true;
      const { shared, onBoard } = this.copper;
      if (shared.isolate.value && this.netAt(hit) !== shared.litNet.value) return false;
      return onBoard(...this.boardPoint(hit));
    });
  }

  /** Where a hit on our copper reads the board's mask, in the board's mm, as
   *  the shader does (board3dcopper.js, `copperMaterial`): a sheet's at the
   *  hit, a barrel's past its wall by its face's `outward`. */
  boardPoint(hit) {
    const point = this.root.worldToLocal(hit.point.clone()).multiplyScalar(1000);
    const { outward } = hit.object.geometry.attributes;
    if (!outward) return [point.x, point.z];
    const { a, b, c } = hit.face;
    return [point.x + (outward.getX(a) + outward.getX(b) + outward.getX(c)) / 3,
      point.z + (outward.getY(a) + outward.getY(b) + outward.getY(c)) / 3];
  }

  /** The net code of the copper a hit is on. */
  netAt(hit) {
    return hit.object.geometry.attributes.netIndex.getX(hit.face.a);
  }

  /** Our copper (board3dcopper.js) from what the board's element read
   *  (`getBoardCopper`), in place of the `.glb`'s own, cut at the edge of
   *  the `.glb`'s board body (`bodyTop`), in the frame the copper is drawn in. */
  setCopper(copper) {
    const body = this.glb.body.length ? bodyTop(this.THREE, this.glb.body, this.root) : null;
    this.copper = copperModel(this.THREE, copper, copper.colours, body);
    this.root.add(this.copper.group);
    for (const node of this.glb.copper) node.visible = false;
    // The copper a lit net leaves out fades into the canvas's colour, which
    // the theme sets, so a change of theme reads it again (`tint`).
    this.themed = new MutationObserver(() => this.tint());
    this.themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    this.looked = '';
    this.setLook(this.copperLook);
  }

  /** What the copper is drawn as, `{ net, isolate, separation }` (see the
   *  header); true when that changed anything. Isolate takes a lit net. */
  setLook(look) {
    this.copperLook = look;
    const key = JSON.stringify(look);
    if (!this.copper || key === this.looked) return false;
    this.looked = key;
    const { copper } = this;
    const code = look.net ? copper.nets.indexOf(look.net) : -1;
    const isolate = look.isolate && code > 0;
    copper.shared.litNet.value = code > 0 ? code : -1;
    copper.shared.isolate.value = isolate;
    copper.shared.accent.value.setStyle(window.getComputedStyle(this.host).color);
    this.tint();
    const parted = separationLook(look.separation);
    place(stackOffsets(look.separation, copper.diagonal, copper.layers.length), copper.layers, copper.barrels);
    for (const layer of copper.layers) {
      layer.material.color.copy(copper.base).lerp(layer.colour, parted.layers);
      layer.material.metalness = COPPER.metalness * (1 - parted.layers);
    }
    copper.barrels.material.metalness = COPPER.metalness * (1 - parted.layers);
    fade([...this.parts.values()].flat(), isolate ? 0 : parted.parts);
    fade(this.glb.board, isolate ? 0 : parted.board);
    this.request();
    return true;
  }

  /** The canvas's colour (`--canvas-bg` on the shell) for the copper a lit
   *  net leaves out to fade into, in sRGB as the shader mixes it. */
  tint() {
    if (!this.copper) return;
    this.copper.shared.dimTo.value.setStyle(window.getComputedStyle(this.host.parentNode).backgroundColor)
      .convertLinearToSRGB();
    this.request();
  }

  /**
   * The model through an inset's camera (`InsetCamera`, the board's mm) into
   * the inset's 2D `canvas`, sized by CSS: drawn by this renderer at the
   * canvas's size and copied over in the same task, before the context, which
   * keeps no drawing buffer, hands the frame on; the light that rides with the
   * camera rides with the inset's meanwhile, and the view's own size is put
   * back. `bottom` pivots on the board's bottom face. False when the canvas
   * has no size.
   */
  renderInset(view, canvas, bottom) {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return false;
    const frame = insetView(view, width, height, this.radius, bottom ? this.surface.bottom : this.surface.top);
    const camera = this.insetCamera || (this.insetCamera = new this.THREE.OrthographicCamera());
    Object.assign(camera, { left: -frame.halfWidth, right: frame.halfWidth, top: frame.halfHeight,
      bottom: -frame.halfHeight, near: frame.near, far: frame.far });
    camera.position.set(...frame.eye);
    camera.up.set(...frame.up);
    camera.lookAt(...frame.target);
    camera.updateProjectionMatrix();
    this.scene.add(camera);
    camera.add(this.head, this.head.target);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    // The measurement is this view's, its dots and label over this canvas
    // only: an inset draws the board without it.
    this.measured.visible = false;
    this.sizeArrows(camera, height);
    this.renderer.render(this.scene, camera);
    this.measured.visible = true;
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const context = canvas.getContext('2d');
    context.fillStyle = window.getComputedStyle(this.host.parentNode).backgroundColor;
    context.fillRect(0, 0, w, h);
    context.drawImage(this.renderer.domElement, 0, 0, w, h);
    this.camera.add(this.head, this.head.target);
    this.scene.remove(camera);
    this.renderer.setPixelRatio(window.devicePixelRatio || 1);
    this.resize();
    // Resizing cleared the view's own canvas; on screen it is drawn again in
    // this task, before the browser presents the cleared one, and the frame
    // `resize` asked for would only draw the same picture again.
    if (this.active) {
      this.draw();
      if (this.frame) {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
      }
    }
    return true;
  }

  /** The id of the comment whose arrow `object` is part of, or null. */
  markOf(object) {
    for (let node = object; node; node = node.parent) {
      if (this.arrows.has(node)) return this.arrows.get(node);
    }
    return null;
  }

  /** The arrows of `marks` (see the header), each standing on the first
   *  node of its part, its point and normal put in the world through it
   *  (`fromPart`); the ids of those whose part the model has none of. */
  setMarks(marks) {
    const { THREE } = this;
    for (const node of this.arrows.keys()) this.pins.remove(node);
    this.arrows.clear();
    const lost = [];
    const y = new THREE.Vector3(0, 1, 0);
    for (const mark of marks) {
      const nodes = this.parts.get(mark.part);
      if (!nodes || !Array.isArray(mark.point)) {
        lost.push(mark.id);
        continue;
      }
      const { p, n } = fromPart(THREE, nodes[0], mark.point, mark.normal);
      const arrow = this.kit.arrow();
      this.kit.paint(arrow, Boolean(mark.active));
      arrow.node.position.copy(p);
      arrow.node.quaternion.setFromUnitVectors(y, new THREE.Vector3(...pinDirection(n && n.toArray(), GLTF_UP)));
      this.pins.add(arrow.node);
      this.arrows.set(arrow.node, mark.id);
    }
    this.request();
    return lost;
  }

  /** The camera onto the part `designator`, if the model has it, from the
   *  side it looks from now — or, when the board stands between the two
   *  (`behindBoard`), from the part's side: the direction mirrored through the
   *  board's plane. The camera's up is set by the side it lands on, not
   *  carried over: the trackball turns the camera and leaves `up` as it was,
   *  so after a drag `up` no longer says which side the camera is on. From
   *  above the board comes upright; from below it comes turned over left to
   *  right, so the bottom's silkscreen reads as it does on the board. */
  framePart(designator) {
    const nodes = designator && this.parts.get(designator);
    if (!nodes) return;
    const box = this.boxOf(nodes);
    const direction = this.camera.position.clone().sub(this.controls.target).normalize();
    if (behindBoard(box, direction, this.surface)) direction.y = -direction.y;
    this.camera.up.set(0, direction.y < 0 ? -1 : 1, 0);
    this.look(box, direction, PART_MARGIN, this.radius * PART_LEAST);
  }

  /** The box of a part's nodes. */
  boxOf(nodes) {
    const box = new this.THREE.Box3();
    for (const node of nodes) box.expandByObject(node);
    return box;
  }

  /** The camera to the part `designator` over `GLIDE_MS`, if the model has it,
   *  at the zoom it has: from where it is to `glidePose`, each step
   *  `glideFrame`'s. A glide already running, a `look` and a `fit` end this
   *  one. */
  glidePart(designator) {
    const nodes = designator && this.parts.get(designator);
    if (!nodes) return;
    this.cancelGlide();
    const start = { target: this.controls.target.clone(), position: this.camera.position.clone() };
    const end = glidePose(this.THREE, this.boxOf(nodes), start.position, start.target, this.surface);
    const began = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - began) / GLIDE_MS);
      const at = glideFrame(this.THREE, start, end, easeInOut(t));
      this.controls.target.copy(at.target);
      this.camera.position.copy(at.position);
      this.camera.up.copy(at.up);
      this.camera.lookAt(this.controls.target);
      this.controls.update();
      this.request();
      this.glide = t < 1 ? requestAnimationFrame(step) : 0;
    };
    this.glide = requestAnimationFrame(step);
  }

  /** End the glide running, the camera where it is. */
  cancelGlide() {
    if (this.glide) cancelAnimationFrame(this.glide);
    this.glide = 0;
  }

  /** Light the part `designator` (null: none), the camera moving to it when
   *  `frame` is set: gliding to it for 'glide' (`glidePart`), framed on it
   *  (`framePart`) for any other value. A designator the model has no part for
   *  lights nothing. */
  select(designator, frame) {
    if (designator === this.selected) return;
    if (this.selected) light(this.parts.get(this.selected) || [], null);
    this.selected = designator;
    const nodes = designator && this.parts.get(designator);
    if (nodes) {
      light(nodes, new this.THREE.Color().setStyle(window.getComputedStyle(this.host).color));
      if (frame === 'glide') this.glidePart(designator);
      else if (frame) this.framePart(designator);
    }
    this.request();
  }

  /** Measuring on or off, the measurement cleared either way. */
  setMeasuring(on) {
    this.measuring = on;
    this.measurePoint(null);
  }

  /** Where a measuring click on `hit` lands (`snapPoint`, board3d.js), each
   *  point it may snap to asked whether it is in sight (`seen`). */
  snap(hit) {
    const box = this.renderer.domElement.getBoundingClientRect();
    return snapPoint(this.THREE, hit, this.raycaster.ray, this.camera, box, (point) => this.seen(point));
  }

  /** Whether nothing drawn that stops a click (`hits`) stands between the
   *  camera and `point`: a ray toward it meets nothing nearer than itself,
   *  less `SIGHT_TOLERANCE` of its distance. */
  seen(point) {
    const eye = new this.THREE.Vector3().setFromMatrixPosition(this.camera.matrixWorld);
    const distance = eye.distanceTo(point);
    this.sight.set(eye, point.clone().sub(eye).divideScalar(distance));
    this.sight.far = distance * (1 - SIGHT_TOLERANCE);
    return !this.hits([this.root], this.sight).length;
  }

  /**
   * A measuring click's point in the world, or null for a click on nothing,
   * which clears the points. The first is A, the second B; a third starts
   * over as a new A. A and B are dots over the canvas (`placeLabel`). With
   * both, the line from A to B, and its legs from A along the board's X (the
   * world's x), then its Y (z), then the height (y) to B, dashed and thinner,
   * as the 2D board draws its ΔX and ΔY; the label beside the line's middle
   * (`measureText`). Drawn over the model in the selection's colour, each line
   * on a dark halo (`HALO`) as wide as the 2D board's, in the library's
   * screen-wide lines (`lines`).
   */
  measurePoint(point) {
    if (!point) this.points = [];
    else if (this.points.length !== 1) this.points = [point];
    else this.points = [this.points[0], point];
    const { THREE } = this;
    this.freeMeasured();
    this.measureAt = null;
    if (this.points.length === 2) {
      const [a, b] = this.points;
      const turns = [new THREE.Vector3(b.x, a.y, a.z), new THREE.Vector3(b.x, a.y, b.z)];
      const legs = [a, turns[0], turns[0], turns[1], turns[1], b].flatMap((at) => at.toArray());
      const period = a.distanceTo(b) / MEASURE_DASHES;
      const dashes = { dashed: true, dashSize: (period * 4) / 7, gapSize: (period * 3) / 7 };
      const { LineSegments2, LineSegmentsGeometry, LineMaterial } = this.lines;
      const style = window.getComputedStyle(this.host);
      const { color: colour } = style;
      const halo = style.getPropertyValue(HALO).trim();
      const lines = [
        [legs, MEASURE_LEG_HALO_PX, halo, dashes], [legs, MEASURE_LEG_PX, colour, dashes],
        [[...a.toArray(), ...b.toArray()], MEASURE_HALO_PX, halo, {}],
        [[...a.toArray(), ...b.toArray()], MEASURE_LINE_PX, colour, {}],
      ];
      lines.forEach(([segments, width, color, dashing], order) => {
        const line = new LineSegments2(new LineSegmentsGeometry().setPositions(segments),
          new LineMaterial({ color: new THREE.Color().setStyle(color), linewidth: width, depthTest: false,
            depthWrite: false, transparent: true, ...dashing }));
        if (dashing.dashed) line.computeLineDistances();
        line.renderOrder = order + 1;
        this.measured.add(line);
      });
      this.measureAt = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      this.label.textContent = measureText(a, b);
    }
    this.request();
  }

  /** What is drawn of the measurement, taken out of the scene and freed. */
  freeMeasured() {
    for (const line of this.measured.children) {
      line.geometry.dispose();
      line.material.dispose();
    }
    this.measured.clear();
  }

  dispose() {
    this.cancelGlide();
    if (this.frame) cancelAnimationFrame(this.frame);
    if (this.observer) this.observer.disconnect();
    this.resized.cancel();
    if (this.themed) this.themed.disconnect();
    this.host.removeEventListener('wheel', this.onWheel, true);
    this.controls.dispose();
    this.kit.dispose();
    this.freeMeasured();
    this.label.remove();
    for (const dot of this.dots) dot.remove();
    disposeModel(this.model);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}

/** The 3D view of a board. */
export default class BoardView3D extends React.Component {
  constructor(props) {
    super(props);
    // `received`: the bytes of the `.glb` in so far; `got`: all of them, the
    // model being built. `copper`: our copper drawn; `open`, `isolate`,
    // `stacked` and `separation`: the panel's fold, Isolate, the Stackup
    // separation checkbox and its slider, at its middle until moved, so the
    // first tick parts the stack.
    this.state = { loading: false, error: '', received: 0, got: false, copper: false, open: true, isolate: false,
      stacked: false, separation: 0.5 };
    this.host = null;
    this.stage = null;
    this.setHost = (element) => {
      this.host = element;
    };
    // What the page's bar does with this view (`onTools`): one object per
    // state of Measure, so that the page is told when it flips.
    this.toolSets = [false, true].map((on) => ({
      fit: () => this.stage.fit(),
      frame: () => this.stage.snapshot(),
      measure: { on, toggle: () => this.setMeasuring(!this.stage.measuring), hint: MEASURE_HINT },
    }));
    // The board's insets' 3D view (see the header), and what its subscribers
    // last heard drawn.
    this.listeners = new Set();
    this.told = '';
    this.failed = false;
    this.scene3d = {
      state: () => (this.stage ? 'ready' : this.failed ? 'unavailable' : 'loading'),
      load: () => {
        if (!this.stage && !this.loading) this.fetchModel();
      },
      render: (camera, canvas, bottom) => Boolean(this.stage) && this.stage.renderInset(camera, canvas, bottom),
      subscribe: (listener) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
      },
    };
    this.toggle = () => this.setState({ open: !this.state.open });
    this.onIsolate = () => {
      if (this.props.net) this.setState({ isolate: !this.state.isolate });
    };
    this.onStacked = () => this.setState({ stacked: !this.state.stacked });
    this.onSeparation = (event) => this.setState({ separation: Number(event.target.value) });
    this.onClear = (event) => {
      event.stopPropagation();
      this.props.onNet(null);
    };
  }

  componentDidMount() {
    this.follow({});
  }

  componentDidUpdate(prev) {
    // Isolate goes with the net it isolates.
    if (!this.props.net && this.state.isolate) this.setState({ isolate: false });
    this.follow(prev);
  }

  componentWillUnmount() {
    this._gone = true;
    if (this.stage) this.stage.dispose();
    this.stage = null;
  }

  /** Bring the stage in line with the props: load on first showing (and again
   *  on showing after a failure), then our copper once the board's element
   *  can read it, the selection, the copper's look, whether it draws, and the
   *  comments; the insets told when what they draw changed. */
  follow(prev) {
    const { active, selected, glide } = this.props;
    const shown = active && !prev.active;
    if (!this.stage && !this.loading && active && (!this.state.error || shown)) this.fetchModel();
    if (!this.stage) return;
    if (!this.state.copper && this.props.copper) {
      const copper = this.props.copper();
      if (copper) {
        this.stage.setCopper(copper);
        this.setState({ copper: true });
      }
    }
    this.stage.select(selected || null, glide ? 'glide' : true);
    const { isolate, stacked, separation } = this.state;
    this.stage.setLook({ net: this.props.net || null, isolate, separation: stacked ? separation : 0 });
    if (active !== prev.active) this.stage.setActive(active);
    // The Comment tool armed here puts measuring away: one click mode at a time.
    if (this.props.comment && this.props.comment.on) this.setMeasuring(false);
    this.comments();
    this.tellInsets();
  }

  /** Measuring on or off (see the header), the bar told. */
  setMeasuring(on) {
    if (on === this.stage.measuring) return;
    this.stage.setMeasuring(on);
    this.cursor();
    this.props.onTools(this.toolSets[Number(on)]);
  }

  /** Escape over the view (KicadView.jsx, `key`): the points cleared, else
   *  measuring turned off; true when it did either. */
  escapeMeasure() {
    if (!this.stage || !this.stage.measuring) return false;
    if (this.stage.points.length) this.stage.measurePoint(null);
    else this.setMeasuring(false);
    return true;
  }

  /** The insets' subscribers told, when the model, its selection or its
   *  copper's look is not what they last heard. */
  tellInsets() {
    const drawn = JSON.stringify([this.scene3d.state(), this.stage && this.stage.selected,
      this.stage && this.stage.looked]);
    if (drawn === this.told) return;
    this.told = drawn;
    for (const listener of [...this.listeners]) listener();
  }

  /** The stage in line with `comment` (see the header): its arrows, rebuilt
   *  only when the marks changed, the lost ones told only when they changed;
   *  a focus not yet framed; and the cursor (`cursor`). */
  comments() {
    const { comment } = this.props;
    const marks = (comment && comment.marks) || [];
    const key = JSON.stringify(marks);
    if (key !== this.marked) {
      this.marked = key;
      const lost = JSON.stringify(this.stage.setMarks(marks));
      if (comment && lost !== this.lost) {
        this.lost = lost;
        comment.onLost(JSON.parse(lost));
      }
    }
    const focus = comment && comment.focus;
    if (focus && focus !== this.focused) {
      this.focused = focus;
      this.stage.framePart(focus.part);
      comment.onFocused();
    }
    this.cursor();
  }

  /** A crosshair while a left click places something: with the Comment tool
   *  armed here, or measuring. */
  cursor() {
    const { comment } = this.props;
    this.stage.renderer.domElement.style.cursor = (comment && comment.on) || this.stage.measuring ? 'crosshair' : '';
  }

  fetchModel() {
    const { url } = this.props;
    this.loading = true;
    this.failed = false;
    this.setState({ loading: true, error: '', received: 0, got: false });
    const count = meter((received) => {
      if (!this._gone) this.setState({ received });
    });
    // In or failed, the parent hears it before the model is built, and the full
    // bar is painted before the model is read.
    const model = fetchBody(url, count).then((buffer) => {
      if (!this._gone) {
        this.setState({ got: true });
        this.props.onFetched();
      }
      return painted().then(() => buffer);
    }, (error) => {
      if (!this._gone) this.props.onFetched();
      throw error;
    });
    Promise.all([loadThree(), model])
      .then(([lib, buffer]) => new lib.GLTFLoader().parseAsync(buffer, '').then((gltf) => [lib, gltf]))
      .then(([lib, gltf]) => {
        this.loading = false;
        if (this._gone || !this.host) {
          disposeModel(gltf.scene);
          return;
        }
        this.stage = new Stage(lib, this.host, gltf, {
          onSelect: (designator) => this.props.onSelect && this.props.onSelect(designator),
          onMenu: (designator, x, y) => this.props.onMenu && this.props.onMenu(designator, x, y),
          onNet: (net) => this.props.onNet && this.props.onNet(net),
          commenting: () => Boolean(this.props.comment && this.props.comment.on),
          onPoint: (place) => this.props.comment && this.props.comment.onPoint(place),
          onMarker: (id) => this.props.comment && this.props.comment.onMarker(id),
        });
        this.stage.setActive(Boolean(this.props.active));
        this.follow(this.props);
        this.setState({ loading: false });
        this.props.onTools(this.toolSets[0]);
      })
      .catch((error) => {
        this.loading = false;
        if (this._gone) return;
        this.failed = true;
        this.setState({ loading: false, error: `The 3D model did not load: ${error.message || error}` });
        this.tellInsets();
      });
  }

  render() {
    const { loading, error, received, got, copper, open, isolate, stacked, separation } = this.state;
    const { net } = this.props;
    const note = error ? <div style={css(NOTE)}>{error}</div> : loading && loadBar(received, this.props.bytes, got);
    return (
      <div style={css(SHELL)}>
        <div ref={this.setHost} style={css(HOLDER)} />
        {note}
        {copper && (
          <div data-panel="board3d" style={css(LAYER_PANEL)}>
            <div onClick={this.toggle} title={open ? 'Hide the copper panel' : 'Show the copper panel'}
                 style={css(LAYER_PANEL_HEAD)}>
              {CHEVRON(open)}
              <span style={css(FILL)}>Copper</span>
              {net && <span style={css(NET_LABEL)}>net</span>}
              {net && <span title={net} style={css(NET_NAME)}>{net}</span>}
              {net && <span data-clear title="Put the net out" style={css(NET_CLEAR)} onClick={this.onClear}>×</span>}
            </div>
            {open && (
              <div style={css(LAYER_PANEL_BODY)}>
                <div style={css(LAYER_PILLS)}>
                  <div data-isolate title={net ? 'Draw only the lit net\'s copper' : 'Click copper to light a net first'}
                       style={css(LAYER_PILL + (isolate ? `;${TAB_ON}` : '') + (net ? '' : PILL_OFF))}
                       onClick={this.onIsolate}>Isolate</div>
                </div>
                <div style={css(SEPARATION)}>
                  <label title="Pull the copper layers apart" style={css(SEPARATION_HEAD)}>
                    <input type="checkbox" data-stacked checked={stacked} onChange={this.onStacked}
                           style={css(CHECK)} />
                    Stackup separation
                    {stacked && <span style={css(SEPARATION_VALUE)}>{`${Math.round(separation * 100)}%`}</span>}
                  </label>
                  {stacked && (
                    <input type="range" min="0" max="1" step="0.01" value={separation} onChange={this.onSeparation}
                           title="How far apart the copper layers stand" style={css(SEPARATION_INPUT)} />
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
}
