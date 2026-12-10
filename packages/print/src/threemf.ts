import { strToU8, zipSync } from "fflate";
import type { WeldedMesh } from "./mesh.js";

export interface ThreeMfObject {
  name: string;
  mesh: WeldedMesh;
  /** sRGB hex, e.g. "#9fb4cc". */
  color?: string;
  material?: string;
}

const esc = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (x: number) => (Math.abs(x) < 1e-12 ? "0" : String(Number(x.toPrecision(9))));
const ZIP_MTIME = new Date("2026-01-01T00:00:00Z");

/**
 * AM-01 3MF package (3MF core spec 1.3): millimetre units, one object per
 * body, colour and material names as base materials.
 */
export function write3mf(objects: readonly ThreeMfObject[], title = "ForgeCAD part"): Uint8Array {
  const withColor = objects.filter((o) => o.color);
  const mats = withColor.length
    ? `    <basematerials id="1">\n${objects
        .map((o) => `      <base name="${esc(o.material ?? o.name)}" displaycolor="${(o.color ?? "#9fb4cc").toUpperCase()}FF" />`)
        .join("\n")}\n    </basematerials>\n`
    : "";
  const objs = objects
    .map((o, i) => {
      const id = i + 2;
      const v = o.mesh.vertices;
      const vs: string[] = [];
      for (let k = 0; k < v.length; k += 3) vs.push(`          <vertex x="${num(v[k]!)}" y="${num(v[k + 1]!)}" z="${num(v[k + 2]!)}" />`);
      const t = o.mesh.triangles;
      const ts: string[] = [];
      for (let k = 0; k < t.length; k += 3) ts.push(`          <triangle v1="${t[k]}" v2="${t[k + 1]}" v3="${t[k + 2]}" />`);
      const matAttr = mats ? ` pid="1" pindex="${i}"` : "";
      return `    <object id="${id}" name="${esc(o.name)}" type="model"${matAttr}>\n      <mesh>\n        <vertices>\n${vs.join("\n")}\n        </vertices>\n        <triangles>\n${ts.join("\n")}\n        </triangles>\n      </mesh>\n    </object>`;
    })
    .join("\n");
  const items = objects.map((_, i) => `    <item objectid="${i + 2}" />`).join("\n");
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Title">${esc(title)}</metadata>
  <metadata name="Application">ForgeCAD</metadata>
  <resources>
${mats}${objs}
  </resources>
  <build>
${items}
  </build>
</model>
`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />
</Types>
`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />
</Relationships>
`;
  return zipSync(
    {
      "[Content_Types].xml": [strToU8(contentTypes), { mtime: ZIP_MTIME }],
      "_rels/.rels": [strToU8(rels), { mtime: ZIP_MTIME }],
      "3D/3dmodel.model": [strToU8(model), { mtime: ZIP_MTIME }],
    },
    { level: 6 },
  );
}
