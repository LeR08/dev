import { beforeAll, describe, expect, it } from "vitest";
import type { OcctKernel } from "../src/occt/occt-kernel.js";
import { makeRef } from "../src/occt/naming.js";
import { newKernel } from "./helpers.js";

const mm = (v: number) => v / 1000;
let k: OcctKernel;
beforeAll(async () => {
  k = await newKernel();
});

describe("KRN-07 topological naming", () => {
  it("KRN-07 names box faces by feature tag and direction", () => {
    const b = k.makeBox(mm(60), mm(40), mm(20), [0, 0, 0], "f1");
    const t = k.topology(b.id);
    expect(t.faces.map((f) => f.name).sort()).toEqual(["f1.+X", "f1.+Y", "f1.+Z", "f1.-X", "f1.-Y", "f1.-Z"]);
    expect(t.edges).toHaveLength(12);
    expect(t.edges.map((e) => e.name)).toContain("E[f1.+X|f1.+Z]");
    k.release(b.id);
  });

  it("KRN-07 a hole's wall is named after the cutting cylinder; split faces stay findable", () => {
    const b = k.makeBox(mm(60), mm(40), mm(20), [0, 0, 0], "f1");
    const c = k.makeCylinder(mm(5), mm(20), [mm(30), mm(20), 0], [0, 0, 1], "f2");
    const r = k.boolean("cut", b.id, c.id);
    const t = k.topology(r.id);
    const names = t.faces.map((f) => f.name);
    expect(names).toContain("f2.side");
    expect(names).toContain("f1.+Z");
    expect(names).not.toContain("new");
    [b, c, r].forEach((x) => k.release(x.id));
  });

  it("KRN-07 merged coplanar faces keep both names (alias)", () => {
    const a = k.makeBox(mm(10), mm(10), mm(10), [0, 0, 0], "f1");
    const b = k.makeBox(mm(10), mm(10), mm(10), [mm(10), 0, 0], "f2");
    const r = k.boolean("fuse", a.id, b.id);
    const t = k.topology(r.id);
    expect(t.faces).toHaveLength(6);
    const top = t.faces.find((f) => f.normal?.[2] === 1)!;
    expect(top.name).toBe("f1.+Z");
    expect(top.aliases).toEqual(["f2.+Z"]);
    [a, b, r].forEach((x) => k.release(x.id));
  });

  it("KRN-03 KRN-07 fillet names new faces after the edge and survives a dimension change", () => {
    const run = (h: number) => {
      const b = k.makeBox(mm(60), mm(40), mm(h), [0, 0, 0], "f1");
      return b;
    };
    const b1 = run(20);
    const edge = k.topology(b1.id).edges.find((e) => e.name === "E[f1.+X|f1.+Z]")!;
    const ref = makeRef("edge", edge);
    const f1 = k.fillet(b1.id, [ref], mm(5), "f2");
    const n1 = k.topology(f1.id).faces.map((f) => f.name);
    expect(n1).toContain("f2.fillet(E[f1.+X|f1.+Z])");
    expect(f1.faces).toBe(7);
    // Rebuild with another height: the stored ref (old signature) still resolves by name.
    const b2 = run(35);
    const res = k.resolve(b2.id, [ref]);
    expect(res[0]).toMatchObject({ ok: true, method: "name" });
    const f2 = k.fillet(b2.id, [ref], mm(5), "f2");
    expect(f2.valid).toBe(true);
    const ch = k.chamfer(b2.id, [ref], mm(3), "f3");
    expect(k.topology(ch.id).faces.map((f) => f.name)).toContain("f3.chamfer(E[f1.+X|f1.+Z])");
    [b1, f1, b2, f2, ch].forEach((x) => k.release(x.id));
  });

  it("KRN-07 lost references give a clear error", () => {
    const b = k.makeBox(mm(10), mm(10), mm(10), [0, 0, 0], "f1");
    const ref = { kind: "edge" as const, name: "E[f9.+X|f9.+Z]", sig: { point: [1, 1, 1] as const, size: 0.01, type: "line" } };
    expect(() => k.fillet(b.id, [ref], mm(1), "f2")).toThrow(/no longer exists; pick it again/);
    expect(() => k.fillet(b.id, [makeRef("edge", k.topology(b.id).edges[0]!)], mm(20), "f2")).toThrow(/smaller/);
    k.release(b.id);
    expect(k.liveShapes()).toBe(0);
  });
});
