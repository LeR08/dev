/**
 * Units and dimensions (PRT-20, NFR-09). Internal values are SI: metres and
 * radians. A dimension is a vector of exponents over (length, angle).
 */

export interface Dims {
  readonly L: number;
  readonly A: number;
}

export const DIMLESS: Dims = { L: 0, A: 0 };
export const LENGTH: Dims = { L: 1, A: 0 };
export const ANGLE: Dims = { L: 0, A: 1 };

export const sameDims = (a: Dims, b: Dims) => a.L === b.L && a.A === b.A;
export const isDimless = (d: Dims) => d.L === 0 && d.A === 0;
export const mulDims = (a: Dims, b: Dims): Dims => ({ L: a.L + b.L, A: a.A + b.A });
export const divDims = (a: Dims, b: Dims): Dims => ({ L: a.L - b.L, A: a.A - b.A });
export const powDims = (a: Dims, n: number): Dims => ({ L: a.L * n, A: a.A * n });

export type LengthUnit = "mm" | "cm" | "m" | "in" | "ft" | "um";
export type AngleUnit = "deg" | "rad";

/** Unit symbol -> [SI factor, dims]. */
export const UNITS: Readonly<Record<string, readonly [number, Dims]>> = {
  um: [1e-6, LENGTH],
  "µm": [1e-6, LENGTH],
  mm: [1e-3, LENGTH],
  cm: [1e-2, LENGTH],
  m: [1, LENGTH],
  in: [0.0254, LENGTH],
  '"': [0.0254, LENGTH],
  ft: [0.3048, LENGTH],
  deg: [Math.PI / 180, ANGLE],
  "°": [Math.PI / 180, ANGLE],
  rad: [1, ANGLE],
};

export interface DocumentUnits {
  length: LengthUnit;
  angle: AngleUnit;
}

export const DEFAULT_UNITS: DocumentUnits = { length: "mm", angle: "deg" };

/**
 * SI factor for a bare number when it stands for a quantity of `dims` in the
 * document's units (SolidWorks: "5" in a length field means 5 mm in an mm part).
 * Only pure powers of length (mm, mm², mm³) and plain angles have one.
 */
export function documentFactor(dims: Dims, units: DocumentUnits): number | null {
  if (dims.A === 0 && dims.L !== 0) return UNITS[units.length]![0] ** dims.L;
  if (dims.L === 0 && dims.A === 1) return UNITS[units.angle]![0];
  return null;
}

export function describeDims(d: Dims): string {
  if (isDimless(d)) return "a plain number";
  if (sameDims(d, LENGTH)) return "a length";
  if (sameDims(d, ANGLE)) return "an angle";
  if (d.A === 0 && d.L === 2) return "an area";
  if (d.A === 0 && d.L === 3) return "a volume";
  const parts = [d.L ? `length^${d.L}` : "", d.A ? `angle^${d.A}` : ""].filter(Boolean);
  return parts.join("·");
}

/** Format an SI value in document units, e.g. 0.0125 m -> "12.5 mm". */
export function formatQuantity(si: number, dims: Dims, units: DocumentUnits, digits = 3): string {
  const f = documentFactor(dims, units);
  if (f === null) return round(si, digits);
  const unit = dims.A === 1 ? (units.angle === "deg" ? "°" : " rad") : ` ${units.length}${dims.L > 1 ? (dims.L === 2 ? "²" : "³") : ""}`;
  return `${round(si / f, digits)}${unit}`;
}

function round(v: number, digits: number): string {
  const r = Number(v.toFixed(digits));
  return String(Object.is(r, -0) ? 0 : r);
}
