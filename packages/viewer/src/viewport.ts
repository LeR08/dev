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
  Scene,
  Sphere,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { MeshData, TessellationQuality } from "@forgecad/kernel";
import { meshToGeometry } from "./geometry.js";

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

interface BodyEntry {
  group: Group;
  lods: Partial<Record<TessellationQuality, { faces: Mesh; edges: LineSegments; triangles: number }>>;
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
    };
    entry.lods[mesh.quality] = lod;
    entry.group.add(lod.faces, lod.edges);
    this.applyLod();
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
    this.requestRender();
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
    this.requestRender();
  }
}
