// ui/src/store.js — everything these pages remember in the browser: the token,
// the notes, the BOM's Sourced and Placed marks, which pointer the reader was
// last on, how the front page's list of projects is arranged, and how the model
// is drawn: retina resolution, perspective, the hover highlight and Studio.
//
// The storage is a double. This runner has no `localStorage`: Node's global of
// that name is undefined unless started with `--localstorage-file`, and it wins
// over jsdom's, so it is `undefined` both as a global and on `window`. store.js
// reads an absent storage as "nothing was remembered", so without the double
// these tests would pass against a module that stores nothing. Hence:
//
//   * the double is installed for the whole file, not one `describe`, so a new
//     block cannot be written without it;
//   * its absence is an error: `expectTheDouble()` runs before every test.
//
// That matters most for the token, the one credential these pages hold.
//
// The keys are written out rather than imported because they are the
// observable: the pointer key is read by `static/_v/pointer_pref.js` (compared
// as text by `tests/test_pointer_memory.py`), and the others are what a
// reader's browser carries between visits.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  clearSessionCookie, clearToken, readAssembly, readClosedTried, readHoverHighlight, readNotes,
  readPerspective, readProjectSort, readProjectView, readRetina, readStudio, readToken,
  rememberPointer, rememberReturnAddress, takeReturnAddress, writeAssembly, writeClosedTried, writeNotes, writeHoverHighlight, writePerspective,
  writeProjectSort, writeProjectView, writeRetina, writeStudio, writeToken,
} from '../src/store.js'

const POINTER_KEY = 'hammerola.pointer.proj1'
const TOKEN_KEY = 'hammerola.token'
const NOTES_KEY = 'hammerola.notes.proj1'
const ASSEMBLY_KEY = 'hammerola.assembly.proj1.hw/board'
const VIEW_KEY = 'hammerola.projects_view'
const SORT_KEY = 'hammerola.projects_sort'
const RETINA_KEY = 'hammerola.retina'

/** The smallest thing store.js can tell from the real one, plus a way to fail. */
function fakeStorage({ failing = false } = {}) {
  const cells = new Map()
  return {
    cells,
    getItem: (k) => (cells.has(k) ? cells.get(k) : null),
    setItem: (k, v) => {
      if (failing) throw new Error('storage is off')
      cells.set(k, String(v))
    },
    removeItem: (k) => { cells.delete(k) },
  }
}

let storage

function install(replacement) {
  storage = replacement
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage, configurable: true, writable: true,
  })
}

/**
 * The guard: there must be a storage for stored values to land in.
 *
 * A thrown Error rather than an `expect`, because it reports that this file has
 * stopped testing anything, not a failed assertion about the code.
 */
function expectTheDouble() {
  if (typeof localStorage === 'undefined' || localStorage !== storage) {
    throw new Error(
      'ui/tests/store.test.js: the storage double is not installed at the start '
      + 'of this test. Nothing below is testing anything: this runner has no '
      + '`localStorage` of its own, and every access in ui/src/store.js catches '
      + 'the absence and reports it as "nothing was remembered" — so a gutted '
      + 'store.js passes every assertion in this file. Put `install(fakeStorage())` '
      + 'back in the file-level beforeEach.')
  }
}

beforeEach(() => {
  install(fakeStorage())
  expectTheDouble()
})

afterEach(() => {
  vi.restoreAllMocks()
  delete globalThis.localStorage
})

// -- the token ---------------------------------------------------------------
// What separates the customer from the viewer: having it opens notes, moving a
// part and writing a comment. ONE KEY FOR THE WHOLE SITE, because a token is of
// an account and not of a project, and the front page — which names no project —
// is the place to sign in. It lives in this browser, removable in one click.

describe('the token', () => {
  it('is stored under one site-wide key, and read back', () => {
    writeToken('sekrit')
    expect(storage.getItem(TOKEN_KEY)).toBe('sekrit')
    expect(readToken()).toBe('sekrit')
  })

  it('is not keyed by anything, so signing in once covers every project', () => {
    // One token key for the whole site: a per-project key would make the front
    // page write a cell no project page reads, so signing in there would do
    // nothing.
    writeToken('sekrit')
    expect([...storage.cells.keys()]).toEqual([TOKEN_KEY])
  })

  it('trims what was pasted', () => {
    // A token arrives by copy and paste, and a selection that took a trailing
    // newline with it would otherwise be sent to the hub as a different string.
    writeToken('  sekrit\n')
    expect(storage.getItem(TOKEN_KEY)).toBe('sekrit')
  })

  it('takes the key away for a blank value rather than storing an empty one', () => {
    // `readToken` reads '' as null anyway, so an empty cell would be a key that
    // says nothing and still shows up in a browser's storage inspector.
    writeToken('sekrit')
    writeToken('   ')
    expect(storage.cells.has(TOKEN_KEY)).toBe(false)
    expect(readToken()).toBeNull()
  })

  it('is removed by clearToken, which is the "back to viewing" button', () => {
    writeToken('sekrit')
    clearToken()
    expect(storage.cells.has(TOKEN_KEY)).toBe(false)
    expect(readToken()).toBeNull()
  })

  it('reads null where nothing was stored', () => {
    expect(readToken()).toBeNull()
  })

  it('survives a browser that refuses storage', () => {
    // A private window throws on the ACCESS, not on the return value, and this
    // runs from a React render — an uncaught throw there takes the interface
    // down over a preference. The token is simply not remembered.
    install(fakeStorage({ failing: true }))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(() => writeToken('sekrit')).not.toThrow()
    expect(readToken()).toBeNull()
  })
})

// -- the notes ---------------------------------------------------------------
// A note belongs to a part and the project rather than to a build: "3.2 mm
// wall, printer minimum, leave it" is true across rebuilds. There is no
// endpoint for them, so they live here, keyed by the part's catalogue key
// (which survives a rebuild and is the same in every view). This module just
// stores whatever map it is handed under the project's key.

describe('the notes', () => {
  const notes = { 'bracket-left': '3.2 mm wall, leave it', clamp: 'reprint in PETG' }

  it('round-trip under the project\'s own key', () => {
    writeNotes('proj1', notes)
    expect(storage.getItem(NOTES_KEY)).toBe(JSON.stringify(notes))
    expect(readNotes('proj1')).toEqual(notes)
  })

  it('key by project, so two models never share one part\'s note', () => {
    writeNotes('proj1', { clamp: 'here' })
    writeNotes('proj2', { clamp: 'there' })
    expect(readNotes('proj1')).toEqual({ clamp: 'here' })
    expect(readNotes('proj2')).toEqual({ clamp: 'there' })
  })

  it('read as an empty map when nothing was written, or there is no project', () => {
    expect(readNotes('proj1')).toEqual({})
    expect(readNotes('')).toEqual({})
  })

  it('read as an empty map rather than throwing on text that is not JSON', () => {
    // Written by an older version of this page, or edited by hand. Starting
    // empty loses notes; throwing loses the interface.
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    storage.setItem(NOTES_KEY, 'not json at all')
    expect(readNotes('proj1')).toEqual({})
  })

  it('read as an empty map when the stored JSON is not a map of names', () => {
    // An array parses perfectly well and would then be indexed by part name,
    // which is a lookup that always answers `undefined`.
    storage.setItem(NOTES_KEY, JSON.stringify(['a', 'b']))
    expect(readNotes('proj1')).toEqual({})
    storage.setItem(NOTES_KEY, JSON.stringify(null))
    expect(readNotes('proj1')).toEqual({})
  })

  it('write an empty map for a missing one, rather than the word "null"', () => {
    writeNotes('proj1', null)
    expect(storage.getItem(NOTES_KEY)).toBe('{}')
    expect(readNotes('proj1')).toEqual({})
  })

  it('write nothing at all without a project to key them by', () => {
    writeNotes('', notes)
    expect(storage.cells.size).toBe(0)
  })

  it('survive a browser that refuses storage', () => {
    install(fakeStorage({ failing: true }))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(() => writeNotes('proj1', notes)).not.toThrow()
    expect(readNotes('proj1')).toEqual({})
  })
})

// -- the BOM's Sourced and Placed marks ---------------------------------------

describe('the assembly marks', () => {
  const NONE = { sourced: [], placed: [] }

  it('round-trip under the project\'s and design\'s key', () => {
    writeAssembly('proj1', 'hw/board', { sourced: ['C1'], placed: ['C1', 'R2'] })
    expect(JSON.parse(storage.getItem(ASSEMBLY_KEY))).toEqual({ sourced: ['C1'], placed: ['C1', 'R2'] })
    expect(readAssembly('proj1', 'hw/board')).toEqual({ sourced: ['C1'], placed: ['C1', 'R2'] })
  })

  it('read as nothing ticked from text that is not JSON, and keep only designators from JSON of another shape', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    storage.setItem(ASSEMBLY_KEY, 'not json at all')
    expect(readAssembly('proj1', 'hw/board')).toEqual(NONE)
    storage.setItem(ASSEMBLY_KEY, JSON.stringify({ sourced: 'C1', placed: [1, 'R1', null] }))
    expect(readAssembly('proj1', 'hw/board')).toEqual({ sourced: [], placed: ['R1'] })
    storage.setItem(ASSEMBLY_KEY, JSON.stringify(null))
    expect(readAssembly('proj1', 'hw/board')).toEqual(NONE)
  })

  it('read nothing and write nothing without a project to key them by', () => {
    writeAssembly('', 'hw/board', { sourced: ['C1'], placed: [] })
    expect(storage.cells.size).toBe(0)
    expect(readAssembly('', 'hw/board')).toEqual(NONE)
  })

  it('survive a browser that refuses storage', () => {
    install(fakeStorage({ failing: true }))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(() => writeAssembly('proj1', 'hw/board', { sourced: ['C1'], placed: [] })).not.toThrow()
    expect(readAssembly('proj1', 'hw/board')).toEqual(NONE)
  })
})

// -- the pointer memory ------------------------------------------------------
// The one thing this bundle stores that somebody else reads: the resolver page
// at /project/<pid>/ has its own module (`static/_v/pointer_pref.js`) so it does
// not pull this bundle. `tests/test_pointer_memory.py` compares the two
// spellings of the key as text. This file covers which names get recorded,
// which get refused, and that a browser refusing storage does not break the
// page.

describe('rememberPointer', () => {
  it('records either of the two moving names under the project key', () => {
    rememberPointer('proj1', 'dev')
    expect(storage.getItem(POINTER_KEY)).toBe('dev')
    rememberPointer('proj1', 'latest')
    expect(storage.getItem(POINTER_KEY)).toBe('latest')
  })

  it('keys by project, so two models never share one answer', () => {
    rememberPointer('proj1', 'dev')
    rememberPointer('proj2', 'latest')
    expect(storage.getItem('hammerola.pointer.proj1')).toBe('dev')
    expect(storage.getItem('hammerola.pointer.proj2')).toBe('latest')
  })

  // A commit id here is the failure that looks like nothing at all: the resolver
  // compares what it reads against the two moving names, so an unknown value is
  // read as "nothing remembered" and every later visit lands on `latest`.
  // Opening one pinned build would silently cost a reader their `dev`.
  it('refuses a commit id and leaves what was remembered standing', () => {
    rememberPointer('proj1', 'dev')
    rememberPointer('proj1', 'abc1234')
    expect(storage.getItem(POINTER_KEY)).toBe('dev')
  })

  it('refuses an empty name and an empty project', () => {
    rememberPointer('proj1', '')
    rememberPointer('', 'dev')
    expect(storage.cells.size).toBe(0)
  })

  // A private window throws on the ACCESS, not on the return value, and this
  // runs during componentDidMount — an uncaught throw there takes the whole
  // interface down over a remembered preference.
  it('survives a browser that refuses storage', () => {
    install(fakeStorage({ failing: true }))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(() => rememberPointer('proj1', 'dev')).not.toThrow()
  })

  it('survives a browser with no storage object at all', () => {
    delete globalThis.localStorage
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(() => rememberPointer('proj1', 'dev')).not.toThrow()
  })
})

// -- how the project list is arranged ----------------------------------------
// Tiles or rows, and in what order. One key each for the whole site, because a
// hub has one list of projects and the page holding it names no project.
//
// Every test is about the value coming back: a cell may hold whatever an older
// page wrote, and the failure guarded against is a sort id with no comparator
// (a list in no order) or a view id no branch draws (a blank page).

describe('the arrangement of the project list', () => {
  it('round-trips both answers, each under its own site-wide key', () => {
    writeProjectView('list')
    writeProjectSort('name')
    expect(storage.getItem(VIEW_KEY)).toBe('list')
    expect(storage.getItem(SORT_KEY)).toBe('name')
    expect(readProjectView()).toBe('list')
    expect(readProjectSort()).toBe('name')
  })

  it('is keyed by nothing, so it is the same answer on every visit', () => {
    // The point of the feature: the page at `/` has no project to key by, and
    // the reader who chose rows meant rows next time too.
    writeProjectView('list')
    writeProjectSort('first')
    expect([...storage.cells.keys()].sort()).toEqual([SORT_KEY, VIEW_KEY])
  })

  it('reads null where nothing was stored, which is "use the default"', () => {
    // The default itself is NOT here. It is the page's own statement
    // (HammerolaProjects.defaultProps), and a copy of it in this module would
    // make "which default won" a question with two answers.
    expect(readProjectView()).toBeNull()
    expect(readProjectSort()).toBeNull()
  })

  it('reads null for a value it has no way to draw', () => {
    // Left by an older version of this page, by something else on this origin,
    // or typed into a storage inspector. `sort` is the one that bites hardest:
    // an unknown id reaches `sorted()` as a missing comparator.
    storage.setItem(VIEW_KEY, 'kanban')
    storage.setItem(SORT_KEY, 'size')
    expect(readProjectView()).toBeNull()
    expect(readProjectSort()).toBeNull()
  })

  it('reads null for the shapes a value is not, rather than throwing', () => {
    storage.setItem(VIEW_KEY, '')
    storage.setItem(SORT_KEY, '{"sort":"name"}')
    expect(readProjectView()).toBeNull()
    expect(readProjectSort()).toBeNull()
  })

  it('one unreadable answer does not take the other with it', () => {
    // The whole reason these are two keys and not one JSON object: a cell that
    // cannot be read costs only itself.
    writeProjectSort('name')
    storage.setItem(VIEW_KEY, 'kanban')
    expect(readProjectView()).toBeNull()
    expect(readProjectSort()).toBe('name')
  })

  it('refuses to store a name it does not know, leaving what stands', () => {
    // Refused rather than corrected to a default, exactly as `rememberPointer`
    // treats a commit id: what was remembered is a real answer somebody gave,
    // and a caller's typo must not be able to lose it.
    writeProjectView('list')
    writeProjectView('kanban')
    writeProjectView(undefined)
    expect(readProjectView()).toBe('list')
    writeProjectSort('name')
    writeProjectSort('size')
    expect(readProjectSort()).toBe('name')
  })

  it('survives a browser that refuses storage', () => {
    install(fakeStorage({ failing: true }))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(() => writeProjectView('list')).not.toThrow()
    expect(readProjectView()).toBeNull()
  })

  it('survives a browser with no storage object at all', () => {
    delete globalThis.localStorage
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(() => writeProjectSort('name')).not.toThrow()
    expect(readProjectSort()).toBeNull()
  })
})

// -- the retina setting ------------------------------------------------------
// Whether the renderer draws at the display's full density. One site-wide key,
// and NOTHING STORED IS ON — the page as it was before there was a choice.

describe('the retina setting', () => {
  it('reads ON where nothing was stored', () => {
    expect(readRetina()).toBe(true)
  })

  it('reads OFF once it was turned off, under one site-wide key', () => {
    writeRetina(false)
    expect([...storage.cells.keys()]).toEqual([RETINA_KEY])
    expect(readRetina()).toBe(false)
  })

  it('reads ON again once it was turned back on', () => {
    writeRetina(false)
    writeRetina(true)
    expect(readRetina()).toBe(true)
  })
})

// -- the perspective setting -------------------------------------------------
// Whether the model's camera is perspective. One site-wide key, and NOTHING
// STORED IS OFF — the orthographic camera the page always had.

describe('the perspective setting', () => {
  it('reads OFF where nothing was stored, ON once turned on, under one key', () => {
    expect(readPerspective()).toBe(false)
    writePerspective(true)
    expect([...storage.cells.keys()]).toEqual(['hammerola.perspective'])
    expect(readPerspective()).toBe(true)
    writePerspective(false)
    expect(readPerspective()).toBe(false)
  })
})

// -- the hover highlight setting ---------------------------------------------
// Whether the viewer tints the face under the cursor. One site-wide key, and
// NOTHING STORED IS OFF — the owner asked the tint off.

describe('the hover highlight setting', () => {
  it('reads OFF where nothing was stored, ON once turned on, under one key', () => {
    expect(readHoverHighlight()).toBe(false)
    writeHoverHighlight(true)
    expect([...storage.cells.keys()]).toEqual(['hammerola.hover_highlight'])
    expect(readHoverHighlight()).toBe(true)
    writeHoverHighlight(false)
    expect(readHoverHighlight()).toBe(false)
  })
})

// -- the studio setting ------------------------------------------------------
// Whether the model is drawn in Studio. One site-wide key, so it holds from
// project to project, and NOTHING STORED IS OFF — the usual drawing.

describe('the studio setting', () => {
  it('reads OFF where nothing was stored, ON once turned on, under one key', () => {
    expect(readStudio()).toBe(false)
    writeStudio(true)
    expect([...storage.cells.keys()]).toEqual(['hammerola.studio'])
    expect(readStudio()).toBe(true)
    writeStudio(false)
    expect(readStudio()).toBe(false)
  })
})

describe('the sign-in cookie', () => {
  it('is erased by a Max-Age of 0 on the path the hub set it on', () => {
    document.cookie = 'hammerola_session=abc;Path=/'
    document.cookie = 'theme=dark;Path=/'
    expect(document.cookie).toContain('hammerola_session=abc')
    clearSessionCookie()
    expect(document.cookie).not.toContain('hammerola_session')
    // Only that one.
    expect(document.cookie).toContain('theme=dark')
    document.cookie = 'theme=;Path=/;Max-Age=0'
  })

  it('is erased without a throw in a frame that refuses cookies', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get: () => { throw new Error('denied') },
      set: () => { throw new Error('denied') },
    })
    try {
      expect(() => clearSessionCookie()).not.toThrow()
    } finally {
      delete document.cookie
    }
  })
})

describe('a closed address, tried once', () => {
  const session = () => {
    const kept = new Map()
    return {
      getItem: (key) => (kept.has(key) ? kept.get(key) : null),
      setItem: (key, value) => { kept.set(key, String(value)) },
      kept,
    }
  }

  afterEach(() => { vi.unstubAllGlobals() })

  it('is untried until written, and tried per address', () => {
    const double = session()
    vi.stubGlobal('sessionStorage', double)
    expect(readClosedTried('/project/p1/latest/')).toBe(false)
    writeClosedTried('/project/p1/latest/')
    expect(readClosedTried('/project/p1/latest/')).toBe(true)
    expect(readClosedTried('/project/p2/latest/')).toBe(false)
    expect([...double.kept.keys()]).toEqual(['hammerola.closed./project/p1/latest/'])
  })

  it('reads as tried where the storage throws, so the address is not reloaded at every load', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => { throw new Error('denied') },
      setItem: () => { throw new Error('denied') },
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(readClosedTried('/project/p1/latest/')).toBe(true)
    expect(() => writeClosedTried('/project/p1/latest/')).not.toThrow()
  })
})

describe('the address a Google sign-in was started from', () => {
  const session = () => {
    const kept = new Map()
    return {
      getItem: (key) => (kept.has(key) ? kept.get(key) : null),
      setItem: (key, value) => { kept.set(key, String(value)) },
      removeItem: (key) => { kept.delete(key) },
      kept,
    }
  }

  afterEach(() => { vi.unstubAllGlobals() })

  it('is read once and forgotten by the reading', () => {
    const double = session()
    vi.stubGlobal('sessionStorage', double)
    expect(takeReturnAddress()).toBeNull()
    rememberReturnAddress('/project/p1/latest/')
    expect([...double.kept.keys()]).toEqual(['hammerola.return'])
    expect(takeReturnAddress()).toBe('/project/p1/latest/')
    expect(takeReturnAddress()).toBeNull()
    expect(double.kept.size).toBe(0)
  })

  it('is neither kept nor read, without a throw, where the storage throws', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => { throw new Error('denied') },
      setItem: () => { throw new Error('denied') },
      removeItem: () => { throw new Error('denied') },
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(() => rememberReturnAddress('/project/p1/latest/')).not.toThrow()
    expect(takeReturnAddress()).toBeNull()
  })
})
