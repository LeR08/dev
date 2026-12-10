import type { FeatureDefinition } from "../types.js";

const inputs = {
  direction: { kind: "direction", label: "Direction", default: ["1", "0", "0"] },
  spacing: { kind: "length", label: "Spacing", default: "20", positive: true },
  count: { kind: "number", label: "Instances", default: "3", integer: true, min: 2, max: 500 },
} as const;

/**
 * PRT-09 (body pattern, partial): copies the whole current body along a
 * direction and unites the copies. Patterns of selected features need
 * topological references (M2).
 */
export const linearPatternFeature: FeatureDefinition<typeof inputs> = {
  type: "linearPattern",
  label: "LinearPattern",
  keywords: ["pattern", "array", "repeat", "répétition", "réseau"],
  inputs,
  validate: (_i, ctx) => (ctx.hasBody ? [] : ["Nothing to pattern: the part has no body yet"]),
  async execute(ctx, i) {
    const [dx, dy, dz] = i.direction;
    const l = Math.hypot(dx, dy, dz);
    let body = ctx.body!;
    for (let k = 1; k < i.count; k++) {
      const s = (i.spacing * k) / l;
      const copy = ctx.temp((await ctx.kernel.call("translate", ctx.body!, [dx * s, dy * s, dz * s])).id);
      const next = (await ctx.kernel.call("boolean", "fuse", body, copy)).id;
      if (body !== ctx.body) ctx.temp(body);
      body = next;
    }
    return body;
  },
  references: () => [],
};
