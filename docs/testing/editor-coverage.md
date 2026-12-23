# Bubble, font and saved-style regression coverage

The core checks run with the existing unit, integration and Electron suites. The
extended rendering matrix is deliberately separate:

```sh
npm run test:unit
npm run test:integration
npm run test:e2e
npm run test:e2e:extended
```

`npm test` runs unit and integration tests only. Run both Electron commands for
the complete coverage described here. The extended runner uses one test file at
a time, like the ordinary Electron suite.

On Linux, keep windows off the desktop by wrapping each Electron command:

```sh
env -u WAYLAND_DISPLAY -u WAYLAND_SOCKET XDG_SESSION_TYPE=x11 \
  xvfb-run -a -s '-screen 0 1600x1000x24' npm run test:e2e
env -u WAYLAND_DISPLAY -u WAYLAND_SOCKET XDG_SESSION_TYPE=x11 \
  xvfb-run -a -s '-screen 0 1600x1000x24' npm run test:e2e:extended
```

## What runs normally

| Area | Checks |
| --- | --- |
| Bubble duplication | Cyclic connector references, merged groups, attached extra tails, unique bubble/tail IDs, active-tail selection, independent gradients and curve objects, old clipboard payloads, repeat paste |
| Editor copy workflows | Duplicate command, menu and keyboard copy/paste, paste on another page, group edits, deletion, merge/unmerge, undo/redo, project save/reopen |
| Tail geometry | Rotated bounds including quadrant boundaries, malformed curve normalization, spline reversal, inherited/separate tail outline appearance |
| Shape rendering | Every shape exposed by Add Bubble, regular/wavy/cloud tails, current connectors, multiple tails, standalone tails, merged pairs/triples, chains/cycles, representative zoom and high-DPI cases |
| Saved styles | Instance-field removal, fresh IDs, no old connector/merge links, active tail and multiple-tail preservation, gradients, valid version-1 codes and raw JSON, invalid payloads/versions, Unicode and duplicate names, deletion, persistence, recreation |
| Fonts | Family and weight grouping, compatibility and unknown coverage, favorite migration, folder imports and duplicate files, malformed metadata, async cache refresh, watcher cleanup, picker search/favorites/weight/selection synchronization |
| Text | Explicit newlines, indentation, spacing, long unbroken words, cache keys, Unicode graphemes, CJK punctuation, vertical text, editor save/cancel, composition-event handling, undo/redo, save/reopen and export |

Font-picker refresh checks cover delayed, cached and failed coverage loads,
keyboard opening, search selection/caret and scroll preservation, locale refresh,
retry after failure, and closing the picker before loading completes. Japanese
wrapping checks include nested punctuation, closing-mark runs, mixed text and
spaces, and narrow-bubble File Save/Open with export comparison. Automatic breaks
keep punctuation groups together with minimal overflow when necessary; explicit
newlines and unmatched punctuation at paragraph boundaries remain unchanged.

The core shape matrix has 30 scenes, plus four scenes at 1.5 device scale and four
straight-connector seam checks for solid/gradient fills at full/half opacity. The
matrix checks that its list of shapes matches the app's Add Bubble menu, so a new
shape cannot silently miss these tests.

`test/e2e/project-render-restoration.test.js` keeps four formerly failing current-
connector scenes in the ordinary Electron suite. Each scene checks repeated JSON
restoration, visible File → Save → New → Open, an opacity edit followed by saving
and reopening, and opening the real saved file after restarting Electron. A fifth
test saves all four scenes in one multipage project and checks page switching
before and after restart. These tests compare serialized artwork, exported PNGs
and stage pixels at matching zoom, with an independent color/opacity probe at
internal speech-bubble joins. The file-picker adapter chooses temporary files;
the application writes and reads their contents. Before/after captures and actual
`.soapy` files are retained under `out/editor-coverage/` for diagnosis.

## Extended matrix

`test/support/shape-matrix.js` defines 90 deterministic scenes:

- 32 exhaustive cases: current connector × eight rotations × matching
  solid colors, contrasting solid colors, linear gradient, radial gradient.
- 58 pairwise cases covering speech/square/wavy/burst shapes; eight rotations;
  those four appearances; alpha 0, 0.5 and 1; solid/broken/legacy double-outline
  flags; seven connection/group layouts; 50%, 100%, 200% zoom; and negative,
  zero and positive independent curve offsets.

All matrix cases use current connectors. The visible tail menu exposes only
`connectorSolo`; the deprecated two-base option exists only in the hidden backing
select. Saved styles normalize connectors to the current type. Old projects can
still preserve two-base connectors, but their dedicated rendering/duplication
cases are excluded from this coverage at the product owner’s request. This removes
32 extended legacy scenes and changes three core scenes (including two also run
at high DPI) to current connectors, preserving their layouts and appearances.
A unit test proves every dimension pair and each current connector angle/appearance
combination is present and generation is repeatable. Pairwise coverage
does not claim every possible combination of all dimensions.

Each scene checks pixels, finite coordinates, valid connection targets,
optimized-versus-full rendering, project round-trip appearance, and duplication
of the connected group. Independent probes check visible/transparent output,
canvas-edge clipping, and body color/alpha/gradient variation where applicable.
Comparisons use pixelmatch's antialias exclusion and color threshold 0.1, with
zero remaining mismatch allowed. They do not create or approve golden baselines.

## Failures and interpretation

Failures save their case parameters, stack, project JSON and window screenshot
under `out/editor-coverage/`. Pixel comparison failures also save actual,
expected and difference PNGs. A repeated case replaces its diagnostic files;
the current test log is authoritative. Source files and user profiles are not
used as fixture storage.

These are regression assertions, not an assertion that the current app satisfies
every expectation. Keep failures that reproduce application defects visible;
do not skip them or relax pixel thresholds to make a run green.

Font fixtures use existing licensed assets. TTF/OTF tests parse real bundled
fonts; malformed WOFF/WOFF2 fixtures check extension import and metadata fallback,
not successful WOFF decoding. Long words retain the current whole-word behavior.
Empty and absent paint masks are treated as equivalent when comparing saved
projects, because the loader materializes that default without adding pixels.

The tests exercise application composition events, not a real operating-system
IME. Native file dialogs are supplied with test selections. Packaged builds,
Windows integration, real desktop/GPU differences and manual IME/accessibility
checks remain separate validations. Legacy double-outline flags are exercised
for compatibility; the current outline normalizers disable that old mode.

Matrix scenes start with real Add Bubble templates and use the existing debug
project loader to set their geometry. Workflow checks combine debug selection,
DOM control events, and real menu/keyboard interactions. They do not drag every
tail handle at every angle or cover every installed font. A failed assertion can
stop later checks within that scene; the logs show which assertions were reached.

## Saved-style history and alignment stability

Style history tests cover save/import/delete, Undo/Redo ordering, another edit after
Undo, exact style identity and appearance, local storage, modified-state tracking,
File Save/Open, restart, interleaved page histories and failed-render rollback.
History unit tests include style-only transitions, pending artwork, stale restores
and shared-budget eviction.

Alignment tests wait for project IO, page hydration and history restoration before
selection or mode setup. They verify snapping mode, stable canvas bounds and real
pointer targets, and use a two-CSS-pixel approach inside the unchanged six-pixel
snap threshold. Failures capture interaction state and screenshots under
`out/style-alignment-fix/failures/`. The optional `SOAPY_ALIGNMENT_VARIANT` environment
variable selects `standard` (1280×900), `compact` (960×740), or `hidpi` (1280×900
with device scale 1.5). Run these on Xvfb using the wrapper above.
