import type { ShapeId } from "@forgecad/kernel";
import type { ExecContext } from "./types.js";

/** Shared "operation" input of solid features (boss / cut / intersect). */
export const OPERATION = {
  kind: "enum",
  label: "Operation",
  default: "add",
  options: [
    { value: "add", label: "Add (boss)" },
    { value: "cut", label: "Cut" },
    { value: "intersect", label: "Intersect" },
  ],
} as const;

export function validateOperation(op: string, hasBody: boolean): string[] {
  if (!hasBody && op !== "add") return [`Nothing to ${op === "cut" ? "cut" : "intersect"}: the part has no body yet`];
  return [];
}

/** Merge a tool shape into the current body according to the operation. */
export async function combine(ctx: ExecContext, tool: ShapeId, op: string): Promise<ShapeId> {
  if (!ctx.body) return tool;
  ctx.temp(tool);
  const bop = op === "cut" ? "cut" : op === "intersect" ? "common" : "fuse";
  return (await ctx.kernel.call("boolean", bop, ctx.body, tool)).id;
}
