# Decisions

Instruction 8: when the specification is ambiguous, pick SolidWorks' behaviour,
record the choice here and continue. Also records technical choices made while
building.

| # | Date | Topic | Decision | Why |
|---|---|---|---|---|
| D-001 | 2026-12-10 | OCCT WASM build | Use `replicad-opencascadejs` 1.2.1 (an opencascade.js custom build, ~23 MB wasm, OCCT 7.x) instead of the full `opencascade.js` 2.0 beta (~64 MB) or our own Emscripten build. | Smaller download (NFR-04), maintained, ships TypeScript types, includes booleans, fillets, meshing, STEP/IGES, HLR. The kernel is behind `GeometryKernel`, so moving to our own Emscripten build (CI-reproducible, OCCT 7.8+ pinned) later is a contained change. To revisit in M1 if a class we need is missing from the build. |
| D-002 | 2026-12-10 | Internal units | The kernel API takes and returns metres; the UI converts from/to mm. | NFR-09. Display rounding lives in the UI layer. |
| D-003 | 2026-12-10 | World axes | Z up, front view looks along +Y (camera at -Y). | Matches SolidWorks' "Z up" option, TopSolid and CATIA; machine tools (CAM) are Z up too. |
| D-004 | 2026-12-10 | Edge deduplication | `TopTools_IndexedMapOfShape` is not constructible in this OCCT build; edges are deduplicated with `ReplicadShapeHasher.HashCode` + `IsSame`. | Works with the available bindings; same semantics as `TopExp::MapShapes`. |
| D-005 | 2026-12-10 | Inertia tensor | `GProp_GProps::MatrixOfInertia` is not bound; the tensor is rebuilt from `MomentOfInertia` about six axes through the centre of mass. Off-diagonal terms use OCCT's convention (negated products of inertia). | Exact for any solid (I_n = nᵀ I n); tested against analytic box values. |
| D-006 | 2026-12-10 | Default density | 2700 kg/m³ (aluminium) until the materials library (PRT-24). | Shown explicitly in the property panel. |
| D-007 | 2026-12-10 | Tests runner | One Vitest run at the repo root covers all packages; Playwright lives in `apps/web`. | Simpler CI, one coverage report. |
| D-008 | 2026-12-10 | Viewport grid | The grid is kept to about four part radii and re-centred on fit. | SwiftShader (CI, VMs) and some ANGLE drivers drop line segments that cross behind the camera, which made a large grid vanish. |
| D-009 | 2026-12-10 | Roadmap | The spec leaves the roadmap empty. Milestones: M0 skeleton; **M1 document core** (parameters, feature tree, undo, file format, plugin interface, primitives + booleans, golden models); **M2 topological naming** + fillet / chamfer; **M3 sketcher** + extrude / revolve / hole wizard; M4 drawings; M5 print workspace; M6 CAM 2.5-axis; M7 assemblies. | Instructions 3 and 4: document before features, naming before edge-based features. The sketcher (planegcs WASM) is its own milestone. |
| D-010 | 2026-12-10 | Bare numbers in expressions | A number without a unit is read in document units where a length or angle is expected, and in `a + 5` it takes the unit of `a`. A parameter written as `100` stays a plain number. | SolidWorks global variables and dimension fields behave this way. |
| D-011 | 2026-12-10 | Failed feature | The feature is marked in error, the body passes through unchanged and the features below still rebuild. | SolidWorks behaviour; never deletes user data (PRT-23). |
| D-012 | 2026-12-10 | Insertion point | A new feature goes above the rollback bar and the bar moves down with it. | SolidWorks behaviour. |
| D-013 | 2026-12-10 | Coplanar faces after booleans | Merged with ShapeUpgrade_UnifySameDomain (two touching boxes → one box with 6 faces). | SolidWorks shows merged faces; also gives stable face counts for golden models. Its history will feed topological naming (M2). |
| D-014 | 2026-12-10 | Feature ids | `f<n>` from a counter stored in the file, never reused, even after deletion. | Stable references for topological naming and diff-friendly files. |
| D-015 | 2026-12-10 | Primitive features before the sketcher | Box, Cylinder and Sphere features (with add / cut / intersect) ship in M1 so the document, rebuild engine, golden models and UI can be built and tested before the sketcher. They stay afterwards as quick primitives. | Spec instruction 3 asks for the document and plugin interface first; extrude needs sketches (M3). |
| D-016 | 2026-12-10 | Linear pattern | M1's LinearPattern copies the whole body. Patterns of selected features (PRT-09) need face references and come after M2. | Honest partial implementation instead of a fake one. |
| D-017 | 2026-12-10 | Browser autosave | The document JSON goes to localStorage 0.5 s after each edit and on page unload; restored on next start with a notice. The 2-minute timer and atomic files (NFR-05/06) come with the desktop file system. | Browser has no file system access without a prompt. |
| D-018 | 2026-12-10 | STEP units | STEP files are written in millimetres (shape scaled ×1000 on export, ÷1000 on import). | OCCT's default STEP unit is mm; every CAD reads it. |
| D-019 | 2026-12-10 | Seam edges | Seam edges of periodic faces are not drawn in the viewport. | SolidWorks hides them; they are not edges a user selects. |
