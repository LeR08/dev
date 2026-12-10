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
  /** Cylinder whose base centre is `origin` and axis `axis` (unit vector, default +Z). */
  makeCylinder(radius: number, height: number, origin?: Vec3, axis?: Vec3): ShapeSummary;
  makeSphere(radius: number, centre?: Vec3): ShapeSummary;
  /** Copy of a shape moved by `offset` (metres). */
  translate(id: ShapeId, offset: Vec3): ShapeSummary;
  /**
   * KRN-02: boolean of `a` with `b`. The result is healed if invalid and
   * coplanar / co-cylindrical faces are merged (as SolidWorks does).
   */
  boolean(op: BooleanOp, a: ShapeId, b: ShapeId): ShapeSummary;
  summary(id: ShapeId): ShapeSummary;
  /** STEP AP214 file content (ISO 10303-21 text), millimetre units. */
  exportStep(id: ShapeId): string;
  /** Import every root of a STEP file as one shape (compound if several). */
  importStep(content: string): ShapeSummary;
  tessellate(id: ShapeId, quality: TessellationQuality): MeshData;
  /** Density in kg/m^3; defaults to 1000 (water) when omitted. */
  massProperties(id: ShapeId, density?: number): MassProperties;
  release(id: ShapeId): void;
  /** Number of shapes currently held; used to detect leaks in tests. */
  liveShapes(): number;
}

export type BooleanOp = "fuse" | "cut" | "common";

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
  | "EMPTY_RESULT"
  | "NOT_READY"
  | "UNKNOWN_OP";
