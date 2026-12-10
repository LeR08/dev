# Third-party dependencies

NFR-10: every third-party dependency is listed here with its licence. No GPL
code is linked into the closed core. LGPL components are shipped as separate,
user-replaceable modules.

## Runtime (shipped to users)

| Package | Version | Licence | Used by | How it is linked |
|---|---|---|---|---|
| Open CASCADE Technology, via `replicad-opencascadejs` (opencascade.js custom build) | 1.2.1 (OCCT 7.x) | LGPL-2.1-only (OCCT: LGPL-2.1 with OCCT exception) | `packages/kernel` | Separate `replicad_single.wasm` file loaded at runtime in the kernel worker; can be replaced by the user without rebuilding ForgeCAD. Sources: https://github.com/Open-Cascade-SAS/OCCT, https://github.com/sgenoud/replicad (packages/replicad-opencascadejs) |
| three | ^0.187.0 | MIT | `packages/viewer` | Bundled |
| react, react-dom | ^19.3.1 | MIT | `apps/web` | Bundled |
| zustand | ^5.1.0 | MIT | `apps/web` | Bundled |
| fflate | ^0.8.2 | MIT | `packages/document` (.fcpart ZIP), `packages/print` (3MF) | Bundled |
| tauri (Rust crate) | 2.x | MIT OR Apache-2.0 | `apps/desktop` | Statically linked |
| serde, serde_json | 1.x | MIT OR Apache-2.0 | `apps/desktop` | Statically linked |

Transitive Rust crates of Tauri are permissive (MIT / Apache-2.0 / BSD / ISC / Zlib / Unicode);
a `cargo deny` licence check is planned for M1.

## Development only (not shipped)

| Package | Licence |
|---|---|
| typescript | Apache-2.0 |
| vite, @vitejs/plugin-react | MIT |
| vitest, @vitest/coverage-v8 | MIT |
| @playwright/test | Apache-2.0 |
| @types/* | MIT |
| @tauri-apps/cli | MIT OR Apache-2.0 |

## LGPL obligations (before any commercial release)

- Ship the OCCT wasm as a separate file and document how to replace it.
- Publish the OCCT / opencascade.js sources and build configuration we use, and any modifications.
- Legal review before sale (spec, Risks table).
