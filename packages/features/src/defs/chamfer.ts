import { referencedFeatures } from "../refs.js";
import type { FeatureDefinition } from "../types.js";

const inputs = {
  distance: { kind: "length", label: "Distance", default: "1", positive: true },
  edges: { kind: "edges", label: "Edges", default: [] },
} as const;

/** PRT-06 equal-distance chamfer on picked edges (KRN-03). */
export const chamferFeature: FeatureDefinition<typeof inputs> = {
  type: "chamfer",
  label: "Chamfer",
  keywords: ["bevel", "edge break", "chanfrein", "biseau"],
  inputs,
  validate: (i, ctx) => {
    if (!ctx.hasBody) return ["Nothing to chamfer: the part has no body yet"];
    if (i.edges.length === 0) return ["Select at least one edge to chamfer"];
    return [];
  },
  async execute(ctx, i) {
    return (await ctx.kernel.call("chamfer", ctx.body!, i.edges, i.distance, ctx.tag)).id;
  },
  references: referencedFeatures,
};
