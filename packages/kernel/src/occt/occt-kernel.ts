import type { GeometryKernel } from "../kernel.js";
import { KernelError } from "../kernel.js";
import {
  TESSELLATION,
  type BoundingBox,
  type KernelInfo,
  type MassProperties,
  type MeshData,
  type ShapeId,
  type ShapeSummary,
  type TessellationQuality,
  type Vec3,
} from "../types.js";
import type { OpenCascadeInstance } from "./load.js";

type OC = OpenCascadeInstance;
type Shape = InstanceType<OC["TopoDS_Shape"]>;

/** Anything embind hands back that owns C++ memory. */
interface Deletable {
  delete(): void;
}

/** Collects embind objects and frees them in one go (try/finally). */
class Scope {
  private readonly items: Deletable[] = [];
  keep<T>(obj: T): T {
    if (obj && typeof (obj as unknown as Deletable).delete === "function") {
      this.items.push(obj as unknown as Deletable);
    }
    return obj;
  }
  dispose(): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      try {
        this.items[i]!.delete();
      } catch {
        /* already deleted */
      }
    }
    this.items.length = 0;
  }
}

function withScope<T>(fn: (s: Scope) => T): T {
  const s = new Scope();
  try {
    return fn(s);
  } finally {
    s.dispose();
  }
}

/** KRN-01: default modelling tolerance (OCCT Precision::Confusion). */
export const DEFAULT_TOLERANCE = 1e-7;

/**
 * GeometryKernel backed by Open CASCADE Technology compiled to WebAssembly.
 * Runs inside the kernel worker; never import this from UI code.
 */
export class OcctKernel implements GeometryKernel {
  private readonly shapes = new Map<ShapeId, Shape>();
  private nextId = 1;

  constructor(private readonly oc: OC) {}

  info(): KernelInfo {
    return { engine: "OCCT 7.x (opencascade.js / replicad build)", tolerance: DEFAULT_TOLERANCE };
  }

  liveShapes(): number {
    return this.shapes.size;
  }

  makeBox(dx: number, dy: number, dz: number, origin: Vec3 = [0, 0, 0]): ShapeSummary {
    for (const [name, v] of [
      ["dx", dx],
      ["dy", dy],
      ["dz", dz],
    ] as const) {
      if (!Number.isFinite(v) || v <= DEFAULT_TOLERANCE) {
        throw new KernelError(`Box ${name} must be a length greater than ${DEFAULT_TOLERANCE} m (got ${v})`, "INVALID_ARGUMENT");
      }
    }
    const { oc } = this;
    const shape = withScope((s) => {
      const p1 = s.keep(new oc.gp_Pnt(origin[0], origin[1], origin[2]));
      const p2 = s.keep(new oc.gp_Pnt(origin[0] + dx, origin[1] + dy, origin[2] + dz));
      const mk = s.keep(new oc.BRepPrimAPI_MakeBox(p1, p2));
      return this.occt(() => mk.Shape(), "Box construction failed");
    });
    return this.summary(this.register(shape));
  }

  summary(id: ShapeId): ShapeSummary {
    const shape = this.get(id);
    const { oc } = this;
    return withScope((s) => {
      const bbox = s.keep(new oc.Bnd_Box());
      oc.BRepBndLib.Add(shape, bbox, false);
      const box: BoundingBox = bbox.IsVoid()
        ? { min: [0, 0, 0], max: [0, 0, 0] }
        : {
            min: [bbox.GetXMin(), bbox.GetYMin(), bbox.GetZMin()],
            max: [bbox.GetXMax(), bbox.GetYMax(), bbox.GetZMax()],
          };
      const analyzer = s.keep(new oc.BRepCheck_Analyzer(shape, true, false, false));
      return {
        id,
        solids: this.count(shape, oc.TopAbs_ShapeEnum.TopAbs_SOLID),
        faces: this.count(shape, oc.TopAbs_ShapeEnum.TopAbs_FACE),
        edges: this.uniqueEdges(shape, s).length,
        vertices: this.count(shape, oc.TopAbs_ShapeEnum.TopAbs_VERTEX, true),
        bbox: box,
        valid: analyzer.IsValid(),
      };
    });
  }

  tessellate(id: ShapeId, quality: TessellationQuality): MeshData {
    const shape = this.get(id);
    const params = TESSELLATION[quality];
    const { oc } = this;
    return withScope((s) => {
      // relative=false: chord is absolute (metres); parallel=false inside a worker.
      s.keep(new oc.BRepMesh_IncrementalMesh(shape, params.chord, false, params.angle, false));

      const positions: number[] = [];
      const normals: number[] = [];
      const indices: number[] = [];
      const faceRanges: number[] = [];

      const reversed = oc.TopAbs_Orientation.TopAbs_REVERSED;
      const ex = s.keep(new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum.TopAbs_FACE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE));
      for (; ex.More(); ex.Next()) {
        const fs = new Scope();
        try {
          const face = fs.keep(oc.TopoDS.Face(ex.Current()));
          const loc = fs.keep(new oc.TopLoc_Location());
          const tri = fs.keep(oc.BRep_Tool.Triangulation(face, loc, 0));
          const firstIndex = indices.length;
          if (!tri || tri.NbNodes() === 0) {
            faceRanges.push(firstIndex, 0);
            continue;
          }
          const trsf = fs.keep(loc.Transformation());
          const identity = loc.IsIdentity();
          const base = positions.length / 3;
          const nNodes = tri.NbNodes();
          for (let i = 1; i <= nNodes; i++) {
            const p = fs.keep(tri.Node(i));
            const q = identity ? p : fs.keep(p.Transformed(trsf));
            positions.push(q.X(), q.Y(), q.Z());
            normals.push(0, 0, 0);
          }
          const flip = face.Orientation() === reversed;
          const nTris = tri.NbTriangles();
          for (let t = 1; t <= nTris; t++) {
            const tr = fs.keep(tri.Triangle(t));
            let a = base + tr.Value(1) - 1;
            let b = base + tr.Value(2) - 1;
            const c = base + tr.Value(3) - 1;
            if (flip) [a, b] = [b, a];
            indices.push(a, b, c);
            accumulateNormal(positions, normals, a, b, c);
          }
          faceRanges.push(firstIndex, indices.length - firstIndex);
        } finally {
          fs.dispose();
        }
      }
      normalize(normals);

      // Edges: each unique edge once, from its polygon on the first triangulation.
      const edgeSegments: number[] = [];
      const edgeRanges: number[] = [];
      for (const edge of this.uniqueEdges(shape, s)) {
        const es = new Scope();
        try {
          const loc = es.keep(new oc.TopLoc_Location());
          const res = oc.BRep_Tool.PolygonOnTriangulation(edge, loc);
          const poly = res.P ? es.keep(res.P) : null;
          const tri = res.T ? es.keep(res.T) : null;
          const first = edgeSegments.length / 6;
          if (poly && tri && poly.NbNodes() >= 2) {
            const trsf = es.keep(loc.Transformation());
            const identity = loc.IsIdentity();
            let prev: [number, number, number] | null = null;
            for (let i = 1; i <= poly.NbNodes(); i++) {
              const p = es.keep(tri.Node(poly.Node(i)));
              const q = identity ? p : es.keep(p.Transformed(trsf));
              const cur: [number, number, number] = [q.X(), q.Y(), q.Z()];
              if (prev) edgeSegments.push(...prev, ...cur);
              prev = cur;
            }
          }
          edgeRanges.push(first, edgeSegments.length / 6 - first);
        } finally {
          es.dispose();
        }
      }

      return {
        positions: new Float32Array(positions),
        normals: new Float32Array(normals),
        indices: new Uint32Array(indices),
        faceRanges: new Uint32Array(faceRanges),
        edgeSegments: new Float32Array(edgeSegments),
        edgeRanges: new Uint32Array(edgeRanges),
        quality,
      };
    });
  }

  massProperties(id: ShapeId, density = 1000): MassProperties {
    if (!(density > 0)) throw new KernelError(`Density must be positive (got ${density})`, "INVALID_ARGUMENT");
    const shape = this.get(id);
    const { oc } = this;
    return withScope((s) => {
      const vprops = s.keep(new oc.GProp_GProps());
      oc.BRepGProp.VolumeProperties(shape, vprops, false, false, false);
      const sprops = s.keep(new oc.GProp_GProps());
      oc.BRepGProp.SurfaceProperties(shape, sprops, false, false);
      const volume = vprops.Mass();
      const c = s.keep(vprops.CentreOfMass());
      const com: Vec3 = [c.X(), c.Y(), c.Z()];

      // GProp_GProps::MatrixOfInertia is not bound in this build, so recover
      // the tensor from moments about axes through the centre of mass:
      // I_n = n^T I n  =>  I_xy = I_(x+y)/sqrt2 - (I_xx + I_yy) / 2.
      const moment = (x: number, y: number, z: number): number => {
        const dir = s.keep(new oc.gp_Dir(x, y, z));
        const ax = s.keep(new oc.gp_Ax1(c, dir));
        return vprops.MomentOfInertia(ax) * density;
      };
      const ixx = moment(1, 0, 0);
      const iyy = moment(0, 1, 0);
      const izz = moment(0, 0, 1);
      // OCCT's tensor convention: off-diagonal terms are the negated products of inertia.
      const ixy = moment(1, 1, 0) - (ixx + iyy) / 2;
      const ixz = moment(1, 0, 1) - (ixx + izz) / 2;
      const iyz = moment(0, 1, 1) - (iyy + izz) / 2;

      return {
        volume,
        area: sprops.Mass(),
        density,
        mass: volume * density,
        centreOfMass: com,
        inertia: [ixx, ixy, ixz, ixy, iyy, iyz, ixz, iyz, izz],
      };
    });
  }

  release(id: ShapeId): void {
    const shape = this.shapes.get(id);
    if (!shape) return;
    this.shapes.delete(id);
    shape.delete();
  }

  // ---------------------------------------------------------------- helpers

  private register(shape: Shape): ShapeId {
    const id = `s${this.nextId++}` as ShapeId;
    this.shapes.set(id, shape);
    return id;
  }

  private get(id: ShapeId): Shape {
    const shape = this.shapes.get(id);
    if (!shape) throw new KernelError(`Unknown shape ${id}`, "UNKNOWN_SHAPE");
    return shape;
  }

  private occt<T>(fn: () => T, message: string): T {
    try {
      return fn();
    } catch (err) {
      const detail = typeof err === "number" ? this.oc.getExceptionMessage?.(err as never) : String(err);
      throw new KernelError(`${message}: ${String(detail)}`, "OCCT_FAILURE");
    }
  }

  private count(shape: Shape, kind: unknown, unique = false): number {
    const { oc } = this;
    return withScope((s) => {
      const ex = s.keep(new oc.TopExp_Explorer(shape, kind as never, oc.TopAbs_ShapeEnum.TopAbs_SHAPE));
      const set = unique ? new ShapeSet(oc) : null;
      let n = 0;
      for (; ex.More(); ex.Next()) {
        if (!set) n++;
        else if (set.add(s.keep(ex.Current()))) n++;
      }
      return n;
    });
  }

  /** Unique edges in first-seen order. Returned edges are owned by `scope`. */
  private uniqueEdges(shape: Shape, scope: Scope) {
    const { oc } = this;
    const ex = scope.keep(new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum.TopAbs_EDGE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE));
    const set = new ShapeSet(oc);
    const edges = [];
    for (; ex.More(); ex.Next()) {
      const cur = scope.keep(ex.Current());
      if (set.add(cur)) edges.push(scope.keep(oc.TopoDS.Edge(cur)));
    }
    return edges;
  }
}

/**
 * Set of sub-shapes compared with TopoDS_Shape::IsSame (same TShape and
 * location, orientation ignored). The indexed-map classes of this OCCT build
 * are not constructible from JS, so we hash with ReplicadShapeHasher instead.
 * Callers own the lifetime of the shapes they add.
 */
class ShapeSet {
  private readonly buckets = new Map<number, Shape[]>();
  constructor(private readonly oc: OC) {}
  /** Returns true when the shape was not yet in the set. */
  add(shape: Shape): boolean {
    const h = this.oc.ReplicadShapeHasher.HashCode(shape, 0x7fffffff);
    const bucket = this.buckets.get(h);
    if (!bucket) {
      this.buckets.set(h, [shape]);
      return true;
    }
    if (bucket.some((other) => other.IsSame(shape))) return false;
    bucket.push(shape);
    return true;
  }
}

function accumulateNormal(p: number[], n: number[], a: number, b: number, c: number): void {
  const ax = p[3 * a]!, ay = p[3 * a + 1]!, az = p[3 * a + 2]!;
  const ux = p[3 * b]! - ax, uy = p[3 * b + 1]! - ay, uz = p[3 * b + 2]! - az;
  const vx = p[3 * c]! - ax, vy = p[3 * c + 1]! - ay, vz = p[3 * c + 2]! - az;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  for (const i of [a, b, c]) {
    n[3 * i]! += nx;
    n[3 * i + 1]! += ny;
    n[3 * i + 2]! += nz;
  }
}

function normalize(n: number[]): void {
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1;
    n[i] = n[i]! / l;
    n[i + 1] = n[i + 1]! / l;
    n[i + 2] = n[i + 2]! / l;
  }
}
