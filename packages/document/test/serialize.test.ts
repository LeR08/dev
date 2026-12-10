import { describe, expect, it } from "vitest";
import {
  FileFormatError,
  addFeature,
  createDocument,
  documentFromJson,
  documentToJson,
  readPartFile,
  setParameter,
  setRollback,
  setSuppressed,
  writePartFile,
} from "../src/index.js";

function sample() {
  let doc = createDocument("Bracket", "2026-01-01T00:00:00.000Z");
  doc = setParameter(doc, { name: "W", expr: "60 mm", comment: "overall width" });
  doc = addFeature(doc, { type: "box", label: "Box", inputs: { width: "W", depth: "40", height: "10", origin: ["0", "0", "0"] } }).doc;
  doc = addFeature(doc, { type: "cylinder", label: "Cylinder", inputs: { radius: "4", operation: "cut", through: true } }).doc;
  doc = setSuppressed(doc, "f2", true);
  return setRollback(doc, 1);
}

describe("native file format", () => {
  it("NFR-06 JSON round trip is lossless and canonical", () => {
    const doc = sample();
    const json = documentToJson(doc);
    const back = documentFromJson(json);
    expect(back).toEqual(doc);
    expect(documentToJson(back)).toBe(json);
    expect(json.startsWith('{\n  "format": "forgecad.part",\n  "version": 1,')).toBe(true);
  });

  it("NFR-06 .fcpart archive round trip, deterministic bytes", () => {
    const doc = sample();
    const thumb = new Uint8Array([137, 80, 78, 71]);
    const a = writePartFile(doc, { thumbnail: thumb, brep: { "f1.brep": new Uint8Array([1, 2, 3]) } });
    const b = writePartFile(doc, { thumbnail: thumb, brep: { "f1.brep": new Uint8Array([1, 2, 3]) } });
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const r = readPartFile(a);
    expect(r.doc).toEqual(doc);
    expect([...r.thumbnail!]).toEqual([...thumb]);
    expect(Object.keys(r.brep!)).toEqual(["f1.brep"]);
  });

  it("NFR-06 reads a bare model.json", () => {
    const doc = sample();
    expect(readPartFile(new TextEncoder().encode(documentToJson(doc))).doc).toEqual(doc);
  });

  it("NFR-06 refuses corrupt or future files with a plain message", () => {
    expect(() => readPartFile(new Uint8Array([1, 2, 3]))).toThrow(FileFormatError);
    expect(() => documentFromJson('{"format":"other"}')).toThrow("Not a ForgeCAD part");
    expect(() => documentFromJson(documentToJson(sample()).replace('"version": 1', '"version": 99'))).toThrow(/newer ForgeCAD/);
    const dup = documentToJson(sample()).replace('"id": "f2"', '"id": "f1"');
    expect(() => documentFromJson(dup)).toThrow("duplicate feature id f1");
  });

  it("NFR-06 repairs a missing nextId so ids are never reused", () => {
    const json = JSON.parse(documentToJson(sample()));
    delete json.nextId;
    expect(documentFromJson(JSON.stringify(json)).nextId).toBe(3);
  });
});
