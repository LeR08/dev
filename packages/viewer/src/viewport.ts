import {
  AmbientLight,
  Box3,
  Color,
  DirectionalLight,
  GridHelper,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Sphere,
  Vector2,
  Vector3,
  WebGLRenderer,
  BufferGeometry,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import type { MeshData, TessellationQuality } from "@forgecad/kernel";
import { meshToGeometry, rangeIndex, segmentDistance2D } from "./geometry.js";

export type PickKind = "face" | "edge";

/** UI-03: what is under the cursor. `index` is the B-rep face / edge index (explorer order). */
export interface PickHit {
  body: string;
  kind: PickKind;
  index: number;
  point: [number, number, number];
}

/** Edges win over faces within this many pixels of the cursor (as in SolidWorks). */
const EDGE_PICK_PX = 7;

export type StandardView = "iso" | "front" | "back" | "top" | "bottom" | "left" | "right";

/** View directions (camera position relative to target), Z-up, ISO first-angle naming. */
const VIEW_DIRS: Record<StandardView, [number, number, number]> = {
  iso: [1, -1, 1],
  front: [0, -1, 0],
  back: [0, 1, 0],
  top: [0, 0, 1],
  bottom: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
};

export interface ViewportTheme {
  background: string;
  body: string;
  edge: string;
  grid: string;
}

export const LIGHT_THEME: ViewportTheme = { background: "#eef1f5", body: "#9fb4cc", edge: "#1b2430", grid: "#b4bdc8" };
export const DARK_THEME: ViewportTheme = { background: "#1d2229", body: "#7f97b2", edge: "#0b0f14", grid: "#46505c" };

const HOVER_COLOR = "#ff9d1c";
const SELECT_COLOR = "#1f7ae0";

interface BodyEntry {
  group: Group;
  lods: Partial<Record<TessellationQuality, { faces: Mesh; edges: LineSegments; triangles: number; mesh: MeshData }>>;
}

/**
 * The 3D viewport. Owns the renderer, camera and controls; displays meshes it
 * is given. It holds no geometry logic and never talks to the kernel (UI-01).
 *
 * Scene units are metres, Z up. Renders on demand, not in a loop.
 */
export class Viewport {
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  private readonly renderer: WebGLRenderer;
  private readonly controls: OrbitControls;
  private readonly bodies = new Map<string, BodyEntry>();
  private grid: GridHelper | null = null;
  private gridSphere = new Sphere(new Vector3(), 0.05);
  private theme: ViewportTheme;
  private readonly bodyMaterial: MeshStandardMaterial;
  private readonly edgeMaterial: LineBasicMaterial;
  private readonly resizeObserver: ResizeObserver;
  private frameRequested = false;
  private interacting = false;
  private lastFrameMs = 0;
  private readonly interactionListeners = new Set<(active: boolean) => void>();
  private readonly hoverListeners = new Set<(hit: PickHit | null) => void>();
  private readonly clickListeners = new Set<(hit: PickHit | null, ev: { shift: boolean; ctrl: boolean }) => void>();
  private pickFilter: PickKind | "any" | "none" = "any";
  private readonly highlight = new Group();
  private hoverHit: PickHit | null = null;
  private selection: PickHit[] = [];
  private pointer: { x: number; y: number } | null = null;
  private hoverQueued = false;
  private down: { x: number; y: number } | null = null;

  constructor(
    private readonly container: HTMLElement,
    theme: ViewportTheme = LIGHT_THEME,
  ) {
    this.renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio ?? 1, 2));
    this.renderer.domElement.dataset.testid = "viewport-canvas";
    container.appendChild(this.renderer.domElement);

    this.camera = new PerspectiveCamera(35, 1, 1e-4, 100);
    this.camera.up.set(0, 0, 1);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.addEventListener("change", () => this.requestRender());
    this.controls.addEventListener("start", () => this.setInteracting(true));
    this.controls.addEventListener("end", () => this.setInteracting(false));

    const sky = new HemisphereLight(0xffffff, 0x445566, 1.2);
    sky.position.set(0, 0, 1); // Z up: sky above, ground below
    this.scene.add(sky);
    this.scene.add(new AmbientLight(0xffffff, 0.25));
    const key = new DirectionalLight(0xffffff, 1.6);
    key.position.set(1, -2, 3);
    this.camera.add(key); // headlight-style: light follows the camera
    this.scene.add(this.camera);

    this.theme = theme;

    this.bodyMaterial = new MeshStandardMaterial({
      metalness: 0.1,
      roughness: 0.6,
      polygonOffset: true, // keep edges visible on top of faces
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    this.edgeMaterial = new LineBasicMaterial();
    this.setTheme(theme);

    this.highlight.name = "highlight";
    this.highlight.renderOrder = 10;
    this.scene.add(this.highlight);
    this.attachPointer();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.setView("iso");
  }

  setTheme(theme: ViewportTheme): void {
    this.scene.background = new Color(theme.background);
    this.bodyMaterial.color.set(theme.body);
    this.edgeMaterial.color.set(theme.edge);
    this.theme = theme;
    this.fitGrid(this.gridSphere);
    this.requestRender();
  }

  /**
   * Grid on the XY plane (Z up) under the bodies: cells a power of ten about
   * a quarter of the part size, extent about four part radii. Kept small on
   * purpose: some GL drivers (SwiftShader, ANGLE on some GPUs) drop line
   * segments that cross behind the camera, so a huge grid would vanish.
   */
  private fitGrid(sphere: Sphere): void {
    this.gridSphere = sphere.clone();
    const r = Math.max(sphere.radius, 1e-4);
    const cell = 10 ** Math.floor(Math.log10(r / 2));
    const divisions = 2 * Math.ceil((2 * r) / cell);
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.dispose();
    }
    const grid = new GridHelper(cell * divisions, divisions, this.theme.grid, this.theme.grid);
    grid.rotation.x = Math.PI / 2;
    grid.position.set(Math.round(sphere.center.x / cell) * cell, Math.round(sphere.center.y / cell) * cell, 0);
    grid.name = "grid";
    this.scene.add(grid);
    this.grid = grid;
  }

  /** Add or replace one level of detail of a body. */
  setBodyMesh(key: string, mesh: MeshData): void {
    let entry = this.bodies.get(key);
    if (!entry) {
      entry = { group: new Group(), lods: {} };
      entry.group.name = key;
      this.bodies.set(key, entry);
      this.scene.add(entry.group);
    }
    const old = entry.lods[mesh.quality];
    if (old) {
      entry.group.remove(old.faces, old.edges);
      old.faces.geometry.dispose();
      old.edges.geometry.dispose();
    }
    const { faces, edges } = meshToGeometry(mesh);
    const lod = {
      faces: new Mesh(faces, this.bodyMaterial),
      edges: new LineSegments(edges, this.edgeMaterial),
      triangles: mesh.indices.length / 3,
      mesh,
    };
    entry.lods[mesh.quality] = lod;
    entry.group.add(lod.faces, lod.edges);
    this.applyLod();
    if (mesh.quality === "fine") this.drawHighlights();
  }

  removeBody(key: string): void {
    const entry = this.bodies.get(key);
    if (!entry) return;
    for (const lod of Object.values(entry.lods)) {
      lod.faces.geometry.dispose();
      lod.edges.geometry.dispose();
    }
    this.scene.remove(entry.group);
    this.bodies.delete(key);
    this.hoverHit = this.hoverHit?.body === key ? null : this.hoverHit;
    this.selection = this.selection.filter((h) => h.body !== key);
    this.drawHighlights();
  }

  // ------------------------------------------------------------- picking

  /** UI-03: restrict what the cursor can pick ("none" disables picking). */
  setPickFilter(filter: PickKind | "any" | "none"): void {
    this.pickFilter = filter;
    if (filter === "none") this.setHover(null);
  }

  onHover(fn: (hit: PickHit | null) => void): () => void {
    this.hoverListeners.add(fn);
    return () => this.hoverListeners.delete(fn);
  }

  /** A click without drag; `hit` is null on empty space. */
  onClick(fn: (hit: PickHit | null, ev: { shift: boolean; ctrl: boolean }) => void): () => void {
    this.clickListeners.add(fn);
    return () => this.clickListeners.delete(fn);
  }

  /** Items drawn as selected (blue). Indices refer to each body's current mesh. */
  setSelection(hits: PickHit[]): void {
    this.selection = hits.map((h) => ({ ...h }));
    this.drawHighlights();
  }

  /** The face or edge under a point in client (CSS pixel) coordinates. */
  pick(clientX: number, clientY: number): PickHit | null {
    if (this.pickFilter === "none") return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const ndc = new Vector2((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
    const ray = new Raycaster();
    ray.setFromCamera(ndc, this.camera);

    // Nearest face under the cursor (also the occluder for edges).
    let face: PickHit | null = null;
    let faceDist = Infinity;
    for (const [key, entry] of this.bodies) {
      const lod = this.visibleLod(entry);
      if (!lod) continue;
      const hit = ray.intersectObject(lod.faces, false)[0];
      if (hit && hit.distance < faceDist && hit.faceIndex != null) {
        const index = rangeIndex(lod.mesh.faceRanges, hit.faceIndex * 3);
        if (index < 0) continue;
        faceDist = hit.distance;
        face = { body: key, kind: "face", index, point: [hit.point.x, hit.point.y, hit.point.z] };
      }
    }

    if (this.pickFilter !== "face") {
      let best: PickHit | null = null;
      let bestPx = EDGE_PICK_PX;
      const a = new Vector3();
      const b = new Vector3();
      const w = new Vector3();
      const camPos = this.camera.position;
      const slack = 1e-3 * camPos.distanceTo(this.controls.target);
      for (const [key, entry] of this.bodies) {
        const lod = this.visibleLod(entry);
        if (!lod) continue;
        const seg = lod.mesh.edgeSegments;
        for (let i = 0; i < seg.length; i += 6) {
          a.set(seg[i]!, seg[i + 1]!, seg[i + 2]!).project(this.camera);
          b.set(seg[i + 3]!, seg[i + 4]!, seg[i + 5]!).project(this.camera);
          if (a.z > 1 || b.z > 1) continue;
          const ax = ((a.x + 1) / 2) * rect.width;
          const ay = ((1 - a.y) / 2) * rect.height;
          const bx = ((b.x + 1) / 2) * rect.width;
          const by = ((1 - b.y) / 2) * rect.height;
          const { d } = segmentDistance2D(px, py, ax, ay, bx, by);
          if (d >= bestPx) continue;
          // Closest point of the 3D segment to the pick ray (screen-space t is not linear in depth).
          a.set(seg[i]!, seg[i + 1]!, seg[i + 2]!);
          b.set(seg[i + 3]!, seg[i + 4]!, seg[i + 5]!);
          ray.ray.distanceSqToSegment(a, b, undefined, w);
          // Hidden behind a face that is closer to the camera: not pickable.
          if (face && camPos.distanceTo(w) > faceDist + slack) continue;
          const index = rangeIndex(lod.mesh.edgeRanges, i / 6);
          if (index < 0) continue;
          bestPx = d;
          best = { body: key, kind: "edge", index, point: [w.x, w.y, w.z] };
        }
      }
      if (best) return best;
      if (this.pickFilter === "edge") return null;
    }
    return face;
  }

  private visibleLod(entry: BodyEntry) {
    return Object.values(entry.lods).find((l) => l.faces.visible) ?? null;
  }

  private setHover(hit: PickHit | null): void {
    const same =
      hit === this.hoverHit ||
      (hit && this.hoverHit && hit.body === this.hoverHit.body && hit.kind === this.hoverHit.kind && hit.index === this.hoverHit.index);
    this.hoverHit = hit;
    if (same) return;
    this.drawHighlights();
    for (const l of this.hoverListeners) l(hit);
  }

  private attachPointer(): void {
    const el = this.renderer.domElement;
    el.addEventListener("pointermove", (ev) => {
      this.pointer = { x: ev.clientX, y: ev.clientY };
      if (this.interacting || this.hoverQueued) return;
      this.hoverQueued = true;
      requestAnimationFrame(() => {
        this.hoverQueued = false;
        if (this.pointer && !this.interacting) this.setHover(this.pick(this.pointer.x, this.pointer.y));
      });
    });
    el.addEventListener("pointerleave", () => {
      this.pointer = null;
      this.setHover(null);
    });
    el.addEventListener("pointerdown", (ev) => {
      if (ev.button === 0) this.down = { x: ev.clientX, y: ev.clientY };
    });
    el.addEventListener("pointerup", (ev) => {
      const d = this.down;
      this.down = null;
      if (!d || ev.button !== 0 || Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 4) return;
      const hit = this.pick(ev.clientX, ev.clientY);
      for (const l of this.clickListeners) l(hit, { shift: ev.shiftKey, ctrl: ev.ctrlKey || ev.metaKey });
    });
  }

  /** Rebuild the overlay of hovered (orange) and selected (blue) faces / edges. */
  private drawHighlights(): void {
    for (const child of [...this.highlight.children]) {
      this.highlight.remove(child);
      const obj = child as Mesh | LineSegments2;
      if (obj instanceof LineSegments2) obj.geometry.dispose();
      (obj.material as { dispose(): void }).dispose();
    }
    const rect = this.renderer.domElement.getBoundingClientRect();
    const draw = (hit: PickHit, color: string) => {
      const entry = this.bodies.get(hit.body);
      const lod = entry?.lods.fine ?? entry?.lods.coarse;
      if (!lod) return;
      if (hit.kind === "face") {
        const first = lod.mesh.faceRanges[2 * hit.index];
        const count = lod.mesh.faceRanges[2 * hit.index + 1];
        if (first === undefined || !count) return;
        const geo = lod.faces.geometry as BufferGeometry;
        const m = new Mesh(
          geo,
          new MeshStandardMaterial({ color, metalness: 0.1, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -2 }),
        );
        // Share the body's buffers; draw only this face's triangles.
        m.onBeforeRender = (_r, _s, _c, g) => g.setDrawRange(first, count);
        m.onAfterRender = (_r, _s, _c, g) => g.setDrawRange(0, Infinity);
        this.highlight.add(m);
      } else {
        const first = lod.mesh.edgeRanges[2 * hit.index];
        const count = lod.mesh.edgeRanges[2 * hit.index + 1];
        if (first === undefined || !count) return;
        const g = new LineSegmentsGeometry();
        g.setPositions(lod.mesh.edgeSegments.subarray(first * 6, (first + count) * 6));
        const mat = new LineMaterial({ color, linewidth: 3, worldUnits: false, depthTest: true });
        mat.resolution.set(Math.max(1, rect.width), Math.max(1, rect.height));
        const line = new LineSegments2(g, mat);
        line.renderOrder = 11;
        this.highlight.add(line);
      }
    };
    for (const h of this.selection) draw(h, SELECT_COLOR);
    if (this.hoverHit && !this.selection.some((s) => s.body === this.hoverHit!.body && s.kind === this.hoverHit!.kind && s.index === this.hoverHit!.index)) {
      draw(this.hoverHit, HOVER_COLOR);
    }
    this.requestRender();
  }

  /** Client (CSS pixel) coordinates of a world point. */
  toScreen(p: readonly [number, number, number]): { x: number; y: number } {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const v = new Vector3(p[0], p[1], p[2]).project(this.camera);
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  }

  /** Current hover (tests, status bar). */
  get hovered(): PickHit | null {
    return this.hoverHit;
  }

  /** Frame every body (or the grid if empty). */
  fitAll(): void {
    const box = new Box3();
    for (const e of this.bodies.values()) box.expandByObject(e.group);
    if (box.isEmpty()) box.setFromCenterAndSize(new Vector3(), new Vector3(0.1, 0.1, 0.1));
    const sphere = box.getBoundingSphere(new Sphere());
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    // Fit the bounding sphere in the narrower of the vertical and horizontal fields of view.
    const vHalf = (this.camera.fov * Math.PI) / 360;
    const hHalf = Math.atan(Math.tan(vHalf) * this.camera.aspect);
    const dist = (sphere.radius / Math.sin(Math.min(vHalf, hHalf))) * 1.1;
    this.controls.target.copy(sphere.center);
    this.camera.position.copy(sphere.center).addScaledVector(dir, dist);
    this.camera.near = dist / 1000;
    this.camera.far = dist * 100;
    this.camera.updateProjectionMatrix();
    this.fitGrid(sphere);
    this.controls.update();
    this.requestRender();
  }

  setView(view: StandardView): void {
    const [x, y, z] = VIEW_DIRS[view];
    const target = this.controls.target;
    const dist = this.camera.position.distanceTo(target) || 0.3;
    this.camera.position.set(target.x + x, target.y + y, target.z + z).sub(target).setLength(dist).add(target);
    this.camera.up.set(0, 0, 1);
    if (view === "top" || view === "bottom") this.camera.up.set(0, 1, 0);
    this.camera.lookAt(target);
    this.fitAll();
  }

  /** KRN-05: called with true while the user orbits/pans/zooms. */
  onInteraction(fn: (active: boolean) => void): () => void {
    this.interactionListeners.add(fn);
    return () => this.interactionListeners.delete(fn);
  }

  stats(): { bodies: number; triangles: number; lod: TessellationQuality; lastFrameMs: number } {
    let triangles = 0;
    for (const e of this.bodies.values()) {
      for (const lod of Object.values(e.lods)) if (lod.faces.visible) triangles += lod.triangles;
    }
    return { bodies: this.bodies.size, triangles, lod: this.interacting ? "coarse" : "fine", lastFrameMs: this.lastFrameMs };
  }

  requestRender(): void {
    if (this.frameRequested) return;
    this.frameRequested = true;
    requestAnimationFrame(() => {
      this.frameRequested = false;
      const t0 = performance.now();
      this.renderer.render(this.scene, this.camera);
      this.lastFrameMs = performance.now() - t0;
    });
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    for (const key of [...this.bodies.keys()]) this.removeBody(key);
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private setInteracting(active: boolean): void {
    if (this.interacting === active) return;
    this.interacting = active;
    this.applyLod();
    for (const l of this.interactionListeners) l(active);
  }

  /** Show the coarse mesh while interacting and the fine one at rest, falling back to whichever exists. */
  private applyLod(): void {
    const want: TessellationQuality = this.interacting ? "coarse" : "fine";
    for (const e of this.bodies.values()) {
      const chosen = e.lods[want] ? want : (Object.keys(e.lods)[0] as TessellationQuality | undefined);
      for (const [q, lod] of Object.entries(e.lods)) {
        const on = q === chosen;
        lod.faces.visible = on;
        lod.edges.visible = on;
      }
    }
    this.requestRender();
  }

  private resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    for (const child of this.highlight.children) {
      if (child instanceof LineSegments2) (child.material as LineMaterial).resolution.set(w, h);
    }
    this.requestRender();
  }
}
