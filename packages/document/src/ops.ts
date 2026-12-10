/**
 * Pure editing operations: (document, args) -> new document. The UI, the
 * scripting API and undo/redo all go through these. They throw
 * DocumentError with a plain message when an edit is refused.
 */
import { renameIdentifier } from "./expr.js";
import { activeFeatures, type FeatureNode, type InputValue, type PartDocument } from "./model.js";
import { checkParameterName, type Parameter } from "./parameters.js";
import type { DocumentUnits } from "./units.js";

export class DocumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DocumentError";
  }
}

const touch = (doc: PartDocument, patch: Partial<PartDocument>, now = new Date().toISOString()): PartDocument => ({
  ...doc,
  ...patch,
  meta: { ...doc.meta, modified: now },
});

/** "Box" -> "Box3" when Box1 and Box2 exist. */
export function uniqueFeatureName(doc: PartDocument, base: string): string {
  const used = new Set(doc.features.map((f) => f.name));
  for (let i = 1; ; i++) if (!used.has(`${base}${i}`)) return `${base}${i}`;
}

export interface NewFeature {
  type: string;
  /** Base for the generated name ("Box" -> "Box1"). */
  label: string;
  inputs: Record<string, InputValue>;
  name?: string;
}

/**
 * Add a feature. Like SolidWorks it goes just above the rollback bar, and
 * the bar moves down below it. Returns the new document and the feature id.
 */
export function addFeature(doc: PartDocument, f: NewFeature): { doc: PartDocument; id: string } {
  const id = `f${doc.nextId}`;
  const name = f.name ?? uniqueFeatureName(doc, f.label);
  if (doc.features.some((x) => x.name === name)) throw new DocumentError(`A feature named "${name}" already exists`);
  const node: FeatureNode = { id, type: f.type, name, inputs: { ...f.inputs } };
  const at = doc.rollback ?? doc.features.length;
  const features = [...doc.features.slice(0, at), node, ...doc.features.slice(at)];
  const rollback = doc.rollback === null ? null : doc.rollback + 1;
  return { doc: touch(doc, { features, rollback, nextId: doc.nextId + 1 }), id };
}

function mapFeature(doc: PartDocument, id: string, fn: (f: FeatureNode) => FeatureNode): PartDocument {
  let found = false;
  const features = doc.features.map((f) => {
    if (f.id !== id) return f;
    found = true;
    return fn(f);
  });
  if (!found) throw new DocumentError(`No feature with id ${id}`);
  return touch(doc, { features });
}

export function setFeatureInputs(doc: PartDocument, id: string, patch: Record<string, InputValue>): PartDocument {
  return mapFeature(doc, id, (f) => ({ ...f, inputs: { ...f.inputs, ...patch } }));
}

export function renameFeature(doc: PartDocument, id: string, name: string): PartDocument {
  const trimmed = name.trim();
  if (!trimmed) throw new DocumentError("A feature name cannot be empty");
  if (doc.features.some((f) => f.name === trimmed && f.id !== id)) throw new DocumentError(`A feature named "${trimmed}" already exists`);
  return mapFeature(doc, id, (f) => ({ ...f, name: trimmed }));
}

export function setSuppressed(doc: PartDocument, id: string, suppressed: boolean): PartDocument {
  return mapFeature(doc, id, (f) => {
    const next = { ...f };
    if (suppressed) next.suppressed = true;
    else delete next.suppressed;
    return next;
  });
}

export function deleteFeature(doc: PartDocument, id: string): PartDocument {
  const idx = doc.features.findIndex((f) => f.id === id);
  if (idx < 0) throw new DocumentError(`No feature with id ${id}`);
  const features = doc.features.filter((f) => f.id !== id);
  const rollback = doc.rollback !== null && idx < doc.rollback ? doc.rollback - 1 : doc.rollback;
  return touch(doc, { features, rollback: rollback !== null && rollback >= features.length ? null : rollback });
}

/** Move a feature to a new index (reorder). References are checked by the rebuild, not here. */
export function moveFeature(doc: PartDocument, id: string, toIndex: number): PartDocument {
  const from = doc.features.findIndex((f) => f.id === id);
  if (from < 0) throw new DocumentError(`No feature with id ${id}`);
  const to = Math.max(0, Math.min(doc.features.length - 1, toIndex));
  if (from === to) return doc;
  const features = [...doc.features];
  const [node] = features.splice(from, 1);
  features.splice(to, 0, node!);
  return touch(doc, { features });
}

/** PRT-22: place the rollback bar after `count` features (null or >= length: at the end). */
export function setRollback(doc: PartDocument, count: number | null): PartDocument {
  const r = count === null || count >= doc.features.length ? null : Math.max(0, Math.floor(count));
  return r === doc.rollback ? doc : touch(doc, { rollback: r });
}

export function setParameter(doc: PartDocument, p: Parameter): PartDocument {
  const i = doc.parameters.findIndex((x) => x.name === p.name);
  if (i < 0) {
    const err = checkParameterName(p.name, doc.parameters);
    if (err) throw new DocumentError(err);
    return touch(doc, { parameters: [...doc.parameters, p] });
  }
  const parameters = [...doc.parameters];
  parameters[i] = p;
  return touch(doc, { parameters });
}

export function removeParameter(doc: PartDocument, name: string): PartDocument {
  if (!doc.parameters.some((p) => p.name === name)) throw new DocumentError(`No parameter "${name}"`);
  return touch(doc, { parameters: doc.parameters.filter((p) => p.name !== name) });
}

/** Rename a parameter and every reference to it in parameters and feature inputs. */
export function renameParameter(doc: PartDocument, from: string, to: string): PartDocument {
  if (from === to) return doc;
  if (!doc.parameters.some((p) => p.name === from)) throw new DocumentError(`No parameter "${from}"`);
  const err = checkParameterName(to, doc.parameters, from);
  if (err) throw new DocumentError(err);
  const rewrite = (v: InputValue): InputValue => {
    if (typeof v === "string") return renameIdentifier(v, from, to);
    if (Array.isArray(v)) return v.map(rewrite);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rewrite(x)]));
    return v;
  };
  return touch(doc, {
    parameters: doc.parameters.map((p) => ({ ...p, name: p.name === from ? to : p.name, expr: renameIdentifier(p.expr, from, to) })),
    features: doc.features.map((f) => ({
      ...f,
      inputs: Object.fromEntries(Object.entries(f.inputs).map(([k, v]) => [k, rewrite(v)])),
    })),
  });
}

export function setUnits(doc: PartDocument, units: DocumentUnits): PartDocument {
  return touch(doc, { units });
}

export function setDocumentName(doc: PartDocument, name: string): PartDocument {
  if (!name.trim()) throw new DocumentError("A document name cannot be empty");
  return touch(doc, { name: name.trim() });
}

export function setMaterial(doc: PartDocument, material: string | undefined): PartDocument {
  const next = touch(doc, {});
  if (material) next.material = material;
  else delete next.material;
  return next;
}

/** Index of a feature among the active ones, or -1 if it is below the rollback bar. */
export function activeIndex(doc: PartDocument, id: string): number {
  return activeFeatures(doc).findIndex((f) => f.id === id);
}
