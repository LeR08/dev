/**
 * TST-03: scripted edit scenarios. A fillet stores references to edges by
 * name (KRN-07); every scenario edits the model upstream of the fillet and
 * checks the fillet still finds its edges, or fails with a clear message.
 */
import { describe, expect, it } from "vitest";
import {
  addFeature,
  createDocument,
  deleteFeature,
  moveFeature,
  setFeatureInputs,
  setParameter,
  type PartDocument,
} from "@forgecad/document";
import { DirectKernelClient, makeRef, type ShapeId, type TopoRef } from "@forgecad/kernel";
import { createNodeKernel } from "@forgecad/kernel/node";
import { RebuildEngine, createDefaultRegistry, defaultInputs, referencedFeatures } from "../src/index.js";

const registry = createDefaultRegistry();

function add(doc: PartDocument, type: string, inputs: Record<string, unknown> = {}) {
  const def = registry.get(type)!;
  return addFeature(doc, { type, label: def.label, inputs: { ...defaultInputs(def), ...(inputs as object) } });
}

async function setup() {
  const kernel = await createNodeKernel();
  const client = new DirectKernelClient(kernel);
  const engine = new RebuildEngine(client, registry);
  const rebuild = async (doc: PartDocument) => {
    const r = await engine.rebuild(doc);
    const volume = r.body ? (await client.call("massProperties", r.body)).volume * 1e9 : 0;
    return { ...r, volume };
  };
  /** Pick edges of the current body the way the UI does (by name). */
  const pick = async (body: ShapeId | null, ...names: string[]): Promise<TopoRef[]> => {
    const topo = await client.call("topology", body!);
    return names.map((n) => {
      const e = topo.edges.find((x) => x.name === n);
      if (!e) throw new Error(`no edge ${n} in ${topo.edges.map((x) => x.name).join(", ")}`);
      return makeRef("edge", e);
    });
  };
  return { kernel, client, engine, rebuild, pick };
}

const quarterLoss = (r: number, h: number) => (r * r - (Math.PI * r * r) / 4) * h;

describe("TST-03 topological naming survives edits", () => {
  it("TST-03 KRN-07 fillet survives a dimension change driven by a parameter", async () => {
    const { rebuild, pick } = await setup();
    let doc = setParameter(createDocument(), { name: "H", expr: "20" });
    doc = add(doc, "box", { width: "60", depth: "40", height: "H" }).doc;
    const base = await rebuild(doc);
    const edges = await pick(base.body, "E[f1.+X|f1.+Y]");
    doc = add(doc, "fillet", { radius: "5", edges }).doc;
    expect((await rebuild(doc)).volume).toBeCloseTo(48000 - quarterLoss(5, 20), 4);

    for (const h of [35, 8, 100]) {
      doc = setParameter(doc, { name: "H", expr: String(h) });
      const r = await rebuild(doc);
      expect(r.errors, JSON.stringify(r.features)).toBe(0);
      expect(r.volume).toBeCloseTo(60 * 40 * h - quarterLoss(5, h), 4);
    }
  });

  it("TST-03 KRN-07 fillet survives a feature inserted before it", async () => {
    const { rebuild, pick } = await setup();
    let doc = add(createDocument(), "box", { width: "60", depth: "40", height: "20" }).doc;
    const edges = await pick((await rebuild(doc)).body, "E[f1.+X|f1.+Z]");
    doc = add(doc, "fillet", { radius: "4", edges }).doc;
    // Insert a hole after the box and move it above the fillet.
    const hole = add(doc, "cylinder", { diameter: "10", height: "40", origin: ["20", "20", "-10"], operation: "cut" });
    doc = moveFeature(hole.doc, hole.id, 1);
    expect(doc.features.map((f) => f.type)).toEqual(["box", "cylinder", "fillet"]);
    const r = await rebuild(doc);
    expect(r.errors, JSON.stringify(r.features)).toBe(0);
    expect(r.volume).toBeCloseTo(48000 - quarterLoss(4, 40) - Math.PI * 25 * 20, 4);
  });

  it("TST-03 KRN-07 fillet on a hole rim follows the hole when its diameter changes", async () => {
    const { rebuild, pick } = await setup();
    let doc = add(createDocument(), "box", { width: "60", depth: "40", height: "20" }).doc;
    const hole = add(doc, "cylinder", { diameter: "10", height: "40", origin: ["30", "20", "-10"], operation: "cut" });
    doc = hole.doc;
    const edges = await pick((await rebuild(doc)).body, `E[f1.+Z|${hole.id}.side]`);
    doc = add(doc, "fillet", { radius: "2", edges }).doc;
    const before = await rebuild(doc);
    expect(before.errors).toBe(0);
    doc = setFeatureInputs(doc, hole.id, { diameter: "16" });
    const after = await rebuild(doc);
    expect(after.errors, JSON.stringify(after.features)).toBe(0);
    expect(after.summary!.faces).toBe(before.summary!.faces);
    expect(after.summary!.valid).toBe(true);
  });

  it("TST-03 KRN-07 fillet survives moving the hole so the top face is split differently", async () => {
    const { rebuild, pick } = await setup();
    let doc = add(createDocument(), "box", { width: "60", depth: "40", height: "20" }).doc;
    const edges = await pick((await rebuild(doc)).body, "E[f1.-X|f1.-Y]");
    doc = add(doc, "fillet", { radius: "3", edges }).doc;
    // A slot cut right through the middle splits the top face in two.
    const slot = add(doc, "box", { width: "10", depth: "60", height: "30", origin: ["25", "-10", "5"], operation: "cut" });
    doc = moveFeature(slot.doc, slot.id, 1);
    const r = await rebuild(doc);
    expect(r.errors, JSON.stringify(r.features)).toBe(0);
    expect(r.volume).toBeCloseTo(48000 - 10 * 40 * 15 - quarterLoss(3, 20), 4);
  });

  it("TST-03 KRN-07 deleting and re-creating the base falls back to geometry", async () => {
    const { rebuild, pick } = await setup();
    let doc = add(createDocument(), "box", { width: "60", depth: "40", height: "20" }).doc;
    const edges = await pick((await rebuild(doc)).body, "E[f1.+X|f1.+Y]");
    doc = add(doc, "fillet", { radius: "5", edges }).doc;
    doc = deleteFeature(doc, "f1");
    const again = add(doc, "box", { width: "60", depth: "40", height: "20" });
    doc = moveFeature(again.doc, again.id, 0);
    const r = await rebuild(doc);
    expect(r.errors, JSON.stringify(r.features)).toBe(0);
    expect(r.volume).toBeCloseTo(48000 - quarterLoss(5, 20), 4);
  });

  it("TST-03 PRT-23 a reference that cannot be found gives a plain message and keeps the body", async () => {
    const { rebuild, pick } = await setup();
    let doc = add(createDocument(), "box", { width: "60", depth: "40", height: "20" }).doc;
    const edges = await pick((await rebuild(doc)).body, "E[f1.+X|f1.+Y]");
    doc = add(doc, "fillet", { radius: "5", edges }).doc;
    // Replace the block with a cylinder: no straight vertical edge is left anywhere near.
    doc = deleteFeature(doc, "f1");
    const cyl = add(doc, "cylinder", { diameter: "30", height: "20", origin: ["0", "0", "0"] });
    doc = moveFeature(cyl.doc, cyl.id, 0);
    const r = await rebuild(doc);
    expect(r.errors).toBe(1);
    expect(r.features.f2!.message).toMatch(/^Fillet1: Fillet: the edge E\[f1\.\+X\|f1\.\+Y\] no longer exists; pick it again$/);
    expect(r.volume).toBeCloseTo(Math.PI * 225 * 20, 4);
  });

  it("TST-03 fillet radius too large gives a plain message", async () => {
    const { rebuild, pick } = await setup();
    let doc = add(createDocument(), "box", { width: "60", depth: "40", height: "20" }).doc;
    const edges = await pick((await rebuild(doc)).body, "E[f1.+X|f1.+Y]");
    doc = add(doc, "fillet", { radius: "50", edges }).doc;
    const r = await rebuild(doc);
    expect(r.features.f2!.message).toMatch(/smaller radius/);
  });

  it("KRN-07 references() lists the features a fillet depends on", () => {
    const node = {
      id: "f5",
      type: "fillet",
      name: "Fillet1",
      inputs: {
        edges: [
          { kind: "edge", name: "E[f1.+Z|f3.side]", sig: { point: [0, 0, 0], size: 1, type: "circle" } },
          { kind: "edge", name: "E[f2.fillet(E[f1.+X|f1.+Y])|f1.+Z]", sig: { point: [0, 0, 0], size: 1, type: "line" } },
        ],
      },
    };
    expect(referencedFeatures(node)).toEqual(["f1", "f2", "f3"]);
  });
});
