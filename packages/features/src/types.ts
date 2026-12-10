import type { FeatureNode, InputValue } from "@forgecad/document";
import type { KernelCaller, ShapeId, TopoRef } from "@forgecad/kernel";

/** How a stored input is read and shown. Numeric kinds hold expression sources. */
export type InputSpec =
  | { kind: "length"; label: string; default: string; min?: number; positive?: boolean }
  | { kind: "angle"; label: string; default: string }
  | { kind: "number"; label: string; default: string; integer?: boolean; min?: number; max?: number }
  | { kind: "boolean"; label: string; default: boolean }
  | { kind: "enum"; label: string; default: string; options: ReadonlyArray<{ value: string; label: string }> }
  /** Three length expressions (a point). */
  | { kind: "point"; label: string; default: readonly [string, string, string] }
  /** Three plain numbers (a direction), or a named axis. */
  | { kind: "direction"; label: string; default: readonly [string, string, string] }
  /** KRN-07 references to edges of the body, picked in the viewport. */
  | { kind: "edges"; label: string; default: readonly TopoRef[] };

export type InputSpecs = Readonly<Record<string, InputSpec>>;

/** Inputs after expression evaluation: SI numbers, booleans, strings, tuples. */
export type Resolved<S extends InputSpecs> = {
  [K in keyof S]: S[K] extends { kind: "length" | "angle" | "number" }
    ? number
    : S[K] extends { kind: "boolean" }
      ? boolean
      : S[K] extends { kind: "enum" }
        ? string
        : S[K] extends { kind: "edges" }
          ? TopoRef[]
          : readonly [number, number, number];
};

/** What a feature sees while it executes. */
export interface ExecContext {
  kernel: KernelCaller;
  /** The part's body before this feature (null for the first solid feature). */
  body: ShapeId | null;
  /** Register a temporary shape; it is released after the feature runs. */
  temp(id: ShapeId): ShapeId;
  /** The feature's id, used as the prefix of the face names it creates (KRN-07). */
  tag: string;
}

/**
 * The feature plugin interface (spec instruction 3): inputs, validate(),
 * execute(kernel) -> Shape, references(). One implementation per folder in src/defs.
 */
export interface FeatureDefinition<S extends InputSpecs = InputSpecs> {
  type: string;
  /** Base of generated names ("Box" -> Box1) and the label in menus. */
  label: string;
  /** Words for the command search (UI-04). */
  keywords?: readonly string[];
  inputs: S;
  /** Plain-language problems with resolved inputs; empty when fine. */
  validate(inputs: Resolved<S>, ctx: { hasBody: boolean }): string[];
  /** Build the new body. Must not mutate or release ctx.body. */
  execute(ctx: ExecContext, inputs: Resolved<S>): Promise<ShapeId>;
  /** Ids of the features this node depends on (through its topological references). */
  references(node: FeatureNode): string[];
}

export type AnyFeatureDefinition = FeatureDefinition<InputSpecs>;

export function defaultInputs(def: AnyFeatureDefinition): Record<string, InputValue> {
  return Object.fromEntries(Object.entries(def.inputs).map(([k, spec]) => [k, spec.default as InputValue]));
}
