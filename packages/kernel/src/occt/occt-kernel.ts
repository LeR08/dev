import type { GeometryKernel } from "../kernel.js";
import { KernelError, type BooleanOp } from "../kernel.js";
import {
  TESSELLATION,
  type BoundingBox,
  type KernelInfo,
  type MassProperties,
  type MeshData,
  type RefResolution,
  type ShapeId,
  type ShapeSummary,
  type TessellationQuality,
  type TopoRef,
  type Topology,
  type Vec3,
} from "../types.js";
import type { OpenCascadeInstance } from "./load.js";
import {
  disambiguate,
  dist,
  faceGeometry,
  listEdges,
  listFaces,
  nameEdges,
  primitiveRole,
  propagateNames,
  resolveRef,
  type FaceGeometry,
  type NameTable,
} from "./naming.js";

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
  /** KRN-07 face names per shape, aligned with explorer order. */
  private readonly names = new Map<ShapeId, NameTable>();
  private readonly topologies = new Map<ShapeId, Topology>();
  private nextId = 1;

  constructor(private readonly oc: OC) {}

  info(): KernelInfo {
    return { engine: "OCCT 7.x (opencascade.js / replicad build)", tolerance: DEFAULT_TOLERANCE };
  }

  liveShapes(): number {
    return this.shapes.size;
  }

  makeBox(dx: number, dy: number, dz: number, origin: Vec3 = [0, 0, 0], tag = "box"): ShapeSummary {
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
    return this.summary(this.register(shape, this.primitiveNames(shape, tag)));
  }

  makeCylinder(radius: number, height: number, origin: Vec3 = [0, 0, 0], axis: Vec3 = [0, 0, 1], tag = "cylinder"): ShapeSummary {
    positive("Cylinder radius", radius);
    positive("Cylinder height", height);
    const dir = unit(axis, "Cylinder axis");
    const { oc } = this;
    const shape = withScope((s) => {
      const p = s.keep(new oc.gp_Pnt(origin[0], origin[1], origin[2]));
      const d = s.keep(new oc.gp_Dir(dir[0], dir[1], dir[2]));
      const ax = s.keep(new oc.gp_Ax2(p, d));
      const mk = s.keep(new oc.BRepPrimAPI_MakeCylinder(ax, radius, height));
      return this.occt(() => mk.Shape(), "Cylinder construction failed");
    });
    return this.summary(this.register(shape, this.primitiveNames(shape, tag, dir)));
  }

  makeSphere(radius: number, centre: Vec3 = [0, 0, 0], tag = "sphere"): ShapeSummary {
    positive("Sphere radius", radius);
    const { oc } = this;
    const shape = withScope((s) => {
      const p = s.keep(new oc.gp_Pnt(centre[0], centre[1], centre[2]));
      const mk = s.keep(new oc.BRepPrimAPI_MakeSphere(p, radius));
      return this.occt(() => mk.Shape(), "Sphere construction failed");
    });
    return this.summary(this.register(shape, this.primitiveNames(shape, tag)));
  }

  translate(id: ShapeId, offset: Vec3): ShapeSummary {
    const src = this.get(id);
    const { oc } = this;
    const shape = withScope((s) => {
      const trsf = s.keep(new oc.gp_Trsf());
      trsf.SetTranslation(s.keep(new oc.gp_Vec(offset[0], offset[1], offset[2])));
      const mk = s.keep(new oc.BRepBuilderAPI_Transform(src, trsf, true, false));
      return this.occt(() => mk.Shape(), "Translation failed");
    });
    // The copy keeps the explorer order, so names carry over index by index.
    return this.summary(this.register(shape, this.names.get(id)));
  }

  boolean(op: BooleanOp, a: ShapeId, b: ShapeId): ShapeSummary {
    const sa = this.get(a);
    const sb = this.get(b);
    const { oc } = this;
    const label = { fuse: "Union", cut: "Subtract", common: "Intersect" }[op];
    if (!label) throw new KernelError(`Unknown boolean operation "${String(op)}"`, "INVALID_ARGUMENT");

    const run = (fuzzy: number): Shape =>
      withScope((s) => {
        const algo = s.keep(
          op === "fuse"
            ? new oc.BRepAlgoAPI_Fuse()
            : op === "cut"
              ? new oc.BRepAlgoAPI_Cut()
              : new oc.BRepAlgoAPI_Common(),
        );
        const args = s.keep(new oc.NCollection_List_TopoDS_Shape());
        args.Append(sa);
        const tools = s.keep(new oc.NCollection_List_TopoDS_Shape());
        tools.Append(sb);
        algo.SetArguments(args);
        algo.SetTools(tools);
        if (fuzzy > 0) algo.SetFuzzyValue(fuzzy);
        this.occt(() => algo.Build(s.keep(new oc.Message_ProgressRange())), `${label} failed`);
        if (!algo.IsDone() || algo.HasErrors()) throw new KernelError(`${label} failed in the boolean algorithm`, "OCCT_FAILURE");
        return algo.Shape();
      });

    // KRN-02 healing ladder: plain boolean -> fuzzy boolean -> ShapeFix_Solid.
    let result = run(0);
    if (!this.isValid(result)) {
      result.delete();
      result = run(1e-6);
    }
    if (!this.isValid(result)) result = this.heal(result);
    if (!this.isValid(result)) {
      result.delete();
      throw new KernelError(`${label} gives an invalid solid even after healing`, "OCCT_FAILURE");
    }
    if (this.count(result, oc.TopAbs_ShapeEnum.TopAbs_SOLID) === 0) {
      result.delete();
      throw new KernelError(
        op === "cut" ? "Subtract removes the whole body" : `${label} gives an empty result: the bodies do not overlap`,
        "EMPTY_RESULT",
      );
    }
    const final = this.unify(result);
    const table = this.propagate(final, [a, b], () => "new");
    return this.summary(this.register(final, table));
  }

  /**
   * KRN-03 / KRN-07: fillet (or chamfer) the referenced edges. Faces that
   * survive keep their names; each new face is named after the edge it
   * replaces: "tag.fillet(E[f1.+X|f1.+Z])".
   */
  fillet(id: ShapeId, edges: TopoRef[], radius: number, tag = "fillet"): ShapeSummary {
    positive("Fillet radius", radius);
    return this.blend("fillet", id, edges, radius, tag);
  }

  chamfer(id: ShapeId, edges: TopoRef[], distance: number, tag = "chamfer"): ShapeSummary {
    positive("Chamfer distance", distance);
    return this.blend("chamfer", id, edges, distance, tag);
  }

  private blend(kind: "fillet" | "chamfer", id: ShapeId, refs: TopoRef[], size: number, tag: string): ShapeSummary {
    const label = kind === "fillet" ? "Fillet" : "Chamfer";
    if (!Array.isArray(refs) || refs.length === 0) throw new KernelError(`${label}: select at least one edge`, "INVALID_ARGUMENT");
    const src = this.get(id);
    const topo = this.topology(id);
    const picked = this.resolve(id, refs).map((r, i) => {
      if (!r.ok) throw new KernelError(`${label}: ${r.message}`, "LOST_REFERENCE");
      if (refs[i]!.kind !== "edge") throw new KernelError(`${label}: ${refs[i]!.name} is not an edge`, "INVALID_ARGUMENT");
      return r.index;
    });
    const unique = [...new Set(picked)];
    const { oc } = this;
    const all = listEdges(oc, src);
    try {
      const chosen = unique.map((i) => all[i]!);
      const result = withScope((s) => {
        const mk = s.keep(kind === "fillet" ? new oc.BRepFilletAPI_MakeFillet(src, oc.ChFi3d_FilletShape.ChFi3d_Rational) : new oc.BRepFilletAPI_MakeChamfer(src));
        for (const e of chosen) mk.Add(size, s.keep(oc.TopoDS.Edge(e)));
        this.occt(() => mk.Build(s.keep(new oc.Message_ProgressRange())), `${label} failed`);
        if (!mk.IsDone()) {
          throw new KernelError(
            `${label} of ${fmtMm(size)} cannot be built on the selected edges; try a smaller ${kind === "fillet" ? "radius" : "distance"}`,
            "OCCT_FAILURE",
          );
        }
        return mk.Shape();
      });
      if (!this.isValid(result)) {
        result.delete();
        throw new KernelError(`${label} of ${fmtMm(size)} gives an invalid solid; try a smaller value`, "OCCT_FAILURE");
      }
      // Name new faces after the nearest selected edge.
      const edgeNames = unique.map((i) => topo.edges[i]!.name);
      const table = this.propagate(result, [id], (g) => {
        let best = 0;
        let bestD = Infinity;
        chosen.forEach((e, k) => {
          const d = this.distanceToShape(g.point, e);
          if (d < bestD) {
            bestD = d;
            best = k;
          }
        });
        return `${tag}.${kind}(${edgeNames[best]})`;
      });
      return this.summary(this.register(result, table));
    } finally {
      for (const e of all) e.delete();
    }
  }

  topology(id: ShapeId): Topology {
    const cached = this.topologies.get(id);
    if (cached) return cached;
    const shape = this.get(id);
    const { oc } = this;
    this.ensureMesh(shape);
    const table = this.names.get(id) ?? this.defaultNames(shape);
    const faces = listFaces(oc, shape).map((f, i) => {
      const g = faceGeometry(oc, f);
      f.delete();
      const aliases = table.aliases[i] ?? [];
      return { name: table.faces[i] ?? `face${i + 1}`, ...(aliases.length ? { aliases } : {}), ...g };
    });
    const topo: Topology = { faces, edges: nameEdges(oc, shape, faces.map((f) => f.name)) };
    this.topologies.set(id, topo);
    return topo;
  }

  resolve(id: ShapeId, refs: TopoRef[]): RefResolution[] {
    const topo = this.topology(id);
    const { bbox } = this.summary(id);
    const diag = dist(bbox.min, bbox.max);
    // Geometric fallback accepts a match within 2 % of the model size.
    const tol = Math.max(1e-6, 0.02 * diag);
    return refs.map((r) => resolveRef(r, topo.faces, topo.edges, tol));
  }

  exportStep(id: ShapeId): string {
    const shape = this.get(id);
    const { oc } = this;
    const path = `/tmp/export-${Date.now()}-${Math.random().toString(36).slice(2)}.step`;
    return withScope((s) => {
      // STEP files are written in millimetres; the kernel works in metres.
      const trsf = s.keep(new oc.gp_Trsf());
      trsf.SetScale(s.keep(new oc.gp_Pnt(0, 0, 0)), 1000);
      const scaled = s.keep(s.keep(new oc.BRepBuilderAPI_Transform(shape, trsf, true, false)).Shape());
      const writer = s.keep(new oc.STEPControl_Writer());
      const status = writer.Transfer(
        scaled,
        oc.STEPControl_StepModelType.STEPControl_AsIs,
        true,
        s.keep(new oc.Message_ProgressRange()),
      );
      if (status !== oc.IFSelect_ReturnStatus.IFSelect_RetDone) throw new KernelError("STEP transfer failed", "OCCT_FAILURE");
      if (writer.Write(path) !== oc.IFSelect_ReturnStatus.IFSelect_RetDone) throw new KernelError("STEP write failed", "OCCT_FAILURE");
      try {
        return oc.FS.readFile(path, { encoding: "utf8" }) as string;
      } finally {
        oc.FS.unlink(path);
      }
    });
  }

  importStep(content: string): ShapeSummary {
    const { oc } = this;
    const path = `/tmp/import-${Date.now()}-${Math.random().toString(36).slice(2)}.step`;
    oc.FS.writeFile(path, content);
    try {
      const shape = withScope((s) => {
        const reader = s.keep(new oc.STEPControl_Reader());
        if (reader.ReadFile(path) !== oc.IFSelect_ReturnStatus.IFSelect_RetDone) {
          throw new KernelError("Not a readable STEP file", "INVALID_ARGUMENT");
        }
        reader.TransferRoots(s.keep(new oc.Message_ProgressRange()));
        if (reader.NbShapes() === 0) throw new KernelError("The STEP file contains no shape", "EMPTY_RESULT");
        const raw = s.keep(reader.OneShape());
        // The reader converts to millimetres (OCCT session unit); back to metres.
        const trsf = s.keep(new oc.gp_Trsf());
        trsf.SetScale(s.keep(new oc.gp_Pnt(0, 0, 0)), 0.001);
        return s.keep(new oc.BRepBuilderAPI_Transform(raw, trsf, true, false)).Shape();
      });
      return this.summary(this.register(shape, this.primitiveNames(shape, "step")));
    } finally {
      oc.FS.unlink(path);
    }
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
      const seams = this.seamEdges(shape, s);
      for (const edge of this.uniqueEdges(shape, s)) {
        // Seam edges (where a periodic face closes on itself) are not drawn, as in SolidWorks.
        if (seams.has(edge)) {
          edgeRanges.push(edgeSegments.length / 6, 0);
          continue;
        }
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
    this.names.delete(id);
    this.topologies.delete(id);
    shape.delete();
  }

  // ---------------------------------------------------------------- helpers

  private register(shape: Shape, table?: NameTable): ShapeId {
    const id = `s${this.nextId++}` as ShapeId;
    this.shapes.set(id, shape);
    if (table) this.names.set(id, table);
    return id;
  }

  /** Coarse mesh so faces have interior sample points (kept for display too). */
  private ensureMesh(shape: Shape): void {
    const p = TESSELLATION.coarse;
    new this.oc.BRepMesh_IncrementalMesh(shape, p.chord, false, p.angle, false).delete();
  }

  /** "tag.role" for every face of a freshly built primitive. */
  private primitiveNames(shape: Shape, tag: string, axis?: Vec3): NameTable {
    const { oc } = this;
    const geoms: FaceGeometry[] = listFaces(oc, shape).map((f) => {
      const g = faceGeometry(oc, f);
      f.delete();
      return g;
    });
    const faces = disambiguate(
      geoms.map((g) => `${tag}.${primitiveRole(g, axis)}`),
      geoms.map((g) => g.point),
    );
    return { faces, aliases: faces.map(() => []) };
  }

  private defaultNames(shape: Shape): NameTable {
    const n = this.count(shape, this.oc.TopAbs_ShapeEnum.TopAbs_FACE);
    return { faces: Array.from({ length: n }, (_, i) => `face${i + 1}`), aliases: Array.from({ length: n }, () => []) };
  }

  /** Names of `result`'s faces traced back to the faces of `inputs`. */
  private propagate(result: Shape, inputs: ShapeId[], fresh: (g: FaceGeometry) => string): NameTable {
    this.ensureMesh(result);
    const sources = inputs.map((id) => {
      const shape = this.get(id);
      this.ensureMesh(shape);
      return { shape, table: this.names.get(id) ?? this.defaultNames(shape) };
    });
    return propagateNames(this.oc, result, sources, fresh);
  }

  private distanceToShape(p: Vec3, shape: Shape): number {
    const { oc } = this;
    return withScope((s) => {
      const v = s.keep(s.keep(new oc.BRepBuilderAPI_MakeVertex(s.keep(new oc.gp_Pnt(p[0], p[1], p[2])))).Vertex());
      const ds = s.keep(new oc.BRepExtrema_DistShapeShape());
      ds.LoadS1(v);
      ds.LoadS2(shape);
      ds.Perform(s.keep(new oc.Message_ProgressRange()));
      return ds.IsDone() ? ds.Value() : Infinity;
    });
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

  private isValid(shape: Shape): boolean {
    return withScope((s) => s.keep(new this.oc.BRepCheck_Analyzer(shape, true, false, false)).IsValid());
  }

  /** Try ShapeFix_Solid on every solid; returns the original if nothing helps. */
  private heal(shape: Shape): Shape {
    const { oc } = this;
    return withScope((s) => {
      const ex = s.keep(new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum.TopAbs_SOLID, oc.TopAbs_ShapeEnum.TopAbs_SHAPE));
      if (!ex.More()) return shape;
      const fix = s.keep(new oc.ShapeFix_Solid(s.keep(oc.TopoDS.Solid(ex.Current()))));
      fix.SetPrecision(DEFAULT_TOLERANCE);
      fix.Perform(s.keep(new oc.Message_ProgressRange()));
      const fixed = fix.Solid();
      if (this.isValid(fixed)) {
        shape.delete();
        return fixed;
      }
      fixed.delete();
      return shape;
    });
  }

  /** Merge faces and edges lying on the same surface / curve (consumes `shape`). */
  private unify(shape: Shape): Shape {
    const { oc } = this;
    try {
      const merged = withScope((s) => {
        const u = s.keep(new oc.ShapeUpgrade_UnifySameDomain(shape, true, true, false));
        u.Build();
        return u.Shape();
      });
      if (this.isValid(merged)) {
        shape.delete();
        return merged;
      }
      merged.delete();
    } catch {
      /* keep the unmerged result */
    }
    return shape;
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

  /** Edges used twice by the same face (seams of cylinders, spheres...). */
  private seamEdges(shape: Shape, scope: Scope): { has(edge: Shape): boolean } {
    const { oc } = this;
    const seams = new ShapeSet(oc);
    const fx = scope.keep(new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum.TopAbs_FACE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE));
    for (; fx.More(); fx.Next()) {
      const inFace = new ShapeSet(oc);
      const ex = scope.keep(new oc.TopExp_Explorer(fx.Current(), oc.TopAbs_ShapeEnum.TopAbs_EDGE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE));
      for (; ex.More(); ex.Next()) {
        const e = scope.keep(ex.Current());
        if (!inFace.add(e)) seams.add(e);
      }
    }
    return { has: (edge) => seams.contains(edge) };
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
  contains(shape: Shape): boolean {
    const h = this.oc.ReplicadShapeHasher.HashCode(shape, 0x7fffffff);
    return this.buckets.get(h)?.some((other) => other.IsSame(shape)) ?? false;
  }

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

const fmtMm = (m: number) => `${+(m * 1000).toFixed(4)} mm`;

function positive(name: string, v: number): void {
  if (!Number.isFinite(v) || v <= DEFAULT_TOLERANCE) {
    throw new KernelError(`${name} must be a length greater than ${DEFAULT_TOLERANCE} m (got ${v})`, "INVALID_ARGUMENT");
  }
}

function unit(v: Vec3, name: string): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  if (!(l > 1e-12)) throw new KernelError(`${name} must be a non-zero vector`, "INVALID_ARGUMENT");
  return [v[0] / l, v[1] / l, v[2] / l];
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
