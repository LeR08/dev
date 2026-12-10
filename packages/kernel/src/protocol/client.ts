import type { KernelCaller } from "./direct.js";
import { KernelError } from "../kernel.js";
import type {
  Endpoint,
  KernelArgs,
  KernelOp,
  KernelReady,
  KernelRequest,
  KernelResult,
  WorkerToClient,
} from "./messages.js";

export interface CallStats {
  op: KernelOp;
  /** Time inside the kernel. */
  kernelMs: number;
  /** Round trip seen by the caller, including messaging. */
  roundTripMs: number;
}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/**
 * Async mirror of {@link GeometryKernel} used by the UI thread. All geometry
 * work happens in the worker; this class only posts messages (KRN-08).
 */
export class KernelClient implements KernelCaller {
  private nextId = 1;
  private readonly inflight = new Map<
    number,
    { op: KernelOp; t0: number; resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  private readyInfo: KernelReady | null = null;
  private readonly readyWaiters: Array<(r: KernelReady) => void> = [];
  private readonly listeners = new Set<(s: CallStats) => void>();

  constructor(private readonly endpoint: Endpoint) {
    endpoint.addEventListener("message", this.onMessage);
  }

  /** Resolves when the worker reports the kernel loaded; rejects if loading failed. */
  async ready(): Promise<KernelReady> {
    const r = this.readyInfo ?? (await new Promise<KernelReady>((res) => this.readyWaiters.push(res)));
    if (!r.ok) throw new KernelError(r.error ?? "Kernel failed to load", "NOT_READY");
    return r;
  }

  call<Op extends KernelOp>(op: Op, ...args: KernelArgs<Op>): Promise<KernelResult<Op>> {
    const id = this.nextId++;
    const req: KernelRequest<Op> = { kind: "request", id, op, args };
    return new Promise((resolve, reject) => {
      this.inflight.set(id, { op, t0: now(), resolve: resolve as (v: unknown) => void, reject });
      this.endpoint.postMessage(req);
    });
  }

  /** Subscribe to per-call timings (status bar "rebuild time"). */
  onStats(fn: (s: CallStats) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  dispose(): void {
    this.endpoint.removeEventListener("message", this.onMessage);
    for (const p of this.inflight.values()) p.reject(new KernelError("Kernel client disposed", "NOT_READY"));
    this.inflight.clear();
  }

  private readonly onMessage = (ev: MessageEvent) => {
    const msg = ev.data as WorkerToClient;
    if (!msg) return;
    if (msg.kind === "ready") {
      this.readyInfo = msg;
      for (const w of this.readyWaiters.splice(0)) w(msg);
      return;
    }
    if (msg.kind !== "response") return;
    const p = this.inflight.get(msg.id);
    if (!p) return;
    this.inflight.delete(msg.id);
    const stats: CallStats = { op: p.op, kernelMs: msg.elapsedMs, roundTripMs: now() - p.t0 };
    for (const l of this.listeners) l(stats);
    if (msg.ok) p.resolve(msg.result);
    else p.reject(new KernelError(msg.error.message, msg.error.code));
  };
}
