/*
    An animated pan of a 2D camera that keeps its zoom.

    A host that shows an item picked in its other half does not refit: the
    reader keeps the scale they chose, and the camera glides to the item so the
    old and the new place can be told apart. Every viewer that does it goes
    through `glide_camera`.
*/

import type { BBox, Camera2, Vec2 } from "./math";

export const GLIDE_MS = 400;

const ease_in_out = (t: number) =>
    t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/** The glide each camera has running: its pending frame and where it ends. */
const running = new WeakMap<Camera2, { frame: number; to: Vec2 }>();

/**
 * Where to glide for an item made of `pieces` whose bounds are `whole`. The
 * zoom stays, so when `whole` fits the unobscured viewport it is its centre;
 * when it does not, that centre may hold none of the item (an L-shaped
 * track), so it is the centre of the piece nearest to what the reader is now
 * looking at.
 */
export function glide_target(
    whole: BBox,
    pieces: readonly BBox[],
    camera: Camera2,
): Vec2 {
    const size = camera.fit_viewport_size;
    if (
        whole.w * camera.zoom <= size.x &&
        whole.h * camera.zoom <= size.y
    ) {
        return whole.center;
    }
    const view = camera.point_at_middle();
    let nearest = whole;
    let best = Infinity;
    for (const piece of pieces) {
        const dx = Math.max(piece.x - view.x, 0, view.x - piece.x2);
        const dy = Math.max(piece.y - view.y, 0, view.y - piece.y2);
        const distance = Math.hypot(dx, dy);
        if (distance < best) {
            best = distance;
            nearest = piece;
        }
    }
    return nearest.center;
}

/**
 * Move the centre of `camera` over `GLIDE_MS` so that the world point `at`
 * ends in the middle of the unobscured viewport (`Camera2.center_for`); the
 * zoom stays. `draw` runs on every frame, `done` once after the last. A glide
 * begun on a camera that is still gliding replaces that one, unless it goes to
 * the same place to within half a screen pixel: that one runs on, so a pick
 * sent twice does not restart the motion from a standstill.
 */
export function glide_camera(
    camera: Camera2,
    at: Vec2,
    draw: () => void,
    done?: () => void,
) {
    const to = camera.center_for(at);
    const current = running.get(camera);
    if (current) {
        if (
            Math.abs(to.x - current.to.x) * camera.zoom < 0.5 &&
            Math.abs(to.y - current.to.y) * camera.zoom < 0.5
        ) {
            return;
        }
        cancelAnimationFrame(current.frame);
    }

    const from = camera.center.copy();
    const start = performance.now();

    const step = (now: number) => {
        const t = Math.min(1, (now - start) / GLIDE_MS);
        const eased = ease_in_out(t);
        camera.center.set(
            from.x + (to.x - from.x) * eased,
            from.y + (to.y - from.y) * eased,
        );
        draw();
        if (t < 1) {
            running.set(camera, { frame: requestAnimationFrame(step), to });
        } else {
            running.delete(camera);
            done?.();
        }
    };
    running.set(camera, { frame: requestAnimationFrame(step), to });
}
