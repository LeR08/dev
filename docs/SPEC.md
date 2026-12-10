# ForgeCAD — Parametric CAD/CAM software specification

10 Dec 2026 · @Romain

> Source of truth for requirement IDs. Commit messages and test names cite these IDs.

## Vision and goals

ForgeCAD is a parametric, history-based 3D CAD/CAM application in the class of SolidWorks, TopSolid and CATIA Part Design, built for small workshops, makers and SME engineering teams. One model drives everything: the 3D part, the 2D drawing, the 3D-print file and the CNC program stay linked, so a dimension change propagates to all four.

### Product goals

1. Model real mechanical parts and assemblies of up to 500 components with a feature tree, sketches and constraints.
2. Produce ISO-compliant 2D drawings (ISO 128, ISO 129-1, ISO 1101 GD&T) that a machinist can use without rework.
3. Send a part to a 3D printer (STL, 3MF) or a CNC machine (G-code via post-processors) in three clicks or fewer.
4. Run on Windows, macOS and Linux, and in a browser, from one codebase.

### Differentiators

- **Design history as Git.** Every save is a commit; branch a design, compare two versions in 3D with a colour diff, merge feature trees.
- **Manufacturability checker (DFM) built in.** Live warnings while modelling: overhangs over 45° for FDM, wall thickness under nozzle width, internal corners a 6 mm end mill cannot reach, holes not matching a standard drill.
- **Metrology mode.** Import a point cloud or CMM report (CSV/DMIS) and overlay measured vs. nominal with a deviation colour map and pass/fail against the drawing tolerances.
- **Scriptable.** A typed TypeScript API exposes every feature, so parts can be generated from code (parametric families, configurators).
- **Plain-language feature search.** Type "hole M8 through, counterbored" in the command bar and get the right feature with fields pre-filled; no LLM required for v1, a keyword-and-synonym index is enough.

## Scope and users

Version 1.0 covers solid part modelling, assemblies, 2D drawings, 3D-print export and 2.5-axis milling CAM; surfacing, simulation and 5-axis are later.

| Persona | Typical job | Must have in v1 |
|---|---|---|
| Workshop machinist | Draws a bracket, mills it on a 3-axis CNC | Sketch, extrude, pocket, drawing, G-code for Fanuc/GRBL |
| Maker / 3D-print user | Designs enclosures and jigs | Shell, fillet, STL/3MF export, overhang check |
| Design engineer (SME) | Assemblies of 50–500 parts, drawings for suppliers | Mates, BOM, GD&T, STEP export |
| Quality / metrology technician | Checks parts against nominal | Measure tool, tolerances on drawing, point-cloud deviation map |

**In scope for v1.0:** parametric parts, assemblies, drawings, STL/3MF/STEP/DXF/PDF export, 2.5-axis CAM with GRBL, Fanuc and LinuxCNC post-processors, DFM checks.

**Out of scope for v1.0:** freeform/class-A surfacing, sheet metal, FEA, 4/5-axis toolpaths, PDM server, real-time multi-user editing, a built-in slicer (ForgeCAD hands off to PrusaSlicer, OrcaSlicer or Cura).

## Architecture

The UI never touches geometry directly: it edits the document model, which rebuilds features through the kernel worker. Drawings, print files and toolpaths all read the same rebuilt model, which is what keeps them associative.

### Geometry kernel

ForgeCAD does not write its own B-rep kernel; it wraps Open CASCADE Technology (OCCT 7.8+) behind a thin internal API so the kernel can be swapped later.

- **KRN-01** Exact B-rep solids (NURBS faces, edges, vertices), tolerance 1e-7 m by default.
- **KRN-02** Boolean union, subtract, intersect with automatic healing (ShapeFix) when a result is invalid.
- **KRN-03** Fillet and chamfer on edge chains, constant and variable radius.
- **KRN-04** Shell, draft, offset face, thicken.
- **KRN-05** Tessellation for display with two levels: coarse (0.1 mm chord) while rotating, fine (0.01 mm) at rest.
- **KRN-06** Mass properties: volume, area, centre of mass, inertia tensor, with material density.
- **KRN-07** Persistent topological naming: a face or edge referenced by a later feature keeps its identity when an earlier feature changes. Use a history-based naming scheme (generator feature id + sub-shape role + geometric signature) and fall back to geometric matching. This is the hardest problem in the project; it gets its own test suite (see Testing).
- **KRN-08** All kernel calls run off the UI thread in a worker; a feature rebuild never freezes the interface.

### Sketcher and constraint solver

Sketches are 2D profiles on a plane or planar face, fully driven by geometric and dimensional constraints, solved live while the user drags.

- **SKT-01** Entities: line, polyline, arc (3-point, centre), circle, ellipse, spline (B-spline through points and by control points), slot, rectangle (corner, centre, 3-point), polygon, point, construction geometry.
- **SKT-02** Geometric constraints: coincident, horizontal, vertical, parallel, perpendicular, tangent, equal, symmetric, concentric, midpoint, fix, point-on-curve.
- **SKT-03** Dimensional constraints: distance, horizontal/vertical distance, radius, diameter, angle, arc length. Values accept expressions and named parameters (width/2 + 3).
- **SKT-04** Solver: a numeric Newton/Levenberg-Marquardt solver (planegcs from FreeCAD, compiled to WASM, or an equivalent). Solve time under 20 ms for 200 constraints.
- **SKT-05** Degrees-of-freedom display: under-constrained geometry blue, fully constrained black, over-constrained red with the conflicting constraints listed.
- **SKT-06** Auto-constraints while drawing (snap to horizontal, tangent, coincident) with a toggle.
- **SKT-07** Trim, extend, split, offset, mirror, linear and circular pattern inside the sketch.
- **SKT-08** Project / convert edges of the 3D model into the sketch, kept associative.
- **SKT-09** Import DXF into a sketch with layer selection and scale.

### Part modelling

A part is an ordered feature tree; each feature stores its inputs, not its result, and the tree rebuilds from top to bottom.

| ID | Feature | Options required in v1 |
|---|---|---|
| PRT-01 | Extrude (boss / cut) | Blind, through all, up to face, up to next, mid-plane, two directions, draft angle, thin wall |
| PRT-02 | Revolve (boss / cut) | Angle, full 360°, two directions |
| PRT-03 | Sweep | Profile along path, twist, guide curve |
| PRT-04 | Loft | 2+ profiles, guide rails, start/end tangency |
| PRT-05 | Hole wizard | ISO metric and UNC/UNF, simple, counterbore, countersink, tapped (cosmetic thread), pipe thread; stores the standard so CAM and drawing read it |
| PRT-06 | Fillet / chamfer | Constant, variable, face fillet; distance-distance, distance-angle |
| PRT-07 | Shell | Uniform thickness, faces to remove, per-face thickness |
| PRT-08 | Draft | Neutral plane, pull direction |
| PRT-09 | Patterns | Linear, circular, along curve, sketch-driven, table-driven; pattern of features or bodies |
| PRT-10 | Mirror | Features or bodies about a plane |
| PRT-11 | Rib, thread (modelled) | Rib from open sketch; modelled helical thread for 3D printing |
| PRT-12 | Reference geometry | Planes, axes, points, coordinate systems |
| PRT-13 | Multi-body | Several bodies in one part, combine / split |

Behaviour requirements:

- **PRT-20** Global parameters table and equations (L = 2*D + 5), units carried (mm, in, deg).
- **PRT-21** Configurations: one part, several sizes driven by a design table (CSV/XLSX import).
- **PRT-22** Rollback bar: drag it up the tree to insert a feature earlier; suppress / unsuppress any feature.
- **PRT-23** Rebuild errors show on the feature with a plain message ("Fillet R5 fails: edge is shorter than 10 mm") and never delete user data.
- **PRT-24** Materials library (steels, aluminium alloys, PLA, PETG, ABS, PA12, wood species) with density, colour and CAM cutting data.
- **PRT-25** Measure tool: distance, angle, radius, area between any entities, with min/max distance.

### Assemblies

Assemblies reference part files and place them with mates; a change in a part file updates every assembly that uses it.

- **ASM-01** Insert part or sub-assembly, any depth; same part inserted many times shares one geometry in memory.
- **ASM-02** Mates: coincident, concentric, parallel, perpendicular, distance, angle, tangent, lock, gear, rack-and-pinion, screw, cam, slot, limit distance/angle.
- **ASM-03** Solver for mates with drag-to-move of under-constrained parts (physical motion feel).
- **ASM-04** Interference and clearance detection with a list of clashes and volumes.
- **ASM-05** Exploded views with steps, reusable in drawings.
- **ASM-06** Bill of materials (BOM): flat and indented, custom columns from part properties, export CSV/XLSX.
- **ASM-07** Standard parts library: ISO 4762 / 4014 / 4017 screws, ISO 4032 nuts, ISO 7089 washers, ISO 2338 dowel pins, ISO 15 bearings, generated on demand from parametric definitions.
- **ASM-08** In-context editing: edit a part while seeing the assembly, with references to other parts optional and clearly flagged.
- **ASM-09** Large-assembly mode: display tessellated meshes only until a part is selected; target 500 parts at 30 fps on an integrated GPU.

### 2D drawings

Drawings are generated from the 3D model and stay associative: moving a hole in the part moves it, and its dimension, on the drawing.

- **DRW-01** Sheets A4–A0 and ANSI A–E, custom title blocks (editable template with fields linked to part properties: name, material, mass, author, revision, date).
- **DRW-02** Views: standard orthographic (first angle ISO default, third angle option), isometric, auxiliary, section (full, half, offset, aligned), detail, broken-out, break, crop.
- **DRW-03** Exact hidden-line removal from B-rep (OCCT HLR), visible / hidden / tangent edges styled per ISO 128.
- **DRW-04** Dimensions: linear, aligned, ordinate, baseline, chain, radius, diameter, angle, chamfer, arc length; import model dimensions automatically.
- **DRW-05** Tolerances: symmetric, deviation, limits, ISO 286 fit classes (H7/g6) with deviation lookup.
- **DRW-06** Annotations: GD&T feature control frames and datums (ISO 1101), surface finish symbols (ISO 21920), weld symbols, centre marks and lines, hole callouts read from the hole wizard, balloons linked to the BOM, notes with property fields.
- **DRW-07** Sheet-level BOM table and revision table.
- **DRW-08** Export: PDF (vector, layers), DXF and DWG R2013+, SVG, PNG.
- **DRW-09** Drawing check: list dimensions that are no longer attached, missing tolerances on toleranced features.

### Manufacturing: 3D printing

ForgeCAD prepares and checks the part, then hands it to an external slicer; it does not slice in v1.

- **AM-01** Export STL (binary and ASCII) and 3MF (with units, colour, material, multiple bodies as separate objects). Mesh tolerance user-set (chord 0.01–0.5 mm, angle 1–15°).
- **AM-02** Printability check before export: watertight mesh, minimum wall thickness vs. nozzle diameter, overhangs above a set angle (default 45°) coloured on the model, bridges longer than a set length, small holes below printable diameter, part larger than the build volume.
- **AM-03** Printer profiles: build volume, nozzle diameter, technology (FDM, SLA, SLS). Ship profiles for Prusa MK4/Core One, Bambu Lab X1/P1/A1, Creality K1/Ender-3, Elegoo Saturn.
- **AM-04** Auto-orient: suggest the orientation that minimises support area and print height; user confirms.
- **AM-05** "Send to slicer": write a 3MF and launch PrusaSlicer, OrcaSlicer, Bambu Studio or Cura with the file, detected from installed paths.
- **AM-06** Print-specific features: modelled threads, tolerance offset for press-fits (e.g. +0.2 mm on holes), text emboss / deboss.
- **AM-07** Optional: OctoPrint / Moonraker (Klipper) upload of a G-code file the slicer produced.

### Manufacturing: CNC and CAM

The CAM module turns model features into toolpaths and G-code for 3-axis milling, with 2.5-axis operations in v1.0 and 3D surface operations in v1.1.

Setup:

- **CAM-01** Setup: stock (box, cylinder, offset from part, imported mesh), work coordinate system (G54–G59) picked on the model, fixture bodies for collision checking.
- **CAM-02** Tool library: flat, ball, bull-nose end mills, drills, taps, chamfer mills, face mills, with holder geometry; import/export as JSON and Fusion-compatible CSV.
- **CAM-03** Feeds and speeds calculated from material + tool (cutting speed, chip load per tooth), always editable.

Operations:

| ID | Operation | Version |
|---|---|---|
| CAM-10 | Facing | 1.0 |
| CAM-11 | 2D contour (inside / outside, multiple depths, tabs, lead-in/out, ramp) | 1.0 |
| CAM-12 | Pocket (offset and zigzag), rest machining | 1.0 |
| CAM-13 | Adaptive clearing (constant engagement, trochoidal) | 1.0 |
| CAM-14 | Drilling cycles from hole features: G81, G83 peck, G84 tapping, G73 chip break | 1.0 |
| CAM-15 | Chamfer / deburr along edges | 1.0 |
| CAM-16 | Thread milling | 1.1 |
| CAM-17 | 3D parallel, scallop, waterline finishing | 1.1 |
| CAM-18 | 4th-axis wrapping, 3+2 indexed | 2.0 |

Output:

- **CAM-20** Feature recognition: holes from the hole wizard become drill operations automatically; flat-bottom pockets are proposed for pocketing.
- **CAM-21** Simulation: toolpath preview, stock removal (voxel or dexel), gouge and holder-collision detection, cycle-time estimate.
- **CAM-22** Post-processors as small JavaScript files the user can edit. Ship GRBL, Fanuc 0i, Haas, LinuxCNC, Mach3/4, Heidenhain TNC (conversational), Siemens Sinumerik 840D.
- **CAM-23** Setup sheet PDF: tools, offsets, stock, WCS, cycle time, screenshots.
- **CAM-24** Toolpaths stay associative: a model change flags the operations to regenerate.
- **CAM-25** Optional 2D laser / plasma / router output from a DXF or a flat face (kerf compensation, lead-ins).

## File formats and interoperability

The native format is open and diff-friendly; STEP is the priority exchange format because every other CAD reads it.

| Format | Import | Export | Notes |
|---|---|---|---|
| .fcpart / .fcasm / .fcdrw (native) | Yes | Yes | ZIP: model.json (feature tree, parameters), brep/ cache, thumb.png; JSON is the source of truth |
| STEP AP214 / AP242 | Yes | Yes | Colours, names, assembly structure; AP242 PMI in v1.1 |
| IGES | Yes | Yes | Legacy surfaces |
| Parasolid x_t, SolidWorks .sldprt, CATIA .CATPart | No (v2, via licensed translator) | No | Native formats of others are closed |
| STL, 3MF, OBJ | Yes (as mesh body) | Yes | Mesh import for reference and DFM |
| DXF / DWG | Yes (to sketch) | Yes (drawings, flat profiles) | Via LibreDWG or ODA SDK for DWG |
| PDF, SVG | No | Yes | Drawings |
| G-code (.nc, .tap, .gcode) | Viewer only | Yes | From post-processors |
| CSV / XLSX | Yes (design tables, point clouds) | Yes (BOM) | |
| glTF / GLB | No | Yes | Web viewers, AR preview |

## User interface

The layout follows the conventions users already know from SolidWorks and TopSolid, so switching costs stay low.

- **UI-01** Layout: command ribbon by workspace (Sketch, Part, Assembly, Drawing, Print, CAM, Inspect) on top; feature tree left; property panel right; 3D viewport centre; status bar with units, DOF count, rebuild time.
- **UI-02** Viewport: orbit / pan / zoom with mouse presets (SolidWorks, CATIA, TopSolid, Fusion), view cube, standard views, section plane, shaded / wireframe / hidden-line modes, SpaceMouse support.
- **UI-03** Selection: pre-highlight on hover, filters (face, edge, vertex, body), box and lasso, selection history.
- **UI-04** Command bar (Ctrl+K) with plain-language search of every command.
- **UI-05** Full undo/redo across features, sketches, assembly moves; unlimited within a session.
- **UI-06** Languages: English and French in v1 (all strings in i18n files), metric default with imperial option.
- **UI-07** Dark and light themes; keyboard shortcuts remappable.
- **UI-08** Accessibility: every command reachable by keyboard; contrast WCAG AA in panels.

## Non-functional requirements

| ID | Requirement | Target |
|---|---|---|
| NFR-01 | Rebuild of a 100-feature part | < 2 s on a 2022 mid-range laptop |
| NFR-02 | Viewport frame rate | ≥ 60 fps for 1 M triangles, ≥ 30 fps for 500-part assembly |
| NFR-03 | Sketch solve while dragging | < 20 ms for 200 constraints |
| NFR-04 | Startup to empty part | < 3 s desktop, < 6 s browser |
| NFR-05 | Crash safety | Autosave every 2 min and on each rebuild; recovery on next start |
| NFR-06 | Data safety | A failed rebuild never corrupts the file; files written atomically |
| NFR-07 | Platforms | Windows 10+, macOS 13+, Ubuntu 22.04+, Chrome/Edge/Firefox latest |
| NFR-08 | Offline | Fully usable without internet; no account required for local use |
| NFR-09 | Precision | Geometry in metres internally, double precision; displayed to 0.001 mm |
| NFR-10 | Licensing hygiene | Every third-party dependency listed with its licence in THIRD_PARTY.md; no GPL code linked into the closed core |

## Tech stack and repository layout

One TypeScript codebase runs in the browser and in a Tauri desktop shell; heavy geometry runs in WebAssembly workers.

| Layer | Choice | Why |
|---|---|---|
| Desktop shell | Tauri 2 (Rust) | Small binaries, native file access, auto-update |
| UI | React 19 + TypeScript, Zustand for state | Large ecosystem, fast iteration |
| 3D rendering | Three.js (WebGL2), WebGPU later | Mature, good line rendering for edges |
| Geometry kernel | OCCT via opencascade.js (WASM) in Web Workers | Industrial B-rep, booleans, fillets, STEP, HLR |
| Sketch solver | planegcs (WASM) | Proven FreeCAD solver |
| 2D offsets for CAM | Clipper2 (WASM) | Robust polygon offsetting for pockets and contours |
| 3D CAM (v1.1) | OpenCAMLib compiled to WASM, or native sidecar | Drop-cutter and waterline algorithms |
| Tests | Vitest, Playwright, golden-file geometry tests | Unit, end-to-end and regression |
| Build / CI | pnpm workspaces, GitHub Actions, Emscripten | Reproducible WASM builds |

```
forgecad/
  apps/desktop/        # Tauri shell
  apps/web/            # browser build
  packages/kernel/     # OCCT wrapper, topological naming, worker protocol
  packages/sketch/     # sketch model + solver bindings
  packages/document/   # feature tree, parameters, native file format, undo
  packages/features/   # one folder per feature (extrude, revolve, hole...)
  packages/assembly/   # mates, solver, BOM
  packages/drawing/    # views, HLR, dimensions, PDF/DXF export
  packages/print/      # STL/3MF, printability checks, slicer hand-off
  packages/cam/        # setups, operations, toolpaths, simulation
  packages/post/       # post-processors (JS)
  packages/viewer/     # Three.js viewport, selection, picking
  packages/ui/         # React components, ribbons, panels
  packages/api/        # public scripting API
  test-models/         # reference parts with expected volumes and hashes
```

## Roadmap

A milestone is done when its tests pass and its report is written. Durations are estimates for one developer working full time with Claude Code.

## Testing and acceptance

Geometry is tested against numbers, not screenshots: every reference model has an expected volume, area, face count and bounding box.

- **TST-01** Unit tests for every package; coverage ≥ 80 % on document, sketch, kernel wrappers.
- **TST-02** Golden models in test-models/ (at least 40 at v1.0: brackets, flanges, gear, enclosure, 20-part gearbox assembly). Rebuild must match volume within 1e-6 relative.
- **TST-03** Topological naming suite: 30 scripted edit scenarios (change sketch dimension, insert feature earlier, delete and re-add edge) where later fillets and holes must survive.
- **TST-04** Round-trip: export STEP, re-import, compare volume and face count; open in FreeCAD in CI as an external check.
- **TST-05** CAM: generated G-code parsed and simulated in CI; no rapid move (G0) below stock top, no gouge on the part, cycle time within 10 % of a reference.
- **TST-06** Printability: STL output checked watertight with a mesh validator; 3MF opens in PrusaSlicer CLI without errors.
- **TST-07** End-to-end (Playwright): "sketch a rectangle, extrude 10 mm, add 4 M6 holes, make a drawing, export PDF, generate G-code" completes under 2 minutes of scripted UI.

**v1.0 acceptance:** a user new to ForgeCAD models the reference bracket (drawing provided), produces its drawing, 3MF and GRBL G-code in under 30 minutes, and the milled part measures within ±0.05 mm of nominal.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Topological naming breaks references after edits | Models "explode", users lose trust | Dedicated naming layer from day one, test suite TST-03, clear repair UI to re-pick a lost reference |
| OCCT fillet / boolean failures on edge cases | Rebuild errors | ShapeFix healing, fallback tolerances, report failing cases upstream |
| WASM memory limit (4 GB) and speed in browser | Large assemblies slow | Mesh-only display mode, lazy B-rep loading, native sidecar option on desktop |
| Licences: OCCT and planegcs are LGPL 2.1 | Obligations when selling a closed product | Keep them as separately loadable modules users can replace, publish their sources and modifications, legal review before sale |
| CAM safety: a wrong toolpath can break a machine or injure someone | Liability | Mandatory simulation before export, conservative defaults, clear disclaimer, "dry run above stock" option |
| Scope is huge (decades of work at Dassault, Siemens, TopSolid) | Never ships | Strict milestones, ship 2.5-axis CAM and single parts first, cut features rather than slip dates |

## Instructions for Claude Code

Build ForgeCAD milestone by milestone; never start a milestone before the previous one's tests pass.

1. Read this whole specification before writing code. Requirement IDs (KRN-xx, SKT-xx, PRT-xx...) must appear in commit messages and test names.
2. Start with M0: monorepo, CI, OCCT WASM build loaded in a worker, a box displayed in the viewport. Stop and report.
3. Write the document package (feature tree, parameters, serialisation, undo) before any feature; features are plugins implementing one interface: inputs, validate(), execute(kernel) -> Shape, references().
4. Implement topological naming in kernel before fillets, chamfers or anything that references edges or faces.
5. Every feature ships with a golden-model test; every CAM operation ships with a simulated G-code test.
6. Keep the UI thin: no geometry logic in React components.
7. Record every dependency and its licence in THIRD_PARTY.md when you add it.
8. When a requirement is ambiguous, pick the behaviour SolidWorks has, note the choice in DECISIONS.md, and continue.
9. At the end of each milestone, produce a short report: requirements done, tests added, known issues, next steps.
