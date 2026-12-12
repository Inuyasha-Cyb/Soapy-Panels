# Arrow curvature

The Arrow panel offers **Edit curvature**, up to five numbered points, linked
or independent upper/lower edges, global and per-point smoothing, and **Reset
curvature**. Arrowheads can stay fixed or follow the final shaft direction. The
rear edge and tip stay anchored during curvature edits. Text keeps its existing
layout box. Escape exits editing and cancels an unfinished drag; completed
changes use the existing project history.

`app/renderer/src/bubbles/arrow-geometry.js` owns normalization, spline commands,
flattened attachment/hit geometry, crossing checks, and conservative bounds.
`app/renderer/src/ui/arrow-curvature.js` owns the controls, keyboard/pointer
gestures, canvas overlay, and one-commit-per-gesture history integration.
`boot.js` connects these to selection, rendering, resizing and project history.
The same outline is used for editor drawing and export; editing handles are DOM
elements and are excluded from exports and color sampling.

Projects have two additive arrow fields:

- `arrowHeadMode`: `fixed` (default) or `follow`.
- `arrowCurve`: `points`, `independent`, and `smoothing`. Each point has `id`,
  `t` (relative shaft position), `top`/`bottom` (offsets relative to arrow height),
  and optional per-point `smoothing` (`null` inherits the global value).

Missing fields preserve straight arrows from existing projects. Imported values
are normalized; malformed crossing curves revert to a straight curve. Interactive
edits and resizes that would cross or pinch the edges are rejected, preserving
the last valid shape and displaying a translated message. Resizing scales
relative positions; an extreme aspect-ratio change can be rejected in Follow
curve mode. Reset preserves the arrow's size, appearance, shaft width and head
mode. No project format/version change is required.

Coverage is in `test/unit/arrow-geometry.test.js` and
`test/e2e/arrow-curvature.test.js`. Set `SOAPY_ARROW_APP` to a packaged executable
to run the desktop tests against that build with sandboxing enabled. Set
`SOAPY_ARROW_REPORT` to retain a screenshot. The existing Linux smoke tool also
exercises curvature, recovery, save/reopen and all four exports in both AppImage
and extracted modes.
