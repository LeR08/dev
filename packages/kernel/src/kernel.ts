import type {
  KernelInfo,
  MassProperties,
  MeshData,
  ShapeId,
  ShapeSummary,
  TessellationQuality,
  Vec3,
} from "./types.js";

/**
 * The thin internal kernel API. Everything above the kernel package talks to
 * this interface (through the worker protocol), never to OCCT directly, so the
 * B-rep engine can be swapped later.
 *
 * Implementations are synchronous: they run inside the kernel worker (KRN-08).
 * The UI uses {@link KernelClient}, which is the async mirror of this API.
 */
export interface GeometryKernel {
  info(): KernelInfo;
  /** Axis-aligned box with one corner at `origin` (default 0,0,0). Lengths in metres. */
  makeBox(dx: number, dy: number, dz: number, origin?: Vec3): ShapeSummary;
  summary(id: ShapeId): ShapeSummary;
  tessellate(id: ShapeId, quality: TessellationQuality): MeshData;
  /** Density in kg/m^3; defaults to 1000 (water) when omitted. */
  massProperties(id: ShapeId, density?: number): MassProperties;
  release(id: ShapeId): void;
  /** Number of shapes currently held; used to detect leaks in tests. */
  liveShapes(): number;
}

export class KernelError extends Error {
  constructor(
    message: string,
    readonly code: KernelErrorCode,
  ) {
    super(message);
    this.name = "KernelError";
  }
}

export type KernelErrorCode =
  | "INVALID_ARGUMENT"
  | "UNKNOWN_SHAPE"
  | "OCCT_FAILURE"
  | "NOT_READY"
  | "UNKNOWN_OP";
