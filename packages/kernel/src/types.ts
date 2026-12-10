/**
 * Public geometry types shared by the kernel worker and its clients.
 *
 * Units: every length is in metres (NFR-09). Conversions to display units
 * (mm, in) happen in the document / UI layers, never in the kernel.
 */

export type Vec3 = readonly [number, number, number];

/** Opaque handle to a shape living inside the kernel worker. */
export type ShapeId = string & { readonly __brand: "ShapeId" };

export interface BoundingBox {
  min: Vec3;
  max: Vec3;
}

export interface ShapeSummary {
  id: ShapeId;
  solids: number;
  faces: number;
  edges: number;
  vertices: number;
  bbox: BoundingBox;
  /** True when OCCT's BRepCheck_Analyzer accepts the shape. */
  valid: boolean;
}

/** KRN-05: two display levels of detail. */
export type TessellationQuality = "coarse" | "fine";

export interface TessellationParams {
  /** Linear deflection (chord height) in metres. */
  chord: number;
  /** Angular deflection in radians. */
  angle: number;
}

/** KRN-05: coarse 0.1 mm chord while rotating, fine 0.01 mm at rest. */
export const TESSELLATION: Readonly<Record<TessellationQuality, TessellationParams>> = {
  coarse: { chord: 1e-4, angle: 0.5 },
  fine: { chord: 1e-5, angle: 0.2 },
};

/**
 * Display mesh for one shape. Arrays are flat and transferable.
 * Triangles of B-rep face `i` are `indices[faceRanges[2i] .. faceRanges[2i] + faceRanges[2i+1])`
 * so the viewer can map a picked triangle back to a face.
 */
export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  /** Pairs (firstIndex, indexCount) per B-rep face, in explorer order. */
  faceRanges: Uint32Array;
  /** Line-segment pairs (x0,y0,z0,x1,y1,z1, ...) for B-rep edges. */
  edgeSegments: Float32Array;
  /** Pairs (firstSegment, segmentCount) per unique B-rep edge. */
  edgeRanges: Uint32Array;
  quality: TessellationQuality;
}

/** KRN-06 */
export interface MassProperties {
  /** m^3 */
  volume: number;
  /** m^2 */
  area: number;
  /** kg/m^3 */
  density: number;
  /** kg */
  mass: number;
  /** m */
  centreOfMass: Vec3;
  /** Inertia tensor about the centre of mass, row-major 3x3, kg*m^2. */
  inertia: readonly [number, number, number, number, number, number, number, number, number];
}

export interface KernelInfo {
  engine: string;
  /** Default modelling tolerance in metres (KRN-01). */
  tolerance: number;
}
