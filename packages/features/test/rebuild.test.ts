import { describe, expect, it } from "vitest";
import {
  addFeature,
  createDocument,
  deleteFeature,
  setFeatureInputs,
  setParameter,
  setRollback,
  setSuppressed,
  type PartDocument,
} from "@forgecad/document";
import { DirectKernelClient, type KernelCaller } from "@forgecad/kernel";
import { createNodeKernel } from "@forgecad/kernel/node";
import { RebuildEngine, createDefaultRegistry, defaultInputs } from "../src/index.js";

const registry = createDefaultRegistry();

async function setup() {
  const kernel = await createNodeKernel();
  const calls: string[] = [];
  const direct = new DirectKernelClient(kernel);
  const counting: KernelCaller = {
    call: (op, ...args) => {
      calls.push(op);
      return direct.call(op, ...args);
    },
  };
  return { kernel, calls, client: direct, engine: new RebuildEngine(counting, registry) };
}

function add(doc: PartDocument, type: string, inputs: Record<string, unknown> = {}) {
  const def = registry.get(type)!;
  return addFeature(doc, { type, label: def.label, inputs: { ...defaultInputs(def), ...(inputs as object) } });
}

const volume = async (client: DirectKernelClient, id: string | null) => (await client.call("massProperties", id as never)).volume * 1e9;

describe("rebuild engine", () => {
  it("TST-01 rebuilds a feature tree top to bottom", async () => {
    const { engine, client } = await setup();
    let doc = add(createDocument(), "box", { width: "40", depth: "40", height: "10" }).doc;
    doc = add(doc, "cylinder", { diameter: "10", height: "30", origin: ["20", "20", "-5"], operation: "cut" }).doc;
    const r = await engine.rebuild(doc);
    expect(r.errors).toBe(0);
    expect(r.features.f1!.state).toBe("ok");
    expect(await volume(client, r.body)).toBeCloseTo(16000 - Math.PI * 25 * 10, 6);
  });

  it("NFR-01 only features below an edit re-run (cache)", async () => {
    const { engine, calls } = await setup();
    let doc = add(createDocument(), "box").doc;
    doc = add(doc, "cylinder", { origin: ["30", "20", "20"] }).doc;
    doc = add(doc, "sphere", { centre: ["0", "0", "0"], operation: "cut" }).doc;
    await engine.rebuild(doc);

    calls.length = 0;
    const same = await engine.rebuild(doc);
    expect(Object.values(same.features).every((f) => f.cached)).toBe(true);
    expect(calls.filter((c) => c.startsWith("make"))).toEqual([]);

    calls.length = 0;
    const r = await engine.rebuild(setFeatureInputs(doc, "f3", { diameter: "30" }));
    expect(r.features.f1!.cached).toBe(true);
    expect(r.features.f2!.cached).toBe(true);
    expect(r.features.f3!.cached).toBe(false);
    expect(calls.filter((c) => c.startsWith("make"))).toEqual(["makeSphere"]);

    calls.length = 0;
    const r2 = await engine.rebuild(setFeatureInputs(doc, "f1", { height: "25" }));
    expect(r2.features.f2!.cached).toBe(false);
    expect(r2.features.f3!.cached).toBe(false);
  });

  it("PRT-23 a failing feature is reported in plain words and skipped; later features still run", async () => {
    const { engine, client } = await setup();
    let doc = add(createDocument(), "box", { width: "10", depth: "10", height: "10" }).doc;
    doc = add(doc, "cylinder", { diameter: "-4", operation: "cut" }).doc;
    doc = add(doc, "box", { width: "10", depth: "10", height: "10", origin: ["10", "0", "0"] }).doc;
    const r = await engine.rebuild(doc);
    expect(r.errors).toBe(1);
    expect(r.features.f2).toMatchObject({ state: "error", message: "Cylinder1: Diameter: must be greater than zero", inputs: ["diameter"] });
    expect(r.features.f3!.state).toBe("ok");
    expect(await volume(client, r.body)).toBeCloseTo(2000, 6);
    // The user's input is untouched (never "fixed" or deleted).
    expect(doc.features[1]!.inputs.diameter).toBe("-4");
  });

  it("PRT-23 kernel failures and impossible operations get a message", async () => {
    const { engine } = await setup();
    let doc = add(createDocument(), "cylinder", { operation: "cut" }).doc;
    let r = await engine.rebuild(doc);
    expect(r.features.f1!.message).toBe("Cylinder1: Nothing to cut: the part has no body yet");
    expect(r.body).toBeNull();

    doc = add(createDocument(), "box", { width: "1", depth: "1", height: "1" }).doc;
    doc = add(doc, "box", { width: "10", depth: "10", height: "10", origin: ["-5", "-5", "-5"], operation: "cut" }).doc;
    r = await engine.rebuild(doc);
    expect(r.features.f2!.message).toBe("Box2: Subtract removes the whole body");
  });

  it("PRT-20 features use parameters; a parameter error names the parameter", async () => {
    const { engine, client } = await setup();
    let doc = setParameter(createDocument(), { name: "W", expr: "20" });
    doc = setParameter(doc, { name: "H", expr: "W / 4" });
    doc = add(doc, "box", { width: "W", depth: "W", height: "H" }).doc;
    let r = await engine.rebuild(doc);
    expect(await volume(client, r.body)).toBeCloseTo(2000, 6);

    r = await engine.rebuild(setParameter(doc, { name: "W", expr: "30 deg" }));
    expect(r.features.f1!.state).toBe("error");
    expect(r.features.f1!.message).toMatch(/Width \(X\): Expected a length, got an angle/);

    r = await engine.rebuild(setParameter(doc, { name: "W", expr: "H * 2" }));
    expect(r.parameters.get("W")).toMatchObject({ ok: false });
    expect(r.features.f1!.message).toMatch(/parameter "W" has an error \(Circular reference/);
  });

  it("PRT-22 suppression and rollback", async () => {
    const { engine, client } = await setup();
    let doc = add(createDocument(), "box", { width: "10", depth: "10", height: "10" }).doc;
    doc = add(doc, "box", { width: "10", depth: "10", height: "10", origin: ["10", "0", "0"] }).doc;
    doc = add(doc, "box", { width: "10", depth: "10", height: "10", origin: ["20", "0", "0"] }).doc;
    expect(await volume(client, (await engine.rebuild(doc)).body)).toBeCloseTo(3000, 6);
    const r = await engine.rebuild(setSuppressed(doc, "f2", true));
    expect(r.features.f2!.state).toBe("suppressed");
    expect(await volume(client, r.body)).toBeCloseTo(2000, 6);
    const rb = await engine.rebuild(setRollback(doc, 1));
    expect(rb.features.f3!.state).toBe("rolledBack");
    expect(await volume(client, rb.body)).toBeCloseTo(1000, 6);
  });

  it("PRT-23 unknown feature types (newer file) are reported, not dropped", async () => {
    const { engine } = await setup();
    const doc = addFeature(createDocument(), { type: "warpDrive", label: "Warp", inputs: {} }).doc;
    const r = await engine.rebuild(doc);
    expect(r.features.f1!.message).toMatch(/unknown feature type "warpDrive"/);
  });

  it("KRN-08 no shapes leak across edits, deletes and dispose", async () => {
    const { engine, kernel } = await setup();
    let doc = add(createDocument(), "box").doc;
    doc = add(doc, "cylinder", { origin: ["30", "20", "-5"], height: "40", operation: "cut" }).doc;
    doc = add(doc, "linearPattern", { direction: ["0", "0", "1"], spacing: "20", count: "3" }).doc;
    for (let h = 10; h < 30; h += 5) await engine.rebuild((doc = setFeatureInputs(doc, "f1", { height: String(h) })));
    // live = one cached result per feature, nothing else
    expect(kernel.liveShapes()).toBe(3);
    await engine.rebuild(deleteFeature(doc, "f3"));
    expect(kernel.liveShapes()).toBe(2);
    await engine.dispose();
    expect(kernel.liveShapes()).toBe(0);
  });
});
