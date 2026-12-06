// The front page — the three things in it that are decisions rather than layout:
// what a card of /index.json becomes, what order the list is in, and what
// happens to a token between being signed in and being stored.
//
// NOTHING IS RENDERED HERE, the same arrangement interface.test.js uses and for
// the same reason: what is under test is a mapping, a comparator and a short
// state machine, and putting a React tree under them would test none of the
// three better. The layout is checked from Python, against the source
// (tests/test_ui_source.py), and this file is not a foothold for creeping into
// it.
//
// THE TOKEN PATH IS THE PART WORTH THE FILE, and it is one path rather than two:
// `open()` is what both a stored token and a fresh sign-in's go through, so
// what these tests pin is that its three answers stay distinguishable. A list
// means signed in and stored; a 403 means refused, cleared and shown the door; a
// hub that did not answer means neither — the token stays, because "we could not
// ask" is not "the answer was no", and retyping a perfectly good token because a
// proxy hiccuped is the wrong thing to make somebody do.
//
// WHAT IS NOT TESTED HERE is that the list is private. It is not this
// component's to enforce and could not be: /index.json answers 403 on its own
// (tests/test_serving.py). What this side owns is only that a refusal is legible.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Only the call that talks to the hub. `projectCard`, `projectUrl`, `shortId`
// and `Unauthorized` are left real — this file checks the mapping itself and
// the branch that keys on that class, and a stubbed one would let it agree with
// itself instead of with the code.
//
// `loadStart` is stubbed beside it and answers `null` by default — a hub that
// could NOT be asked, which is the only thing `null` means. A hub
// with projects on it answers `{ ...paths, empty: false }`, and a test that wants
// that one says so: `FULL` below. What the real one does with what a hub actually
// sends is `start.test.js`, in a file of its own for the reason given there: this
// one needs the module mocked, that one needs it real.
vi.mock('../src/hub.js', async (importOriginal) => ({
  ...(await importOriginal()),
  loadIndex: vi.fn(),
  loadStart: vi.fn(async () => null),
  signIn: vi.fn(),
  loadMe: vi.fn(async () => ({ login: 'owner', admin: true, token: null })),
  logout: vi.fn(async () => ({})),
  issuePersonalToken: vi.fn(),
  changePassword: vi.fn(),
}))
// The storage functions are stubbed and the VOCABULARY is not: `PROJECT_VIEWS`
// and `PROJECT_SORTS` are what the component builds its tabs out of, so a copy
// of them here would let this file agree with itself about which tabs exist.
vi.mock('../src/store.js', async (importOriginal) => ({
  ...(await importOriginal()),
  readToken: vi.fn(() => null),
  writeToken: vi.fn(),
  clearToken: vi.fn(),
  clearSessionCookie: vi.fn(),
  readClosedTried: vi.fn(() => false),
  writeClosedTried: vi.fn(),
  rememberReturnAddress: vi.fn(),
  takeReturnAddress: vi.fn(() => null),
  readProjectView: vi.fn(() => null),
  readProjectSort: vi.fn(() => null),
  writeProjectView: vi.fn(),
  writeProjectSort: vi.fn(),
}))

import HammerolaEntry, {
  AccountMenu, agentBrief, arrange, CLOSED_ADDRESS, folderOf, HammerolaLogin, HammerolaProjects,
  parseFragment, parseLoginLink, relTime, sameSiteAddress, signInMessage, REMOVE_TITLE, RevLine, VIEW_BODIES,
} from '../src/HammerolaEntry.jsx'
import { READ_ONLY } from '../src/access.js'
import { fresh, navigate } from '../src/address.js'
import {
  AccountRefused, changePassword, issuePersonalToken, loadIndex, loadMe, loadStart, logout,
  projectCard, projectUrl, signIn, Unauthorized,
} from '../src/hub.js'
import {
  clearSessionCookie, clearToken, readClosedTried, readProjectSort, readProjectView, readToken,
  rememberReturnAddress, takeReturnAddress, writeClosedTried, writeProjectSort, writeProjectView, writeToken,
} from '../src/store.js'
import { guardSubscribers } from './addressguard.js'
import { collect, links, texts, titles } from './eltree.js'

guardSubscribers()

/**
 * One card exactly as /index.json answers it.
 *
 * `render.index_card` writes every field here but one: `status` is a live fact
 * about the project's draft, so the file declares it as null and the route
 * fills it in per request (`_serve_index_json` in src/app.py).
 */
const CARD = {
  pid: '0a1b2c3d4e5f',
  project: 'vent_ctrl_case',
  title: 'Ventilation controller case',
  commit: 'c0ffee1234567890abcdef',
  built: '2026-08-26T18:20:00Z',
  first_built: '2026-01-22T09:00:00Z',
  dev: false,
  status: 'idle',
  // `printables` is how many records in the build's catalogue are actually
  // printed, so the bought screws and the scenery are out of it.
  printables: 14,
  views: 3,
  mb: '1.2',
  // The name of a file this build published, not a URL: the hub writes what the
  // first view of the build declared, and turning it into an address is the
  // browser's half (`buildFileUrl`). `null` here is a build with no picture,
  // which is what an image with no rendering stack produces.
  preview: 'assembled_preview.png',
  // The picture drawn FOR a card: the same render with none of the sheet's
  // title band and footer, which is what a box that fits its picture rather
  // than cropping it wants. `null` for every build published before the build
  // side wrote one, and those are the ones the fallback below is about.
  card: 'assembled_card.png',
}

afterEach(() => {
  vi.clearAllMocks()
  // `clearAllMocks` forgets the CALLS and keeps the implementations, so a test
  // that made the hub answer with a block would go on answering that way for
  // every test after it. Put back the default the factory gave it.
  loadStart.mockImplementation(async () => null)
  vi.unstubAllGlobals()
})

// -- the card ----------------------------------------------------------------

describe('a card of /index.json', () => {
  it('becomes the row the list renders', () => {
    expect(projectCard(CARD)).toEqual({
      pid: '0a1b2c3d4e5f',
      title: 'Ventilation controller case',
      slug: 'vent_ctrl_case',
      meta: '14 printables · 3 views · 1.2 MB',
      variants: '',
      rev: 'c0ffee1',
      dev: false,
      status: 'idle',
      built: '2026-08-26T18:20:00Z',
      first: '2026-01-22T09:00:00Z',
      preview: '/project/0a1b2c3d4e5f/c0ffee1234567890abcdef/assembled_preview.png',
      card: '/project/0a1b2c3d4e5f/c0ffee1234567890abcdef/assembled_card.png',
    })
  })

  it('leaves the printables out for a build with no model', () => {
    // `printables` is null on such a card and a number on a model's
    // (`render.index_card`); `views` there counts the documents the page lists.
    expect(projectCard({ ...CARD, printables: null, views: 3, mb: '0.1' }).meta).toBe('3 views · 0.1 MB')
    expect(projectCard(CARD).meta).toBe('14 printables · 3 views · 1.2 MB')
  })

  it('falls back through the names a project can be known by', () => {
    // `title` comes out of the pushed project.json and a rename can clear it.
    // An empty heading is a card nobody can tell from another; the id is ugly
    // and always there, which is the right last resort.
    expect(projectCard({ ...CARD, title: '' }).title).toBe('vent_ctrl_case')
    expect(projectCard({ ...CARD, title: '', project: '' }).title).toBe('0a1b2c3d4e5f')
  })

  it('shows the revision at the length the rest of the site reads it', () => {
    // There is no revision NUMBER to show beside it: a revision is named by the
    // digest of its sources, so the hash is the whole identifier.
    expect(projectCard(CARD).rev).toHaveLength(7)
  })

  it('carries the dev flag through as a boolean', () => {
    expect(projectCard({ ...CARD, dev: true }).dev).toBe(true)
    // A card written before the field existed must read as "no slot" rather than
    // as `undefined`, which React renders as nothing and reads as a chip that
    // never appears.
    expect(projectCard({ ...CARD, dev: undefined }).dev).toBe(false)
  })

  it('carries the draft status through as the hub worded it', () => {
    // NOT normalised, and not defaulted: the hub answers one of three words and
    // the mapping onto a chip lives in one place (`STATUS_CHIPS`). A card that
    // arrived without the field reads as `undefined`, which that table has no
    // entry for — i.e. no chip, which is also what `idle` draws.
    expect(projectCard({ ...CARD, status: 'building' }).status).toBe('building')
    expect(projectCard({ ...CARD, status: 'failed' }).status).toBe('failed')
    expect(projectCard({ ...CARD, status: undefined }).status).toBeUndefined()
  })
})

// -- the chip the status becomes ---------------------------------------------
//
// The word is drawn or it is not, which is a decision rather than layout: a pill
// on every card is a pill nobody reads, so `idle` gets none.
//
// `RevLine` is called DIRECTLY, the same move `drawnDoor` makes further down and
// for the same reason: a component element is where `texts()` stops — it walks
// `props.children`, and `<RevLine p={p} />` has none — so a reading taken off a
// view body's tree would pass whether or not either chip was ever drawn.

describe('what a card says about its draft', () => {
  const drawn = (card) => texts(RevLine({ p: projectCard({ ...CARD, ...card }) }))

  it('is a chip while the draft is building, and one when it failed', () => {
    expect(drawn({ status: 'building' })).toContain('building')
    expect(drawn({ status: 'failed' })).toContain('failed')
  })

  it('is nothing at all otherwise', () => {
    // `idle` is the answer for a project whose draft is not building, for one
    // nobody has ever pushed a draft to, and for a pointer at a job the hub no
    // longer has — three facts the front page has no reason to distinguish.
    expect(drawn({ status: 'idle' })).not.toContain('idle')
    // And a hub that answers no status at all — an older one, or a card the
    // route could not fill in — draws no chip rather than `undefined`.
    expect(drawn({ status: undefined })).not.toContain('undefined')
    // Only the revision is left in both cases, so the assertions above are not
    // passing on a line that drew nothing at all.
    expect(drawn({ status: 'idle' })).toEqual(['c0ffee1'])
  })

  it('leaves the dev chip alone', () => {
    // The two say different things and both can be true at once: uncommitted
    // work in the slot, and a build of it running right now.
    expect(drawn({ dev: true, status: 'building' }))
      .toEqual(['c0ffee1', 'dev', 'building'])
  })
})

// -- the picture on a card ---------------------------------------------------
//
// The plate is a component element, which is where `collect` stops — it walks
// `props.children`, and `<Preview src={…} />` has none — so what the plate drew
// is reached by CALLING what the body left in the tree, the same move `RevLine`
// above needs. The BODIES are rendered rather than the component on its own,
// because half of what is under test is the two call sites handing it
// `p.card || p.preview`: called directly, both would pass with neither of them
// wired up.

describe('the picture on a card', () => {
  /** The three things a view body asks of the page, none of them under test. */
  const PAGE = { hover: () => ({}), cardStyle: () => '', remover: () => null }

  const imgs = (card) => {
    const rows = [projectCard({ ...CARD, ...card })]
    const drawn = Object.values(VIEW_BODIES).map((body) => body(PAGE, rows))
    const plates = collect(drawn, (el) => (
      typeof el.type === 'function' ? el.type(el.props) : undefined))
    return collect(plates, (el) => (el.type === 'img' ? el : undefined))
  }

  it('is the file that build published, under that build', () => {
    // One per view body, and the same address from both: the picture belongs to
    // the commit the card names, not to whatever `latest` points at by the time
    // somebody looks.
    //
    // And it is the CARD file rather than the sheet: the box fits the whole
    // picture, so the sheet's title band and footer would be shown along with
    // the part and the part would be drawn smaller to leave room for them.
    const drawn = imgs({}).map((el) => el.props.src)
    expect(drawn).toEqual([
      '/project/0a1b2c3d4e5f/c0ffee1234567890abcdef/assembled_card.png',
      '/project/0a1b2c3d4e5f/c0ffee1234567890abcdef/assembled_card.png',
    ])
  })

  it('falls back to the sheet for a build that never wrote a card', () => {
    // EVERY BUILD ON THE HUB FROM BEFORE THAT FIELD EXISTED, and a published
    // build is immutable — there is nothing to migrate. So the card keeps
    // drawing the picture those builds do have, fitted whole, bands and all.
    const drawn = imgs({ card: null }).map((el) => el.props.src)
    expect(drawn).toEqual([
      '/project/0a1b2c3d4e5f/c0ffee1234567890abcdef/assembled_preview.png',
      '/project/0a1b2c3d4e5f/c0ffee1234567890abcdef/assembled_preview.png',
    ])
  })

  it('is fitted whole rather than cropped to the box', () => {
    // The box has no fixed shape to crop against — its width is fluid at a fixed
    // height — so a crop that a picture survived at one window width ate into it
    // at another. `contain` is what makes the picture's own shape the only thing
    // that decides what is shown.
    expect(imgs({}).map((el) => el.props.style.objectFit))
      .toEqual(['contain', 'contain'])
  })

  it('is nothing at all for a build that has none', () => {
    // Not an empty `src` and not a hidden element: no img is drawn, so the plate
    // underneath is the whole of what the card shows. BOTH pictures are absent
    // here, because a build with no rendering stack ships neither.
    expect(imgs({ preview: null, card: null })).toEqual([])
  })
})

describe('where a card points', () => {
  it('is the project, not one of its pointers', () => {
    // The URL naming no pointer opens whichever of `latest` and `dev` the reader
    // was last on (SPEC 9). Linking at `latest` here would overwrite that memory
    // on every visit to the front page.
    expect(projectUrl('0a1b2c3d4e5f')).toBe('/project/0a1b2c3d4e5f/')
    expect(projectUrl('a/b')).toBe('/project/a%2Fb/')
  })
})

// -- the order ---------------------------------------------------------------

describe('the order of the list', () => {
  const rows = [
    { pid: 'b', title: 'Bracket', built: '2026-08-01T00:00:00Z', first: '2026-07-01T00:00:00Z' },
    { pid: 'a', title: 'Adapter', built: '2026-08-03T00:00:00Z', first: '2025-01-01T00:00:00Z' },
    { pid: 'c', title: 'Clamp', built: '2026-08-02T00:00:00Z', first: '2026-02-01T00:00:00Z' },
  ]

  const order = (sort) => {
    const c = Object.create(HammerolaProjects.prototype)
    c.props = { ...HammerolaProjects.defaultProps, projects: rows }
    c.state = { view: null, sort, hover: null }
    return c.sorted().map((p) => p.pid)
  }

  it('is newest-built first by default', () => {
    expect(order(null)).toEqual(['a', 'c', 'b'])
  })

  it('sorts by title', () => {
    expect(order('name')).toEqual(['a', 'b', 'c'])
  })

  it('sorts by first build, newest first, which is a different answer', () => {
    // The whole reason this tab exists rather than reusing "last built", and
    // `a` is the case that shows it: the most recently built project of the
    // three is also the longest-standing, so it leads one order and ends the
    // other. Both tabs run newest-first, like the mock's.
    expect(order('first')).toEqual(['b', 'c', 'a'])
    expect(order('modified')).toEqual(['a', 'c', 'b'])
  })

  it('does not reorder the array it was handed', () => {
    // `props.projects` is the parent's state. Sorting it in place would leave
    // the list in whatever order the last tab chose, and the next render would
    // start from there.
    const c = Object.create(HammerolaProjects.prototype)
    c.props = { ...HammerolaProjects.defaultProps, projects: rows }
    c.state = { view: null, sort: 'name', hover: null }
    c.sorted()
    expect(rows.map((p) => p.pid)).toEqual(['b', 'a', 'c'])
  })
})

// -- folders -----------------------------------------------------------------
//
// A folder is nothing the hub keeps: it is read off the title. What is pinned
// here is the rule that reads it and what the list makes of it — which rows a
// folder takes off the root, the order the folders come in, and the root drawn
// for a folder nobody is in.

describe('the folder a title puts a project in', () => {
  it('is every part before the last slash, each a level down, with the last as its name', () => {
    expect(folderOf('wb/meter')).toEqual({ folder: 'wb', name: 'meter' })
    expect(folderOf('wb/Счётчик (meter)')).toEqual({ folder: 'wb', name: 'Счётчик (meter)' })
    expect(folderOf('стенд/плата')).toEqual({ folder: 'стенд', name: 'плата' })
    expect(folderOf('a/b/c')).toEqual({ folder: 'a/b', name: 'c' })
  })

  it('takes words with spaces for a folder, and trims each part', () => {
    expect(folderOf('Модуль WB-MGE / WB-MGU (wb-mge-mgu)'))
      .toEqual({ folder: 'Модуль WB-MGE', name: 'WB-MGU (wb-mge-mgu)' })
    expect(folderOf('непонятное и архивное/WB-MAP')).toEqual({ folder: 'непонятное и архивное', name: 'WB-MAP' })
    expect(folderOf(' wb / Старые счётчики / meter ')).toEqual({ folder: 'wb/Старые счётчики', name: 'meter' })
  })

  it('drops an empty part, and is none for a title left with one', () => {
    expect(folderOf('a//b')).toEqual({ folder: 'a', name: 'b' })
    expect(folderOf('Bracket')).toBeNull()
    expect(folderOf('/meter')).toBeNull()
    expect(folderOf('wb/')).toBeNull()
    expect(folderOf('wb/  ')).toBeNull()
  })
})

describe('the list with folders in it', () => {
  // Three folders, in a different order under each sort, one of them with a
  // folder inside, and one loose project.
  const SHELF = [
    { pid: 'm', title: 'wb/meter', built: '2026-08-05T00:00:00Z', first: '2026-01-01T00:00:00Z' },
    { pid: 'r', title: 'wb/Relay', built: '2026-08-01T00:00:00Z', first: '2026-06-01T00:00:00Z' },
    { pid: 'k', title: 'att/knob', built: '2026-08-03T00:00:00Z', first: '2026-07-01T00:00:00Z' },
    { pid: 'z', title: 'zz/zone', built: '2026-08-04T00:00:00Z', first: '2026-06-15T00:00:00Z' },
    { pid: 'g', title: 'wb / Модули / WB-MGE', built: '2026-08-06T00:00:00Z', first: '2026-02-01T00:00:00Z' },
    { pid: 'b', title: 'Bracket', built: '2026-08-02T00:00:00Z', first: '2026-03-01T00:00:00Z' },
  ]

  /** The list as `render` arranges it: the component's own sort, then `arrange`. */
  const arranged = (folder, sort) => {
    const c = Object.create(HammerolaProjects.prototype)
    c.props = { ...HammerolaProjects.defaultProps, projects: SHELF }
    c.state = { view: null, sort, hover: null }
    return arrange(c.sorted(), folder, c.sort)
  }
  const pids = (rows) => rows.map((p) => p.pid)
  afterEach(() => navigate(fresh('/', {})))

  it('keeps at the root only the projects in no folder', () => {
    const root = arranged(null, 'modified')
    expect(root.folder).toBeNull()
    expect(pids(root.rows)).toEqual(['b'])
    // A folder's card holds the projects of the folders inside it too.
    expect(root.folders.map((f) => [f.title, pids(f.projects)]))
      .toEqual([['wb', ['g', 'm', 'r']], ['zz', ['z']], ['att', ['k']]])
  })

  it('orders the folders by the sort: name, newest build, newest first build', () => {
    // A folder is as new as the newest of its projects: `wb` is `WB-MGE`, from
    // the folder inside it, under one sort and `Relay` under the other.
    const order = (sort) => arranged(null, sort).folders.map((f) => f.title)
    expect(order('name')).toEqual(['att', 'wb', 'zz'])
    expect(order('modified')).toEqual(['wb', 'zz', 'att'])
    expect(order('first')).toEqual(['att', 'zz', 'wb'])
  })

  it('keeps a folder\'s projects in the sort, which picks its pictures, and its newest build in any', () => {
    const wb = arranged(null, 'first').folders.find((f) => f.title === 'wb')
    expect(pids(wb.projects)).toEqual(['r', 'g', 'm'])
    expect(wb.built).toBe('2026-08-06T00:00:00Z')
    expect(wb.first).toBe('2026-06-01T00:00:00Z')
  })

  it('opens a folder as the folders inside it and its own projects, named without it', () => {
    expect(arranged('wb', 'name')).toEqual({
      folder: 'wb',
      folders: [{
        title: 'Модули', path: 'wb/Модули', projects: [{ ...SHELF[4], title: 'WB-MGE' }], built: SHELF[4].built, first: SHELF[4].first,
      }],
      rows: [{ ...SHELF[0], title: 'meter' }, { ...SHELF[1], title: 'Relay' }],
    })
    expect(arranged('wb/Модули', 'name'))
      .toEqual({ folder: 'wb/Модули', folders: [], rows: [{ ...SHELF[4], title: 'WB-MGE' }] })
    // The page's own rows keep the whole title: the delete box names a project by it.
    expect(SHELF[0].title).toBe('wb/meter')
  })

  it('sorts a folder by the names it draws, whatever the spacing around the slashes', () => {
    // The order `sorted` hands over: by whole title, where `wb / Zeta` comes first.
    const rows = [{ pid: 'z', title: 'wb / Zeta' }, { pid: 'a', title: 'wb/Alpha' }]
    expect(arrange(rows, 'wb', 'name').rows.map((p) => p.title)).toEqual(['Alpha', 'Zeta'])
  })

  it('draws the root for a folder no project is in', () => {
    // A link to a folder emptied since, or its last project removed while it
    // was open; `w` begins the path `wb` but is not a part of it.
    for (const gone of ['gone', 'wb/gone', 'w']) expect(arranged(gone, 'name')).toEqual(arranged(null, 'name'))
  })

  it('links the root and each folder above the open one in the header, and counts what is below it', () => {
    navigate(fresh('/', { folder: 'wb/Модули' }))
    const header = list({ projects: SHELF }).render().props.children[1]
    expect(links(header).map((el) => el.props.href)).toEqual(['/', '/?folder=wb'])
    expect(texts(header)).toEqual(expect.arrayContaining(['Модули', '1 project']))
    navigate(fresh('/', { folder: 'wb' }))
    expect(texts(list({ projects: SHELF }).render().props.children[1])).toContain('3 projects')
  })
})

// The open folder lives in the address. Driven through the methods, as the
// deletion below is: a click is `folderLink(…).onClick`, Back is the browser's
// `popstate`, which address.js hands to the list once it is mounted.
describe('the folder in the address', () => {
  afterEach(() => navigate(fresh('/', {})))

  it('opens on the folder a link names, and links the root without it', () => {
    navigate(fresh('/', { folder: 'wb' }))
    const c = list({})
    expect(c.state.folder).toBe('wb')
    expect(c.folderLink(null).href).toBe('/')
  })

  it('opens on a plain click as a new entry of history, and leaves a modified one to the browser', () => {
    const c = list({})
    const entries = window.history.length
    const modified = { button: 0, metaKey: true, preventDefault: vi.fn() }
    c.folderLink('wb').onClick(modified)
    expect(modified.preventDefault).not.toHaveBeenCalled()
    expect(window.location.search).toBe('')
    expect(c.state.folder).toBeNull()

    const plain = { button: 0, preventDefault: vi.fn() }
    c.folderLink('wb').onClick(plain)
    expect(plain.preventDefault).toHaveBeenCalled()
    expect(window.location.search).toBe('?folder=wb')
    expect(window.history.length).toBe(entries + 1)
    expect(c.state.folder).toBe('wb')
  })

  it('follows Back and Forward while mounted, and stops following once unmounted', () => {
    navigate(fresh('/', { folder: 'wb' }))
    const c = list({})
    c.componentDidMount()
    navigate(fresh('/', {}))
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(c.state.folder).toBeNull()
    navigate(fresh('/', { folder: 'wb' }))
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(c.state.folder).toBe('wb')
    navigate(fresh('/', {}))
    window.dispatchEvent(new PopStateEvent('popstate'))
    c.componentWillUnmount()
    navigate(fresh('/', { folder: 'wb' }))
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(c.state.folder).toBeNull()
  })
})

// -- the arrangement, between visits -----------------------------------------
// Which way the list is drawn and what order it is in are remembered between
// visits. What is pinned here is the two ends of the memory — that a stored
// answer is what the page comes up with, and that choosing one records it.
//
// A cell holding a value the page cannot use is tested in
// `arrangement.test.js`, which drives the real store: store.js is stubbed in
// this file, so a bad value planted through the stub would test the component
// against something the real module cannot produce.

describe('the arrangement of the list', () => {
  /** The component as React builds it: defaultProps applied, constructor run. */
  const built = () => {
    const c = new HammerolaProjects({ ...HammerolaProjects.defaultProps })
    c.setState = vi.fn((patch) => { c.state = { ...c.state, ...patch } })
    return c
  }

  it('opens on what this browser remembered', () => {
    readProjectView.mockReturnValueOnce('list')
    readProjectSort.mockReturnValueOnce('name')
    const c = built()
    expect(c.view).toBe('list')
    expect(c.sort).toBe('name')
  })

  it('opens on its own default when nothing was remembered', () => {
    // `null` is what store.js answers both for an empty cell and for a value it
    // cannot use, so this is also the second half of the bad-value case below.
    const c = built()
    expect(c.view).toBe('grid')
    expect(c.sort).toBe('modified')
  })

  it('records a choice as it makes it', () => {
    const c = built()
    c.choose({ sort: 'name' })
    c.choose({ view: 'list' })
    expect(writeProjectSort).toHaveBeenCalledWith('name')
    expect(writeProjectView).toHaveBeenCalledWith('list')
    expect(c.sort).toBe('name')
    expect(c.view).toBe('list')
  })

  it('records only what was chosen', () => {
    // Both halves travel through one method, and a click sets one of them. The
    // other must not be rewritten with the value it already had — a write per
    // click on an unrelated tab is a cell changing for no reason anybody could
    // trace. Asserted in both directions.
    built().choose({ sort: 'first' })
    expect(writeProjectSort).toHaveBeenCalledWith('first')
    expect(writeProjectView).not.toHaveBeenCalled()

    vi.clearAllMocks()

    built().choose({ view: 'list' })
    expect(writeProjectView).toHaveBeenCalledWith('list')
    expect(writeProjectSort).not.toHaveBeenCalled()
  })

  it('asks storage once, at construction, rather than on every render', () => {
    // And it renders: with only the constructor run, a getter that read
    // storage on every access would pass. Two renders rather than one, because
    // "once per render" and "once ever" are the same count at one.
    const c = built()
    c.props = { ...c.props, projects: [] }
    c.render()
    c.render()
    expect(readProjectView).toHaveBeenCalledTimes(1)
    expect(readProjectSort).toHaveBeenCalledTimes(1)
  })

  it('lights the card the pointer is over, in either view', () => {
    // `cardStyle` is the one thing the two view bodies share, a method reading
    // `this.state` from outside `render()`. Both bodies call it, so a break
    // here is a break in both.
    const c = built()
    const resting = c.cardStyle('a')
    c.state = { ...c.state, hover: 'a' }
    expect(c.cardStyle('a')).not.toBe(resting)
    expect(c.cardStyle('b')).toBe(resting)
  })
})

// -- relative time -----------------------------------------------------------

describe('relTime', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-27T12:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reads the near past in the units a person would use', () => {
    expect(relTime('2026-08-27T11:59:40Z')).toBe('just now')
    expect(relTime('2026-08-27T11:42:00Z')).toBe('18 min ago')
    expect(relTime('2026-08-27T07:00:00Z')).toBe('5 h ago')
    expect(relTime('2026-08-26T11:00:00Z')).toBe('yesterday')
    expect(relTime('2026-08-24T12:00:00Z')).toBe('3 days ago')
  })

  it('gives a date once "ago" stops meaning anything', () => {
    expect(relTime('2026-08-12T09:00:00Z')).toBe('Aug 12')
  })

  it('says so rather than computing on a value it could not read', () => {
    // `built` is written by the model's own script and is not validated beyond
    // being a string, so an unparseable one reaches this page. `NaN min ago` is
    // the failure worth avoiding.
    expect(relTime('')).toBe('—')
    expect(relTime(undefined)).toBe('—')
    expect(relTime('whenever')).toBe('—')
  })
})

// -- the token ---------------------------------------------------------------

/** The page as `open`, `submit` and `signOut` see it. */
function page(token = null) {
  const c = Object.create(HammerolaEntry.prototype)
  c.state = { projects: null, token, busy: false, refused: '', setPassword: false, start: null }
  c.setState = vi.fn((patch) => { c.state = { ...c.state, ...patch } })
  c.open = HammerolaEntry.prototype.open
  c.askStart = HammerolaEntry.prototype.askStart
  return c
}

describe('signing in', () => {
  const as = (login = 'alice', password = 'pw-of-alice') => ({ login, password, newPassword: '' })

  it('stores the session only once the hub has answered with a list', async () => {
    signIn.mockResolvedValue({ token: 'session' })
    loadIndex.mockResolvedValue([CARD])
    const c = page()
    await HammerolaEntry.prototype.signIn.call(c, as())
    expect(signIn).toHaveBeenCalledWith('alice', 'pw-of-alice', '')
    expect(loadIndex).toHaveBeenCalledWith('session')
    expect(writeToken).toHaveBeenCalledWith('session')
    expect(c.state.token).toBe('session')
    expect(c.state.projects).toHaveLength(1)
    expect(c.state.busy).toBe(false)
    expect(c.state.refused).toBe('')
  })

  it('stores NOTHING when the hub refuses the stored session', async () => {
    // The one that matters. A token stored on a refusal would be retried on
    // every later page load, each time landing back on the sign-in screen, and
    // nothing would say the stored value is the problem.
    signIn.mockResolvedValue({ token: 'session' })
    loadIndex.mockRejectedValue(new Unauthorized('403'))
    const c = page()
    await HammerolaEntry.prototype.signIn.call(c, as())
    expect(writeToken).not.toHaveBeenCalled()
    expect(c.state.token).toBeNull()
    expect(c.state.projects).toBeNull()
    expect(c.state.busy).toBe(false)
    expect(c.state.refused).toMatch(/refused/i)
  })

  it('says the login or the password was wrong, and asks for no list', async () => {
    signIn.mockRejectedValue(new AccountRefused('wrong login or password', 403,
      { error: 'wrong login or password' }))
    const c = page()
    await HammerolaEntry.prototype.signIn.call(c, as())
    expect(loadIndex).not.toHaveBeenCalled()
    expect(c.state.refused).toBe('Wrong login or password.')
    expect(c.state.busy).toBe(false)
  })

  it('turns the form to the new password when the hub wants one, spending nothing', async () => {
    signIn.mockRejectedValue(new AccountRefused('set your own password', 403,
      { error: 'set your own password', set_password: true }))
    const c = page()
    await HammerolaEntry.prototype.signIn.call(c, as('owner', 'one-time'))
    expect(c.state.setPassword).toBe(true)
    expect(c.state.refused).toBe('')
    expect(loadIndex).not.toHaveBeenCalled()
  })

  it('shows the hub\'s own sentence for a new password that is too short', async () => {
    signIn.mockRejectedValue(new AccountRefused(
      'the new password is shorter than 8 characters', 422, {}))
    const c = page()
    await HammerolaEntry.prototype.signIn.call(c, { ...as(), newPassword: 'short' })
    expect(c.state.refused).toBe('the new password is shorter than 8 characters')
  })

  it('keeps the reader on the door when the hub could not be reached', async () => {
    // Distinct from a refusal, and the distinction is the reason `Unauthorized`
    // is a class rather than a status number compared at the call site: this
    // path must not clear anything.
    loadIndex.mockRejectedValue(new Error('offline'))
    signIn.mockResolvedValue({ token: 'session' })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const c = page()
    await HammerolaEntry.prototype.signIn.call(c, as())
    expect(writeToken).not.toHaveBeenCalled()
    expect(clearToken).not.toHaveBeenCalled()
    expect(c.state.projects).toBeNull()
    expect(c.state.busy).toBe(false)
    expect(c.state.refused).toMatch(/reach/i)
  })

  it('does not ask the hub about an empty form', async () => {
    const c = page()
    await HammerolaEntry.prototype.signIn.call(c, as('  ', ''))
    expect(signIn).not.toHaveBeenCalled()
    expect(c.state.refused).toBeTruthy()
  })

  it('says it is working while it waits', async () => {
    let release
    signIn.mockResolvedValue({ token: 'session' })
    loadIndex.mockReturnValue(new Promise((r) => { release = () => r([]) }))
    const c = page()
    const done = HammerolaEntry.prototype.signIn.call(c, as())
    expect(c.state.busy).toBe(true)
    await vi.waitFor(() => expect(loadIndex).toHaveBeenCalled())
    release()
    await done
    expect(c.state.busy).toBe(false)
  })
})

describe('a link with a one-time password', () => {
  it('is read value by value, so a + of a login stays one', () => {
    expect(parseLoginLink('#login=a%2Bb%40example.com&otp=0123abcd'))
      .toEqual({ login: 'a+b@example.com', otp: '0123abcd' })
    expect(parseLoginLink('#login=a+b&otp=x')).toEqual({ login: 'a+b', otp: 'x' })
  })

  it('is nothing unless it carries both', () => {
    for (const hash of ['', '#', '#login=owner', '#otp=1', '#other=1', '#login=%E0%A4&otp=1']) {
      expect(parseLoginLink(hash)).toBeNull()
    }
  })

  it('fills the form in and wipes the address bar', () => {
    window.history.replaceState(null, '', '/#login=owner&otp=0123abcd')
    const c = new HammerolaEntry({})
    expect(c.link).toEqual({ login: 'owner', otp: '0123abcd' })
    expect(c.state.setPassword).toBe(true)
    expect(window.location.hash).toBe('')
    const screen = HammerolaEntry.prototype.render.call(c)
    expect(screen.props).toMatchObject({ initialLogin: 'owner', initialPassword: '0123abcd', setPassword: true })
  })
})

describe('what Google\'s callback leaves in the address', () => {
  const arrive = (hash) => {
    window.history.replaceState(null, '', `/${hash}`)
    return new HammerolaEntry({})
  }

  it('reads each value on its own', () => {
    expect(parseFragment('#signin=no-account&email=a%2Bb%40example.com'))
      .toEqual({ signin: 'no-account', email: 'a+b@example.com' })
  })

  it('stores a session as the token, wipes the address, and goes on to the list', () => {
    const c = arrive('#session=abc-DEF_123')
    expect(writeToken).toHaveBeenCalledWith('abc-DEF_123')
    expect(c.state.token).toBe('abc-DEF_123')
    expect(c.state.refused).toBe('')
    expect(window.location.hash).toBe('')
    const opened = page('abc-DEF_123')
    loadIndex.mockResolvedValue([CARD])
    HammerolaEntry.prototype.componentDidMount.call(opened)
    expect(loadIndex).toHaveBeenCalledWith('abc-DEF_123')
  })

  describe('on a closed address', () => {
    const FROM = '/project/p1/latest/'

    it('is returned to once the cookie is made: /api/v1/me with the session, then the same address', async () => {
      takeReturnAddress.mockReturnValueOnce(FROM)
      const c = arrive('#session=abc-DEF_123')
      c.replace = vi.fn()
      HammerolaEntry.prototype.componentDidMount.call(c)
      await vi.waitFor(() => expect(c.replace).toHaveBeenCalledWith(FROM))
      expect(writeToken).toHaveBeenCalledWith('abc-DEF_123')
      expect(loadMe).toHaveBeenCalledWith('abc-DEF_123')
      expect(loadIndex).not.toHaveBeenCalled()
    })

    it('is returned to even when /api/v1/me failed', async () => {
      loadMe.mockRejectedValueOnce(new TypeError('offline'))
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      takeReturnAddress.mockReturnValueOnce(FROM)
      const c = arrive('#session=abc')
      c.replace = vi.fn()
      HammerolaEntry.prototype.componentDidMount.call(c)
      await vi.waitFor(() => expect(c.replace).toHaveBeenCalledWith(FROM))
    })

    it('goes to the list when no address was kept, and does not take another site\'s', () => {
      expect(arrive('#session=abc').returnTo).toBeNull()
      for (const other of ['//evil.example/x', 'https://evil.example/', '/\\evil.example', '']) {
        takeReturnAddress.mockReturnValueOnce(other)
        expect(arrive('#session=abc').returnTo).toBeNull()
      }
      expect(sameSiteAddress(FROM)).toBe(FROM)
    })

    it('forgets the kept address when the sign-in was refused, and stays at the door', () => {
      takeReturnAddress.mockReturnValueOnce(FROM)
      const c = arrive('#signin=cancelled')
      expect(takeReturnAddress).toHaveBeenCalledTimes(1)
      expect(c.returnTo).toBeNull()
    })
  })

  describe('Sign in with Google', () => {
    const doorOf = (c) => {
      const door = new HammerolaLogin({
        ...HammerolaLogin.defaultProps, ...HammerolaEntry.prototype.render.call(c).props,
        start: { google: true },
      })
      return links(door.render()).find((a) => a.props.href === '/auth/google')
    }

    afterEach(() => { window.history.replaceState(null, '', '/') })

    it('keeps a closed address before leaving for Google', () => {
      window.history.replaceState(null, '', '/project/p1/latest/?files=k')
      doorOf(page(null)).props.onClick()
      expect(rememberReturnAddress).toHaveBeenCalledWith('/project/p1/latest/?files=k')
    })

    it('keeps nothing on the front page itself, and drops an address an abandoned sign-in left', () => {
      window.history.replaceState(null, '', '/')
      const door = doorOf(page(null))
      takeReturnAddress.mockClear()
      door.props.onClick()
      expect(rememberReturnAddress).not.toHaveBeenCalled()
      expect(takeReturnAddress).toHaveBeenCalledTimes(1)
    })
  })

  it('says why a sign-in failed under the form, and wipes the address', () => {
    const c = arrive('#signin=expired')
    expect(c.state.refused).toBe('Sign-in took too long, try again')
    expect(c.state.token).toBeNull()
    expect(writeToken).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('')
  })

  it.each([
    ['#signin=expired', 'Sign-in took too long, try again'],
    ['#signin=cancelled', 'Sign-in was cancelled'],
    ['#signin=google-unreachable', 'The hub could not reach Google'],
    ['#signin=refused', "Google's answer did not check out"],
    ['#signin=no-account&email=alice%40gmail.com', 'No account for alice@gmail.com on this hub. Ask its admin.'],
    ['#signin=other-google-account',
      "This account is linked to another Google account. Ask the hub's admin to delete and re-create it."],
    ['#signin=google-refused&error=invalid_client',
      "Google refused the hub's request (invalid_client); check GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET"],
  ])('%s is told as the exact sentence', (hash, sentence) => {
    expect(signInMessage(parseFragment(hash))).toBe(sentence)
  })

  it('says nothing for a reason it does not know', () => {
    expect(signInMessage(parseFragment('#signin=whatever'))).toBe('')
    expect(arrive('#signin=whatever').state.refused).toBe('')
  })
})

describe('arriving with a token already stored', () => {
  it('goes straight to the list without asking again', async () => {
    loadIndex.mockResolvedValue([CARD])
    const c = page('remembered')
    await HammerolaEntry.prototype.componentDidMount.call(c)
    await vi.waitFor(() => expect(c.state.projects).not.toBeNull())
    expect(loadIndex).toHaveBeenCalledWith('remembered')
  })

  it('asks for no list when there is no token, and asks /start instead', () => {
    // Both halves are asserted. It does ask the hub ONE thing on this path —
    // whether anything is published here, which is what the door's block is
    // drawn from. That is the public route and it carries no token; the
    // guarded one is not touched.
    const c = page(null)
    HammerolaEntry.prototype.componentDidMount.call(c)
    expect(loadIndex).not.toHaveBeenCalled()
    expect(loadStart).toHaveBeenCalledTimes(1)
  })

  it('forgets a stored token the hub no longer accepts', async () => {
    // Rotated on the hub, or this browser has been shut for a month. It has to
    // land exactly where a mistyped one does, and the stale value has to go —
    // otherwise every visit from here on starts by being refused.
    loadIndex.mockRejectedValue(new Unauthorized('403'))
    const c = page('stale')
    await HammerolaEntry.prototype.componentDidMount.call(c)
    await vi.waitFor(() => expect(c.state.refused).toBeTruthy())
    expect(clearToken).toHaveBeenCalled()
    expect(c.state.token).toBeNull()
  })

  it('reads the token at construction, so a fresh tab uses what was stored', () => {
    readToken.mockReturnValueOnce('remembered')
    const c = new HammerolaEntry({})
    expect(c.state.token).toBe('remembered')
    expect(c.state.projects).toBeNull()
  })
})

describe('signing out', () => {
  it('ends the sign-in at the hub and erases the cookie, then forgets the token', () => {
    const c = page('sekrit')
    HammerolaEntry.prototype.signOut.call(c)
    expect(logout).toHaveBeenCalledWith('sekrit')
    expect(clearSessionCookie).toHaveBeenCalled()
    expect(clearToken).toHaveBeenCalled()
  })

  it('forgets everything in the browser even when the hub cannot be reached', async () => {
    logout.mockRejectedValue(new TypeError('offline'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const c = page('sekrit')
    c.state = { ...c.state, projects: [projectCard(CARD)] }
    HammerolaEntry.prototype.signOut.call(c)
    await vi.waitFor(() => expect(console.warn).toHaveBeenCalledWith('logout', expect.any(TypeError)))
    expect(clearSessionCookie).toHaveBeenCalled()
    expect(clearToken).toHaveBeenCalled()
    expect(c.state).toMatchObject({ token: null, projects: null })
  })

  it('takes the token out of storage and the list off the screen', () => {
    // Both halves, because the list is the thing the token bought: clearing the
    // key while leaving the cards rendered would show a signed-out page full of
    // what only a signed-in one may see.
    const c = page('sekrit')
    c.state = { ...c.state, projects: [projectCard(CARD)] }
    HammerolaEntry.prototype.signOut.call(c)
    expect(clearToken).toHaveBeenCalled()
    expect(c.state.token).toBeNull()
    expect(c.state.projects).toBeNull()
  })
})

// -- a project address the hub did not open -----------------------------------

describe('the front page on the address of a closed project', () => {
  const ADDRESS = '/project/p1/latest/'
  const closedPage = (token) => {
    const c = page(token)
    c.reload = vi.fn()
    return c
  }

  beforeEach(() => { window.history.replaceState(null, '', ADDRESS) })
  afterEach(() => { window.history.replaceState(null, '', '/') })

  it('asks /api/v1/me once with the token, which sets the cookie, and reloads the address', async () => {
    const c = closedPage('sekrit')
    HammerolaEntry.prototype.componentDidMount.call(c)
    await vi.waitFor(() => expect(c.reload).toHaveBeenCalledTimes(1))
    expect(writeClosedTried).toHaveBeenCalledWith(ADDRESS)
    expect(loadMe).toHaveBeenCalledWith('sekrit')
    expect(loadIndex).not.toHaveBeenCalled()
  })

  it('reloads even when /api/v1/me failed: the address is marked tried', async () => {
    loadMe.mockRejectedValueOnce(new TypeError('offline'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const c = closedPage('sekrit')
    HammerolaEntry.prototype.componentDidMount.call(c)
    await vi.waitFor(() => expect(c.reload).toHaveBeenCalledTimes(1))
    expect(writeClosedTried).toHaveBeenCalledWith(ADDRESS)
  })

  it('does not try twice: the door says there is no such project', () => {
    readClosedTried.mockReturnValueOnce(true)
    const c = closedPage('sekrit')
    HammerolaEntry.prototype.componentDidMount.call(c)
    expect(loadMe).not.toHaveBeenCalled()
    expect(c.reload).not.toHaveBeenCalled()
    expect(loadIndex).not.toHaveBeenCalled()
    const screen = HammerolaEntry.prototype.render.call(c)
    expect(screen.type.name).toBe('HammerolaLogin')
    expect(screen.props.notice).toBe('No such project, or no access to it.')
    expect(CLOSED_ADDRESS).toBe('No such project, or no access to it.')
  })

  it('shows the same line without a token, and asks for no list', () => {
    const c = closedPage(null)
    HammerolaEntry.prototype.componentDidMount.call(c)
    expect(loadMe).not.toHaveBeenCalled()
    expect(loadIndex).not.toHaveBeenCalled()
    expect(HammerolaEntry.prototype.render.call(c).props.notice).toBe(CLOSED_ADDRESS)
    const door = new HammerolaLogin({ ...HammerolaLogin.defaultProps, notice: CLOSED_ADDRESS })
    expect(texts(door.render())).toContain(CLOSED_ADDRESS)
  })

  it('reloads the same address after a sign-in, with the cookie it has made, and shows no list', async () => {
    signIn.mockResolvedValue({ token: 'session' })
    const c = closedPage(null)
    await HammerolaEntry.prototype.signIn.call(c, { login: 'alice', password: 'pw-of-alice', newPassword: '' })
    expect(writeToken).toHaveBeenCalledWith('session')
    expect(loadMe).toHaveBeenCalledWith('session')
    expect(c.reload).toHaveBeenCalledTimes(1)
    expect(loadIndex).not.toHaveBeenCalled()
    expect(c.state.projects).toBeNull()
  })

  it('says nothing of a closed address on the front page itself', () => {
    window.history.replaceState(null, '', '/')
    const c = closedPage(null)
    expect(HammerolaEntry.prototype.render.call(c).props.notice).toBe('')
  })
})

// -- which screen ------------------------------------------------------------

describe('which screen is drawn', () => {
  const screenOf = (state) => {
    const c = Object.create(HammerolaEntry.prototype)
    c.state = { projects: null, token: null, busy: false, refused: '', ...state }
    return HammerolaEntry.prototype.render.call(c).type
  }

  it('is the door until there is a list', () => {
    // Including "a token is stored but the fetch has not come back": there is
    // nothing to draw a list from yet, and the alternative is a flash of an
    // empty list that then fills in.
    expect(screenOf({}).name).toBe('HammerolaLogin')
    expect(screenOf({ token: 'sekrit', busy: true }).name).toBe('HammerolaLogin')
    expect(screenOf({ refused: 'no' }).name).toBe('HammerolaLogin')
  })

  it('is the list once the hub answered — including with nothing', () => {
    // `[]` is a real answer: this hub has no projects yet. It must not fall back
    // to the sign-in screen, which would read as "your token stopped working".
    expect(screenOf({ token: 'sekrit', projects: [] }).name).toBe('HammerolaProjects')
    expect(screenOf({ token: 'sekrit', projects: [projectCard(CARD)] }).name)
      .toBe('HammerolaProjects')
  })
})

// -- the block for an agent, on the door ------------------------------------
//
// Seven lines somebody copies and hands to their agent: where the client is,
// what this hub's address is, the command that installs the client, the one
// that writes the skill, the one that logs in and stores this address, read
// the skill and follow it, ask the owner for the token. What is pinned here is
// the properties that are decisions rather than layout — it appears at every
// arrival at the door AND
// ONLY ON A HUB WITH NOTHING PUBLISHED, every address in it is BUILT from the
// browser's origin and the manifest's paths, it carries no token, and it never
// claims to have copied itself when it has not.
//
// `startHint` answers `empty: false` for a hub with projects, because the list
// draws the block there, so the assertion that the DOOR does not is the only
// thing holding that line (the second test below).
//
// WHAT IS NOT HERE is what the manifest has to say for the paths to exist at
// all: that lives in start.test.js, where hub.js is the real module.

const HINT = { skill: '/start/skill.tar.gz', client: '/start/hammerola', empty: true }
/** A hub reached at an address nothing in this repository could have written. */
const AT = { origin: 'https://hub.example', ...HINT }
/** The same hub, once something has been published on it. */
const FULL = { ...AT, empty: false }

/** A HammerolaLogin as React builds one: defaultProps applied, state seeded. */
function login(props) {
  const c = new HammerolaLogin({ ...HammerolaLogin.defaultProps, ...props })
  c.setState = vi.fn((patch) => { c.state = { ...c.state, ...patch } })
  return c
}

/** The sign-in screen exactly as the page hands it over, as an element tree. */
function drawnDoor(entryState) {
  const c = Object.create(HammerolaEntry.prototype)
  c.state = {
    projects: null, token: null, busy: false, refused: '', start: null, ...entryState,
  }
  const screen = HammerolaEntry.prototype.render.call(c)
  expect(screen.type).toBe(HammerolaLogin)
  return HammerolaLogin.prototype.render.call(login(screen.props))
}

const fields = (tree) => collect(tree, (el) => (el.type === 'input' ? el : undefined))

describe('the Google link on the door', () => {
  const google = (hint) => links(drawnDoor({ start: hint }))
    .filter((el) => el.props.href === '/auth/google')

  it('is a plain link to /auth/google where the hub takes Google', () => {
    const [link] = google({ ...FULL, google: true })
    expect(link.props.children).toBe('Sign in with Google')
  })

  it('is not there where the hub does not, or has not answered', () => {
    expect(google({ ...FULL, google: false })).toEqual([])
    expect(google(null)).toEqual([])
  })
})

describe('the block for an agent', () => {
  it('is on the door, line for line, when the hub says it has nothing', () => {
    const drawn = texts(drawnDoor({ start: AT }))
    for (const line of agentBrief(AT)) expect(drawn).toContain(line)
  })

  it('is not on the door when the hub has something on it', () => {
    // THE ASSERTION THE GATE BECAME. The paths reach this screen on a hub with
    // forty projects exactly as they do on an empty one — the list needs them
    // there — so `empty` is the whole of what keeps the block off the door, and
    // a heading reading "Nothing published here yet" over a hub full of work is
    // what it costs to lose it.
    const drawn = texts(drawnDoor({ start: FULL }))
    for (const line of agentBrief(FULL)) expect(drawn).not.toContain(line)
    expect(drawn).not.toContain('Nothing published here yet')
    expect(drawn).toContain('Sign in')
    expect(fields(drawnDoor({ start: FULL }))).toHaveLength(2)
  })

  it('is not on the door when the hub was never asked', () => {
    // The other `null`: a hub that did not answer, or answered something this
    // page could not read (hub.js). There is nothing to draw a block out of,
    // and the form has to be the form all the same.
    const drawn = texts(drawnDoor({ start: null }))
    for (const line of agentBrief(AT)) expect(drawn).not.toContain(line)
    expect(drawn).not.toContain('Nothing published here yet')
    expect(drawn).toContain('Sign in')
    expect(fields(drawnDoor({ start: null }))).toHaveLength(2)
  })

  it('builds every address out of the origin and the manifest paths', () => {
    // THE POINT OF THE WHOLE FILE-FULL: nothing in the bundle names a host, and
    // nothing names the path either — the origin is the browser's and the path
    // is the hub's own answer. Fed an address and a path no deployment uses,
    // the block has to print exactly those, in the `curl` command and in the
    // `login` line: a `curl` against a hardcoded path is the same bug moved
    // somewhere nobody reads.
    const odd = {
      origin: 'https://elsewhere.example:8443',
      skill: '/get/s.tar.gz',
      client: '/get/tool',
      empty: true,
    }
    const drawn = texts(drawnDoor({ start: odd }))
    expect(drawn).toContain('Hub: https://elsewhere.example:8443')
    expect(drawn.join('\n')).toContain('curl -fsSL https://elsewhere.example:8443/get/tool')
    expect(drawn.join('\n')).toContain('hammerola login https://elsewhere.example:8443')
  })

  it('installs the skill through `login` rather than asking for it to be installed', () => {
    // The client never looks at the agent's skills directory by itself
    // (`hammerola/skill.py`), so "install the skill" is work the reader has to
    // work out. These two commands are the whole of it: `login` writes the
    // skill once the password is accepted (`hammerola/setup.py`).
    const copied = agentBrief(AT).join('\n')
    expect(copied).toContain(`curl -fsSL ${AT.origin}${AT.client} -o ~/.local/bin/hammerola`)
    expect(copied).toContain(`hammerola login ${AT.origin}`)
    // No address of the skill itself: it arrives through the client, and a
    // second way of getting it is a second way of getting a stale one.
    expect(copied).not.toContain(HINT.skill)
  })

  it('joins the browser\'s own origin to what the hub answered', async () => {
    // The other half of the same rule, at the place the two meet: the origin is
    // read off the page rather than stored anywhere, so this compares against
    // what the environment says and not against a string.
    loadStart.mockImplementation(async () => HINT)
    const c = page()
    await c.askStart()
    expect(c.state.start).toEqual({ origin: window.location.origin, ...HINT })
  })

  it('carries no token and grows no field for one', () => {
    // The secret goes from a person to a person; the block only says where it
    // is. A field here would be a credential in whatever the reader pasted this
    // into.
    const copied = agentBrief(AT).join('\n')
    expect(copied).toContain('Token: your personal token (account menu → Personal token)')
    expect(copied).not.toMatch(/EDIT_TOKEN/)
    // Two fields on the whole screen, and they are the sign-in's: login and password.
    expect(fields(drawnDoor({ start: AT }))).toHaveLength(2)
  })

  it('grows the two fields of a new password once the hub asks for one', () => {
    const c = Object.create(HammerolaEntry.prototype)
    c.state = {
      projects: null, token: null, busy: false, refused: '', setPassword: true, start: null,
    }
    const screen = HammerolaEntry.prototype.render.call(c)
    const drawn = HammerolaLogin.prototype.render.call(login(screen.props))
    expect(fields(drawn)).toHaveLength(4)
    expect(texts(drawn)).toContain('Set password and sign in')
  })

  it('refuses two new passwords that differ, without asking the hub', () => {
    const onSubmit = vi.fn()
    const c = login({ setPassword: true, onSubmit })
    c.state = { ...c.state, login: 'owner', password: 'otp', fresh: 'abcdefgh', repeat: 'abcdefgX' }
    c.submit()
    expect(onSubmit).not.toHaveBeenCalled()
    expect(c.state.mismatch).toBe(true)
    c.state = { ...c.state, repeat: 'abcdefgh' }
    c.submit()
    expect(onSubmit).toHaveBeenCalledWith({ login: 'owner', password: 'otp', newPassword: 'abcdefgh' })
  })

  it('asks for the new password when both fields are empty, without asking the hub', () => {
    const onSubmit = vi.fn()
    const c = login({ setPassword: true, onSubmit })
    c.state = { ...c.state, login: 'owner', password: 'otp', fresh: '', repeat: '' }
    c.submit()
    expect(onSubmit).not.toHaveBeenCalled()
    expect(c.state.missing).toBe(true)
  })

  it('says nothing this page cannot say', () => {
    // Five lines, no explanation of what any of it is: two of them install the
    // client and, through `login`, the skill, and everything about hammerola is
    // written there. A block that grew a second account of it would be a copy
    // going stale on a page whose reader has not read the first one yet.
    expect(agentBrief(AT)).toHaveLength(5)
  })

  it('is handed no token to print, whatever the page is holding', () => {
    // The lines CAN carry a token, and the door is where they must not: its
    // reader has not got in, so a token on that screen could only be somebody
    // else's.
    //
    // DRIVEN FROM THE PAGE, not from the screen, because what keeps the door's
    // copy tokenless is not a check inside it: it is that `render` hands the
    // token to the list and to nothing else. Asserted on the props as well as
    // on the text, so that passing it down "harmlessly" fails here rather than
    // the first time something prints it.
    const c = Object.create(HammerolaEntry.prototype)
    c.state = { projects: null, token: 'sekrit', busy: false, refused: '', start: AT }
    const screen = HammerolaEntry.prototype.render.call(c)
    expect(screen.type).toBe(HammerolaLogin)
    expect(Object.values(screen.props)).not.toContain('sekrit')
    const drawn = texts(HammerolaLogin.prototype.render.call(login(screen.props)))
    expect(drawn.join('\n')).not.toContain('sekrit')
    expect(drawn).toContain(agentBrief(AT)[4])
  })
})

// -- the last line: where the token is, never the token ---------------------

describe('the last line of the brief', () => {
  it('points at the account menu', () => {
    expect(agentBrief(AT)[4]).toBe('Token: your personal token (account menu → Personal token)')
  })

  it('carries no token, whatever the caller holds', () => {
    // The block is pasted into chats and agents; a token printed in it would be
    // a credential in a string nobody guards. The caller that still passes one
    // gets the same lines.
    expect(agentBrief({ ...AT, token: 'sekrit' })).toEqual(agentBrief(AT))
    expect(agentBrief({ ...AT, token: 'sekrit' }).join('\n')).not.toMatch(/sekrit/)
  })
})

describe('when the page asks the hub about itself', () => {
  it('asks on a page load with no token, which is the arrival it exists for', async () => {
    // The case that actually happens: somebody deployed this, opened it, and
    // has no token. Asserted end to end rather than by counting the
    // `askStart()` call, so that a mount which asks and then drops the answer
    // fails here too.
    loadStart.mockImplementation(async () => HINT)
    const c = page(null)
    await HammerolaEntry.prototype.componentDidMount.call(c)
    await vi.waitFor(() => expect(c.state.start).not.toBeNull())
    expect(loadStart).toHaveBeenCalledTimes(1)
    expect(c.state.start).toEqual({ origin: window.location.origin, ...HINT })
  })

  it('asks for a reader who has a token too, and after their list has come back', async () => {
    // A reader with a token is asked too, because the list draws the block.
    // Asserted end to end — the answer has to reach `start`, not merely be
    // requested — and the list is asserted first, because the ask is
    // deliberately behind it: this is the screen that reads it.
    loadIndex.mockResolvedValue([CARD])
    loadStart.mockImplementation(async () => ({ ...HINT, empty: false }))
    const c = page('remembered')
    await HammerolaEntry.prototype.componentDidMount.call(c)
    await vi.waitFor(() => expect(c.state.projects).not.toBeNull())
    await vi.waitFor(() => expect(c.state.start).not.toBeNull())
    expect(loadStart).toHaveBeenCalledTimes(1)
    expect(c.state.start).toEqual({ origin: window.location.origin, ...HINT, empty: false })
  })

  it('asks once, however often the door is arrived at', async () => {
    loadStart.mockImplementation(async () => HINT)
    const c = page()
    await c.askStart()
    await c.askStart()
    expect(loadStart).toHaveBeenCalledTimes(1)
  })

  it('asks after signing out', async () => {
    // The arrival that never passes through a page load: the list was on the
    // screen a moment ago, and this is a hub with nothing on it.
    loadStart.mockImplementation(async () => HINT)
    const c = page('sekrit')
    c.state = { ...c.state, projects: [projectCard(CARD)] }
    await HammerolaEntry.prototype.signOut.call(c)
    await vi.waitFor(() => expect(c.state.start).not.toBeNull())
    expect(c.state.start).toEqual({ origin: window.location.origin, ...HINT })
  })

  it('asks after the hub refused a token', async () => {
    // Quite possibly the owner, setting the hub up with the wrong string in the
    // browser — which is exactly the reader the block is written for.
    loadIndex.mockRejectedValue(new Unauthorized('403'))
    loadStart.mockImplementation(async () => HINT)
    const c = page('stale')
    await HammerolaEntry.prototype.componentDidMount.call(c)
    await vi.waitFor(() => expect(c.state.start).not.toBeNull())
  })

  it('does not ask a hub that just failed to answer anything', async () => {
    // Distinct from a refusal, and the distinction is deliberate: the hub could
    // not be reached, so another question is one more request nobody can get an
    // answer to. The door still works; there is simply no block on it.
    loadIndex.mockRejectedValue(new Error('offline'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    signIn.mockResolvedValue({ token: 'session' })
    const c = page()
    await HammerolaEntry.prototype.signIn.call(c, { login: 'alice', password: 'pw-of-alice', newPassword: '' })
    expect(loadStart).not.toHaveBeenCalled()
    expect(c.state.start).toBeNull()
  })

  it('keeps the paths when the hub answered that it has projects', async () => {
    // A hub with projects hands the paths over with `empty: false` on them,
    // because the list has to print them on such a hub. `null` means one thing
    // — the hub was not asked, or could not be read — which is the test below.
    loadStart.mockImplementation(async () => ({ ...HINT, empty: false }))
    const c = page()
    await c.askStart()
    expect(c.state.start).toEqual({ origin: window.location.origin, ...HINT, empty: false })
  })

  it('asks again after an ask that brought nothing back', async () => {
    // THE BUG THIS IS FOR, in the order it happens: the door opens, `/start`
    // does not answer, and the reader then types a token the hub refuses — the
    // arrival the block is most written for, since somebody typing a token into
    // an empty hub is usually its owner. With the flag set on the REQUEST that
    // second arrival found the question already asked and drew nothing until a
    // reload; set on the ANSWER, it asks again and gets one.
    loadStart.mockImplementation(async () => null)
    const c = page()
    await c.askStart()
    expect(c.state.start).toBeNull()

    loadStart.mockImplementation(async () => HINT)
    await c.askStart()
    expect(loadStart).toHaveBeenCalledTimes(2)
    expect(c.state.start).toEqual({ origin: window.location.origin, ...HINT })
  })

  it('asks again after an ask that threw, rather than handing back the wreck', async () => {
    // Unreachable today, written anyway: `loadStart` resolves for every
    // failure it can have, and `startHint` sits outside its `try` on purpose so
    // that a defect in this bundle arrives as a stack trace (hub.js). If the
    // flight were cleared on the fulfilled branch alone, a rejected promise
    // would sit in `this.asking` and every later arrival at the door would get
    // it back without a request, so the block would never appear again.
    loadStart.mockImplementationOnce(async () => { throw new Error('defect') })
    const c = page()
    await expect(c.askStart()).rejects.toThrow('defect')
    expect(c.state.start).toBeNull()

    loadStart.mockImplementation(async () => HINT)
    await c.askStart()
    expect(loadStart).toHaveBeenCalledTimes(2)
    expect(c.state.start).toEqual({ origin: window.location.origin, ...HINT })
  })

  it('asks once for two arrivals inside one flight', async () => {
    // The other direction of the same field. Nothing overlaps them in the
    // browser today, but "ask once" has to mean once whether or not the first
    // answer has landed — otherwise moving the flag off the request traded one
    // wasted ask for two live ones.
    let answer
    loadStart.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
    const c = page()
    const first = c.askStart()
    const second = c.askStart()
    expect(loadStart).toHaveBeenCalledTimes(1)
    answer(HINT)
    await Promise.all([first, second])
    expect(c.state.start).toEqual({ origin: window.location.origin, ...HINT })
  })

  it('leaves the question about /start unasked and unanswered', async () => {
    // The constructor seeds everything the block hangs off — `start`,
    // `answered` and `asking` — and every other test here builds the page with
    // `Object.create`, so this is the only one that runs it. A wrong seed is
    // the door never asking `/start` for the life of the tab, or the block
    // drawn on a hub that never said it was empty. Asserted through a real ask
    // rather than by reading the fields.
    loadStart.mockImplementation(async () => HINT)
    const c = new HammerolaEntry({})
    c.setState = vi.fn((patch) => { c.state = { ...c.state, ...patch } })
    expect(c.state.start).toBeNull()

    const flight = c.askStart()
    // Synchronously, before the answer: an `asking` seeded with a pending
    // promise is handed back instead, and no request is made at all.
    expect(loadStart).toHaveBeenCalledTimes(1)
    await flight
    expect(c.state.start).toEqual({ origin: window.location.origin, ...HINT })
  })
})

describe('copying the block', () => {
  const clipboardOf = (writeText) => {
    vi.stubGlobal('navigator', { clipboard: writeText ? { writeText } : undefined })
  }

  it('writes every line of it, in one piece', async () => {
    // One message, not five: the reason the button exists is that a person
    // selecting three addresses out of a box by hand drops a character off one.
    const writeText = vi.fn(async () => {})
    clipboardOf(writeText)
    const c = login({ start: AT })
    await c.copy()
    expect(writeText).toHaveBeenCalledWith(agentBrief(AT).join('\n'))
    expect(c.state.copied).toBe('done')
    expect(texts(HammerolaLogin.prototype.render.call(c))).toContain('Copied')
  })

  it('does not claim to have copied where there is no clipboard', async () => {
    // `navigator.clipboard` is absent in an insecure context, which a hub on a
    // plain http address inside a network is. Saying "Copied" there leaves
    // somebody pasting whatever was in the buffer before.
    clipboardOf(null)
    const c = login({ start: AT })
    await c.copy()
    expect(c.state.copied).toBe('none')
    const drawn = texts(HammerolaLogin.prototype.render.call(c))
    expect(drawn).not.toContain('Copied')
    expect(drawn).toContain('Copy by hand')
  })

  it('says so when the clipboard refused', async () => {
    // Rejected rather than absent: the document was not focused, or the
    // permission was denied. Same rule, and the failure must not be silent
    // either — the button is the only report there is.
    clipboardOf(vi.fn(async () => { throw new DOMException('not focused') }))
    const c = login({ start: AT })
    await c.copy()
    expect(c.state.copied).toBe('failed')
    expect(texts(HammerolaLogin.prototype.render.call(c))).toContain('Copy failed')
  })

  it('does nothing at all when there is no block to copy', async () => {
    const writeText = vi.fn(async () => {})
    clipboardOf(writeText)
    const c = login({ start: null })
    await c.copy()
    expect(writeText).not.toHaveBeenCalled()
    expect(c.state.copied).toBe('')
  })

  it('drops its verdict when the block underneath it changes', () => {
    // A verdict is about the text that was copied. `Copied` over lines that have
    // since changed claims a clipboard holding something else, and `Copy failed`
    // reports a failure that happened to different ones — neither correctable by
    // the reader, since the button says nothing more until it is pressed again.
    const c = login({ start: AT })
    c.state = { ...c.state, copied: 'failed' }
    c.props = { ...c.props, start: { origin: 'https://moved.example', ...HINT } }
    HammerolaLogin.prototype.componentDidUpdate.call(c, { start: AT })
    expect(c.state.copied).toBe('')
    expect(texts(HammerolaLogin.prototype.render.call(c))).toContain('Copy')
  })

  it('leaves the verdict alone while the block is the same', () => {
    // The other half: every keystroke in the token field re-renders this screen,
    // and a `Copied` that vanished on the next one would be a button that
    // answered and then took it back.
    const c = login({ start: AT })
    c.state = { ...c.state, copied: 'done' }
    HammerolaLogin.prototype.componentDidUpdate.call(c, { start: AT })
    expect(c.state.copied).toBe('done')
  })

  it('clears the last verdict before trying again', async () => {
    // A retry must not read as its own result for however long the clipboard
    // takes to answer.
    const c = login({ start: AT })
    const seen = []
    clipboardOf(vi.fn(async () => { seen.push(c.state.copied) }))
    c.state = { ...c.state, copied: 'failed' }
    await c.copy()
    expect(seen).toEqual([''])
    expect(c.state.copied).toBe('done')
  })
})

// -- the footer of the list: one caption, and the same block ------------------
//
// The list is behind an account, and its reader is the owner who already has
// one. What is pinned here is that the block is drawn from what the page was handed, that the
// lines it copies are the lines it drew, and that it is drawn ON EVERY HUB: the
// door's `empty` is the door's, and a page that only offered the brief while the
// list was empty would offer it for the one hour of a hub's life when nobody
// needs a page to find it.

/** The list as the page hands it over: defaultProps applied, state seeded. */
function list(props) {
  const c = new HammerolaProjects({ ...HammerolaProjects.defaultProps, projects: [], ...props })
  c.setState = vi.fn((patch) => { c.state = { ...c.state, ...patch } })
  return c
}

const clipboard = (writeText) => {
  vi.stubGlobal('navigator', { clipboard: writeText ? { writeText } : undefined })
}

describe('the caption under the list', () => {
  it('says both halves of it, in one line', () => {
    // Shorter, not smaller. The two claims are the whole of the sentence: a
    // project is listed from its first commit, and a push into the local `dev`
    // slot never lists one. Asserted as ONE string carrying both, so a reading
    // that found them in two strings fails.
    const drawn = texts(list({}).render())
    const said = drawn.filter((line) => line.includes('git push'))
    expect(said).toHaveLength(1)
    expect(said[0]).toMatch(/listed/)
    expect(said[0]).toMatch(/`dev`/)
    expect(said[0]).toMatch(/never/)
  })
})

describe('the block on the list', () => {
  it('draws the brief, with no token in it, under the caption', () => {
    const c = list({ start: AT, token: 'sekrit' })
    const drawn = texts(c.render())
    for (const line of agentBrief(AT)) expect(drawn).toContain(line)
    expect(drawn.join('\n')).not.toContain('sekrit')
    // UNDER IT, in that order: the caption answers why a project is or is not
    // in the list above, and the block answers what to do next. Reversed, the
    // page offers the next step before saying what the step is about.
    const at = (needle) => drawn.findIndex((line) => line.includes(needle))
    expect(at('git push')).toBeGreaterThan(-1)
    expect(at('Hand this to your agent')).toBeGreaterThan(at('git push'))
  })

  it('says where the token is, beside the button that copies the lines', () => {
    const drawn = texts(list({ start: AT, token: 'sekrit' }).render())
    expect(drawn.join('\n')).toMatch(/personal token/)
    expect(drawn).toContain('Copy')
  })

  it('is there on a hub with projects on it, which is the hub it is for', () => {
    // THE POINT OF THE SECOND BLOCK. `empty: false` is what takes the door's
    // copy down and it must do nothing at all here: the reader is the owner,
    // and what they are doing on a hub that already has projects is starting
    // the next one. Drawn beside a real card, because "the footer of an empty
    // page" is exactly the state this must not be limited to.
    const c = list({ start: FULL, token: 'sekrit', projects: [projectCard(CARD)] })
    const drawn = texts(c.render())
    for (const line of agentBrief(FULL)) expect(drawn).toContain(line)
    expect(drawn).toContain('Hand this to your agent')
  })

  it('is not there at all until the paths have come back', () => {
    // The one state that takes it down: a hub that was not asked, or answered
    // something unreadable. There is nothing to print.
    const c = list({ start: null, token: 'sekrit', projects: [projectCard(CARD)] })
    const drawn = texts(c.render())
    expect(drawn).not.toContain('Hand this to your agent')
    for (const line of agentBrief(AT)) expect(drawn).not.toContain(line)
  })

  it('copies the lines it drew, and no others', async () => {
    // The rule the door keeps holds here too: what is copied cannot differ
    // from what is read. Both come from `brief()`.
    const writeText = vi.fn(async () => {})
    clipboard(writeText)
    const c = list({ start: AT, token: 'sekrit' })
    await c.copy()
    const drawn = texts(c.render())
    expect(writeText).toHaveBeenCalledWith(drawn.filter((line) => (
      agentBrief(AT).includes(line)
    )).join('\n'))
    expect(writeText).toHaveBeenCalledWith(agentBrief(AT).join('\n'))
    expect(drawn).toContain('Copied')
  })

  it('does not claim to have copied where there is no clipboard', async () => {
    // The case this hub is actually deployed in as often as not: plain http on
    // a local network is an insecure context, and `navigator.clipboard` is
    // simply absent there. The button has to send the reader to select the
    // lines by hand rather than leave them pasting whatever was in the buffer.
    clipboard(null)
    const c = list({ start: AT, token: 'sekrit' })
    await c.copy()
    expect(c.state.copied).toBe('none')
    const drawn = texts(c.render())
    expect(drawn).toContain('Copy by hand')
    expect(drawn).not.toContain('Copied')
  })

  it('says so when the clipboard refused', async () => {
    clipboard(vi.fn(async () => { throw new DOMException('not focused') }))
    const c = list({ start: AT, token: 'sekrit' })
    await c.copy()
    expect(c.state.copied).toBe('failed')
    expect(texts(c.render())).toContain('Copy failed')
  })

  it('does nothing at all when there is no block to copy', async () => {
    const writeText = vi.fn(async () => {})
    clipboard(writeText)
    const c = list({ start: null, token: 'sekrit' })
    await c.copy()
    expect(writeText).not.toHaveBeenCalled()
    expect(c.state.copied).toBe('')
  })

  it('clears the last verdict before trying again', async () => {
    // The door's rule, on this copy of the button: a retry must not read as its
    // own result for however long the clipboard takes to answer. Asserted from
    // INSIDE `writeText`, because that is the only moment the stale verdict
    // would be on screen — after the promise settles both spellings agree.
    const c = list({ start: AT, token: 'sekrit' })
    const seen = []
    clipboard(vi.fn(async () => { seen.push(c.state.copied) }))
    c.state = { ...c.state, copied: 'failed' }
    await c.copy()
    expect(seen).toEqual([''])
    expect(c.state.copied).toBe('done')
  })
})

describe('what the page hands the list', () => {
  it('is the block and the token it can put in it', () => {
    // The other half of the door's rule: the token goes to the screen that is
    // already behind it, and `start` is the same field both screens read.
    const c = Object.create(HammerolaEntry.prototype)
    c.state = { projects: [], token: 'sekrit', busy: false, refused: '', start: AT }
    const screen = HammerolaEntry.prototype.render.call(c)
    expect(screen.type).toBe(HammerolaProjects)
    expect(screen.props.start).toBe(AT)
    expect(screen.props.token).toBe('sekrit')
  })

  it('hands it a way to remove one, which the list has no token to do itself', () => {
    // The division the list's own fetch already keeps: the secret is state up
    // here, so the request is made up here too, and what goes down is a
    // function. `token` still goes with it, because whether a card carries the
    // control at all is a question about the reader rather than about the
    // handler.
    const c = Object.create(HammerolaEntry.prototype)
    c.state = { projects: [], token: 'sekrit', busy: false, refused: '', start: AT }
    const screen = HammerolaEntry.prototype.render.call(c)
    expect(typeof screen.props.onDelete).toBe('function')
  })

  it.each([
    ['nothing at all', [], { ...HINT }],
    ['a project', [CARD], { ...HINT, empty: false }],
  ])('asks for the paths when the list came back with %s', async (_name, cards, answer) => {
    // BOTH CASES, because the ask has no condition on it and a condition is
    // exactly what would creep back. It was `if (!rows.length)` for one round —
    // which is the empty half of this passing and the other half quietly not,
    // i.e. no block on the hub the block is written for.
    loadIndex.mockResolvedValue(cards)
    loadStart.mockImplementation(async () => answer)
    const c = page('remembered')
    await HammerolaEntry.prototype.componentDidMount.call(c)
    await vi.waitFor(() => expect(c.state.start).not.toBeNull())
    expect(c.state.projects).toHaveLength(cards.length)
    expect(c.state.start).toEqual({ origin: window.location.origin, ...answer })
  })
})

// -- removing a project ------------------------------------------------------
//
// The route is `_handle_delete` in src/app.py; these tests are about the
// interface to it: who is offered the control, what the confirmation demands
// before it will act, what goes on the wire when it does, and what a refusal
// leaves standing.
//
// THE HUB CALL IS THE REAL ONE. `deleteProject` is deliberately NOT in the mock
// factory at the top of this file — it arrives through `importOriginal` — so the
// request asserted below is the one a browser would make, read off `fetch`. A
// stubbed one would let this file agree with itself about a method and a header,
// which are exactly the two things a page that never deleted anything would
// still get wrong.
//
// AND THE CONFIRMATION IS DRIVEN THROUGH THE METHODS, not through the paint.
// `remove` is what the button and the Enter key both run, and it refuses on its
// own account: a test that only read the button's `cursor` would pass on a
// control that looked inert and deleted the project anyway.

/** One canned reply for the fetch `deleteProject` makes. */
const answering = (response) => {
  const fetching = vi.fn(async () => response)
  vi.stubGlobal('fetch', fetching)
  return fetching
}
const gone = () => ({ ok: true, status: 200, json: async () => ({ builds: 3, comments: 1 }) })
const refusing = (status, said) => ({ ok: false, status, json: async () => ({ error: said }) })

/** The list as the page hands it over, with a card and something to press. */
const listing = (onDelete, props) => list({
  token: 'sekrit', onDelete, projects: [projectCard(CARD)], ...props,
})

/** Every delete control both view bodies drew, as elements. */
const controls = (c) => collect(
  Object.values(VIEW_BODIES).map((body) => body(c, c.props.projects)),
  (el) => (el.props.title === REMOVE_TITLE ? el : undefined))

/** The button of the confirmation, whichever of its two words it is showing. */
const button = (c) => collect(c.render(), (el) => (
  el.props.children === 'Delete' || el.props.children === 'Deleting…' ? el : undefined))[0]

describe('the delete control on a card', () => {
  it('is on every card, in either arrangement', () => {
    // Both bodies, because the control is one method called from two places and
    // wiring up only one of them is invisible to whoever works in the other.
    const drawn = Object.values(VIEW_BODIES).map((body) => (
      titles(body(listing(vi.fn()), [projectCard(CARD)])).filter((t) => t === REMOVE_TITLE)))
    expect(drawn).toEqual([[REMOVE_TITLE], [REMOVE_TITLE]])
  })

  it('is nowhere at all for a reader holding no token', () => {
    // There is no such reader on this screen today — the list is drawn only
    // once the hub has accepted a token — which is precisely why the condition
    // is written down and pinned here: the class is exported, its `token`
    // defaults to empty, and a control that offers to erase a project to
    // somebody who cannot is a button whose only outcome is a 403.
    expect(controls(listing(vi.fn(), { token: '' }))).toEqual([])
  })

  it('is nowhere without a handler behind it either', () => {
    expect(controls(listing(null))).toEqual([])
  })

  it('raises the confirmation instead of following the card\'s link', () => {
    // A card IS an `<a>` (see VIEW_BODIES), so a click anywhere inside it
    // navigates. Without the two calls on the event the box would be raised
    // over a page already on its way to the project.
    const c = listing(vi.fn())
    const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() }
    controls(c)[0].props.onClick(event)
    expect(event.preventDefault).toHaveBeenCalled()
    expect(event.stopPropagation).toHaveBeenCalled()
    expect(c.state.doomed).toBe(CARD.pid)
  })

  it('names the project in the box, and the id to type', () => {
    const c = listing(vi.fn())
    c.askRemove(CARD.pid)
    const drawn = texts(c.render())
    expect(drawn).toContain('Ventilation controller case')
    expect(drawn).toContain(CARD.pid)
    expect(drawn.join(' ')).toMatch(/nothing undoes this/i)
  })
})

describe('confirming a deletion', () => {
  it('refuses everything that is not the id, and then acts', async () => {
    // THE WHOLE POINT OF TYPING IT. A deletion here is irreversible — no
    // retention, no undo, no copy on the hub (SPEC 5.3, 7.3) — so the near
    // misses are the cases: a prefix, the title that is on the card right
    // beside it, and the same id in the wrong case.
    const onDelete = vi.fn(async () => {})
    const c = listing(onDelete)
    c.askRemove(CARD.pid)
    expect(c.confirmed).toBe(false)

    for (const typed of ['', '0a1b2c3d4e5', '0a1b2c3d4e5f0', 'Ventilation controller case',
      '0A1B2C3D4E5F', 'yes']) {
      c.state = { ...c.state, typed }
      expect(c.confirmed).toBe(false)
      await c.remove()
      expect(onDelete).not.toHaveBeenCalled()
    }

    c.state = { ...c.state, typed: CARD.pid }
    expect(c.confirmed).toBe(true)
    await c.remove()
    expect(onDelete).toHaveBeenCalledWith(CARD.pid)
  })

  it('takes a pasted id with whitespace on it, the way the client does', () => {
    // `hammerola rm` strips what is typed at its prompt, and a selection copied
    // out of the card above carries a newline about as often as not. Trimmed and
    // nothing else: everything in the test above is still refused.
    const c = listing(vi.fn())
    c.askRemove(CARD.pid)
    c.state = { ...c.state, typed: `  ${CARD.pid}\n` }
    expect(c.confirmed).toBe(true)
  })

  it('draws the button inert until the field matches', () => {
    // The other half of the same refusal, on the screen: the reader has to be
    // able to SEE that the box is not going to do anything yet.
    const c = listing(vi.fn())
    c.askRemove(CARD.pid)
    expect(button(c).props.style.cursor).toBe('default')
    c.state = { ...c.state, typed: CARD.pid }
    expect(button(c).props.style.cursor).toBe('pointer')
  })

  it('asks nothing at all when it is cancelled', () => {
    const onDelete = vi.fn(async () => {})
    const c = listing(onDelete)
    c.askRemove(CARD.pid)
    c.state = { ...c.state, typed: CARD.pid }
    c.cancelRemove()
    expect(onDelete).not.toHaveBeenCalled()
    expect(c.state.doomed).toBeNull()
    expect(button(c)).toBeUndefined()
  })

  it('carries nothing from one project into the box raised over the next', () => {
    // Both fields, and `failed` is the one that matters: a sentence about a
    // refusal, left under a box now naming a different project, is a claim
    // about something the reader never asked for.
    const c = listing(vi.fn())
    c.askRemove(CARD.pid)
    c.state = { ...c.state, typed: CARD.pid, failed: 'The hub did not remove it: not found' }
    c.askRemove('ffff00001111')
    expect(c.state.typed).toBe('')
    expect(c.state.failed).toBe('')
    expect(c.confirmed).toBe(false)
  })

  it('does not ask twice while the hub is still answering', async () => {
    let answer
    const onDelete = vi.fn(() => new Promise((resolve) => { answer = resolve }))
    const c = listing(onDelete)
    c.askRemove(CARD.pid)
    c.state = { ...c.state, typed: CARD.pid }
    const first = c.remove()
    expect(c.state.erasing).toBe(true)
    expect(texts(c.render())).toContain('Deleting…')
    await c.remove()
    expect(onDelete).toHaveBeenCalledTimes(1)
    answer()
    await first
    expect(c.state.doomed).toBeNull()
    expect(c.state.erasing).toBe(false)
  })
})

describe('a confirmed deletion', () => {
  it('asks the hub to DELETE that project, under the token', async () => {
    // The whole request, because every part of it is a way to get this wrong:
    // the method (a GET on that path is the file server's), the path (the id is
    // escaped, since nothing here promises what a pid may contain) and the
    // header, which is the only reason the hub answers at all.
    const fetching = answering(gone())
    const c = page('sekrit')
    c.state = { ...c.state, projects: [projectCard(CARD)] }
    await HammerolaEntry.prototype.remove.call(c, CARD.pid)
    expect(fetching).toHaveBeenCalledWith('/api/v1/projects/0a1b2c3d4e5f', {
      method: 'DELETE',
      headers: { 'X-Hammerola-Token': 'sekrit' },
      cache: 'no-store',
    })
  })

  it('takes that card off the list and leaves the others where they were', async () => {
    answering(gone())
    const other = projectCard({ ...CARD, pid: 'ffff00001111', project: 'clamp', title: 'Clamp' })
    const c = page('sekrit')
    c.state = { ...c.state, projects: [projectCard(CARD), other] }
    await HammerolaEntry.prototype.remove.call(c, CARD.pid)
    expect(c.state.projects).toEqual([other])
  })

  it('closes the box once the page has answered', async () => {
    const c = listing(vi.fn(async () => {}))
    c.askRemove(CARD.pid)
    c.state = { ...c.state, typed: CARD.pid }
    await c.remove()
    expect(c.state.doomed).toBeNull()
    expect(c.state.typed).toBe('')
    expect(c.state.failed).toBe('')
  })
})

describe('a deletion the hub refused', () => {
  it('leaves the list exactly as it was, and carries what the hub said', async () => {
    // The hub writes a sentence into `{"error": …}` and this route's are worth
    // reading — a 404 is somebody else having removed it already. "HTTP 409" on
    // its own tells the reader nothing they can act on.
    answering(refusing(409, 'a build of this project is running'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const rows = [projectCard(CARD)]
    const c = page('sekrit')
    c.state = { ...c.state, projects: rows }
    await expect(HammerolaEntry.prototype.remove.call(c, CARD.pid))
      .rejects.toThrow(/a build of this project is running/)
    expect(c.state.projects).toEqual(rows)
  })

  it('says the token was refused rather than that the hub broke', async () => {
    // The division `loadIndex` makes, at the second route that makes it: "the
    // token is wrong" and "the hub is unreachable" are different sentences.
    answering({ ok: false, status: 403, json: async () => ({ error: 'unauthorized' }) })
    const c = page('sekrit')
    c.state = { ...c.state, projects: [projectCard(CARD)] }
    await expect(HammerolaEntry.prototype.remove.call(c, CARD.pid))
      .rejects.toThrow(/refused that token/)
    // AND THE READER IS NOT SIGNED OUT OVER IT, which is where this path parts
    // company with `open`'s 403. There is a list on the screen that this same
    // token fetched, so throwing the token away would answer a failed deletion
    // by emptying the page.
    expect(clearToken).not.toHaveBeenCalled()
    expect(c.state.projects).toHaveLength(1)
    expect(c.state.token).toBe('sekrit')
  })

  it('keeps the box open with the sentence in it', async () => {
    // Closing it would put the reader back in front of a list that still shows
    // the project, with nothing anywhere saying why — and "it is still there"
    // is the one thing worth knowing after a deletion that did not happen.
    const said = 'The hub did not remove it: not found'
    const c = listing(vi.fn(async () => { throw new Error(said) }))
    c.askRemove(CARD.pid)
    c.state = { ...c.state, typed: CARD.pid }
    await c.remove()
    expect(c.state.doomed).toBe(CARD.pid)
    expect(c.state.erasing).toBe(false)
    expect(texts(c.render())).toContain(said)
  })

  it('can be tried again without retyping the id', async () => {
    const onDelete = vi.fn()
      .mockRejectedValueOnce(new Error('The hub did not remove it: not found'))
      .mockResolvedValueOnce(undefined)
    const c = listing(onDelete)
    c.askRemove(CARD.pid)
    c.state = { ...c.state, typed: CARD.pid }
    await c.remove()
    expect(c.state.failed).toBeTruthy()
    await c.remove()
    // The verdict goes with the second press rather than surviving it, the same
    // rule the copy button keeps: a sentence about the attempt before this one
    // is a report about nothing the reader is looking at.
    expect(c.state.failed).toBe('')
    expect(c.state.doomed).toBeNull()
    expect(onDelete).toHaveBeenCalledTimes(2)
  })
})

// -- the account menu ---------------------------------------------------------

/** The menu as React builds one, its state seeded and `setState` applied at once. */
function menu(props, state) {
  const c = new AccountMenu({ ...AccountMenu.defaultProps, token: 'session', ...props })
  c.setState = vi.fn((patch) => {
    c.state = { ...c.state, ...(typeof patch === 'function' ? patch(c.state) : patch) }
  })
  c.state = { ...c.state, ...state }
  return c
}

describe('the account menu', () => {
  it('shows the login closed, and the three rows open', () => {
    const c = menu({}, { me: { login: 'alice', admin: false, token: null } })
    expect(texts(c.render())).toEqual(['alice'])
    c.state = { ...c.state, open: true }
    const drawn = texts(c.render())
    expect(drawn).toEqual(expect.arrayContaining(['Personal token', 'Change password', 'Sign out']))
  })

  it('names the login in its card, where the button is only an icon', () => {
    // On a phone the button's tooltip never opens, so the card is the one
    // place that says who is signed in.
    const c = menu({ iconOnly: true }, { open: true, me: { login: 'alice@example.com', admin: true, token: null } })
    expect(texts(c.render())).toContain('alice@example.com · admin')
  })

  it('asks the hub who this is with the session it holds', async () => {
    loadMe.mockResolvedValue({ login: 'alice', admin: false, token: 'tok' })
    const c = menu({})
    await c.load()
    expect(loadMe).toHaveBeenCalledWith('session')
    expect(c.state.me.token).toBe('tok')
  })

  it('shows the personal token whenever it is asked for, with a Copy', () => {
    const c = menu({}, {
      open: true, panel: 'token', me: { login: 'alice', admin: false, token: 'tok-of-alice' },
    })
    const drawn = texts(c.render())
    expect(drawn).toContain('tok-of-alice')
    expect(drawn).toContain('Copy')
    expect(drawn).toContain('Issue a new one')
  })

  it('offers to issue a first token where there is none', async () => {
    issuePersonalToken.mockResolvedValue({ token: 'first' })
    const c = menu({}, { open: true, panel: 'token', me: { login: 'alice', admin: false, token: null } })
    expect(texts(c.render())).toContain('Issue token')
    await c.issue()
    expect(issuePersonalToken).toHaveBeenCalledWith('session')
    expect(c.state.me.token).toBe('first')
  })

  it('says what a new token costs before it makes one', () => {
    const c = menu({}, {
      open: true, panel: 'token', confirm: true,
      me: { login: 'alice', admin: false, token: 'old' },
    })
    expect(texts(c.render()))
      .toContain('Every machine using the old token has to run hammerola login again')
    expect(issuePersonalToken).not.toHaveBeenCalled()
  })

  it('changes the password with the current one, and refuses two that differ', async () => {
    changePassword.mockResolvedValue({})
    const c = menu({}, { open: true, panel: 'password', current: 'old-pw', fresh: 'new-pass-1', repeat: 'new-pass-2' })
    await c.save()
    expect(changePassword).not.toHaveBeenCalled()
    expect(c.state.failed).toMatch(/differ/)
    c.state = { ...c.state, repeat: 'new-pass-1' }
    await c.save()
    expect(changePassword).toHaveBeenCalledWith('session', 'old-pw', 'new-pass-1')
    expect(c.state.done).toBe('Password changed.')
  })

  it('asks for no current password of an account that has none, and sends none', async () => {
    changePassword.mockResolvedValue({})
    const c = menu({}, {
      open: true, panel: 'password', fresh: 'new-pass-1', repeat: 'new-pass-1',
      me: { login: 'alice', admin: false, token: null, has_password: false },
    })
    const asked = collect(c.render(), (el) => el.props.placeholder)
    expect(asked).toEqual(['New password', 'Repeat'])
    await c.save()
    expect(changePassword).toHaveBeenCalledWith('session', '', 'new-pass-1')
    expect(c.state.me.has_password).toBe(true)
  })

  it('shows the hub\'s sentence when it refuses a new password', async () => {
    changePassword.mockRejectedValue(new AccountRefused('wrong password', 403, {}))
    const c = menu({}, { open: true, panel: 'password', current: 'x', fresh: 'new-pass-1', repeat: 'new-pass-1' })
    await c.save()
    expect(c.state.failed).toBe('wrong password')
  })
})

describe('the delete control for a read account', () => {
  const card = (role) => ({ ...projectCard(CARD), role })
  const control = (c) => collect(
    Object.values(VIEW_BODIES).map((body) => body(c, c.props.projects)),
    (el) => (el.props.title === READ_ONLY || el.props.title === REMOVE_TITLE ? el : undefined))
  const press = (el) => el.props.onClick({ preventDefault() {}, stopPropagation() {} })

  it('stays on its card, grey with the reason, and opens no confirmation', () => {
    const c = listing(vi.fn(), { projects: [card('read')] })
    const drawn = control(c)
    expect(drawn.map((el) => el.props.title)).toEqual([READ_ONLY, READ_ONLY])
    drawn.forEach(press)
    expect(c.state.doomed).toBeNull()
  })

  it('opens it for write and admin', () => {
    for (const role of ['write', 'admin']) {
      const c = listing(vi.fn(), { projects: [card(role)] })
      press(control(c)[0])
      expect(c.state.doomed).toBe(CARD.pid)
    }
  })
})
