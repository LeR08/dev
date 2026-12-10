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
