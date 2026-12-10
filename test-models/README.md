# Golden models (TST-02)

Each reference part is a pair:

- `<name>.fcpart.json`: the document (the `model.json` of a `.fcpart`, readable by ForgeCAD).
- `<name>.expected.json`: values computed **analytically** (not by running ForgeCAD): volume (mm³), area (mm²), solid / face / edge counts, bounding box (mm).

`packages/features/test/golden.test.ts` rebuilds every model with the real OCCT kernel and checks:
volume and area within 1e-6 relative, counts exactly, bounding box within 1e-3 mm.

Add a model: write both files, run `pnpm test`.
