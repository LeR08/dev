import type { PartDocument } from "@forgecad/document";
import { t } from "./i18n.js";

/**
 * KRN-07 names for people: feature ids become feature names and edge
 * brackets become words. "E[f1.+X|f2.side]" -> "Edge Plate +X / Boss side".
 */
export function prettyName(name: string, doc: PartDocument): string {
  const byId = new Map(doc.features.map((f) => [f.id, f.name]));
  const ids = (s: string) => s.replace(/\b(f\d+)\./g, (m, id: string) => (byId.has(id) ? `${byId.get(id)} ` : m));
  const edge = /^E\[(.*)\](#\d+)?$/.exec(name);
  if (!edge) return `${t("Face")} ${ids(name)}`;
  // Split at the top-level "|" (face names may nest brackets).
  const body = edge[1]!;
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "[" || ch === "(") depth++;
    else if (ch === "]" || ch === ")") depth--;
    else if (ch === "|" && depth === 0) {
      return `${t("Edge")} ${ids(body.slice(0, i))} / ${ids(body.slice(i + 1))}${edge[2] ?? ""}`;
    }
  }
  return `${t("Edge")} ${ids(body)}`;
}
