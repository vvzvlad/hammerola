/*
    The frames a selected or hovered schematic symbol is outlined with.

    One main frame holds the symbol's body, its pin names and numbers, and the
    fields lying close to them; every other visible field gets a small frame of
    its own. A field placed far from its symbol is thereby outlined where it
    stands, instead of stretching the symbol's frame over everything between.
    The frames are also what picking tests, so the outline shows what a click
    on the symbol hits.

    Everything here reads boxes the painter has already recorded.
*/

import { BBox } from "../../base/math";
import type { PinInstance, Property, SchematicSymbol } from "../../kicad/schematic";
import { LayerNames, type LayerSet } from "./layers";

/** A field whose box lies within the core grown by this (mm) joins the main frame. */
export const FIELD_REACH = 2.54;

/** Every frame is this much (mm) larger than what it holds. */
export const FRAME_PADDING = 0.5;

export interface SymbolFrames {
    symbol: SchematicSymbol;
    /** Body, pin names and numbers, and the fields close to them. */
    main: BBox;
    /** The fields outside the main frame, each with its own frame. */
    fields: { property: Property; box: BBox }[];
    /** Every field carrying a hyperlink, in or out of the main frame. */
    linked: { property: Property; box: BBox }[];
    /** The main frame, then the frames of the separate fields. */
    all: BBox[];
}

/**
 * The frames of `symbol` as painted into `layers`, `pins` being the pins of
 * the symbol's current unit. Null when nothing of it was painted.
 */
export function symbol_frames(
    layers: LayerSet,
    symbol: SchematicSymbol,
    pins: Iterable<PinInstance>,
): SymbolFrames | null {
    const recorded = (layer: LayerNames, item: unknown) =>
        layers.by_name(layer)?.bboxes.get(item);
    const present = (box: BBox | undefined): box is BBox => !!box;

    const fields: { property: Property; box: BBox }[] = [];
    for (const property of symbol.properties.values()) {
        const box = recorded(LayerNames.interactive, property);
        if (box?.valid) fields.push({ property, box });
    }

    let core = BBox.combine(
        [
            recorded(LayerNames.symbol_foreground, symbol),
            recorded(LayerNames.symbol_background, symbol),
            ...[...pins].map((pin) =>
                recorded(LayerNames.symbol_foreground, pin),
            ),
        ].filter(present),
    );

    const merged: BBox[] = [];
    const separate: { property: Property; box: BBox }[] = [];
    if (core.valid) {
        const reach = core.grow(FIELD_REACH);
        for (const field of fields) {
            if (reach.contains(field.box)) merged.push(field.box);
            else separate.push(field);
        }
    } else {
        core = BBox.combine(fields.map((field) => field.box));
    }
    if (!core.valid) return null;

    const main = BBox.combine([core, ...merged]).grow(FRAME_PADDING);
    const framed = (field: { property: Property; box: BBox }) => ({
        property: field.property,
        box: field.box.grow(FRAME_PADDING),
    });
    const frames = separate.map(framed);

    return {
        symbol,
        main,
        fields: frames,
        linked: fields.filter((f) => f.property.hyperlink).map(framed),
        all: [main, ...frames.map((f) => f.box)],
    };
}
