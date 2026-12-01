// A hub with both optional features on (ENABLE_PRIMITIVES, ENABLE_FILES), as the
// hub writes it into every page (`render.feature_page`): the suite tests the
// features themselves, and a test of the off state removes the tags for itself.
// Two files run under `@vitest-environment node`, which has no document.
if (typeof document !== 'undefined') for (const name of ['primitives', 'files']) {
  const tag = document.createElement('meta')
  tag.setAttribute('name', `hmr-feature-${name}`)
  tag.setAttribute('content', 'on')
  document.head.appendChild(tag)
}
