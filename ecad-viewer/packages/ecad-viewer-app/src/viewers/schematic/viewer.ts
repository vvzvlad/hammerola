/*
    Copyright (c) 2023 Alethea Katherine Flowers.
    Published under the standard MIT License.
    Full text available at: https://opensource.org/licenses/MIT
*/

import { HighlightMotion } from "./highlight-motion";
import {
    LOCAL_TRACE_CHANNEL,
    NET_HIGHLIGHT_CHANNEL,
    NET_HIGHLIGHT_DIM,
    local_trace_scene,
    net_highlight_scene,
    type SchematicNetMembers,
    type SheetGeometry,
} from "./net-highlight";
import { pin_stem } from "./painters/pin";
import { traceable_uuid } from "../../ecad-viewer/net-tracking/net-graph";
import { BBox, Matrix3, Vec2 } from "../../base/math";
import { Color, Polygon, Polyline, Renderer } from "../../graphics";
import { Canvas2DRenderer } from "../../graphics/canvas2d";
import { NullRenderer } from "../../graphics/null-renderer";
import { type SchematicTheme } from "../../kicad";
import {
    HierarchicalSheetPin,
    item_hyperlink,
    KicadSch,
    Label,
    PinInstance,
    Property,
    SchematicInstanceContext,
    SchematicSheet,
    SchematicSymbol,
} from "../../kicad/schematic";
import { DocumentViewer } from "../base/document-viewer";
import {
    HierarchicalSheetPinClickEvent,
    KiCanvasProbeEvent,
    KiCanvasSelectEvent,
    select_modifiers,
    LabelClickEvent,
    LinkClickEvent,
} from "../base/events";
import { ViewerType } from "../base/viewer";
import { LayerNames, LayerSet } from "./layers";
import { SchematicPainter, sheet_body_bbox } from "./painter";
import { render_schematic_view } from "./schematic-view";
import { symbol_frames, type SymbolFrames } from "./symbol-frames";
import { apply_schematic_render_defaults } from "./render-state";
import type {
    EcadOverlayAnchor,
    ResolvedOverlayAnchor,
} from "../base/overlay-scene";
import { normalize_variant_name } from "../../kicanvas/project";

export function get_sch_bbox(
    theme: SchematicTheme,
    sch: KicadSch,
    instance_context?: SchematicInstanceContext,
): BBox {
    const gfx = new NullRenderer();
    apply_schematic_render_defaults(gfx, theme);
    const layerset = new LayerSet(theme);
    const painter = new SchematicPainter(
        gfx,
        layerset,
        theme,
        instance_context,
    );

    const layer_names = [
        LayerNames.symbol_foreground,
        LayerNames.symbol_background,
        LayerNames.symbol_pin,
        LayerNames.wire,
        LayerNames.label,
        LayerNames.junction,
        LayerNames.notes,
    ];

    const bboxes = [];

    for (const layer_name of layer_names) {
        const layer = layerset.by_name(layer_name)!;
        for (const it of sch.items()) layer.items.push(it);
        painter.paint_layer(layer);
        bboxes.push(layer.bbox);
    }

    return BBox.combine(bboxes);
}

export class SchematicViewer extends DocumentViewer<
    KicadSch,
    SchematicPainter,
    LayerSet,
    SchematicTheme
> {
    static InterActiveBBoxLineWidth = 0.265;

    #selected_frames: readonly BBox[] | null = null;
    #last_probe: PinInstance | null = null;
    // The bbox the overlay highlight was last built for. `find_item` hands
    // back one BBox instance per outlined thing: a recorded box straight out of
    // `layer.bboxes`, or a frame cached in `#frames` for the current paint
    // (a sheet, outlined by a fresh body box each time, is the exception).
    // DocumentPainter.paint_layer assigns a fresh Map of fresh BBoxes on every
    // paint and `#frames` is rebuilt with it, so identity is stable between
    // repaints and a repaint invalidates this for free.
    #last_hover_bbox: BBox | null = null;
    // The frames of every painted symbol, built for the interactive layer's
    // `bboxes` Map they were measured from.
    #frames: {
        bboxes: Map<unknown, BBox>;
        by_symbol: Map<SchematicSymbol, SymbolFrames>;
    } | null = null;
    #instance_context?: SchematicInstanceContext;

    /**
     * Explicitly requested variant; `undefined` follows the project's
     * `active_variant`, `null` is the default design.
     */
    #variant: string | null | undefined = undefined;

    get instance_context(): SchematicInstanceContext | undefined {
        return this.#instance_context;
    }

    /**
     * Select the design variant this viewer renders. `null`, the empty string
     * and the `< Default >` sentinel select the default design. Returns
     * whether the selection changed; an unknown name is still selected here
     * and resolves the base state (the public element validates names
     * against the catalog).
     */
    set_variant(name: string | null): boolean {
        const normalized = normalize_variant_name(name);
        // Compare against the selection this viewer applied itself, never
        // `get_variant()`: the element stores the new variant on the project
        // before calling here, so the getter -- which falls back to
        // `project.active_variant` -- already reports the new name and an
        // early return would leave the previously painted scene on screen.
        // BoardViewer compares its own field for the same reason.
        const applied =
            this.#variant !== undefined
                ? this.#variant
                : this.#instance_context?.variant;
        if (applied !== undefined && normalized === applied) return false;
        this.#variant = normalized;
        if (this.#instance_context) {
            this.#instance_context.variant = normalized;
        }
        if (this.document && this.painter) {
            this.paint();
            this.draw();
        }
        return true;
    }

    /** The variant this viewer renders; `null` is the default design. */
    get_variant(): string | null {
        if (this.#variant !== undefined) return this.#variant;
        return this.#instance_context?.active_variant ?? null;
    }

    public set_instance_context(context: SchematicInstanceContext): boolean {
        if (
            this.#instance_context?.document === context.document &&
            this.#instance_context.sheet_path === context.sheet_path &&
            this.#instance_context.active_variant === context.active_variant
        ) {
            return false;
        }
        this.#instance_context = context;
        if (this.#variant !== undefined) context.variant = this.#variant;
        return true;
    }

    protected override get scene_cache_context(): unknown {
        // A warm scene belongs to one (page, variant) pair; restoring a
        // default-design scene for a named variant would silently show the
        // wrong assembly state.
        return `${this.#instance_context?.sheet_path ?? ""}\u0000${this.get_variant() ?? ""}`;
    }

    get sch_name() {
        return this.document.filename;
    }

    override async load(src: KicadSch) {
        if (this.#instance_context?.document !== src) {
            const first_symbol = src.symbols.values().next().value;
            const first_instance_path = first_symbol?.instances
                .keys()
                .next().value;
            this.#instance_context = new SchematicInstanceContext(
                src,
                first_instance_path ?? (src.uuid ? `/${src.uuid}` : "/"),
            );
        }
        if (this.#variant !== undefined && this.#instance_context) {
            this.#instance_context.variant = this.#variant;
        }
        this.schematic_renderer.reset_scene_bbox();
        const context_changed =
            this.document === src &&
            this.painter?.instance_context?.sheet_path !==
                this.#instance_context?.sheet_path;
        if (context_changed) {
            await this.load_plain_document(src);
        } else {
            await super.load(src);
        }
    }

    /**
     * Render this sheet through another camera into `target`, a 2D canvas.
     * Used by insets; see schematic-view.ts.
     */
    public render_view(
        target: HTMLCanvasElement,
        camera: (css_w: number, css_h: number) => Matrix3,
    ): boolean {
        return render_schematic_view(this, target, camera);
    }

    /**
     * What is under the pointer, and the boxes to outline for it. A symbol is
     * picked within its frames (`symbol_frames`) instead of the layers' own
     * boxes for it, which are never picked: they are far larger than what is
     * drawn there, its field layer box spanning every field and its
     * interactive layer box the gaps too.
     * A field with a hyperlink is picked as itself, the one thing a click on
     * it follows.
     */
    find_item(pos: Vec2): {
        item: any;
        bbox: BBox | null;
        frames: readonly BBox[];
    } {
        for (const layer of this.layers.interactive_items_in_order()) {
            if (layer.name === LayerNames.symbol_field) {
                const hit = this.#symbol_hit(pos);
                if (hit) return hit;
            }
            for (const bbox of layer.query_point(pos)) {
                const item = bbox.context;
                if (!item || is_symbol_part(item)) continue;
                const selected = selection_box(item, bbox);
                return { item, bbox: selected, frames: [selected] };
            }
        }

        return { item: null, bbox: null, frames: [] };
    }

    /** The symbol or linked field whose frame holds `pos`, if any. */
    #symbol_hit(pos: Vec2) {
        const frames = [...this.#symbol_frames().values()];
        for (const f of frames) {
            const field = f.linked.find((l) => l.box.contains_point(pos));
            if (field)
                return {
                    item: field.property,
                    bbox: field.box,
                    frames: [field.box],
                };
        }
        for (const f of frames) {
            if (f.fields.some((field) => field.box.contains_point(pos)))
                return { item: f.symbol, bbox: f.main, frames: f.all };
        }
        for (const f of frames) {
            if (f.main.contains_point(pos))
                return { item: f.symbol, bbox: f.main, frames: f.all };
        }
        return null;
    }

    /** The frames of every painted symbol, measured once per paint. */
    #symbol_frames() {
        const bboxes = this.layers.by_name(LayerNames.interactive)!.bboxes;
        if (this.#frames?.bboxes !== bboxes) {
            const by_symbol = new Map<SchematicSymbol, SymbolFrames>();
            for (const symbol of this.schematic.symbols.values()) {
                const frames = symbol_frames(
                    this.layers,
                    symbol,
                    this.#unit_pins(symbol),
                );
                if (frames) by_symbol.set(symbol, frames);
            }
            this.#frames = { bboxes, by_symbol };
        }
        return this.#frames.by_symbol;
    }

    /** The frames a symbol is outlined with, by its uuid. */
    item_frames(uuid: string): readonly BBox[] | undefined {
        const symbol = this.schematic.symbols.get(uuid);
        return symbol && this.#symbol_frames().get(symbol)?.all;
    }

    #unit_pins(symbol: SchematicSymbol) {
        return this.#instance_context?.unit_pins(symbol) ?? symbol.unit_pins;
    }

    override on_click(pos: Vec2, event?: MouseEvent): void {
        const ct = this.find_item(pos);
        const modifiers = select_modifiers(event);
        // Shift-click asks the host to toggle the item's net in its
        // highlight set (issue #305); on empty canvas it is a no-op so it
        // never clears what the user is building up.
        if (modifiers?.shift && !ct.item) return;
        const operation = modifiers?.shift ? "toggle" : "replace";

        if (ct.item instanceof PinInstance && ct.item.number.trim()) {
            this.dispatchEvent(
                new KiCanvasProbeEvent({
                    phase: "activate",
                    source: "pin",
                    number: ct.item.number,
                    index: ct.item.index,
                    crossIndex: ct.item.cross_index,
                    ...this.#pin_identity(ct.item),
                }),
            );
        } else {
            this.dispatchEvent(new KiCanvasProbeEvent({ phase: "clear" }));
        }

        if (ct.item) {
            const it = ct.item;
            const link = item_hyperlink(it);
            // `select_at`, the host's hit test for a gesture of its own (a
            // right click), comes without a click event and selects the
            // text: only a click follows its link.
            if (link && event) {
                // A click on an embedded hyperlink follows the link instead
                // of selecting; the app element decides what "opens" means
                // (external URL vs. navigating to a project page).
                this.dispatchEvent(new LinkClickEvent(link));
                return;
            }
            this.dispatchEvent(
                new KiCanvasSelectEvent({
                    item: it,
                    previous: null,
                    intent: "select",
                    operation,
                    modifiers,
                }),
            );

            if (it instanceof Label) {
                if (it.uuid) {
                    const index = {
                        name: it.text,
                        uuid: it.uuid,
                    };

                    if (it instanceof HierarchicalSheetPin) {
                        this.dispatchEvent(
                            new HierarchicalSheetPinClickEvent(index),
                        );
                    } else {
                        this.dispatchEvent(new LabelClickEvent(index));
                    }
                }
            }
        } else {
            // Background click: emit an empty selection so the host can deselect,
            // matching the board viewer. Without this the schematic only cleared
            // its own paint and the host kept the stale selection.
            this.dispatchEvent(
                new KiCanvasSelectEvent({
                    item: null,
                    previous: null,
                    intent: "select",
                    operation,
                    modifiers,
                }),
            );
        }
        this.paint_selected(ct.frames);
    }
    override on_dblclick(pos: Vec2): void {
        const ct = this.find_item(pos);
        // A label, sheet entry or power symbol is the host's to trace (the
        // schematic plane draws its chain); a sheet entry before the
        // sheet symbol it sits on.
        if (traceable_uuid(ct.item)) {
            this.dispatchEvent(
                new KiCanvasSelectEvent({
                    item: ct.item,
                    previous: null,
                    intent: "trace",
                }),
            );
            return;
        }

        if (!ct.item) return;
        this.paint_selected(ct.frames);
        const uuid = (ct.item as { uuid?: string }).uuid;
        if (uuid) this.zoom_fit_item(uuid);
        this.dispatchEvent(
            new KiCanvasSelectEvent({
                item: ct.item,
                previous: null,
                intent: "crossprobe",
            }),
        );
    }

    protected override resolve_loaded(value: boolean) {
        super.resolve_loaded(value);

        if (value) {
            // A new sheet: its own pins, and a trace belongs to the sheet it
            // was drawn on.
            this.#pins_by_uuid = null;
            this.#local_trace = null;
            this.#traced_name = null;
            this.#paint_overlays(performance.now());
        }
    }

    /** The nets drawn over the schematic, on every sheet; see net-highlight.ts. */
    get highlighted_nets(): readonly SchematicNetMembers[] {
        return this.#highlighted_nets;
    }

    /**
     * Whether highlights and traces ease in and out. Off for headless scenes
     * (insets, the schematic plane), which are redrawn only when told.
     */
    set highlight_motion(on: boolean) {
        this.#highlight_motion.animate = on;
        this.#trace_motion.animate = on;
    }

    /**
     * Replace the highlighted nets. The sheet dims and each net's members on
     * the open sheet are lit over it; switching sheets keeps the set and
     * lights it on the new sheet. The change eases in or out, and a net that
     * joins swells briefly.
     */
    set_highlighted_nets(nets: readonly SchematicNetMembers[]) {
        const before = new Set(this.#highlighted_nets.map((net) => net.name));
        this.#highlighted_nets = [...nets];
        // While fading out, the last lit set stays drawn until it is dark.
        if (nets.length) this.#lit_nets = this.#highlighted_nets;
        this.#highlight_motion.retarget(
            nets.length > 0,
            nets.map((net) => net.name).filter((name) => !before.has(name)),
            performance.now(),
        );
        this.#animate_overlays();
    }

    /**
     * Join the open sheet's local labels named `name` with lines, or clear it
     * (null). Cleared when the sheet changes.
     */
    show_local_trace(name: string | null) {
        if (name) this.#traced_name = name;
        this.#local_trace = name;
        this.#trace_motion.retarget(!!name, [], performance.now());
        this.#animate_overlays();
    }

    get local_trace(): string | null {
        return this.#local_trace;
    }

    #highlighted_nets: SchematicNetMembers[] = [];
    /** What is drawn: the highlighted set, or the last one while it fades. */
    #lit_nets: SchematicNetMembers[] = [];
    #highlight_motion = new HighlightMotion();
    #local_trace: string | null = null;
    #traced_name: string | null = null;
    #trace_motion = new HighlightMotion();
    #overlay_frame: number | null = null;

    /** Paint the overlays now and keep painting while they move. */
    #animate_overlays() {
        const settled = this.#paint_overlays(performance.now());
        this.draw();
        if (settled || this.#overlay_frame !== null) return;
        const step = (now: number) => {
            this.#overlay_frame = null;
            if (this.disposables.isDisposed) return;
            const done = this.#paint_overlays(now);
            this.draw();
            if (!done) this.#overlay_frame = requestAnimationFrame(step);
        };
        this.#overlay_frame = requestAnimationFrame(step);
    }

    /** Paint both overlays as of `now`; true once nothing is moving. */
    #paint_overlays(now: number): boolean {
        if (!this.layers || !this.document) return true;
        const sheet: SheetGeometry = {
            bbox: (uuid) => this.schematic_renderer.get_item_bbox(uuid),
            pin_stem: (uuid) => this.#pin_stem(uuid),
        };

        const lit = this.#highlight_motion.sample(now);
        this.content_dim =
            lit.intensity > 0
                ? 1 - (1 - NET_HIGHLIGHT_DIM) * lit.intensity
                : null;
        if (lit.intensity > 0 && this.#lit_nets.length) {
            this.set_overlay_scene(
                net_highlight_scene(
                    this.#lit_nets,
                    this.#instance_context?.sheet_path ?? "",
                    this.document,
                    sheet,
                    lit,
                ),
                false,
            );
        } else {
            this.clear_overlay_scene(NET_HIGHLIGHT_CHANNEL);
            if (lit.settled) this.#lit_nets = [];
        }

        const traced = this.#trace_motion.sample(now);
        if (traced.intensity > 0 && this.#traced_name) {
            this.set_overlay_scene(
                local_trace_scene(
                    this.#traced_name,
                    this.document,
                    sheet,
                    traced.intensity,
                ),
                false,
            );
        } else {
            this.clear_overlay_scene(LOCAL_TRACE_CHANNEL);
            if (traced.settled) this.#traced_name = null;
        }
        return lit.settled && traced.settled;
    }

    /** The line of the pin `uuid` on this sheet, if it is one. */
    #pin_stem(uuid: string): [Vec2, Vec2] | undefined {
        this.#pins_by_uuid ??= this.#index_pins();
        const pin = this.#pins_by_uuid.get(uuid);
        return pin ? pin_stem(pin) : undefined;
    }

    #pins_by_uuid: Map<string, PinInstance> | null = null;

    #index_pins() {
        const pins = new Map<string, PinInstance>();
        for (const symbol of this.schematic.symbols.values())
            for (const pin of this.#unit_pins(symbol))
                if (pin.uuid) pins.set(pin.uuid, pin);
        return pins;
    }

    override on_hover(pos: Vec2): void {
        const it = this.find_item(pos);
        const layer = this.layers.overlay;

        this.#update_probe_hover(
            it.item instanceof PinInstance && it.item.number.trim()
                ? it.item
                : null,
        );

        // An embedded hyperlink advertises itself with a pointer cursor so
        // users can tell the text is interactive. This must run before the
        // rebuild guard below: the cursor tracks the item identity, and the
        // overlay layers only need rebuilding when the highlight changes.
        this.#update_link_cursor(it.item);

        // Moving the pointer within the same item -- or across empty sheet --
        // leaves the overlay exactly as it already is. Rebuilding it anyway
        // costs a full display-list replay per mousemove frame, which on a
        // large sheet is the whole schematic. The board viewer already guards
        // its hover this way; this is the same guard.
        if (it.bbox === this.#last_hover_bbox) return;
        this.#last_hover_bbox = it.bbox;

        layer.clear();

        if (it.frames.length) {
            const color = Color.cyan;
            this.renderer.start_layer(layer.name);

            for (const frame of it.frames) {
                this.renderer.line(
                    Polyline.from_BBox(
                        frame,
                        SchematicViewer.InterActiveBBoxLineWidth,
                        color,
                    ),
                );
            }

            layer.graphics = this.renderer.end_layer();

            layer.graphics.composite_operation = "source-over";
        }

        this.draw();
    }

    protected override on_pointer_leave(): void {
        this.#update_probe_hover(null);
        this.#last_hover_bbox = null;
        this.#update_link_cursor(null);
        this.layers.overlay.clear();
        this.draw();
    }

    #update_link_cursor(item: unknown) {
        const cursor = item_hyperlink(item) ? "pointer" : "";
        if (this.canvas.style.cursor !== cursor) {
            this.canvas.style.cursor = cursor;
        }
    }

    #update_probe_hover(next: PinInstance | null) {
        if (next === this.#last_probe) return;
        const previous = this.#last_probe;
        this.#last_probe = next;
        if (previous) {
            this.dispatchEvent(
                new KiCanvasProbeEvent({
                    phase: "leave",
                    source: "pin",
                    number: previous.number,
                    index: previous.index,
                    crossIndex: previous.cross_index,
                }),
            );
        }
        if (next) {
            this.dispatchEvent(
                new KiCanvasProbeEvent({
                    phase: "hover",
                    source: "pin",
                    number: next.number,
                    index: next.index,
                    crossIndex: next.cross_index,
                    ...this.#pin_identity(next),
                }),
            );
        }
    }

    /** Designator and painted centre of a pin, for cross-document insets. */
    #pin_identity(pin: PinInstance) {
        const box: BBox =
            this.layers.query_item_bboxes(pin).next().value ?? pin.bbox;
        return {
            reference:
                this.#instance_context?.reference(pin.parent) ??
                pin.parent.reference,
            anchor: { x: box.x + box.w / 2, y: box.y + box.h / 2 },
        };
    }

    /**
     * Where to draw a pin's cross-probe highlight.
     *
     * Measured from the painted geometry, which is also what picking searches.
     * A highlight that disagreed with picking would mark a pin the reader did
     * not point at, so the two read the same boxes by construction rather than
     * by two computations that have to be kept in step.
     */
    protected override probe_bounds(index: string): BBox[] {
        const matches: BBox[] = [];
        for (const symbol of this.schematic.symbols.values()) {
            for (const pin of this.#unit_pins(symbol)) {
                if (pin.index !== index) continue;
                const [painted] = this.layers.query_item_bboxes(pin);
                if (painted) matches.push(painted);
            }
        }
        return matches;
    }
    override type: ViewerType = ViewerType.SCHEMATIC;

    get schematic(): KicadSch {
        return this.document;
    }

    get schematic_renderer() {
        return this.renderer as Canvas2DRenderer;
    }

    protected override resolve_overlay_anchor(
        anchor: EcadOverlayAnchor,
    ): ResolvedOverlayAnchor | null {
        let uuid: string | undefined;
        if (anchor.kind === "source-item") {
            uuid = anchor.uuid;
        } else if (anchor.kind === "entity") {
            if (anchor.reference) {
                uuid = this.#instance_context?.find_symbol(
                    anchor.reference,
                )?.uuid;
            } else if (anchor.net) {
                for (const item of this.schematic.items()) {
                    if (item instanceof Label && item.text === anchor.net) {
                        uuid = item.uuid;
                        break;
                    }
                }
            }
        }
        if (!uuid) return null;
        const bounds = this.schematic_renderer.get_item_bbox(uuid);
        return bounds
            ? {
                  point:
                      anchor.kind === "source-item" && anchor.relativePoint
                          ? new Vec2(
                                bounds.x + bounds.w * anchor.relativePoint[0],
                                bounds.y + bounds.h * anchor.relativePoint[1],
                            )
                          : bounds.center,
                  bounds,
                  page: anchor.page ?? this.sch_name,
              }
            : null;
    }

    override create_renderer(canvas: HTMLCanvasElement): Renderer {
        const renderer = new Canvas2DRenderer(canvas);
        apply_schematic_render_defaults(renderer, this.theme);
        renderer.background_color = Color.gray;
        return renderer;
    }
    public override zoom_fit_top_item() {
        const layer_names = [
            LayerNames.symbol_foreground,
            LayerNames.symbol_background,
            LayerNames.symbol_pin,
            LayerNames.wire,
            LayerNames.label,
            LayerNames.junction,
            LayerNames.notes,
        ];

        const bboxes: BBox[] = [];
        for (const layer_name of layer_names) {
            const layer = this.layers.by_name(layer_name);
            if (layer && layer.bboxes.size > 0) {
                bboxes.push(layer.bbox);
            }
        }

        if (bboxes.length > 0) {
            this.viewport.camera.bbox = BBox.combine(bboxes).grow(10);
        } else if (!this.document.is_converted_from_ad) {
            this.viewport.camera.bbox = get_sch_bbox(
                this.theme,
                this.document,
                this.#instance_context,
            ).grow(10);
        } else {
            this.viewport.camera.bbox =
                this.schematic_renderer.scene_bbox.grow(10);
        }
        this.draw();
    }

    public zoom_fit_item(uuid: string) {
        const sheet = this.document?.sheets?.find((s) => s.uuid === uuid);
        const recorded = this.schematic_renderer.get_item_bbox(uuid);
        const bbox = sheet ? sheet_body_bbox(sheet) : recorded;
        if (bbox) {
            this.viewport.camera.bbox = bbox.grow(20);
            this.draw();
            this.paint_selected((!sheet && this.item_frames(uuid)) || [bbox]);
        }
    }

    public override set_active(active: boolean) {
        super.set_active(active);
        if (active && this.#selected_frames) {
            this.paint_selected(this.#selected_frames);
        }
    }

    protected override create_painter() {
        return new SchematicPainter(
            this.renderer,
            this.layers,
            this.theme,
            this.#instance_context,
        );
    }

    protected override create_layer_set() {
        return new LayerSet(this.theme);
    }

    protected paint_selected(selected: readonly BBox[] | null) {
        this.#selected_frames = selected;
        const layer = this.layers.selection_bg;

        layer.clear();

        if (selected?.length) {
            const color = new Color(0.1, 0.2, 1, 0.2);
            this.renderer.start_layer(layer.name);

            for (const frame of selected) {
                this.renderer.line(
                    Polyline.from_BBox(
                        frame,
                        SchematicViewer.InterActiveBBoxLineWidth,
                        color,
                    ),
                );

                this.renderer.polygon(Polygon.from_BBox(frame, color));
            }

            layer.graphics = this.renderer.end_layer();

            layer.graphics.composite_operation = "source-over";
        }

        this.draw();
    }

    public clear_selection() {
        this.paint_selected(null);
    }
}

/**
 * The box a selection outlines. A sheet is picked over its body grown by a
 * margin, so its edges and entries are easy to hit, but is outlined at its
 * own size, as KiCad does.
 */
function selection_box(item: unknown, recorded: BBox): BBox {
    return item instanceof SchematicSheet ? sheet_body_bbox(item) : recorded;
}

/**
 * A symbol, or one of its fields: picked through `symbol_frames`, never by
 * the box a layer recorded for it.
 */
function is_symbol_part(item: unknown): boolean {
    return (
        item instanceof SchematicSymbol ||
        (item instanceof Property && item.parent instanceof SchematicSymbol)
    );
}
