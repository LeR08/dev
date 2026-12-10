import type { FeatureNode, InputValue } from "@forgecad/document";

/**
 * Feature ids mentioned in stored topological references: "E[f1.+X|f3.side]"
 * depends on f1 and f3. Used by references() of features that pick geometry.
 */
export function referencedFeatures(node: FeatureNode): string[] {
  const ids = new Set<string>();
  const visit = (v: InputValue) => {
    if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === "object") {
      const name = (v as { name?: unknown }).name;
      if (typeof name === "string") for (const m of name.matchAll(/(?:^|[[|(])(f\d+)\./g)) ids.add(m[1]!);
      else Object.values(v).forEach(visit);
    }
  };
  Object.values(node.inputs).forEach(visit);
  ids.delete(node.id);
  return [...ids].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
}
