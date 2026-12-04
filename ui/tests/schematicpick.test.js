// The frames outlined for a part of a schematic under the pointer, on a click
// and on hover (SchematicViewer.find_item in
// ecad-viewer/packages/ecad-viewer-app/src/viewers/schematic/viewer.ts). The
// sheet is a synthetic s-expression read by the viewer's own parser and painted
// by its own painter into a renderer that draws nothing, so the boxes are the
// ones the viewer records; how the outline looks is checked in a browser.

import { SchematicParser } from 'kicad-parser'
import { describe, expect, it, vi } from 'vitest'

import { Vec2 } from '../../ecad-viewer/packages/ecad-viewer-app/src/base/math/index.ts'
import { NullRenderer } from '../../ecad-viewer/packages/ecad-viewer-app/src/graphics/null-renderer.ts'
import { KicadSch } from '../../ecad-viewer/packages/ecad-viewer-app/src/kicad/index.ts'
import themes from '../../ecad-viewer/packages/ecad-viewer-app/src/kicanvas/themes/index.ts'
import { LayerNames, LayerSet } from '../../ecad-viewer/packages/ecad-viewer-app/src/viewers/schematic/layers.ts'
import { SchematicPainter } from '../../ecad-viewer/packages/ecad-viewer-app/src/viewers/schematic/painter.ts'
import { apply_schematic_render_defaults } from '../../ecad-viewer/packages/ecad-viewer-app/src/viewers/schematic/render-state.ts'
import { SchematicViewer } from '../../ecad-viewer/packages/ecad-viewer-app/src/viewers/schematic/viewer.ts'

// viewer.ts takes one helper from the project loader, which pulls in the
// parser workers (`comlink`, which ui/ does not install).
vi.mock('../../ecad-viewer/packages/ecad-viewer-app/src/kicanvas/project.ts', () => ({
  normalize_variant_name: (name) => name,
}))

const effects = '(effects (font (size 1.27 1.27)))'

const linked = '(effects (font (size 1.27 1.27)) (href "https://example.com/l7.pdf"))'
const hidden = '(effects (font (size 1.27 1.27)) hide)'

// An inductor L5 at (100, 100): a 5.08 × 2.54 body with one pin on its left
// whose number is drawn outside the body, its reference just above the body
// and its value 10 mm below it, well out of reach of the body. L7 far to the
// right, whose value lies on L5's body and whose datasheet carries a link. L9
// turned by 90° with its reference alone shown.
const SHEET = `(kicad_sch
\t(version 20250610)
\t(generator "eeschema")
\t(lib_symbols
\t\t(symbol "Device:L"
\t\t\t(symbol "L_0_1" (rectangle (start -2.54 1.27) (end 2.54 -1.27) (stroke (width 0) (type default)) (fill (type none))))
\t\t\t(symbol "L_1_1" (pin passive line (at -5.08 0 0) (length 2.54) (name "~" ${effects}) (number "1" ${effects})))
\t\t)
\t)
\t(symbol (lib_id "Device:L") (at 100 100 0) (unit 1) (uuid "l5")
\t\t(property "Reference" "L5" (at 100 97 0) ${effects})
\t\t(property "Value" "22u" (at 100 110 0) ${effects})
\t)
\t(symbol (lib_id "Device:L") (at 140 100 0) (unit 1) (uuid "l7")
\t\t(property "Reference" "L7" (at 140 97 0) ${effects})
\t\t(property "Value" "1u" (at 102 100.6 0) ${effects})
\t\t(property "Datasheet" "ds" (at 140 108 0) ${linked})
\t)
\t(symbol (lib_id "Device:L") (at 140 140 90) (unit 1) (uuid "l9")
\t\t(property "Reference" "L9" (at 144 140 0) ${effects})
\t\t(property "Value" "4u7" (at 140 140 0) ${hidden})
\t)
)
`

/** The sheet painted as the viewer paints it, behind a viewer that picks on it. */
function painted() {
  const sch = new KicadSch('test.kicad_sch', new SchematicParser().parse(SHEET))
  const theme = themes.default.schematic
  const gfx = new NullRenderer()
  apply_schematic_render_defaults(gfx, theme)
  const layers = new LayerSet(theme)
  new SchematicPainter(gfx, layers, theme).paint(sch)
  const viewer = new SchematicViewer({})
  viewer.layers = layers
  viewer.document = sch
  const parts = new Map([...sch.symbols.values()].map((s) => [s.properties.get('Reference').text, s]))
  const part = parts.get('L5')
  const box = (layer, item) => layers.by_name(layer).bboxes.get(item)
  return {
    part,
    parts,
    box,
    find: (x, y) => viewer.find_item(new Vec2(x, y)),
    field: (name, of = part) => box(LayerNames.interactive, of.properties.get(name)),
    number: box(LayerNames.symbol_foreground, part.unit_pins[0]),
  }
}

const centre = (box) => [box.x + box.w / 2, box.y + box.h / 2]

describe('the frames outlined for a part of a schematic under the pointer', () => {
  it('are one around the body, its pin number and the field close to it, and one for the field far away', () => {
    const { part, find, field, number } = painted()
    expect(number.valid).toBe(true)

    const hit = find(100, 100)

    expect(hit.item).toBe(part)
    const [main, value] = hit.frames
    expect(hit.frames).toHaveLength(2)
    expect(hit.bbox).toBe(main)
    for (const inside of [number, field('Reference')]) expect(main.contains(inside)).toBe(true)
    expect(main.contains(field('Value'))).toBe(false)
    expect(value.contains(field('Value'))).toBe(true)
  })

  it('pick the part from the far field, with the same frames, and nothing from the gap before it', () => {
    const { part, find, field } = painted()
    const body = find(100, 100)

    const far = find(...centre(field('Value')))

    expect(far.item).toBe(part)
    // The same box instance, so hover, which redraws only when the box
    // changes, does not redraw while the pointer moves over one part.
    expect(far.bbox).toBe(body.bbox)
    expect(far.frames).toEqual(body.frames)
    expect(find(100, 106)).toEqual({ item: null, bbox: null, frames: [] })
  })

  it('pick the field\'s own part where a field lies on another part\'s body, and a linked field itself', () => {
    const { parts, find, field } = painted()
    const l7 = parts.get('L7')

    expect(find(...centre(field('Value', l7))).item).toBe(l7)
    expect(find(...centre(field('Datasheet', l7))).item).toBe(l7.properties.get('Datasheet'))
  })

  it('measure a field where its symbol draws it, on a turned symbol too', () => {
    const { parts, box, field } = painted()
    const l9 = parts.get('L9')
    // The symbol draws its fields, here its reference alone, on the field layer.
    const drawn = box(LayerNames.symbol_field, l9)
    const measured = field('Reference', l9)

    const [dx, dy] = [centre(drawn)[0] - centre(measured)[0], centre(drawn)[1] - centre(measured)[1]]
    expect(Math.hypot(dx, dy)).toBeLessThan(0.3)
    expect(drawn.w > drawn.h).toBe(measured.w > measured.h)
  })
})
