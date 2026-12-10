import { OPERATION, combine, validateOperation } from "../combine.js";
import type { FeatureDefinition } from "../types.js";

const inputs = {
  width: { kind: "length", label: "Width (X)", default: "60", positive: true },
  depth: { kind: "length", label: "Depth (Y)", default: "40", positive: true },
  height: { kind: "length", label: "Height (Z)", default: "20", positive: true },
  origin: { kind: "point", label: "Corner", default: ["0", "0", "0"] },
  centered: { kind: "boolean", label: "Centre on XY", default: false },
  operation: OPERATION,
} as const;

/** Box primitive. Stand-in for "sketch rectangle + extrude" until the sketcher (M3). */
export const boxFeature: FeatureDefinition<typeof inputs> = {
  type: "box",
  label: "Box",
  keywords: ["block", "cube", "cuboid", "rectangular", "pavé", "boîte"],
  inputs,
  validate: (i, ctx) => validateOperation(i.operation, ctx.hasBody),
  async execute(ctx, i) {
    const o = i.centered ? [i.origin[0] - i.width / 2, i.origin[1] - i.depth / 2, i.origin[2]] as const : i.origin;
    const tool = await ctx.kernel.call("makeBox", i.width, i.depth, i.height, o, ctx.tag);
    return combine(ctx, tool.id, i.operation);
  },
  references: () => [],
};
