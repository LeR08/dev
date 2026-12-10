import {
  History,
  addFeature,
  createDocument,
  deleteFeature,
  documentToJson,
  moveFeature,
  readPartFile,
  removeParameter,
  renameFeature,
  renameParameter,
  setDocumentName,
  setFeatureInputs,
  setParameter,
  setRollback,
  setSuppressed,
  setUnits,
  writePartFile,
  type DocumentUnits,
  type InputValue,
  type PartDocument,
} from "@forgecad/document";
import { RebuildEngine, createDefaultRegistry, defaultInputs, type FeatureRegistry } from "@forgecad/features";
import { makeRef, type KernelCaller, type KernelClient, type ShapeId, type TopoRef, type Topology } from "@forgecad/kernel";
import { checkMesh, weld, write3mf, writeStlBinary } from "@forgecad/print";
import type { PickHit, Viewport } from "@forgecad/viewer";
import { demoDocument } from "./demo.js";
import { t } from "./i18n.js";
import type { AppStore } from "./store.js";

const AUTOSAVE_KEY = "forgecad.autosave.v1";
const BODY = "body";
/** Aluminium 6061 until the materials library (PRT-24). */
export const DEFAULT_DENSITY = 2700;

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Owns the document, its undo history and the rebuild loop. React components
 * call these methods and read the store; they hold no geometry logic.
 */
export class PartController {
  readonly registry: FeatureRegistry = createDefaultRegistry();
  private history = new History<PartDocument>(createDocument());
  private readonly engine: RebuildEngine;
  private viewport: Viewport | null = null;
  private body: ShapeId | null = null;
  /** Shape shown in the viewport: the body, or the body before the feature whose edges are being picked. */
  private shown: ShapeId | null = null;
  /** KRN-07 names of the shown shape's faces and edges (picking, status bar). */
  topology: Topology | null = null;
  private inputs: Record<string, ShapeId | null> = {};
  private unsubscribers: Array<() => void> = [];
  private building = false;
  private pending = false;
  private fitNext = true;
  private autosaveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly kernel: KernelCaller & Partial<Pick<KernelClient, "ready">>,
    readonly store: AppStore,
    private readonly storage: Storage | null = typeof localStorage !== "undefined" ? localStorage : null,
  ) {
    this.engine = new RebuildEngine(kernel, this.registry);
    let lastSelected = store.getState().selected;
    store.subscribe((s) => {
      if (s.selected === lastSelected) return;
      lastSelected = s.selected;
      store.setState({ selection: [] });
      void this.refreshDisplay();
    });
  }

  // ------------------------------------------------------------ lifecycle

  async start(): Promise<void> {
    let doc: PartDocument = demoDocument();
    let recovered = false;
    const saved = this.storage?.getItem(AUTOSAVE_KEY);
    if (saved) {
      try {
        doc = readPartFile(new TextEncoder().encode(saved)).doc;
        recovered = true;
      } catch {
        this.storage?.removeItem(AUTOSAVE_KEY);
      }
    }
    this.history.reset(doc);
    this.sync({ dirty: false });
    if (recovered) this.notify("info", t("Recovered your last session."));
    try {
      const ready = await this.kernel.ready?.();
      this.store.setState({ kernel: "ready", kernelLoadMs: ready?.loadMs ?? 0 });
    } catch (err) {
      this.store.setState({ kernel: "error", kernelError: errText(err) });
      return;
    }
    await this.rebuild();
  }

  attachViewport(vp: Viewport | null): void {
    for (const u of this.unsubscribers.splice(0)) u();
    this.viewport = vp;
    this.fitNext = true;
    this.shown = null;
    if (vp) {
      this.unsubscribers.push(
        vp.onHover((hit) => this.store.setState({ hover: hit ? this.describe(hit) : null })),
        vp.onClick((hit, ev) => this.pick(hit, ev.shift || ev.ctrl)),
      );
    }
    if (vp && this.store.getState().kernel === "ready") void this.rebuild(true);
  }

  get view(): Viewport | null {
    return this.viewport;
  }

  get doc(): PartDocument {
    return this.history.state;
  }

  // -------------------------------------------------------------- editing

  /** Apply an edit; errors become a notice and change nothing (PRT-23). */
  edit(label: string, fn: (doc: PartDocument) => PartDocument, mergeKey?: string): boolean {
    let next: PartDocument;
    try {
      next = fn(this.doc);
    } catch (err) {
      this.notify("error", errText(err));
      return false;
    }
    if (!this.history.push(next, label, mergeKey)) return false;
    this.sync({ dirty: true });
    this.scheduleAutosave();
    void this.rebuild();
    return true;
  }

  addFeature(type: string, preset: Record<string, string> = {}): string | null {
    const def = this.registry.get(type);
    if (!def) return null;
    const inputs: Record<string, InputValue> = { ...defaultInputs(def), ...this.placement(type), ...preset };
    let id: string | null = null;
    this.edit(`Add ${def.label}`, (d) => {
      const r = addFeature(d, { type, label: def.label, inputs });
      id = r.id;
      return r.doc;
    });
    if (id) this.store.setState({ selected: id });
    return id;
  }

  /** Sensible starting position: new tools land on the current body's top centre. */
  private placement(type: string): Record<string, InputValue> {
    const s = this.store.getState().summary;
    if (!s || (type !== "cylinder" && type !== "sphere")) return {};
    const mm = (v: number) => String(Math.round(v * 1e4) / 10);
    const cx = mm((s.bbox.min[0] + s.bbox.max[0]) / 2);
    const cy = mm((s.bbox.min[1] + s.bbox.max[1]) / 2);
    if (type === "sphere") return { centre: [cx, cy, mm(s.bbox.max[2])], operation: "cut" };
    return { origin: [cx, cy, mm(s.bbox.max[2])] };
  }

  setInput(id: string, key: string, value: InputValue): void {
    this.edit(`Edit ${key}`, (d) => setFeatureInputs(d, id, { [key]: value }), `${id}.${key}`);
  }

  rename(id: string, name: string): void {
    this.edit("Rename", (d) => renameFeature(d, id, name));
  }

  toggleSuppressed(id: string): void {
    const f = this.doc.features.find((x) => x.id === id);
    if (f) this.edit(f.suppressed ? "Unsuppress" : "Suppress", (d) => setSuppressed(d, id, !f.suppressed));
  }

  delete(id: string): void {
    if (this.edit("Delete", (d) => deleteFeature(d, id)) && this.store.getState().selected === id) {
      this.store.setState({ selected: null });
    }
  }

  move(id: string, delta: number): void {
    const i = this.doc.features.findIndex((f) => f.id === id);
    if (i >= 0) this.edit("Reorder", (d) => moveFeature(d, id, i + delta));
  }

  setRollback(count: number | null): void {
    this.edit("Move rollback bar", (d) => setRollback(d, count));
  }

  setParameter(name: string, expr: string, comment?: string): void {
    this.edit(`Parameter ${name}`, (d) => setParameter(d, { name, expr, ...(comment ? { comment } : {}) }), `param.${name}`);
  }

  addParameter(): void {
    const used = new Set(this.doc.parameters.map((p) => p.name));
    let n = 1;
    while (used.has(`P${n}`)) n++;
    this.setParameter(`P${n}`, "10");
  }

  renameParameter(from: string, to: string): void {
    this.edit("Rename parameter", (d) => renameParameter(d, from, to));
  }

  removeParameter(name: string): void {
    this.edit("Remove parameter", (d) => removeParameter(d, name));
  }

  setUnits(units: DocumentUnits): void {
    this.edit("Units", (d) => setUnits(d, units));
  }

  setName(name: string): void {
    this.edit("Rename document", (d) => setDocumentName(d, name));
  }

  undo(): void {
    if (this.history.undo()) this.afterHistoryMove();
  }

  redo(): void {
    if (this.history.redo()) this.afterHistoryMove();
  }

  private afterHistoryMove(): void {
    const { selected } = this.store.getState();
    this.sync({ dirty: true, ...(selected && !this.doc.features.some((f) => f.id === selected) ? { selected: null } : {}) });
    this.scheduleAutosave();
    void this.rebuild();
  }

  // -------------------------------------------------------------- picking

  /** The feature being edited when it takes picked edges (fillet, chamfer…), else null. */
  edgeTarget(): { id: string; key: string } | null {
    const id = this.store.getState().selected;
    const node = this.doc.features.find((f) => f.id === id);
    const def = node && this.registry.get(node.type);
    const key = def && Object.entries(def.inputs).find(([, spec]) => spec.kind === "edges")?.[0];
    return node && key ? { id: node.id, key } : null;
  }

  private describe(hit: PickHit): { kind: "face" | "edge"; index: number; name: string } {
    const list = hit.kind === "face" ? this.topology?.faces : this.topology?.edges;
    return { kind: hit.kind, index: hit.index, name: list?.[hit.index]?.name ?? `${hit.kind} ${hit.index + 1}` };
  }

  /**
   * UI-03 click in the viewport. While a fillet/chamfer is being edited, a
   * click on an edge adds it to (or removes it from) the feature's edges.
   * Otherwise it selects the face or edge (Shift/Ctrl adds to the selection).
   */
  pick(hit: PickHit | null, additive = false): void {
    const target = this.edgeTarget();
    if (target) {
      if (!hit || hit.kind !== "edge" || !this.topology) return;
      const edge = this.topology.edges[hit.index];
      if (!edge) return;
      const node = this.doc.features.find((f) => f.id === target.id)!;
      const current = (Array.isArray(node.inputs[target.key]) ? node.inputs[target.key] : []) as unknown as TopoRef[];
      const exists = current.some((r) => r.name === edge.name);
      const next = exists ? current.filter((r) => r.name !== edge.name) : [...current, makeRef("edge", edge)];
      this.edit(exists ? "Remove edge" : "Add edge", (d) => setFeatureInputs(d, target.id, { [target.key]: next as unknown as InputValue }));
      return;
    }
    const sel = this.store.getState().selection;
    if (!hit) {
      this.store.setState({ selection: [] });
    } else {
      const item = this.describe(hit);
      const has = sel.some((x) => x.kind === item.kind && x.index === item.index);
      const next = additive ? (has ? sel.filter((x) => !(x.kind === item.kind && x.index === item.index)) : [...sel, item]) : [item];
      this.store.setState({ selection: next });
    }
    this.showSelection();
  }

  /** Highlight the selection, or the edges of the feature being edited. */
  private async showSelection(): Promise<void> {
    const vp = this.viewport;
    if (!vp) return;
    const target = this.edgeTarget();
    vp.setPickFilter(target ? "edge" : "any");
    if (!target) {
      vp.setSelection(this.store.getState().selection.map((x) => ({ body: BODY, kind: x.kind, index: x.index, point: [0, 0, 0] })));
      return;
    }
    const node = this.doc.features.find((f) => f.id === target.id);
    const refs = (Array.isArray(node?.inputs[target.key]) ? node!.inputs[target.key] : []) as unknown as TopoRef[];
    if (!this.shown || refs.length === 0) {
      vp.setSelection([]);
      return;
    }
    const shown = this.shown;
    const res = await this.kernel.call("resolve", shown, refs);
    if (this.shown !== shown) return;
    vp.setSelection(res.filter((r) => r.ok).map((r) => ({ body: BODY, kind: "edge" as const, index: r.index, point: [0, 0, 0] })));
  }

  /** Show the right shape (full body, or the body before the edited feature) and its highlights. */
  private async refreshDisplay(force = false): Promise<void> {
    const target = this.edgeTarget();
    const want = target && target.id in this.inputs ? this.inputs[target.id]! : this.body;
    if (want !== this.shown || force) {
      this.shown = want;
      this.topology = null;
      if (!want) this.viewport?.removeBody(BODY);
      else {
        const [coarse, fine, topo] = await Promise.all([
          this.kernel.call("tessellate", want, "coarse"),
          this.kernel.call("tessellate", want, "fine"),
          this.kernel.call("topology", want),
        ]);
        if (this.shown !== want) return;
        this.topology = topo;
        if (this.viewport) {
          this.viewport.setBodyMesh(BODY, coarse);
          this.viewport.setBodyMesh(BODY, fine);
          if (this.fitNext) {
            this.viewport.fitAll();
            this.fitNext = false;
          }
        }
        this.store.setState({ triangles: fine.indices.length / 3 });
      }
    }
    this.store.setState({ editingEdges: !!target });
    await this.showSelection();
  }

  /** Client coordinates of a model point (e2e tests drive picking with it). */
  screenPoint(p: readonly [number, number, number]): { x: number; y: number } | null {
    return this.viewport?.toScreen(p) ?? null;
  }

  // ---------------------------------------------------------------- files

  newDocument(): void {
    this.history.reset(createDocument());
    this.fitNext = true;
    this.store.setState({ selected: null, fileName: null });
    this.sync({ dirty: false });
    this.scheduleAutosave();
    void this.rebuild();
  }

  open(bytes: Uint8Array, fileName: string): boolean {
    try {
      const { doc } = readPartFile(bytes);
      this.history.reset(doc);
      this.fitNext = true;
      this.store.setState({ selected: null, fileName });
      this.sync({ dirty: false });
      this.scheduleAutosave();
      this.notify("info", `${t("Opened")} ${fileName}`);
      void this.rebuild();
      return true;
    } catch (err) {
      this.notify("error", errText(err));
      return false;
    }
  }

  /** Native .fcpart bytes; marks the document clean. */
  save(): { bytes: Uint8Array; fileName: string } {
    const fileName = this.store.getState().fileName ?? `${this.doc.name}.fcpart`;
    const bytes = writePartFile(this.doc);
    this.store.setState({ dirty: false, fileName });
    this.notify("info", `${t("Saved")} ${fileName}`);
    return { bytes, fileName };
  }

  async exportStep(): Promise<{ bytes: Uint8Array; fileName: string } | null> {
    if (!this.body) return null;
    const text = await this.kernel.call("exportStep", this.body);
    return { bytes: new TextEncoder().encode(text), fileName: `${this.doc.name}.step` };
  }

  private async printMesh() {
    if (!this.body) return null;
    const mesh = weld(await this.kernel.call("tessellate", this.body, "fine"));
    const check = checkMesh(mesh);
    if (!check.watertight) this.notify("error", `Mesh is not watertight (${check.boundaryEdges} open edges)`);
    return mesh;
  }

  async exportStl(): Promise<{ bytes: Uint8Array; fileName: string } | null> {
    const mesh = await this.printMesh();
    return mesh ? { bytes: writeStlBinary(mesh, this.doc.name), fileName: `${this.doc.name}.stl` } : null;
  }

  async export3mf(): Promise<{ bytes: Uint8Array; fileName: string } | null> {
    const mesh = await this.printMesh();
    if (!mesh) return null;
    const bytes = write3mf([{ name: this.doc.name, mesh, color: "#9fb4cc", ...(this.doc.material ? { material: this.doc.material } : {}) }], this.doc.name);
    return { bytes, fileName: `${this.doc.name}.3mf` };
  }

  // -------------------------------------------------------------- rebuild

  /** Coalescing rebuild loop: while one runs, further requests collapse into one more pass. */
  async rebuild(remesh = false): Promise<void> {
    if (this.building) {
      this.pending = true;
      return;
    }
    this.building = true;
    this.store.setState({ rebuilding: true });
    try {
      let force = remesh;
      do {
        this.pending = false;
        await this.rebuildOnce(force);
        force = false;
      } while (this.pending);
    } finally {
      this.building = false;
      this.store.setState({ rebuilding: false });
    }
  }

  private async rebuildOnce(forceMesh: boolean): Promise<void> {
    const t0 = performance.now();
    const doc = this.doc;
    try {
      const r = await this.engine.rebuild(doc);
      const changed = r.body !== this.body || forceMesh;
      this.body = r.body;
      this.inputs = r.inputs;
      if (!r.body) {
        this.store.setState({ mass: null, triangles: 0 });
      } else if (changed) {
        this.store.setState({ mass: await this.kernel.call("massProperties", r.body, DEFAULT_DENSITY) });
      }
      if (changed) this.store.setState({ selection: [] });
      await this.refreshDisplay(forceMesh);
      this.store.setState({
        features: r.features,
        parameters: r.parameters,
        errors: r.errors,
        summary: r.summary,
        rebuildMs: performance.now() - t0,
      });
    } catch (err) {
      this.notify("error", errText(err));
    }
  }

  // ---------------------------------------------------------------- misc

  notify(kind: "info" | "error", text: string): void {
    this.store.setState({ notice: { kind, text, at: Date.now() } });
  }

  private sync(extra: Partial<ReturnType<AppStore["getState"]>> = {}): void {
    const h = this.history;
    this.store.setState({
      doc: h.state,
      canUndo: h.canUndo,
      canRedo: h.canRedo,
      undoLabel: h.undoLabel,
      redoLabel: h.redoLabel,
      ...extra,
    });
  }

  /** NFR-05 (browser part): keep the latest document in local storage. */
  private scheduleAutosave(): void {
    if (!this.storage) return;
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => {
      try {
        this.storage?.setItem(AUTOSAVE_KEY, documentToJson(this.doc));
      } catch {
        /* storage full or disabled: autosave is best effort */
      }
    }, 500);
  }

  /** Flush the pending autosave now (page unload, tests). */
  flushAutosave(): void {
    if (!this.autosaveTimer || !this.storage) return;
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = null;
    this.storage.setItem(AUTOSAVE_KEY, documentToJson(this.doc));
  }
}
