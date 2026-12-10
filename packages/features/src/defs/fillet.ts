import { referencedFeatures } from "../refs.js";
import type { FeatureDefinition } from "../types.js";

const inputs = {
  radius: { kind: "length", label: "Radius", default: "2", positive: true },
  edges: { kind: "edges", label: "Edges", default: [] },
} as const;

/** PRT-06 constant-radius fillet on picked edges (KRN-03), kept through rebuilds by KRN-07 names. */
export const filletFeature: FeatureDefinition<typeof inputs> = {
  type: "fillet",
  label: "Fillet",
  keywords: ["round", "radius", "blend", "congé", "arrondi"],
  inputs,
  validate: (i, ctx) => {
    if (!ctx.hasBody) return ["Nothing to fillet: the part has no body yet"];
    if (i.edges.length === 0) return ["Select at least one edge to fillet"];
    return [];
  },
  async execute(ctx, i) {
    return (await ctx.kernel.call("fillet", ctx.body!, i.edges, i.radius, ctx.tag)).id;
  },
  references: referencedFeatures,
};
