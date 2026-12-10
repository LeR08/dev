import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

interface Debug {
  store: {
    getState(): {
      kernel: string;
      errors: number;
      rebuilding: boolean;
      summary: { faces: number; valid: boolean } | null;
      mass: { volume: number } | null;
      doc: { features: Array<{ id: string; name: string; type: string; inputs: Record<string, unknown> }>; rollback: number | null };
    };
  };
}
const state = (page: Page) => page.evaluate(() => (globalThis as unknown as { __forgecad: Debug }).__forgecad.store.getState());

/** mm³ of the current body once the rebuild has settled. */
async function volume(page: Page): Promise<number> {
  await page.waitForFunction(() => {
    const s = (globalThis as unknown as { __forgecad: Debug }).__forgecad.store.getState();
    return !s.rebuilding && s.mass !== null;
  });
  return Math.round((await state(page)).mass!.volume * 1e9 * 1000) / 1000;
}

async function ready(page: Page) {
  await expect(page.getByTestId("status")).toHaveAttribute("data-kernel", "ready", { timeout: 30_000 });
  await volume(page);
}

// Analytic volume of the demo bracket (plate + boss - bore - 2 holes), mm³.
const DEMO = 80 * 50 * 8 + Math.PI * 144 * 16 - Math.PI * 36 * 24 - 2 * Math.PI * 4.25 ** 2 * 8;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("keep")) localStorage.clear();
  });
});

test("KRN-08 first run shows the demo bracket built in the worker, pixels on screen, no errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await ready(page);
  expect(await volume(page)).toBeCloseTo(DEMO, 2);
  const s = await state(page);
  expect(s.errors).toBe(0);
  expect(s.summary).toMatchObject({ valid: true, faces: 11 });

  const centre = await page.getByTestId("viewport-canvas").evaluate((c: HTMLCanvasElement) => {
    const gl = c.getContext("webgl2")!;
    const px = new Uint8Array(4);
    gl.readPixels(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return Array.from(px);
  });
  expect([0xee, 0xf1, 0xf5].some((v, i) => Math.abs(v - centre[i]!) > 8)).toBe(true);
  expect(errors).toEqual([]);
});

test("PRT-20 editing a parameter rebuilds every feature using it; UI-05 undo / redo", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  await page.getByTestId("tab-parameters").click();
  await page.getByTestId("param-W-expr").fill("100");
  await expect.poll(() => volume(page)).toBeCloseTo(DEMO + 20 * 50 * 8, 2);
  await expect(page.getByTestId("param-W-value")).toHaveText("100"); // bare: a plain number, read as mm where used

  await page.getByTestId("viewport").click({ position: { x: 5, y: 5 } }); // leave the field
  await page.keyboard.press("Control+z");
  await expect.poll(() => volume(page)).toBeCloseTo(DEMO, 2);
  await page.getByTestId("redo").click();
  await expect.poll(() => volume(page)).toBeCloseTo(DEMO + 20 * 50 * 8, 2);
});

test("UI-04 command bar: 'cylinder 10 cut' adds a pre-filled cut", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  await page.keyboard.press("Control+k");
  await page.getByTestId("command-input").fill("cylinder 10 cut");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("feature-Cylinder1")).toBeVisible();
  const f = (await state(page)).doc.features.at(-1)!;
  expect(f.inputs).toMatchObject({ diameter: "10", operation: "cut" });
  // Placed at the body's top centre, pointing up: the cut lies above the part, so the rebuild
  // reports it in plain words rather than failing silently or deleting anything.
  await expect(page.getByTestId("feature-Cylinder1")).toHaveAttribute("data-state", /ok|error/);
  expect(await volume(page)).toBeLessThanOrEqual(DEMO + 1e-3);
});

test("PRT-23 an invalid input shows a plain error on the feature and keeps the rest of the part", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  await page.getByTestId("feature-Bore").click();
  await page.getByTestId("input-diameter").fill("12 +");
  await expect(page.getByTestId("feature-error")).toHaveText("Bore: Diameter: Expression is incomplete");
  await expect(page.getByTestId("feature-Bore")).toHaveAttribute("data-state", "error");
  await expect(page.getByTestId("error-count")).toContainText("1");
  expect(await volume(page)).toBeCloseTo(DEMO + Math.PI * 36 * 24, 2); // bore skipped, rest kept
  await page.getByTestId("input-diameter").fill("12");
  await expect(page.getByTestId("feature-Bore")).toHaveAttribute("data-state", "ok");
});

test("PRT-22 rollback bar and suppression", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  for (let i = 0; i < 4; i++) await page.getByTestId("rollback-up").click();
  await expect.poll(() => volume(page)).toBeCloseTo(32000, 2);
  await expect(page.getByTestId("feature-Boss")).toHaveClass(/rolled-back/);
  await page.getByTestId("rollback-down").click();
  await expect.poll(() => volume(page)).toBeCloseTo(32000 + Math.PI * 144 * 16, 2);
  for (let i = 0; i < 3; i++) await page.getByTestId("rollback-down").click();
  await page.getByTestId("feature-Boss").hover();
  await page.getByTestId("feature-Boss").getByRole("button", { name: "Suppress" }).click();
  await expect(page.getByTestId("feature-Boss")).toHaveAttribute("data-state", "suppressed");
  await expect.poll(() => volume(page)).toBeCloseTo(32000 - Math.PI * 36 * 8 - 2 * Math.PI * 4.25 ** 2 * 8, 2);
});

test("NFR-06 save to .fcpart, start a new part, open the file again", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  const dl = page.waitForEvent("download");
  await page.getByTestId("save").click();
  const file = await dl;
  expect(file.suggestedFilename()).toBe("Bracket.fcpart");
  const path = await file.path();
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, 2).toString()).toBe("PK");

  await page.getByRole("button", { name: "New" }).click();
  await expect.poll(async () => (await state(page)).doc.features.length).toBe(0);

  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open" }).click();
  await (await chooser).setFiles(path);
  await expect.poll(() => volume(page)).toBeCloseTo(DEMO, 2);
});

test("AM-01 export STEP, STL and 3MF", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  for (const [id, name, magic] of [
    ["export-step", "Bracket.step", "ISO-10303-21"],
    ["export-stl", "Bracket.stl", "ForgeCAD STL"],
    ["export-3mf", "Bracket.3mf", "PK"],
  ] as const) {
    const dl = page.waitForEvent("download");
    await page.getByTestId(id).click();
    const f = await dl;
    expect(f.suggestedFilename()).toBe(name);
    expect(readFileSync(await f.path()).subarray(0, magic.length).toString()).toBe(magic);
  }
});

test("NFR-05 autosave: a reload recovers the last session", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  await page.evaluate(() => sessionStorage.setItem("keep", "1"));
  await page.getByTestId("add-box").click();
  await expect(page.getByTestId("feature-Box1")).toBeVisible();
  await page.waitForTimeout(800); // autosave debounce
  await page.reload();
  await ready(page);
  await expect(page.getByTestId("feature-Box1")).toBeVisible();
  await expect(page.getByTestId("notice")).toContainText("Recovered");
});

test("UI-06 French interface", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  await page.getByTestId("lang").click();
  await expect(page.getByTestId("tab-parameters")).toHaveText("Paramètres");
  await expect(page.getByTestId("add-cylinder")).toHaveText("Cylindre");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
});

interface PickDebug {
  controller: {
    topology: { edges: Array<{ name: string; point: [number, number, number] }> } | null;
    screenPoint(p: [number, number, number]): { x: number; y: number } | null;
  };
  store: { getState(): { editingEdges: boolean; rebuilding: boolean } };
}

/** Screen position of a named edge of the shape currently shown. */
async function edgeOnScreen(page: Page, name: string) {
  await page.waitForFunction((n) => {
    const f = (globalThis as unknown as { __forgecad: PickDebug }).__forgecad;
    return !f.store.getState().rebuilding && !!f.controller.topology?.edges.some((e) => e.name === n);
  }, name);
  return page.evaluate((n) => {
    const f = (globalThis as unknown as { __forgecad: PickDebug }).__forgecad;
    const e = f.controller.topology!.edges.find((x) => x.name === n)!;
    return f.controller.screenPoint(e.point)!;
  }, name);
}

test("UI-03 KRN-07 PRT-06 pick an edge for a fillet; the fillet survives a parameter change", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  await page.getByTestId("add-fillet").click();
  await expect(page.getByTestId("feature-error")).toContainText("Select at least one edge");
  await expect(page.getByTestId("editing-edges")).toBeVisible();

  const p = await edgeOnScreen(page, "E[f1.+X|f1.-Y]");
  await page.mouse.move(p.x, p.y);
  await expect(page.getByTestId("hover-name")).toHaveText("Edge Plate +X / Plate -Y");
  await page.mouse.click(p.x, p.y);
  await expect(page.getByTestId("edge-chip")).toHaveCount(1);
  await expect(page.getByTestId("feature-error")).toHaveCount(0);
  // Default radius 2 mm on an 8 mm high vertical edge.
  expect(await volume(page)).toBeCloseTo(DEMO - (4 - Math.PI) * 8, 2);

  // Change the plate thickness: the fillet keeps its edge (by name).
  await page.getByTestId("tab-parameters").click();
  await page.getByTestId("param-T-expr").fill("12");
  await page.getByTestId("param-T-expr").press("Enter");
  await expect.poll(async () => (await state(page)).errors).toBe(0);
  const s = await state(page);
  expect(s.summary).toMatchObject({ valid: true, faces: 12 });

  // Clicking the same edge again removes it.
  await page.getByTestId("tab-features").click();
  await page.getByTestId("feature-Fillet1").click();
  const q = await edgeOnScreen(page, "E[f1.+X|f1.-Y]");
  await page.mouse.click(q.x, q.y);
  await expect(page.getByTestId("edge-chip")).toHaveCount(0);
});
