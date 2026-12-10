import { KernelClient, type Endpoint, type ShapeId } from "@forgecad/kernel";
import type { Viewport } from "@forgecad/viewer";
import type { AppStore, BoxParams } from "./store.js";

const MM = 1e-3;
/** Aluminium 6061, kg/m^3 — placeholder until the materials library (PRT-24). */
const DEFAULT_DENSITY = 2700;
const BODY_KEY = "body-1";

/**
 * Glue between the kernel worker, the viewport and the store. React
 * components call into this; they never touch geometry (instruction 6).
 * In M1 this is replaced by the document package's feature tree.
 */
export class PartSession {
  private shape: ShapeId | null = null;
  private viewport: Viewport | null = null;
  private running = false;
  private dirty = false;
  private firstFit = true;

  constructor(
    readonly client: KernelClient,
    private readonly store: AppStore,
  ) {}

  static inWorker(store: AppStore, worker: Worker): PartSession {
    return new PartSession(new KernelClient(worker as unknown as Endpoint), store);
  }

  async start(): Promise<void> {
    try {
      const ready = await this.client.ready();
      this.store.setState({ kernel: "ready", kernelLoadMs: ready.loadMs });
      await this.rebuild();
    } catch (err) {
      this.store.setState({ kernel: "error", kernelError: err instanceof Error ? err.message : String(err) });
    }
  }

  /** The attached viewport, for view commands (standard views, fit). */
  get view(): Viewport | null {
    return this.viewport;
  }

  attachViewport(vp: Viewport | null): void {
    this.viewport = vp;
    this.firstFit = true;
    if (vp && this.store.getState().kernel === "ready") void this.rebuild();
  }

  setParams(patch: Partial<BoxParams>): void {
    this.store.setState((s) => ({ params: { ...s.params, ...patch } }));
    void this.rebuild();
  }

  /** Rebuilds are serialised; edits made during a rebuild coalesce into one more. */
  async rebuild(): Promise<void> {
    if (this.running) {
      this.dirty = true;
      return;
    }
    this.running = true;
    try {
      do {
        this.dirty = false;
        await this.rebuildOnce();
      } while (this.dirty);
    } finally {
      this.running = false;
    }
  }

  private async rebuildOnce(): Promise<void> {
    const { params } = this.store.getState();
    const t0 = performance.now();
    try {
      const summary = await this.client.call("makeBox", params.width * MM, params.depth * MM, params.height * MM);
      const [coarse, fine, mass] = await Promise.all([
        this.client.call("tessellate", summary.id, "coarse"),
        this.client.call("tessellate", summary.id, "fine"),
        this.client.call("massProperties", summary.id, DEFAULT_DENSITY),
      ]);
      if (this.shape) void this.client.call("release", this.shape);
      this.shape = summary.id;
      if (this.viewport) {
        this.viewport.setBodyMesh(BODY_KEY, coarse);
        this.viewport.setBodyMesh(BODY_KEY, fine);
        if (this.firstFit) {
          this.viewport.fitAll();
          this.firstFit = false;
        }
      }
      this.store.setState({
        summary,
        mass,
        rebuildMs: performance.now() - t0,
        rebuildError: null,
        triangles: fine.indices.length / 3,
      });
    } catch (err) {
      // PRT-23: show the error, keep the last good result and the user's input.
      this.store.setState({ rebuildError: err instanceof Error ? err.message : String(err) });
    }
  }
}
