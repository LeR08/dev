import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readPartFile } from "@forgecad/document";
import { DirectKernelClient } from "@forgecad/kernel";
import { createNodeKernel } from "@forgecad/kernel/node";
import { RebuildEngine, createDefaultRegistry } from "../src/index.js";

const dir = fileURLToPath(new URL("../../../test-models/", import.meta.url));
const names = readdirSync(dir)
  .filter((f) => f.endsWith(".fcpart.json"))
  .map((f) => f.replace(/\.fcpart\.json$/, ""));

interface Expected {
  description: string;
  volume: number;
  area: number;
  solids: number;
  faces?: number;
  edges?: number;
  bbox: [[number, number, number], [number, number, number]];
}

describe("golden models (TST-02)", () => {
  it("has at least 8 reference models", () => expect(names.length).toBeGreaterThanOrEqual(8));

  for (const name of names) {
    it(`TST-02 ${name} rebuilds to its analytic values`, async () => {
      const { doc } = readPartFile(readFileSync(`${dir}${name}.fcpart.json`));
      const exp = JSON.parse(readFileSync(`${dir}${name}.expected.json`, "utf8")) as Expected;
      const kernel = await createNodeKernel();
      const client = new DirectKernelClient(kernel);
      const engine = new RebuildEngine(client, createDefaultRegistry());
      const r = await engine.rebuild(doc);

      expect(r.errors, JSON.stringify(r.features)).toBe(0);
      expect(r.body).not.toBeNull();
      const mp = await client.call("massProperties", r.body!);
      const rel = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);
      expect(rel(mp.volume * 1e9, exp.volume)).toBeLessThan(1e-6);
      expect(rel(mp.area * 1e6, exp.area)).toBeLessThan(1e-6);
      expect(r.summary!.valid).toBe(true);
      expect(r.summary!.solids).toBe(exp.solids);
      if (exp.faces !== undefined) expect(r.summary!.faces).toBe(exp.faces);
      if (exp.edges !== undefined) expect(r.summary!.edges).toBe(exp.edges);
      for (let i = 0; i < 3; i++) {
        expect(Math.abs(r.summary!.bbox.min[i]! * 1000 - exp.bbox[0][i]!)).toBeLessThan(1e-3);
        expect(Math.abs(r.summary!.bbox.max[i]! * 1000 - exp.bbox[1][i]!)).toBeLessThan(1e-3);
      }

      // No leaked shapes: after dispose the kernel holds nothing.
      await engine.dispose();
      expect(kernel.liveShapes()).toBe(0);
    });
  }
});
