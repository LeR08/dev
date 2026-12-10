/// <reference lib="webworker" />
/**
 * Kernel worker entry (KRN-08). Bundled by Vite for the web app and the
 * Tauri shell: `new Worker(new URL("@forgecad/kernel/worker", import.meta.url), { type: "module" })`.
 */
import wasmUrl from "replicad-opencascadejs/wasm?url";
import { attachKernelHost } from "./protocol/host.js";
import type { Endpoint } from "./protocol/messages.js";

attachKernelHost(self as unknown as Endpoint, async () => {
  const { loadOcct, OcctKernel } = await import("./occt/index.js");
  return new OcctKernel(await loadOcct({ wasmUrl }));
});
