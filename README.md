# ForgeCAD

Parametric, history-based 3D CAD/CAM for workshops, makers and SME engineering
teams. One TypeScript codebase for the browser and a Tauri desktop shell; the
geometry runs on Open CASCADE (WebAssembly) in a Web Worker.

- Specification: [docs/SPEC.md](docs/SPEC.md)
- Decisions: [DECISIONS.md](DECISIONS.md) · Licences: [THIRD_PARTY.md](THIRD_PARTY.md)
- Milestone reports: [docs/reports](docs/reports)

## Layout

```
apps/web/          browser build (Vite + React 19 + Zustand)
apps/desktop/      Tauri 2 shell hosting apps/web
packages/kernel/   GeometryKernel API, OCCT wrapper, worker protocol
packages/viewer/   Three.js viewport
test-models/       golden models (from M1)
```

## Develop

Requires Node 22 and pnpm 10.

```bash
pnpm install
```

```bash
pnpm dev
```

```bash
pnpm check
```

```bash
pnpm test:e2e
```

Desktop (needs Rust and, on Linux, `libwebkit2gtk-4.1-dev`):

```bash
pnpm --filter @forgecad/desktop dev
```
