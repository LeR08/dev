import type { PartController } from "../controller.js";
import { download, pickFile } from "../hooks.js";

/** File and export actions shared by the ribbon, the command bar and shortcuts. */
export const actions = {
  async open(c: PartController) {
    const f = await pickFile(".fcpart,.json");
    if (f) c.open(f.bytes, f.name);
  },
  save(c: PartController) {
    const { bytes, fileName } = c.save();
    download(bytes, fileName, "application/zip");
  },
  async step(c: PartController) {
    const r = await c.exportStep();
    if (r) download(r.bytes, r.fileName, "model/step");
  },
  async stl(c: PartController) {
    const r = await c.exportStl();
    if (r) download(r.bytes, r.fileName, "model/stl");
  },
  async threemf(c: PartController) {
    const r = await c.export3mf();
    if (r) download(r.bytes, r.fileName, "model/3mf");
  },
};
