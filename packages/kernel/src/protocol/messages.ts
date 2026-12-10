import type { GeometryKernel } from "../kernel.js";
import type { KernelErrorCode } from "../kernel.js";

/**
 * KRN-08 worker protocol. Every request carries an id; the worker answers
 * with exactly one response bearing the same id. Requests map 1:1 onto
 * {@link GeometryKernel} methods so the protocol stays in step with the API.
 */
export type KernelOp = Exclude<keyof GeometryKernel, never>;

export type KernelArgs<Op extends KernelOp> = Parameters<GeometryKernel[Op]>;
export type KernelResult<Op extends KernelOp> = ReturnType<GeometryKernel[Op]>;

export interface KernelRequest<Op extends KernelOp = KernelOp> {
  kind: "request";
  id: number;
  op: Op;
  args: KernelArgs<Op>;
}

export interface KernelSuccess {
  kind: "response";
  id: number;
  ok: true;
  result: unknown;
  /** Time spent inside the kernel, ms. */
  elapsedMs: number;
}

export interface KernelFailure {
  kind: "response";
  id: number;
  ok: false;
  error: { message: string; code: KernelErrorCode };
  elapsedMs: number;
}

export type KernelResponse = KernelSuccess | KernelFailure;

/** Sent once by the worker when the kernel has loaded (or failed to). */
export interface KernelReady {
  kind: "ready";
  ok: boolean;
  loadMs: number;
  error?: string;
}

export type WorkerToClient = KernelResponse | KernelReady;

/** Minimal message endpoint: a Worker, a worker's `self`, or a MessagePort. */
export interface Endpoint {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: "message", listener: (ev: MessageEvent) => void): void;
  removeEventListener(type: "message", listener: (ev: MessageEvent) => void): void;
}

export const KERNEL_OPS: readonly KernelOp[] = [
  "info",
  "makeBox",
  "makeCylinder",
  "makeSphere",
  "translate",
  "boolean",
  "summary",
  "topology",
  "resolve",
  "fillet",
  "chamfer",
  "exportStep",
  "importStep",
  "tessellate",
  "massProperties",
  "release",
  "liveShapes",
];
