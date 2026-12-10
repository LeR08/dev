import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { loadOcct, OcctKernel, type OpenCascadeInstance } from "../src/occt/index.js";

const require = createRequire(import.meta.url);
let oc: Promise<OpenCascadeInstance> | null = null;

/** One OCCT instance per test file (loading takes ~0.3 s). */
export function occt(): Promise<OpenCascadeInstance> {
  if (!oc) {
    const pkgDir = require.resolve("replicad-opencascadejs/package.json").replace(/package\.json$/, "");
    oc = loadOcct({ wasmBinary: readFileSync(`${pkgDir}dist/replicad_single.wasm`) });
  }
  return oc;
}

export async function newKernel(): Promise<OcctKernel> {
  return new OcctKernel(await occt());
}
