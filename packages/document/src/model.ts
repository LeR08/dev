import type { Parameter } from "./parameters.js";
import { DEFAULT_UNITS, type DocumentUnits } from "./units.js";

/**
 * A feature input as stored in the file. Numeric inputs are expression
 * sources ("20", "width/2", "5 mm"); the feature's input spec says how
 * to read them. Kept as plain JSON so files diff well.
 */
export type InputValue = string | number | boolean | null | readonly InputValue[] | { readonly [k: string]: InputValue };

/** One node of the feature tree. It stores its inputs, never its result. */
export interface FeatureNode {
  /** Stable id, never reused in a document ("f1", "f2", ...). */
  id: string;
  /** Plugin type, e.g. "box", "cylinder". */
  type: string;
  /** User-visible, unique within the document ("Box1"). */
  name: string;
  suppressed?: boolean;
  inputs: Readonly<Record<string, InputValue>>;
}

export interface DocumentMeta {
  created: string;
  modified: string;
  author?: string;
  description?: string;
  /** Free part properties (PartNumber, Revision...), used by drawings and BOMs later. */
  properties?: Readonly<Record<string, string>>;
}

export const FORMAT = "forgecad.part" as const;
export const FORMAT_VERSION = 1;

/** Immutable part document. Every edit returns a new object (structural sharing). */
export interface PartDocument {
  format: typeof FORMAT;
  version: number;
  name: string;
  units: DocumentUnits;
  parameters: readonly Parameter[];
  features: readonly FeatureNode[];
  /**
   * PRT-22 rollback bar: number of features that are active, counted from the
   * top. `null` means the bar is at the end of the tree.
   */
  rollback: number | null;
  /** Next feature id number; ids are never reused. */
  nextId: number;
  material?: string;
  meta: DocumentMeta;
}

export function createDocument(name = "Part1", now = new Date().toISOString()): PartDocument {
  return {
    format: FORMAT,
    version: FORMAT_VERSION,
    name,
    units: DEFAULT_UNITS,
    parameters: [],
    features: [],
    rollback: null,
    nextId: 1,
    meta: { created: now, modified: now },
  };
}

/** Features above the rollback bar, in order (suppressed ones included). */
export function activeFeatures(doc: PartDocument): readonly FeatureNode[] {
  return doc.rollback === null ? doc.features : doc.features.slice(0, doc.rollback);
}

export function findFeature(doc: PartDocument, id: string): FeatureNode | undefined {
  return doc.features.find((f) => f.id === id);
}
