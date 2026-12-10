/**
 * UI-06: English and French. Every UI string goes through t(). Feature and
 * input labels come from the plugins in English; French versions live here
 * under "feature.<type>" and "input.<type>.<key>".
 */
export type Lang = "en" | "fr";

const fr: Record<string, string> = {
  // ribbon
  "ws.Sketch": "Esquisse",
  "ws.Part": "Pièce",
  "ws.Assembly": "Assemblage",
  "ws.Drawing": "Mise en plan",
  "ws.Print": "Impression 3D",
  "ws.CAM": "FAO",
  "ws.Inspect": "Contrôle",
  "Not available yet": "Pas encore disponible",
  New: "Nouveau",
  Open: "Ouvrir",
  Save: "Enregistrer",
  Undo: "Annuler",
  Redo: "Rétablir",
  "Export STEP": "Exporter STEP",
  "Export STL": "Exporter STL",
  "Export 3MF": "Exporter 3MF",
  Iso: "Iso",
  Front: "Face",
  Top: "Dessus",
  Right: "Droite",
  Fit: "Ajuster",
  Dark: "Sombre",
  Light: "Clair",
  Commands: "Commandes",
  // tree
  Features: "Fonctions",
  Parameters: "Paramètres",
  Origin: "Origine",
  "Rollback bar": "Barre de reconstruction",
  "Move the rollback bar up": "Remonter la barre de reconstruction",
  "Move the rollback bar down": "Descendre la barre de reconstruction",
  Suppress: "Supprimer (désactiver)",
  Unsuppress: "Réactiver",
  Delete: "Effacer",
  "Move up": "Monter",
  "Move down": "Descendre",
  "No features yet: add a Box from the ribbon.": "Aucune fonction : ajoutez une boîte depuis le ruban.",
  // properties
  Name: "Nom",
  Document: "Document",
  "Length unit": "Unité de longueur",
  "Angle unit": "Unité d'angle",
  "Mass properties": "Propriétés de masse",
  Volume: "Volume",
  Area: "Surface",
  Mass: "Masse",
  "Centre of mass": "Centre de masse",
  Density: "Masse volumique",
  Material: "Matériau",
  Faces: "Faces",
  Edges: "Arêtes",
  "Rebuilding…": "Reconstruction…",
  // parameters
  "Add parameter": "Ajouter un paramètre",
  Expression: "Expression",
  Value: "Valeur",
  "No parameters. Use them in any field: width/2 + 3": "Aucun paramètre. Utilisables dans tout champ : largeur/2 + 3",
  // status
  "Units": "Unités",
  "Loading kernel…": "Chargement du noyau…",
  "Kernel ready": "Noyau prêt",
  "Kernel error": "Erreur du noyau",
  Rebuild: "Reconstruction",
  Triangles: "Triangles",
  errors: "erreurs",
  // command bar
  "Type a command, e.g. \"cylinder 10 cut\"": "Tapez une commande, ex. « cylindre 10 enlever »",
  "No matching command": "Aucune commande trouvée",
  // notices
  "Recovered your last session.": "Session précédente restaurée.",
  "Saved": "Enregistré",
  "Opened": "Ouvert",
  // features
  "feature.box": "Boîte",
  "feature.cylinder": "Cylindre",
  "feature.sphere": "Sphère",
  "feature.linearPattern": "Répétition linéaire",
  "feature.fillet": "Congé",
  "feature.chamfer": "Chanfrein",
  "input.fillet.radius": "Rayon",
  "input.fillet.edges": "Arêtes",
  "input.chamfer.distance": "Distance",
  "input.chamfer.edges": "Arêtes",
  "Click edges in the view to add or remove them.": "Cliquez sur des arêtes dans la vue pour les ajouter ou les retirer.",
  "No edge selected": "Aucune arête sélectionnée",
  Remove: "Retirer",
  Face: "Face",
  Edge: "Arête",
  "Showing the part before this feature": "Pièce affichée avant cette fonction",
  "input.box.width": "Largeur (X)",
  "input.box.depth": "Profondeur (Y)",
  "input.box.height": "Hauteur (Z)",
  "input.box.origin": "Coin",
  "input.box.centered": "Centrer en XY",
  "input.*.operation": "Opération",
  "input.cylinder.diameter": "Diamètre",
  "input.cylinder.height": "Hauteur",
  "input.cylinder.origin": "Centre de la base",
  "input.cylinder.axis": "Axe",
  "input.sphere.diameter": "Diamètre",
  "input.sphere.centre": "Centre",
  "input.linearPattern.direction": "Direction",
  "input.linearPattern.spacing": "Pas",
  "input.linearPattern.count": "Nombre d'occurrences",
  "op.add": "Ajouter (bossage)",
  "op.cut": "Enlever",
  "op.intersect": "Intersection",
};

let current: Lang = "en";
const listeners = new Set<() => void>();

export function detectLang(): Lang {
  const l = typeof navigator !== "undefined" ? navigator.language : "en";
  return l.toLowerCase().startsWith("fr") ? "fr" : "en";
}

export function setLang(l: Lang): void {
  current = l;
  if (typeof document !== "undefined") document.documentElement.lang = l;
  listeners.forEach((f) => f());
}

export function getLang(): Lang {
  return current;
}

export function onLangChange(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** Translate `key`; `fallback` is the English text when the key is not itself English. */
export function t(key: string, fallback?: string): string {
  if (current === "fr") {
    const v = fr[key];
    if (v !== undefined) return v;
    const wildcard = key.replace(/^input\.[^.]+\./, "input.*.");
    if (fr[wildcard] !== undefined) return fr[wildcard];
  }
  return fallback ?? key;
}

/** Exposed for tests: every French key, to check coverage. */
export const FRENCH = fr;
