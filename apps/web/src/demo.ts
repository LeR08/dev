import { addFeature, createDocument, setParameter, type PartDocument } from "@forgecad/document";

/** First-run part: a parametric bracket plate with two holes and a boss. */
export function demoDocument(): PartDocument {
  let doc = createDocument("Bracket");
  doc = setParameter(doc, { name: "W", expr: "80", comment: "plate width" });
  doc = setParameter(doc, { name: "D", expr: "50", comment: "plate depth" });
  doc = setParameter(doc, { name: "T", expr: "8", comment: "thickness" });
  doc = setParameter(doc, { name: "hole", expr: "8.5", comment: "M8 clearance" });
  const add = (type: string, name: string, inputs: Record<string, unknown>) =>
    (doc = addFeature(doc, { type, label: type, name, inputs: inputs as never }).doc);
  add("box", "Plate", { width: "W", depth: "D", height: "T", origin: ["0", "0", "0"], centered: false, operation: "add" });
  add("cylinder", "Boss", { diameter: "24", height: "16", origin: ["W/2", "D/2", "T"], axis: ["0", "0", "1"], operation: "add" });
  add("cylinder", "Bore", { diameter: "12", height: "T + 30", origin: ["W/2", "D/2", "-1"], axis: ["0", "0", "1"], operation: "cut" });
  add("cylinder", "Hole1", { diameter: "hole", height: "T + 2", origin: ["10", "10", "-1"], axis: ["0", "0", "1"], operation: "cut" });
  add("cylinder", "Hole2", { diameter: "hole", height: "T + 2", origin: ["W - 10", "D - 10", "-1"], axis: ["0", "0", "1"], operation: "cut" });
  return doc;
}
