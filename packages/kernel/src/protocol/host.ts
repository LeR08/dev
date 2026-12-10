import { KernelError, type GeometryKernel } from "../kernel.js";
import type { MeshData } from "../types.js";
import { KERNEL_OPS, type Endpoint, type KernelRequest, type KernelResponse } from "./messages.js";

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** Typed arrays in a result are transferred, not copied. */
function transferables(result: unknown): Transferable[] {
  if (result && typeof result === "object" && "positions" in result) {
    const m = result as MeshData;
    return [m.positions, m.normals, m.indices, m.faceRanges, m.edgeSegments, m.edgeRanges].map((a) => a.buffer);
  }
  return [];
}

/** Execute one request against a kernel. Pure function; used by the worker and by tests. */
export function handleRequest(kernel: GeometryKernel, req: KernelRequest): { response: KernelResponse; transfer: Transferable[] } {
  const t0 = now();
  try {
    if (!KERNEL_OPS.includes(req.op)) throw new KernelError(`Unknown kernel op "${String(req.op)}"`, "UNKNOWN_OP");
    const fn = kernel[req.op] as (...a: unknown[]) => unknown;
    const result = fn.apply(kernel, req.args as unknown[]);
    return {
      response: { kind: "response", id: req.id, ok: true, result, elapsedMs: now() - t0 },
      transfer: transferables(result),
    };
  } catch (err) {
    const code = err instanceof KernelError ? err.code : "OCCT_FAILURE";
    const message = err instanceof Error ? err.message : `Kernel exception: ${String(err)}`;
    return {
      response: { kind: "response", id: req.id, ok: false, error: { message, code }, elapsedMs: now() - t0 },
      transfer: [],
    };
  }
}

/**
 * Attach a kernel to a message endpoint (the worker's `self`). Requests that
 * arrive before the kernel is ready are queued, then answered in order.
 */
export function attachKernelHost(endpoint: Endpoint, createKernel: () => Promise<GeometryKernel>): void {
  let kernel: GeometryKernel | null = null;
  let failure: string | null = null;
  const pending: KernelRequest[] = [];

  const serve = (req: KernelRequest) => {
    if (!kernel) {
      const response: KernelResponse = {
        kind: "response",
        id: req.id,
        ok: false,
        error: { message: `Kernel failed to load: ${failure}`, code: "NOT_READY" },
        elapsedMs: 0,
      };
      endpoint.postMessage(response);
      return;
    }
    const { response, transfer } = handleRequest(kernel, req);
    endpoint.postMessage(response, transfer);
  };

  endpoint.addEventListener("message", (ev: MessageEvent) => {
    const msg = ev.data as KernelRequest;
    if (!msg || msg.kind !== "request") return;
    if (kernel || failure) serve(msg);
    else pending.push(msg);
  });

  const t0 = now();
  createKernel().then(
    (k) => {
      kernel = k;
      endpoint.postMessage({ kind: "ready", ok: true, loadMs: now() - t0 });
      for (const req of pending.splice(0)) serve(req);
    },
    (err: unknown) => {
      failure = err instanceof Error ? err.message : String(err);
      endpoint.postMessage({ kind: "ready", ok: false, loadMs: now() - t0, error: failure });
      for (const req of pending.splice(0)) serve(req);
    },
  );
}
