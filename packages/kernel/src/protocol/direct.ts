import { KernelError, type GeometryKernel } from "../kernel.js";
import type { KernelArgs, KernelOp, KernelResult } from "./messages.js";

/**
 * What the document and feature layers need from a kernel: an async call.
 * Implemented by {@link KernelClient} (worker, the normal case) and by
 * {@link DirectKernelClient} (same thread: Node tests, scripts, CLI).
 */
export interface KernelCaller {
  call<Op extends KernelOp>(op: Op, ...args: KernelArgs<Op>): Promise<KernelResult<Op>>;
}

/** In-process caller. Results are structured-cloned so callers cannot rely on sharing memory. */
export class DirectKernelClient implements KernelCaller {
  constructor(readonly kernel: GeometryKernel) {}

  async call<Op extends KernelOp>(op: Op, ...args: KernelArgs<Op>): Promise<KernelResult<Op>> {
    const fn = this.kernel[op] as ((...a: unknown[]) => KernelResult<Op>) | undefined;
    if (typeof fn !== "function") throw new KernelError(`Unknown kernel op "${String(op)}"`, "UNKNOWN_OP");
    return fn.apply(this.kernel, args as unknown[]);
  }
}
