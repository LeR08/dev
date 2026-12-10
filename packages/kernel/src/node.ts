/** Load the OCCT kernel in Node (tests, scripts, CLI). Not for the browser bundle. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { loadOcct, OcctKernel, type OpenCascadeInstance } from "./occt/index.js";

const require = createRequire(import.meta.url);
let shared: Promise<OpenCascadeInstance> | null = null;

/** One OCCT instance per process (loading takes ~0.3 s); each call gets a fresh kernel (own shape table). */
export async function createNodeKernel(): Promise<OcctKernel> {
  if (!shared) {
    const dir = require.resolve("replicad-opencascadejs/package.json").replace(/package\.json$/, "");
    shared = loadOcct({ wasmBinary: readFileSync(`${dir}dist/replicad_single.wasm`) });
  }
  return new OcctKernel(await shared);
}
