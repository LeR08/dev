import { OPERATION, combine, validateOperation } from "../combine.js";
import type { FeatureDefinition } from "../types.js";

const inputs = {
  diameter: { kind: "length", label: "Diameter", default: "20", positive: true },
  height: { kind: "length", label: "Height", default: "20", positive: true },
  origin: { kind: "point", label: "Base centre", default: ["0", "0", "0"] },
  axis: { kind: "direction", label: "Axis", default: ["0", "0", "1"] },
  operation: OPERATION,
} as const;

/** Cylinder primitive (boss or cut). A simple hole until the hole wizard (PRT-05). */
export const cylinderFeature: FeatureDefinition<typeof inputs> = {
  type: "cylinder",
  label: "Cylinder",
  keywords: ["round", "rod", "pin", "boss", "hole", "cylindre", "trou"],
  inputs,
  validate: (i, ctx) => validateOperation(i.operation, ctx.hasBody),
  async execute(ctx, i) {
    const tool = await ctx.kernel.call("makeCylinder", i.diameter / 2, i.height, i.origin, i.axis, ctx.tag);
    return combine(ctx, tool.id, i.operation);
  },
  references: () => [],
};
