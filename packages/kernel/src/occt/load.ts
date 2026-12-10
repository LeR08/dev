import init, { type OpenCascadeInstance } from "replicad-opencascadejs";

export type { OpenCascadeInstance };

export interface LoadOcctOptions {
  /** URL of replicad_single.wasm (browser / worker). */
  wasmUrl?: string;
  /** Raw wasm bytes (Node, tests). */
  wasmBinary?: ArrayBuffer | Uint8Array;
  /** Forward OCCT's console chatter (STEP statistics...). Default: silent. */
  verbose?: boolean;
}

/**
 * Instantiate the OCCT WebAssembly module. OCCT is LGPL-2.1 and is shipped as
 * a separate, user-replaceable .wasm file (see THIRD_PARTY.md, NFR-10).
 */
export async function loadOcct(options: LoadOcctOptions = {}): Promise<OpenCascadeInstance> {
  const { wasmUrl, wasmBinary, verbose = false } = options;
  const quiet = () => {};
  return init({
    ...(verbose ? {} : { print: quiet, printErr: quiet }),
    ...(wasmBinary ? { wasmBinary } : {}),
    ...(wasmUrl ? { locateFile: (path: string) => (path.endsWith(".wasm") ? wasmUrl : path) } : {}),
  });
}
