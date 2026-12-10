/**
 * Native file format (.fcpart). A ZIP holding:
 *   model.json  — the document; the source of truth, diff-friendly
 *   thumb.png   — optional preview
 *   brep/*      — optional cache of rebuilt shapes (ignored when stale)
 * Writing is deterministic: same document, same bytes.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { FORMAT, FORMAT_VERSION, type FeatureNode, type InputValue, type PartDocument } from "./model.js";
import type { Parameter } from "./parameters.js";
import { UNITS } from "./units.js";

export class FileFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FileFormatError";
  }
}

/** Canonical JSON: fixed top-level key order, 2-space indent, trailing newline. */
export function documentToJson(doc: PartDocument): string {
  const ordered = {
    format: doc.format,
    version: doc.version,
    name: doc.name,
    units: { length: doc.units.length, angle: doc.units.angle },
    ...(doc.material ? { material: doc.material } : {}),
    parameters: doc.parameters.map((p) => ({ name: p.name, expr: p.expr, ...(p.comment ? { comment: p.comment } : {}) })),
    features: doc.features.map((f) => ({
      id: f.id,
      type: f.type,
      name: f.name,
      ...(f.suppressed ? { suppressed: true } : {}),
      inputs: f.inputs,
    })),
    rollback: doc.rollback,
    nextId: doc.nextId,
    meta: doc.meta,
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Parse and validate model.json. Unknown future versions are refused rather than misread. */
export function documentFromJson(text: string): PartDocument {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new FileFormatError(`model.json is not valid JSON: ${(err as Error).message}`);
  }
  if (!isObj(raw) || raw.format !== FORMAT) throw new FileFormatError("Not a ForgeCAD part (format field missing)");
  const version = raw.version;
  if (typeof version !== "number" || version < 1) throw new FileFormatError("Missing format version");
  if (version > FORMAT_VERSION) {
    throw new FileFormatError(`This part was saved by a newer ForgeCAD (format ${version}); this version reads up to ${FORMAT_VERSION}`);
  }
  const fail = (what: string): never => {
    throw new FileFormatError(`Invalid part file: ${what}`);
  };
  const units = isObj(raw.units) ? raw.units : fail("units");
  if (typeof units.length !== "string" || !(units.length in UNITS)) fail("length unit");
  if (units.angle !== "deg" && units.angle !== "rad") fail("angle unit");

  const parameters: Parameter[] = (Array.isArray(raw.parameters) ? raw.parameters : fail("parameters")).map((p: unknown, i: number) => {
    if (!isObj(p) || typeof p.name !== "string" || typeof p.expr !== "string") fail(`parameter #${i + 1}`);
    const q = p as Record<string, unknown>;
    return { name: q.name as string, expr: q.expr as string, ...(typeof q.comment === "string" ? { comment: q.comment } : {}) };
  });

  const ids = new Set<string>();
  const features: FeatureNode[] = (Array.isArray(raw.features) ? raw.features : fail("features")).map((f: unknown, i: number) => {
    if (!isObj(f)) return fail(`feature #${i + 1}`);
    if (typeof f.id !== "string" || typeof f.type !== "string" || typeof f.name !== "string" || !isObj(f.inputs)) {
      fail(`feature #${i + 1} (id, type, name, inputs)`);
    }
    if (ids.has(f.id as string)) fail(`duplicate feature id ${String(f.id)}`);
    ids.add(f.id as string);
    return {
      id: f.id as string,
      type: f.type as string,
      name: f.name as string,
      ...(f.suppressed === true ? { suppressed: true } : {}),
      inputs: f.inputs as Record<string, InputValue>,
    };
  });

  const rollback = raw.rollback === null || raw.rollback === undefined ? null : raw.rollback;
  if (rollback !== null && (typeof rollback !== "number" || rollback < 0 || rollback > features.length)) fail("rollback");
  const maxId = Math.max(0, ...features.map((f) => Number(/^f(\d+)$/.exec(f.id)?.[1] ?? 0)));
  const nextId = typeof raw.nextId === "number" && raw.nextId > maxId ? raw.nextId : maxId + 1;
  const meta = isObj(raw.meta) ? raw.meta : {};
  const now = new Date().toISOString();

  return {
    format: FORMAT,
    version: FORMAT_VERSION,
    name: typeof raw.name === "string" ? raw.name : "Part",
    units: { length: units.length as PartDocument["units"]["length"], angle: units.angle as "deg" | "rad" },
    ...(typeof raw.material === "string" ? { material: raw.material } : {}),
    parameters,
    features,
    rollback: rollback === features.length ? null : (rollback as number | null),
    nextId,
    meta: {
      created: typeof meta.created === "string" ? meta.created : now,
      modified: typeof meta.modified === "string" ? meta.modified : now,
      ...(typeof meta.author === "string" ? { author: meta.author } : {}),
      ...(typeof meta.description === "string" ? { description: meta.description } : {}),
      ...(isObj(meta.properties) ? { properties: meta.properties as Record<string, string> } : {}),
    },
  };
}

export interface PartFileExtras {
  thumbnail?: Uint8Array;
  /** brep cache: file name -> bytes (written under brep/). */
  brep?: Record<string, Uint8Array>;
}

/** Fixed timestamp so archives are byte-for-byte reproducible. */
const ZIP_MTIME = new Date("2026-01-01T00:00:00Z");

export function writePartFile(doc: PartDocument, extras: PartFileExtras = {}): Uint8Array {
  const files: Zippable = { "model.json": [strToU8(documentToJson(doc)), { mtime: ZIP_MTIME }] };
  if (extras.thumbnail) files["thumb.png"] = [extras.thumbnail, { level: 0, mtime: ZIP_MTIME }];
  for (const [name, bytes] of Object.entries(extras.brep ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    files[`brep/${name}`] = [bytes, { mtime: ZIP_MTIME }];
  }
  return zipSync(files, { level: 6 });
}

export function readPartFile(bytes: Uint8Array): { doc: PartDocument } & PartFileExtras {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    // Accept a bare model.json too (hand-written parts, golden models).
    try {
      return { doc: documentFromJson(strFromU8(bytes)) };
    } catch (err) {
      if (err instanceof FileFormatError && !/not valid JSON/.test(err.message)) throw err;
      throw new FileFormatError("Not a ForgeCAD part file (neither a .fcpart archive nor model.json)");
    }
  }
  const model = entries["model.json"];
  if (!model) throw new FileFormatError("The archive has no model.json");
  const brep: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(entries)) if (k.startsWith("brep/") && k.length > 5) brep[k.slice(5)] = v;
  return {
    doc: documentFromJson(strFromU8(model)),
    ...(entries["thumb.png"] ? { thumbnail: entries["thumb.png"] } : {}),
    ...(Object.keys(brep).length ? { brep } : {}),
  };
}
