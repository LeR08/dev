import {
  ExprError,
  activeFeatures,
  evaluateParameters,
  type FeatureNode,
  type ParameterResult,
  type PartDocument,
} from "@forgecad/document";
import type { KernelCaller, ShapeId, ShapeSummary } from "@forgecad/kernel";
import type { FeatureRegistry } from "./registry.js";
import { resolveInputs } from "./resolve.js";

export type FeatureState = "ok" | "error" | "suppressed" | "rolledBack";

export interface FeatureStatus {
  id: string;
  state: FeatureState;
  /** PRT-23 plain message for errors. */
  message?: string;
  /** Input keys the message is about (to highlight fields). */
  inputs?: string[];
  ms: number;
  /** True when the previous result was reused (nothing upstream changed). */
  cached: boolean;
}

export interface RebuildResult {
  body: ShapeId | null;
  summary: ShapeSummary | null;
  features: Record<string, FeatureStatus>;
  /** Body each active feature started from (null before the first solid). UI-03 picks on it while editing. */
  inputs: Record<string, ShapeId | null>;
  parameters: Map<string, ParameterResult>;
  errors: number;
  ms: number;
}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

interface CacheEntry {
  key: string;
  shape: ShapeId;
}

/**
 * Rebuilds a part document top to bottom through the kernel (worker).
 * Each feature's result is cached under a key made of its type, resolved
 * inputs and the body it started from, so an edit only re-runs the features
 * below it (NFR-01). A failing feature is reported and skipped: the body
 * passes through unchanged and user data is never touched (PRT-23).
 */
export class RebuildEngine {
  private readonly cache = new Map<string, CacheEntry>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly kernel: KernelCaller,
    private readonly registry: FeatureRegistry,
  ) {}

  /** Rebuilds run one at a time, in call order. */
  rebuild(doc: PartDocument): Promise<RebuildResult> {
    const run = this.queue.then(() => this.run(doc));
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Release every cached shape (closing the document). */
  async dispose(): Promise<void> {
    await this.queue;
    const ids = new Set([...this.cache.values()].map((e) => e.shape));
    this.cache.clear();
    await Promise.all([...ids].map((id) => this.kernel.call("release", id)));
  }

  private async run(doc: PartDocument): Promise<RebuildResult> {
    const t0 = now();
    const parameters = evaluateParameters(doc.parameters, doc.units);
    const scope = (name: string) => {
      const p = parameters.get(name);
      if (!p) return undefined;
      if (!p.ok) throw new ExprError(`parameter "${name}" has an error (${p.error})`, 0);
      return p.quantity;
    };

    const features: Record<string, FeatureStatus> = {};
    const active = new Set(activeFeatures(doc).map((f) => f.id));
    const used = new Set<string>();
    const inputs: Record<string, ShapeId | null> = {};
    let body: ShapeId | null = null;

    for (const node of doc.features) {
      if (!active.has(node.id)) {
        features[node.id] = { id: node.id, state: "rolledBack", ms: 0, cached: false };
        continue;
      }
      if (node.suppressed) {
        features[node.id] = { id: node.id, state: "suppressed", ms: 0, cached: false };
        continue;
      }
      inputs[node.id] = body;
      const f0 = now();
      const status = await this.runFeature(node, doc, scope, body);
      status.ms = now() - f0;
      features[node.id] = status;
      if (status.state === "ok") {
        body = this.cache.get(node.id)!.shape;
        used.add(node.id);
      }
    }

    // Drop cache entries of features that did not produce a result this time.
    const live = new Set([...used].map((id) => this.cache.get(id)!.shape));
    const stale: ShapeId[] = [];
    for (const [id, entry] of this.cache) {
      if (used.has(id)) continue;
      this.cache.delete(id);
      if (!live.has(entry.shape)) stale.push(entry.shape);
    }
    await Promise.all(stale.map((s) => this.kernel.call("release", s)));

    const summary = body ? await this.kernel.call("summary", body) : null;
    const errors = Object.values(features).filter((f) => f.state === "error").length;
    return { body, summary, features, inputs, parameters, errors, ms: now() - t0 };
  }

  private async runFeature(
    node: FeatureNode,
    doc: PartDocument,
    scope: Parameters<typeof resolveInputs>[2],
    body: ShapeId | null,
  ): Promise<FeatureStatus> {
    const fail = (msg: string, inputs?: string[]): FeatureStatus => {
      this.forget(node.id, body);
      return { id: node.id, state: "error", message: `${node.name}: ${msg}`, ...(inputs ? { inputs } : {}), ms: 0, cached: false };
    };

    const def = this.registry.get(node.type);
    if (!def) return fail(`unknown feature type "${node.type}" (made by a newer ForgeCAD or a missing plugin)`);

    const resolved = resolveInputs(def.inputs, node.inputs, scope, doc.units);
    if (!resolved.ok) {
      return fail(resolved.errors.map((e) => e.message).join("; "), resolved.errors.map((e) => e.input));
    }
    const problems = def.validate(resolved.value, { hasBody: body !== null });
    if (problems.length) return fail(problems.join("; "));

    const key = JSON.stringify([node.type, resolved.value, body]);
    const hit = this.cache.get(node.id);
    if (hit && hit.key === key) return { id: node.id, state: "ok", ms: 0, cached: true };

    const temps = new Set<ShapeId>();
    try {
      const shape = await def.execute({ kernel: this.kernel, body, tag: node.id, temp: (id) => (temps.add(id), id) }, resolved.value);
      temps.delete(shape);
      if (body) temps.delete(body);
      this.forget(node.id, body);
      this.cache.set(node.id, { key, shape });
      return { id: node.id, state: "ok", ms: 0, cached: false };
    } catch (err) {
      return fail(message(err));
    } finally {
      await Promise.all([...temps].map((t) => this.kernel.call("release", t)));
    }
  }

  /** Drop a feature's cache entry, releasing its shape unless it is the incoming body. */
  private forget(id: string, keep: ShapeId | null): void {
    const old = this.cache.get(id);
    if (!old) return;
    this.cache.delete(id);
    if (old.shape !== keep && ![...this.cache.values()].some((e) => e.shape === old.shape)) {
      void this.kernel.call("release", old.shape);
    }
  }
}
