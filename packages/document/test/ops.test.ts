import { describe, expect, it } from "vitest";
import {
  History,
  activeFeatures,
  addFeature,
  createDocument,
  deleteFeature,
  moveFeature,
  renameFeature,
  renameParameter,
  setFeatureInputs,
  setParameter,
  setRollback,
  setSuppressed,
  type PartDocument,
} from "../src/index.js";

const box = { type: "box", label: "Box", inputs: { width: "10" } };

function threeBoxes(): PartDocument {
  let doc = createDocument("P", "2026-01-01T00:00:00.000Z");
  for (let i = 0; i < 3; i++) doc = addFeature(doc, box).doc;
  return doc;
}

describe("document operations", () => {
  it("PRT-22 adds features with stable ids and unique names", () => {
    const doc = threeBoxes();
    expect(doc.features.map((f) => [f.id, f.name])).toEqual([
      ["f1", "Box1"],
      ["f2", "Box2"],
      ["f3", "Box3"],
    ]);
    const d2 = addFeature(deleteFeature(doc, "f3"), box).doc;
    expect(d2.features.at(-1)).toMatchObject({ id: "f4", name: "Box3" }); // id never reused
  });

  it("PRT-22 inserts above the rollback bar and moves the bar down", () => {
    let doc = setRollback(threeBoxes(), 1);
    expect(activeFeatures(doc).map((f) => f.id)).toEqual(["f1"]);
    const r = addFeature(doc, { type: "cylinder", label: "Cylinder", inputs: {} });
    doc = r.doc;
    expect(doc.features.map((f) => f.id)).toEqual(["f1", "f4", "f2", "f3"]);
    expect(doc.rollback).toBe(2);
    expect(setRollback(doc, 99).rollback).toBeNull();
  });

  it("PRT-22 suppress / unsuppress", () => {
    const doc = setSuppressed(threeBoxes(), "f2", true);
    expect(doc.features[1]!.suppressed).toBe(true);
    expect("suppressed" in setSuppressed(doc, "f2", false).features[1]!).toBe(false);
  });

  it("PRT-22 delete keeps the rollback bar on the same feature", () => {
    const doc = deleteFeature(setRollback(threeBoxes(), 2), "f1");
    expect(doc.rollback).toBe(1);
    expect(activeFeatures(doc).map((f) => f.id)).toEqual(["f2"]);
  });

  it("PRT-22 reorder", () => {
    expect(moveFeature(threeBoxes(), "f3", 0).features.map((f) => f.id)).toEqual(["f3", "f1", "f2"]);
  });

  it("PRT-23 refuses edits that would lose data, with plain messages", () => {
    const doc = threeBoxes();
    expect(() => renameFeature(doc, "f1", "Box2")).toThrow('A feature named "Box2" already exists');
    expect(() => renameFeature(doc, "f1", "  ")).toThrow("cannot be empty");
    expect(() => setParameter(doc, { name: "2x", expr: "1" })).toThrow(/starts with a letter/);
    expect(() => setParameter(doc, { name: "mm", expr: "1" })).toThrow(/reserved/);
  });

  it("PRT-20 renaming a parameter rewrites every expression using it", () => {
    let doc = setParameter(threeBoxes(), { name: "W", expr: "40" });
    doc = setParameter(doc, { name: "H", expr: "W / 4" });
    doc = setFeatureInputs(doc, "f1", { width: "W + 2", depth: ["W", "W*2"] });
    doc = renameParameter(doc, "W", "Width");
    expect(doc.parameters.map((p) => [p.name, p.expr])).toEqual([
      ["Width", "40"],
      ["H", "Width / 4"],
    ]);
    expect(doc.features[0]!.inputs).toMatchObject({ width: "Width + 2", depth: ["Width", "Width*2"] });
  });

  it("documents are immutable", () => {
    const doc = threeBoxes();
    const frozen = JSON.stringify(doc);
    setFeatureInputs(doc, "f1", { width: "99" });
    deleteFeature(doc, "f2");
    expect(JSON.stringify(doc)).toBe(frozen);
  });
});

describe("undo / redo", () => {
  it("UI-05 unlimited undo and redo with labels", () => {
    let t = 0;
    const h = new History(createDocument(), 1000, () => (t += 5000));
    let doc = h.state;
    for (let i = 0; i < 50; i++) {
      doc = addFeature(doc, box).doc;
      h.push(doc, `Add Box${i + 1}`);
    }
    expect(h.state.features).toHaveLength(50);
    expect(h.undoLabel).toBe("Add Box50");
    for (let i = 0; i < 50; i++) h.undo();
    expect(h.state.features).toHaveLength(0);
    expect(h.canUndo).toBe(false);
    h.redo();
    expect(h.state.features).toHaveLength(1);
    expect(h.redoLabel).toBe("Add Box2");
  });

  it("UI-05 a new edit clears redo; typing in one field is one step", () => {
    let t = 0;
    const h = new History(createDocument(), 1000, () => (t += 100));
    const d1 = addFeature(h.state, box).doc;
    h.push(d1, "Add Box1");
    for (const w of ["1", "12", "120"]) h.push(setFeatureInputs(h.state, "f1", { width: w }), "Edit width", "f1.width");
    expect(h.state.features[0]!.inputs.width).toBe("120");
    h.undo();
    expect(h.state.features[0]!.inputs.width).toBe("10");
    h.undo();
    h.push(addFeature(h.state, box).doc, "Add");
    expect(h.canRedo).toBe(false);
    expect(h.push(h.state, "no-op")).toBe(false);
  });
});
