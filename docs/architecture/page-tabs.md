# Page tabs

One `.soapy` file contains an ordered collection of pages. The tab bar supports adding,
renaming, duplicating, moving, and deleting pages. Arrow keys, Home, and End navigate
focused tabs. Page names are plain text. The last page cannot be deleted; deleting
nonempty artwork requires confirmation. New pages inherit dimensions, background
color, opacity, and gradient, but not images or paint. Duplicate creates fresh object
IDs, remaps internal references, shares immutable source blobs, and starts fresh undo.

The active page owns the editor and selection overlays. Switching captures the
outgoing artwork, selection and camera, then prepares the destination with the
same detached media and visual transaction used for history restoration. The
editor stays inert at its own document position. A click in the navigator reveals
the destination immediately. Clicking a preview on the canvas preserves the camera.
When scrolling, the page crossing the viewport center becomes the destination.
A newer request cancels the pending decode. A single preparation loop releases
superseded resources before starting another page.

Continuous mode leaves the destination preview mounted. Single mode borrows a
cached canvas when available and otherwise keeps the outgoing editor visible.
The render, history change and preview removal finish before the same browser
paint. A failed decode leaves the editor intact and a failed draw rolls back
the visual transaction. Structural page commands, editing, saves and exports
remain guarded during the switch. Session videos keep their position and
mute/loop settings and return paused.

Preview canvases retain their alpha. The active editor, continuous pages and
single-page switch previews use the same theme checkerboard, aligned to each
page's origin and zoom. Partially transparent fills show the workspace through
the page. Thumbnail backdrops are independent of hover and selection colors.
These display layers never enter the project or its exported artwork.

The shared 64 MiB preview budget includes navigator surfaces, page previews and
up to 24 MiB of reusable lower bubble layers and static filter bitmaps from the
last page. The optional layers are evicted first. Reuse requires matching page
identity and revision, matching filter signatures and matching render scale and
dimensions for bubbles. Font changes trigger preview replacement in place.
Animated runtimes are released when the editor changes pages.

The Pages navigator starts hidden on every launch, including after recovery.
View → Show Pages opens it for the current session. The eye-off button reads
“Hide Pages” or “Hide” in narrow panels. Hiding preserves the active page and
all artwork. Deletion stays in the page actions menu.
Choosing Filmstrip (the default) or Sidebar under View → Pages Presentation
also shows the navigator. Its header provides the same selector, page count, add/menu/hide
controls, and synchronized canvas-layout and reading-direction controls. Presentation is
independent of Single / Continuous Vertical / Continuous Horizontal canvas layout.

The filmstrip is 160 px high by default (120–260 px); the sidebar is 240 px wide
(200–360 px). Pointer and keyboard resize handles persist each dimension separately.
Preferences are `soapy.pagesPresentation`, `soapy.pagesFilmstripHeight`, and
`soapy.pagesSidebarWidth`. A sidebar becomes a dismissible overlay when the available
editor column is narrower than 520 px; short windows clamp the filmstrip's displayed
height. CSS offsets account for both navigator axes, rulers, and the footer. Presentation
and size changes preserve the document point at the viewport center, subject to clamping.

Cards mount only within the viewport plus two items of overscan at either end. Page
selection, keyboard navigation and Home/End operate on the entire document. Page names
are accessible even when the active card is unmounted. Thumbnail scrolling does not pan
the canvas. Drag handles support insertion markers, edge auto-scroll, and Escape/pointer
cancellation. Dropping calls one atomic `moveTo(id,index)` operation; dragging an inactive
page does not activate it. Move earlier/later menu actions remain available without dragging.
Pages keep their content and independent histories when reordered. New labels and live
announcements follow the selected locale; theme colors use the existing surface tokens.

## Ownership and modules

- `project/pages.js` owns page order, active identity, cached page data, viewport, and
  independent history stacks. Its adapters in `boot.js` connect the existing renderer.
- `project/pages-ui.js` owns accessible tabs, page actions, and rename/delete dialogs.
- `project/page-snapshots.js` supplies detached whole-document captures and media encoding.
  Inactive canonical page snapshots are reused. Dirty equality compares page identity,
  name, automatic-name number, order, content, and shared styles; navigation and selection are excluded.

`history/stack.js` accepts an optional shared budget. Up to 200 undo/redo transitions
are retained across all pages; the oldest eligible history is evicted without removing
a page's current state. Page management actions are not artwork undo commands. Saved
styles remain project-wide. Saving, importing or deleting a style records a
`styleChange` transition on the active page's history, independently of artwork
snapshots. Undo/Redo applies only that entry's before/after values and position;
ordinary artwork undo and page switches never replace the shared library. Changes
on other pages survive, and a conflicting newer entry is left intact. Style-only
transitions count toward the shared history budget. Library storage and controls
are updated on successful restoration; failed restores roll back without advancing
history. Histories are session state and are not saved or recovered.

Artwork history uses `history.prepare(command)` to select a snapshot without moving
the history position. Its transaction exposes `snapshot`, `isCurrent()`, `commit()`
and `cancel()`. Reset, edits and shared-budget eviction invalidate prepared work.
Undo/Redo commands are serialized; loading errors leave the current artwork and
history position intact. Rendering errors roll back the visual transaction before
reporting failure. Save/open/export wait for history restoration, recovery defers its
capture, and page switching and artwork edits are blocked during restoration.

History restoration reuses decoded sources and animation runtimes for unchanged
active-page images. Changed sources and filters are prepared before a single-frame
commit; canvas painting and DOM image layers are updated together. Superseded
resources remain available until that commit succeeds. This does not retain decoded
media for inactive pages or change the project file format.

Ruler drawing is independent of the artwork's fast preview. Zoom flushes ruler work
within its existing animation frame, using logical camera offsets and cached viewport
dimensions. Other updates are coalesced; unchanged/hidden rulers skip drawing.
Workspace resize and display-scale changes invalidate backing sizes, which are only
reset when dimensions actually change. The left ruler starts below the page tabs.

The classic-script loader loads pages, pages UI, and page snapshots before `boot.js`.
The old single-page snapshot adapter remains available to existing debug/test tools.
`debug.pages` exposes page operations, inspection and document captures;
`debug.projectIO.open()` awaits the actual open operation for test/benchmark timing.

## Persistence and compatibility

New saves use `{version: 2, activePageId, pages, savedStyles}`. Each page has `id`,
`name`, `bg`, and `bubbles`. Unversioned single-page projects migrate to one page on
open. Unsupported versions fail validation before replacing the current project.
New files require this version of the app; older app versions cannot open them.

Pages may also have `defaultNameNumber`, a positive safe integer indicating an
automatic name. The UI translates `pages.numbered` using that number; stored `name`
remains a stable fallback, so changing language never dirties artwork. New and
duplicated pages take the smallest unused automatic number, which survives reorder,
save and recovery. Explicit rename removes the marker, even if the text is unchanged.
Version-2 pages without it retain their exact names as custom text. Legacy unnamed
single-page files receive automatic number 1. The format remains version 2.

Save and crash recovery include every page, even unvisited pages. PNG, JPEG, GIF and
MP4 exports use only the active page; the separate Page Animation export captures
selected runtime pages into one GIF/MP4 timeline. Project-root pageAnimation settings
are included in save/recovery and settings-only history entries. Exporting does not clear its
unsaved-work warning or recovery copies. Media encoding captures source blobs before
awaiting conversion, so edits during saving remain dirty.

Project-wide limits remain 256 MiB of project data, 2,000 bubbles, 1,000 images and the
existing mask/point/collection budgets; pages do not multiply these allowances. There
is an additional 1,000-page limit, unique page/object IDs, and a 120-character name limit.
Each page independently obeys the 16,384-pixel dimension ceiling. Main-process recovery
validates embedded media on every page. Existing recovery quotas remain unchanged.
Videos remain session-only and are excluded from saves/recovery across every page.

## Verification

```sh
node --test test/unit/pages.test.js test/unit/project-*.test.js test/integration/project-recovery-ipc.test.js
node --test --test-concurrency=1 test/e2e/page-tabs.test.js test/e2e/new-project-paint.test.js test/e2e/project-recovery.test.js
node tools/development/measure-pages.js --counts=1,10,50 --runs=3 --soak-seconds=300
```

The benchmark uses temporary profiles, generated assets, real disk writes and production
open/recovery paths. It records typing-to-animation-frame latency, mouse round-trip
latency, zoom, first/repeated activation, memory, CPU during an idle-input interval,
file size, and save/open/recovery duration. Animation-frame completion is not a measured
physical display presentation. Animated cases keep the active GIF playing during the
idle-input measurement. Native chooser interaction time is excluded.

## Continuous layout

Every launch starts in Single Page, including recovery. View → Page Layout offers
Single Page, Continuous Vertical and Continuous Horizontal. The chosen layout
lasts for the current session, including when creating or opening another project.
The app ignores older `soapy.pageLayout` values.

View groups Page Layout, Reading Direction and Pages Presentation into separate
submenus. Click a row or press Right to open it. Left or Escape returns to the
parent row. In narrow windows, options expand inside the menu drawer. The choices
stay synchronized with the Pages panel.

With one page, the canvas wheel zooms around the pointer in every layout. With
multiple pages, the wheel still zooms in Single Page and scrolls in the continuous
layouts. Adding or removing a page changes wheel behavior immediately without
changing the selected layout.

Vertical pages touch vertically and are horizontally centered at their original
relative sizes. Horizontal pages touch horizontally and are vertically centered.
Horizontal reading direction defaults to right-to-left (manga), with a left-to-right
option. Artwork and stored page/tab order are never mirrored or reversed.
With multiple pages in horizontal mode, wheel down advances in reading order and Shift+wheel pans vertically.
Horizontal trackpad gestures follow physical direction; diagonal gestures use the
dominant axis. Ctrl/Cmd + wheel zooms around the pointer in either layout. Clicking a preview
activates that page without forwarding the activation click to its editing tools.
Tabs navigate to pages, including returning to an already-active offscreen page.
Wheel, trackpad and scrollbar navigation select the page containing the viewport
midpoint along the layout axis while scrolling. At an exact seam, the adjacent
active page wins; otherwise movement direction breaks the tie. Cross-axis movement,
Ctrl/Cmd-wheel zoom, navigator scrolling and programmatic reveals do not trigger
selection. Automatic activation preserves the camera and zoom.

Only one page loads at a time. After each load, the controller checks the latest
viewport position. If an edit, import, export or recovery operation blocks a switch,
the controller checks again after 50 ms without requiring another wheel event.
Explicit navigation, layout or direction changes, zoom and document replacement
cancel pending selection. A failed switch restores the previous page and waits for
new navigation before retrying that destination. Page highlights and controls
follow the committed active page.

The editor keeps its document position and dimensions while offscreen or loading.
The controller sets the editor container to zero opacity and makes it inert so
image layers and handles cannot appear over other pages or intercept input.
This also hides descendants that explicitly set `visibility: visible`. Previews
remain in place while the editor loads.


`project/continuous-pages.js` owns document coordinates, cumulative page geometry,
binary-search visibility and viewport-local surfaces. Geometry keeps document order
and a separate ascending physical-coordinate index for either axis; RTL visibility
uses the latter while preview DOM focus order follows document order. The existing editor is translated
onto the selected page. Range controls map to logical scroll coordinates, avoiding a
DOM spacer or bitmap as tall as the whole document. Only nearby page surfaces exist.
Single-page cameras remain separate. Rulers use active-page coordinates; page size and
order changes anchor a visible page at the reading-start edge. Layout/direction changes
keep active identity and zoom, revealing that page without clearing valid previews. The editor is locked during hydration,
but the continuous camera remains usable. Objects stay independent across page edges.

`project/page-previews.js` owns a serial, cancelable queue and a shared LRU bitmap cache. Cached bitmaps plus navigator thumbnail backing
surfaces are capped at 64 MiB combined. Individual previews are limited to 2 Mi pixels and 4,096 pixels on either
axis; viewport/DPI demand determines a bucketed resolution. Oversized visible sets
share the cache budget by reducing resolution. Old resolutions remain visible while
replacements load. Inactive-page preview data is detached without serializing source
strings; layout metadata never captures artwork. Revisions invalidate edited artwork,
and document replacement/font completion invalidate cached previews.

The export compositor exposes resumable composition steps. A preview scene scope
isolates artwork plus merge/connector geometry and raster caches for each synchronous
step, restoring the live scene before any await. It yields between image decoding and
composition passes (including small batches of independent bubbles), honors editing/navigation priority, and releases temporary resources
on success, failure or cancellation. Only one still image is decoded at a time. The
four full-page compositor scratch surfaces total at most 32 MiB at the preview limit;
source-decoder and shape-specific temporary memory are additional and are measured
separately. Existing synchronous exports drain the same compositor steps.

Only the selected, visible page plays media. Scroll/zoom gestures temporarily pause
playback until navigation has been idle for 180 ms. Offscreen GIF playback clocks stop, video
playback is suspended without changing intended playback state, and animated effect
work pauses. Inactive GIFs use their first frame on a cold preview; outgoing pages
capture their displayed frame. Session videos remain excluded from persisted files.
Outgoing previews reuse current canvas pixels when layer composition permits it, avoiding
repeat bubble layout during page switches. Recovery capture defers during a navigation
gesture and resumes after it ends.
Leaving Continuous releases only the continuous consumer and restores the single-page
camera; a visible navigator keeps using the shared preview service. The cache and effect
worker are disposed when neither consumer remains. Preview failures offer activation of the actual editor.

The file format and active-page export behavior are unchanged. Debug page controls add
`layout(mode)`, `direction(value)`, `scroll(left, top, interaction = true)` and `continuous()` resource/queue diagnostics.
Pass `false` for camera positioning without user navigation. Tests can wait for
`continuous().selectionPending` and `inspect().busy` to both clear.
Modes are `single`, `continuous` (the retained vertical name) and `horizontal`; directions
are `rtl` and `ltr`. Diagnostics include mode and direction. View → Reading Direction
is available in every layout. Its setting takes effect in Continuous Horizontal,
where the Pages panel also shows a direction selector. The local preference
`soapy.pageReadingDirection` defaults to RTL. Project files are unchanged.

```sh
node --test --test-concurrency=1 test/unit/continuous-pages.test.js test/unit/scroll-selection.test.js test/e2e/continuous-pages.test.js test/e2e/scroll-selection.test.js
SOAPY_SCROLL_TEST_APPIMAGE=/absolute/path/to/preview.AppImage node --test test/e2e/scroll-selection.test.js
SOAPY_LAYOUT_TEST_APPIMAGE=/absolute/path/to/preview.AppImage node --test test/e2e/page-layout-menu.test.js
node tools/development/measure-pages.js --layout=continuous --counts=1,10,50 --runs=3 --soak-seconds=600
```

Horizontal validation and measurement:

```sh
node --test --test-concurrency=1 test/unit/continuous-pages.test.js test/e2e/horizontal-pages.test.js test/e2e/continuous-pages.test.js
node tools/development/measure-pages.js --layout=horizontal --direction=rtl --counts=1,10,50 --runs=3 --soak-seconds=600
node tools/development/measure-pages.js --layout=horizontal --direction=ltr --counts=1,10,50 --runs=3
```

Run benchmark configurations sequentially in distinct output files. Horizontal scrolling
measurements traverse the horizontal axis in the selected reading direction.

## Shared navigator previews

`page-previews.js` accepts independent `continuous` and `navigator` consumers. Their
requests merge by page identity/revision and required resolution. Visible continuous pages
have priority, followed by visible thumbnails and then overscan. A single cancelable job
and source decoder serve both views. A sufficiently detailed source is reused; navigator
thumbnails draw into private canvases rather than moving a canvas out of the main view.
Thumbnail dimensions are capped at 384 px on the longest edge and DPR 2, and their
allocated bytes count against the combined 64 MiB budget. Cache diagnostics expose cached
bytes, thumbnail bytes, consumers, queue/decoder activity and failures.

The navigator works in Single Page mode too. Active thumbnails capture current artwork
without selection handles, after 300 ms of editing inactivity and at most twice per second;
inactive pages use detached snapshot data. Media previews are stills and do not refresh on
playback ticks. Edits/undo, document replacement and font completion refresh previews;
hiding the navigator releases its private buffers and request list. Failed previews retain
navigation and offer an explicit retry. Neither thumbnail decoding nor scrolling hydrates
inactive editors.

Debug controls add `presentation(value)`, `showNavigator(value)`, `navigatorSize(value)`,
`navigator()` and `moveTo(id,index)`. `measure-pages.js` accepts `--navigator=filmstrip`
or `--navigator=sidebar` and `--navigator-focused=1`; the focused workload samples four
initial activations and ten repeated activations, and records cold/warm navigator scrolling.
Its optional soak alternates navigator presentations, resizes them, scrolls, and activates
pages. Use a preserved pre-change checkout for the baseline and run configurations
sequentially. No project format or export behavior changes.

The [navigator validation report](../performance/pages-navigator-2026-12-11.md)
records the measured baseline comparison, resource limits, stability run and screenshots.
