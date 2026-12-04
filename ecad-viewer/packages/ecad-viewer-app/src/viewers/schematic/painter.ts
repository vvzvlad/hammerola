/*
    Copyright (c) 2023 Alethea Katherine Flowers.
    Published under the standard MIT License.
    Full text available at: https://opensource.org/licenses/MIT
*/

import { Angle, BBox, Arc as MathArc, Matrix3, Vec2 } from "../../base/math";
import { BezierCurve } from "../../base/math";

import {
    Circle,
    Color,
    Polygon,
    Polyline,
    Renderer,
} from "../../graphics";
import { type SchematicTheme } from "../../kicad";
import * as schematic_items from "../../kicad/schematic";
import { TextAttributes } from "../../kicad/text";
import { LibText, SchField, SchText, StrokeFont } from "../../kicad/text";
import { dnp_marker_bbox, dnp_marker_color, paint_dnp_cross } from "./dnp";
import { LayerNames, LayerSet, ViewLayer } from "./layers";
import { SchematicMeasurer } from "./measure";
import { BaseSchematicPainter, SchematicItemPainter } from "./painters/base";
import {
    GlobalLabelPainter,
    HierarchicalLabelPainter,
    HierarchicalSheetPinPainter,
    NetLabelPainter,
} from "./painters/label";
import { PinPainter } from "./painters/pin";
import { LibSymbolPainter, SchematicSymbolPainter } from "./painters/symbol";
import {
    get_symbol_transform,
    type SymbolTransform,
} from "../../kicad/symbol-transform";

class RectanglePainter extends SchematicItemPainter {
    classes = [schematic_items.Rectangle];

    layers_for(item: schematic_items.Rectangle) {
        return [LayerNames.notes];
    }

    paint(layer: ViewLayer, r: schematic_items.Rectangle) {
        const pts = [
            r.start,
            new Vec2(r.end.x, r.start.y),
            r.end,
            new Vec2(r.start.x, r.end.y),
            r.start,
        ];

        this.#fill(layer, r, pts);
        this.#stroke(layer, r, pts);
    }

    #stroke(layer: ViewLayer, r: schematic_items.Rectangle, pts: Vec2[]) {
        const { width, color, dashes } = this.determine_stroke(layer, r);

        if (!width || !color) {
            return;
        }

        this.stroke_polyline(pts, width, color, dashes);
    }

    #fill(layer: ViewLayer, r: schematic_items.Rectangle, pts: Vec2[]) {
        const color = this.determine_fill(layer, r);

        if (!color) {
            return;
        }

        this.gfx.polygon(new Polygon(pts, color));
    }
}

class PolylinePainter extends SchematicItemPainter {
    classes = [schematic_items.Polyline];

    layers_for(item: schematic_items.Polyline) {
        return [LayerNames.notes];
    }

    paint(layer: ViewLayer, pl: schematic_items.Polyline) {
        this.#fill(layer, pl);
        this.#stroke(layer, pl);
    }

    #stroke(layer: ViewLayer, pl: schematic_items.Polyline) {
        const { width, color, dashes } = this.determine_stroke(layer, pl);

        if (!width || !color) {
            return;
        }

        this.stroke_polyline(pl.pts, width, color, dashes);
    }

    #fill(layer: ViewLayer, pl: schematic_items.Polyline) {
        const color = this.determine_fill(layer, pl);

        if (!color) {
            return;
        }

        this.gfx.polygon(new Polygon(pl.pts, color));
    }
}

class WirePainter extends SchematicItemPainter {
    classes = [schematic_items.Wire];

    layers_for(item: schematic_items.Wire) {
        return [LayerNames.wire, LayerNames.interactive];
    }

    paint(layer: ViewLayer, w: schematic_items.Wire) {
        this.gfx.line(
            new Polyline(w.pts, this.gfx.state.stroke_width, this.theme.wire),
        );
    }
}

class BusPainter extends SchematicItemPainter {
    classes = [schematic_items.Bus];

    layers_for(item: schematic_items.Bus) {
        return [LayerNames.wire, LayerNames.interactive];
    }

    paint(layer: ViewLayer, w: schematic_items.Bus) {
        this.gfx.line(
            new Polyline(
                w.pts,
                schematic_items.DefaultValues.bus_width,
                this.theme.bus,
            ),
        );
    }
}

class BusEntryPainter extends SchematicItemPainter {
    classes = [schematic_items.BusEntry];

    layers_for(item: schematic_items.BusEntry) {
        return [LayerNames.junction, LayerNames.interactive];
    }

    paint(layer: ViewLayer, be: schematic_items.BusEntry) {
        this.gfx.line(
            new Polyline(
                [be.at.position, be.at.position.add(be.size)],
                schematic_items.DefaultValues.wire_width,
                this.theme.wire,
            ),
        );
    }
}

class CirclePainter extends SchematicItemPainter {
    classes = [schematic_items.Circle];

    layers_for(item: schematic_items.Circle) {
        return [LayerNames.notes];
    }

    paint(layer: ViewLayer, c: schematic_items.Circle) {
        this.#fill(layer, c);
        this.#stroke(layer, c);
    }

    #stroke(layer: ViewLayer, c: schematic_items.Circle) {
        const { width, color, dashes } = this.determine_stroke(layer, c);

        if (!width || !color) {
            return;
        }

        this.stroke_arc(
            c.center,
            c.radius,
            new Angle(0),
            new Angle(Math.PI * 2),
            width,
            color,
            dashes,
        );
    }

    #fill(layer: ViewLayer, c: schematic_items.Circle) {
        const color = this.determine_fill(layer, c);

        if (!color) {
            return;
        }

        this.gfx.circle(new Circle(c.center, c.radius, color));
    }
}

class ArcPainter extends SchematicItemPainter {
    classes = [schematic_items.Arc];

    layers_for(item: schematic_items.Arc) {
        return [LayerNames.notes];
    }

    paint(layer: ViewLayer, a: schematic_items.Arc) {
        const arc = MathArc.from_three_points(
            a.start,
            a.mid,
            a.end,
            a.stroke?.width,
        );

        this.#fill(layer, a, arc);
        this.#stroke(layer, a, arc);
    }

    #stroke(layer: ViewLayer, a: schematic_items.Arc, arc: MathArc) {
        const { width, color, dashes } = this.determine_stroke(layer, a);

        if (!width || !color) {
            return;
        }

        this.stroke_arc(
            arc.center,
            arc.radius,
            arc.start_angle,
            arc.end_angle,
            width,
            color,
            dashes,
        );
    }

    #fill(layer: ViewLayer, a: schematic_items.Arc, arc: MathArc) {
        const color = this.determine_fill(layer, a);

        if (!color) {
            return;
        }

        this.gfx.polygon(new Polygon(arc.to_polygon(), color));
    }
}

class BezierPainter extends SchematicItemPainter {
    classes = [schematic_items.Bezier];

    layers_for(item: schematic_items.Bezier) {
        return [LayerNames.notes];
    }

    paint(layer: ViewLayer, b: schematic_items.Bezier) {
        // Assume b.pts is an array of Vec2 control points for the Bezier curve
        if (!b.pts || b.pts.length < 4) {
            return;
        }

        this.#fill(layer, b);
        this.#stroke(layer, b);
    }

    #stroke(layer: ViewLayer, b: schematic_items.Bezier) {
        const { width, color, dashes } = this.determine_stroke(layer, b);

        if (!width || !color) {
            return;
        }

        // Draw the Bezier curve as a polyline approximation
        const curve = new BezierCurve(b.pts);
        const polyline = curve.toPolyline(32); // 32 segments for smoothness
        this.stroke_polyline(polyline, width, color, dashes, true);
    }

    #fill(layer: ViewLayer, b: schematic_items.Bezier) {
        const color = this.determine_fill(layer, b);

        if (!color) {
            return;
        }

        // Fill the Bezier curve as a closed polygon if appropriate
        const curve = new BezierCurve(b.pts);
        const polyline = curve.toPolyline(32);
        this.gfx.polygon(new Polygon(polyline, color));
    }
}
class JunctionPainter extends SchematicItemPainter {
    classes = [schematic_items.Junction];

    layers_for(item: schematic_items.Junction) {
        return [LayerNames.junction, LayerNames.interactive];
    }

    paint(layer: ViewLayer, j: schematic_items.Junction) {
        const color = this.theme.junction;
        this.gfx.circle(
            new Circle(j.at.position, (j.diameter || 1) / 2, color),
        );
    }
}

class NoConnectPainter extends SchematicItemPainter {
    classes = [schematic_items.NoConnect];

    layers_for(item: schematic_items.NoConnect) {
        return [LayerNames.junction, LayerNames.interactive];
    }

    paint(layer: ViewLayer, nc: schematic_items.NoConnect): void {
        const color = this.theme.no_connect;
        const width = schematic_items.DefaultValues.line_width;
        const size = schematic_items.DefaultValues.noconnect_size / 2;

        this.gfx.state.push();
        this.gfx.state.matrix.translate_self(
            nc.at.position.x,
            nc.at.position.y,
        );

        this.gfx.line(
            new Polyline(
                [new Vec2(-size, -size), new Vec2(size, size)],
                width,
                color,
            ),
        );

        this.gfx.line(
            new Polyline(
                [new Vec2(size, -size), new Vec2(-size, size)],
                width,
                color,
            ),
        );

        this.gfx.state.pop();
    }
}

class TextPainter extends SchematicItemPainter {
    classes = [schematic_items.Text];

    layers_for(item: schematic_items.Text) {
        // A hyperlinked text is a click target, so it needs a bbox on the
        // interactive layer for picking, just like wires and symbol fields.
        return item.hyperlink
            ? [LayerNames.notes, LayerNames.interactive]
            : [LayerNames.notes];
    }

    paint(layer: ViewLayer, t: schematic_items.Text) {
        if (t.effects.hide || !t.text) {
            return;
        }

        const schtext = new SchText(
            this.view_painter.active_instance_context?.shown_text(t) ??
                t.shown_text,
        );

        schtext.apply_at(t.at);
        schtext.apply_effects(t.effects);

        const font_color = t.effects.font.color;
        if (font_color.is_transparent_black) {
            // The color was not specified.
            const text_color = this.theme.note;
            schtext.attributes.color = this.dim_if_needed(text_color);
        } else {
            schtext.attributes.color = this.dim_if_needed(font_color);
        }

        this.gfx.state.push();
        StrokeFont.default().draw(
            this.gfx,
            schtext.shown_text,
            schtext.text_pos,
            schtext.attributes,
        );
        this.gfx.state.pop();
    }
}

class ImagePainter extends SchematicItemPainter {
    classes = [schematic_items.Image];

    layers_for(item: schematic_items.Image) {
        return [LayerNames.bitmap];
    }

    paint(layer: ViewLayer, t: schematic_items.Image) {
        const img = t.img;
        if (!img.complete) throw new Error("Image not ready");
        this.gfx.state.push();
        this.gfx.image(
            img,
            t.at.position.x,
            t.at.position.y,
            t.scale,
            t.ppi ?? undefined,
        );
        this.gfx.state.pop();
    }
}

class PropertyPainter extends SchematicItemPainter {
    classes = [schematic_items.Property];

    layers_for(_item: schematic_items.Property) {
        // A symbol field is painted on its own only to measure its box for
        // the symbol's frames (see SchematicPainter.items_for and
        // symbol-frames.ts), so it only needs the invisible interactive
        // layer. Its text is drawn nested through the symbol on the field
        // layer, where the symbol's painter has the symbol's placement and
        // context at hand.
        return [LayerNames.interactive];
    }
    paint(layer: ViewLayer, p: schematic_items.Property) {
        // KiCad stores property visibility on the property itself.  The text
        // effects object has its own hide flag for other text primitives, but
        // checking only that flag makes hidden symbol fields (notably #PWR
        // references) visible. An empty field showing its name still has
        // text to draw (SCH_FIELD::GetShownText).
        if (p.hide || p.effects.hide || (!p.text && !p.show_name)) {
            return;
        }

        let color = this.theme.fields;
        if (p.parent instanceof schematic_items.SchematicSheet) {
            color = this.theme.sheet_fields;
        }

        const font_color = p.effects.font.color;
        if (font_color.is_transparent_black) {
            // The color was not specified.
            switch (p.name) {
                case "Reference":
                    color = this.theme.reference;
                    break;
                case "Value":
                    color = this.theme.value;
                    break;
                case "Sheet name":
                    color = this.theme.sheet_name;
                    break;
                case "Sheet file":
                    color = this.theme.sheet_filename;
                    break;
            }

            color = this.dim_if_needed(color);
        } else {
            color = this.dim_if_needed(font_color);
        }

        const parent = p.parent as schematic_items.SchematicSymbol;
        // Painted through its symbol, the symbol's painter has set the
        // current symbol; painted on its own to be measured, the field sets
        // the same state for its owning symbol, so the shown text, the unit
        // suffix and the placement match the nested paint.
        const standalone =
            !this.view_painter.current_symbol &&
            parent instanceof schematic_items.SchematicSymbol;
        if (standalone) {
            this.view_painter.current_symbol = parent;
            this.view_painter.current_instance_context =
                this.view_painter.context_for_symbol(parent);
            this.view_painter.current_symbol_transform =
                get_symbol_transform(parent);
        }
        try {
            this.#paint_field(layer, p, parent, color);
        } finally {
            if (standalone) {
                this.view_painter.current_symbol = undefined;
                this.view_painter.current_instance_context = undefined;
                this.view_painter.current_symbol_transform = undefined;
            }
        }
    }

    #paint_field(
        layer: ViewLayer,
        p: schematic_items.Property,
        parent: schematic_items.SchematicSymbol,
        color: Color,
    ) {
        const matrix =
            this.view_painter.current_symbol_transform?.matrix ??
            Matrix3.identity();

        let text =
            this.view_painter.active_instance_context?.shown_property_text(p) ??
            p.shown_text;

        if (
            p.name == "Reference" &&
            (this.view_painter.active_instance_context?.unit(parent) ??
                parent.unit)
        ) {
            text +=
                this.view_painter.active_instance_context?.unit_suffix(
                    parent,
                ) ?? parent.unit_suffix;
        }
        // SCH_FIELD::GetShownText: "Name: text" for a field that shows its
        // name, otherwise "File: text" for a sheet's file name.
        if (p.show_name) text = `${p.name}: ${text}`;
        else if (p.name == "Sheetfile") text = `File: ${text}`;

        const schfield = new SchField(text, {
            position: parent.at.position.multiply(10000),
            transform: matrix,
            is_symbol: parent instanceof schematic_items.SchematicSymbol,
        });

        schfield.apply_effects(p.effects);
        schfield.attributes.angle = Angle.from_degrees(p.at.rotation);

        // Position is tricky. KiCAD's parser calls into SCH_FIELD::SetPosition
        // when parsing which sets the position relative to the parent transform
        // but KiCanvas doesn't do any of that. So we have to do that transform
        // here.
        let rel_position = p.at.position
            .multiply(10000)
            .sub(schfield.parent!.position);
        rel_position = matrix.inverse().transform(rel_position);
        rel_position = rel_position.add(schfield.parent!.position);

        schfield.text_pos = rel_position;

        const orient = schfield.draw_rotation;
        const bbox = schfield.bounding_box;
        const pos = bbox.center;

        schfield.attributes.angle = orient;
        schfield.attributes.h_align = "center";
        schfield.attributes.v_align = "center";
        schfield.attributes.stroke_width =
            schfield.get_effective_text_thickness(
                schematic_items.DefaultValues.line_width * 10000,
            );
        schfield.attributes.color = color;

        const bbox_pts = Matrix3.scaling(0.0001, 0.0001).transform_all([
            bbox.top_left,
            bbox.top_right,
            bbox.bottom_right,
            bbox.bottom_left,
            bbox.top_left,
        ]);

        if (layer.name == LayerNames.interactive) {
            // drawing text is expensive, just draw the bbox for the interactive layer.
            this.gfx.line(new Polyline(Array.from(bbox_pts), 0.1, Color.white));
        } else {
            this.gfx.state.push();
            StrokeFont.default().draw(
                this.gfx,
                schfield.shown_text,
                pos,
                schfield.attributes,
            );
            this.gfx.state.pop();
        }
    }
}

class LibTextPainter extends SchematicItemPainter {
    classes = [schematic_items.LibText];

    layers_for(item: schematic_items.LibText) {
        // Same rule as TextPainter: a hyperlinked text is clickable.
        return item.hyperlink
            ? [LayerNames.symbol_foreground, LayerNames.interactive]
            : [LayerNames.symbol_foreground];
    }

    paint(layer: ViewLayer, lt: schematic_items.LibText) {
        if (lt.effects.hide || !lt.text) {
            return;
        }

        const current_symbol_transform =
            this.view_painter.current_symbol_transform!;

        const libtext = new LibText(
            this.view_painter.active_instance_context?.shown_text(
                lt,
                this.view_painter.current_symbol,
            ) ?? lt.shown_text,
        );

        libtext.apply_effects(lt.effects);
        libtext.apply_at(lt.at);
        libtext.apply_symbol_transformations(current_symbol_transform);

        libtext.attributes.color = this.dim_if_needed(
            this.theme.component_outline,
        );

        // This gets the absolute world coordinates where the text should
        // be drawn.
        const pos = libtext.world_pos;

        // world_pos already applies v_align, so set it to center to draw
        // the text in the right spot.
        // Note: I'm not sure why it doesn't clear h_align like SchField
        // does.
        libtext.attributes.v_align = "center";

        this.gfx.state.push();
        this.gfx.state.matrix = Matrix3.identity();

        StrokeFont.default().draw(
            this.gfx,
            libtext.shown_text,
            pos,
            libtext.attributes,
        );

        // this.paint_debug(bbox);

        this.gfx.state.pop();
    }

    paint_debug(bbox: BBox) {
        this.gfx.line(
            Polyline.from_BBox(
                bbox.scale(1 / 10000),
                0.127,
                new Color(0, 0, 1, 1),
            ),
        );

        this.gfx.circle(
            new Circle(
                bbox.center.multiply(1 / 10000),
                0.2,
                new Color(0, 1, 0, 1),
            ),
        );
    }
}

class PaperPainter extends SchematicItemPainter {
    override classes = [BBox];
    layers_for(item: schematic_items.SchematicSheet) {
        return [LayerNames.drawing_sheet_bg];
    }

    paint(layer: ViewLayer, ss: BBox) {
        if (layer.name == LayerNames.drawing_sheet_bg) {
            this.gfx.polygon(Polygon.from_BBox(ss, Color.white));
        }
    }
}

class SchematicSheetPainter extends SchematicItemPainter {
    classes = [schematic_items.SchematicSheet];

    layers_for(item: schematic_items.SchematicSheet) {
        const layers = [
            LayerNames.interactive,
            LayerNames.sheet,
            LayerNames.symbol_foreground,
            LayerNames.symbol_background,
            LayerNames.symbol_field,
        ];

        // Sheet DNP is the effective (folded) flag under the active variant;
        // the base flag is only the fallback without a project context.
        const dnp =
            this.view_painter.active_instance_context?.sheet_dnp(item) ??
            item.dnp;
        if (dnp) {
            layers.push(LayerNames.marks);
        }

        return layers;
    }

    paint(layer: ViewLayer, ss: schematic_items.SchematicSheet) {
        // Publishing the sheet lets `is_dimmed` desaturate the box and every
        // field painted underneath it, the way KiCad hands a sheet's DNP state
        // down to its children.
        this.view_painter.current_sheet = ss;

        try {
            this.#paint(layer, ss);
        } finally {
            this.view_painter.current_sheet = undefined;
        }
    }

    #paint(layer: ViewLayer, ss: schematic_items.SchematicSheet) {
        const outline_color = this.dim_if_needed(this.theme.sheet);
        const fill_color = this.dim_if_needed(this.theme.sheet_background);
        const bbox = sheet_body_bbox(ss);

        if (layer.name == LayerNames.interactive) {
            this.gfx.polygon(Polygon.from_BBox(bbox.grow(3), fill_color));
        }

        if (layer.name == LayerNames.symbol_background) {
            this.gfx.polygon(Polygon.from_BBox(bbox, fill_color));
        }

        if (layer.name == LayerNames.symbol_foreground) {
            this.gfx.line(
                Polyline.from_BBox(
                    bbox,
                    this.gfx.state.stroke_width,
                    outline_color,
                ),
            );
        }

        if (layer.name == LayerNames.symbol_field) {
            for (const property of ss.properties.values()) {
                this.view_painter.paint_item(layer, property);
            }
        }

        if (
            (this.view_painter.active_instance_context?.sheet_dnp(ss) ??
                ss.dnp) &&
            layer.name == LayerNames.marks
        ) {
            paint_dnp_cross(
                this.gfx,
                dnp_marker_bbox(bbox, measure_sheet_bbox(this.theme, ss)),
                dnp_marker_color(this.theme),
            );
        }
    }
}

/** The sheet rectangle alone — KiCad's SCH_SHEET::GetBodyBoundingBox. */
export function sheet_body_bbox(ss: schematic_items.SchematicSheet): BBox {
    return new BBox(ss.at.position.x, ss.at.position.y, ss.size.x, ss.size.y);
}

/**
 * The sheet rectangle plus everything hung off it — sheet pins and visible
 * fields. KiCad's SCH_SHEET::GetBoundingBox; the DNP marker sizes its margins
 * from how far this overhangs the body.
 */
function measure_sheet_bbox(
    theme: SchematicTheme,
    ss: schematic_items.SchematicSheet,
): BBox {
    const measurer = new SchematicMeasurer(theme);

    return BBox.combine([
        sheet_body_bbox(ss),
        measurer.measure(LayerNames.label, ss.hierarchicalSheetPins),
        measurer.measure(LayerNames.symbol_field, [...ss.properties.values()]),
    ]);
}

class TablePainter extends SchematicItemPainter {
    classes = [schematic_items.Table];

    layers_for(item: schematic_items.Table) {
        return [LayerNames.notes];
    }

    paint(layer: ViewLayer, table: schematic_items.Table) {
        const strokeColor = table.border?.stroke?.color
            ? new Color(
                  table.border.stroke.color.r,
                  table.border.stroke.color.g,
                  table.border.stroke.color.b,
                  table.border.stroke.color.a,
              )
            : this.theme.note;
        const strokeWidth =
            table.border?.stroke?.width && table.border.stroke.width > 0
                ? table.border.stroke.width
                : 0.1;

        if (table.border?.external) {
            const bbox = table.bbox;
            this.gfx.line(Polyline.from_BBox(bbox, strokeWidth, strokeColor));
        }

        if (table.separators?.rows || table.separators?.cols) {
            const sepStrokeColor = table.separators.stroke?.color
                ? new Color(
                      table.separators.stroke.color.r,
                      table.separators.stroke.color.g,
                      table.separators.stroke.color.b,
                      table.separators.stroke.color.a,
                  )
                : strokeColor;
            const sepStrokeWidth =
                table.separators.stroke?.width &&
                table.separators.stroke.width > 0
                    ? table.separators.stroke.width
                    : strokeWidth;

            if (table.separators.cols && table.column_widths.length > 0) {
                const bbox = table.bbox;
                let x = bbox.x;
                for (const width of table.column_widths) {
                    x += width;
                    this.gfx.line(
                        new Polyline(
                            [new Vec2(x, bbox.y), new Vec2(x, bbox.y2)],
                            sepStrokeWidth,
                            sepStrokeColor,
                        ),
                    );
                }
            }

            if (table.separators.rows && table.row_heights.length > 0) {
                const bbox = table.bbox;
                let y = bbox.y;
                for (const height of table.row_heights) {
                    y += height;
                    this.gfx.line(
                        new Polyline(
                            [new Vec2(bbox.x, y), new Vec2(bbox.x2, y)],
                            sepStrokeWidth,
                            sepStrokeColor,
                        ),
                    );
                }
            }
        }

        for (const cell of table.cells) {
            const cellBbox = cell.bbox;

            if (cell.stroke) {
                const cellStrokeColor = cell.stroke.color
                    ? new Color(
                          cell.stroke.color.r,
                          cell.stroke.color.g,
                          cell.stroke.color.b,
                          cell.stroke.color.a,
                      )
                    : strokeColor;
                const cellStrokeWidth =
                    cell.stroke.width && cell.stroke.width > 0
                        ? cell.stroke.width
                        : strokeWidth;
                this.gfx.line(
                    Polyline.from_BBox(
                        cellBbox,
                        cellStrokeWidth,
                        cellStrokeColor,
                    ),
                );
            }

            if (cell.fill && cell.fill.type !== "none") {
                const fillColor = cell.fill.color
                    ? new Color(
                          cell.fill.color.r,
                          cell.fill.color.g,
                          cell.fill.color.b,
                          cell.fill.color.a,
                      )
                    : this.theme.note;
                this.gfx.polygon(Polygon.from_BBox(cellBbox, fillColor));
            }

            if (cell.text && cell.text.trim()) {
                const attrs = new TextAttributes();
                attrs.size = new Vec2(1.27 * 10000, 1.27 * 10000);
                attrs.stroke_width = 0.15 * 10000;
                attrs.color = strokeColor;
                attrs.h_align = "left";
                attrs.v_align = "top";

                const textX = (cellBbox.x + cell.margins.x) * 10000;
                const textY = (cellBbox.y + cell.margins.y) * 10000;

                this.gfx.state.push();
                StrokeFont.default().draw(
                    this.gfx,
                    cell.text,
                    new Vec2(textX, textY),
                    attrs,
                );
                this.gfx.state.pop();
            }
        }
    }
}

export class SchematicPainter extends BaseSchematicPainter {
    override theme: SchematicTheme;

    pin_transform: Map<schematic_items.PinInstance, SymbolTransform> =
        new Map();

    protected override *items_for(document: {
        items(): Generator<unknown, void, void>;
    }): Generator<unknown, void, void> {
        if (document instanceof schematic_items.KicadSch) {
            yield* document.items(
                this.diff_presentation?.schematicContexts?.get(document) ??
                    this.instance_context,
            );
        } else {
            yield* document.items();
            return;
        }

        // Every visible symbol field is painted once more on its own, to
        // record its box for the symbol's frames (symbol-frames.ts): the box
        // of the symbol's nested field painting merges all fields into one.
        // A hidden field has nothing to measure.
        for (const symbol of document.symbols.values()) {
            for (const property of symbol.properties.values()) {
                if (!property.hide) yield property;
            }
        }
    }

    constructor(
        gfx: Renderer,
        layers: LayerSet,
        theme: SchematicTheme,
        instance_context?: schematic_items.SchematicInstanceContext,
    ) {
        super(gfx, layers, theme);
        this.theme = theme;
        this.instance_context = instance_context;
        this.painter_list = [
            new RectanglePainter(this, gfx),
            new PolylinePainter(this, gfx),
            new WirePainter(this, gfx),
            new BusPainter(this, gfx),
            new BusEntryPainter(this, gfx),
            new CirclePainter(this, gfx),
            new ArcPainter(this, gfx),
            new JunctionPainter(this, gfx),
            new NoConnectPainter(this, gfx),
            new TextPainter(this, gfx),
            new LibTextPainter(this, gfx),
            new PinPainter(this, gfx),
            new LibSymbolPainter(this, gfx),
            new PropertyPainter(this, gfx),
            new SchematicSymbolPainter(this, gfx),
            new NetLabelPainter(this, gfx),
            new GlobalLabelPainter(this, gfx),
            new HierarchicalLabelPainter(this, gfx),
            new HierarchicalSheetPinPainter(this, gfx),
            new SchematicSheetPainter(this, gfx),
            new ImagePainter(this, gfx),
            new TablePainter(this, gfx),
            new PaperPainter(this, gfx),
            new BezierPainter(this, gfx),
        ];
    }
}
