import { OPERATION, combine, validateOperation } from "../combine.js";
import type { FeatureDefinition } from "../types.js";

const inputs = {
  diameter: { kind: "length", label: "Diameter", default: "20", positive: true },
  centre: { kind: "point", label: "Centre", default: ["0", "0", "0"] },
  operation: OPERATION,
} as const;

export const sphereFeature: FeatureDefinition<typeof inputs> = {
  type: "sphere",
  label: "Sphere",
  keywords: ["ball", "boule", "sphère"],
  inputs,
  validate: (i, ctx) => validateOperation(i.operation, ctx.hasBody),
  async execute(ctx, i) {
    const tool = await ctx.kernel.call("makeSphere", i.diameter / 2, i.centre, ctx.tag);
    return combine(ctx, tool.id, i.operation);
  },
  references: () => [],
};
