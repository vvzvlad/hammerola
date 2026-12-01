// The interface features this hub's operator switched on.
//
// The hub writes `<meta name="hmr-feature-primitives">` and
// `<meta name="hmr-feature-files">` into the pages when ENABLE_PRIMITIVES /
// ENABLE_FILES are set (`render.feature_page`); without them the features are
// off. The tags are read on every call rather than once at import: the page is
// the one source, and a test sets and removes them between cases.

const on = (name) => document.querySelector(`meta[name="hmr-feature-${name}"]`) !== null;

/** Whether the Add primitive button is offered (ENABLE_PRIMITIVES). */
export const primitivesOn = () => on('primitives');

/** Whether the Files button is offered (ENABLE_FILES). */
export const filesOn = () => on('files');
