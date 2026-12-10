import { expect, test, type Page } from "@playwright/test";

interface DebugState {
  kernel: string;
  triangles: number;
  summary: { faces: number; edges: number; valid: boolean } | null;
  mass: { volume: number } | null;
}

const state = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __forgecad: { store: { getState(): DebugState } } }).__forgecad.store.getState());

test("KRN-08 loads OCCT in a worker and displays a box in the viewport", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/");
  await expect(page.getByTestId("status")).toHaveAttribute("data-kernel", "ready", { timeout: 30_000 });
  await expect(page.getByTestId("volume")).toHaveText("48,000 mm³");

  const s = await state(page);
  expect(s.summary).toMatchObject({ faces: 6, edges: 12, valid: true });
  expect(s.triangles).toBeGreaterThanOrEqual(12);

  // The canvas actually shows the part: sample the centre pixel, it must differ from the background.
  const canvas = page.getByTestId("viewport-canvas");
  await expect(canvas).toBeVisible();
  const centre = await canvas.evaluate((c: HTMLCanvasElement) => {
    const gl = c.getContext("webgl2")!;
    const px = new Uint8Array(4);
    gl.readPixels(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return Array.from(px);
  });
  const background = [0xee, 0xf1, 0xf5];
  const dark = [0x1d, 0x22, 0x29];
  const differs = (bg: number[]) => bg.some((v, i) => Math.abs(v - centre[i]!) > 8);
  expect(differs(background) && differs(dark)).toBe(true);

  expect(errors).toEqual([]);
});

test("PRT-23 editing a dimension rebuilds; an invalid value shows an error and keeps the last good part", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("status")).toHaveAttribute("data-kernel", "ready", { timeout: 30_000 });

  await page.getByTestId("param-height").fill("10");
  await expect(page.getByTestId("volume")).toHaveText("24,000 mm³");

  await page.getByTestId("param-width").fill("0");
  await expect(page.getByRole("alert")).toContainText("must be a length");
  await expect(page.getByTestId("volume")).toHaveText("24,000 mm³");

  await page.getByTestId("param-width").fill("100");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByTestId("volume")).toHaveText("40,000 mm³");
});
