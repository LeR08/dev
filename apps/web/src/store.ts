import { createStore } from "zustand/vanilla";
import { createDocument, type PartDocument, type ParameterResult } from "@forgecad/document";
import type { FeatureStatus } from "@forgecad/features";
import type { MassProperties, ShapeSummary } from "@forgecad/kernel";
import { detectLang, type Lang } from "./i18n.js";

export type KernelStatus = "loading" | "ready" | "error";

export interface Notice {
  kind: "info" | "error";
  text: string;
  at: number;
}

export interface PickedItem {
  kind: "face" | "edge";
  index: number;
  name: string;
}

export interface AppState {
  kernel: KernelStatus;
  kernelLoadMs: number | null;
  kernelError: string | null;

  doc: PartDocument;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  dirty: boolean;
  fileName: string | null;

  rebuilding: boolean;
  features: Record<string, FeatureStatus>;
  parameters: Map<string, ParameterResult>;
  errors: number;
  rebuildMs: number | null;
  summary: ShapeSummary | null;
  mass: MassProperties | null;
  triangles: number;

  selected: string | null;
  /** UI-03: face / edge under the cursor, with its KRN-07 name. */
  hover: PickedItem | null;
  /** UI-03: selected faces / edges (outside feature editing). */
  selection: PickedItem[];
  /** True while the selected feature takes edges picked in the viewport. */
  editingEdges: boolean;
  leftTab: "features" | "parameters";
  commandBar: boolean;
  notice: Notice | null;
  theme: "light" | "dark";
  lang: Lang;
}

export function initialState(): AppState {
  return {
    kernel: "loading",
    kernelLoadMs: null,
    kernelError: null,
    doc: createDocument(),
    canUndo: false,
    canRedo: false,
    undoLabel: null,
    redoLabel: null,
    dirty: false,
    fileName: null,
    rebuilding: false,
    features: {},
    parameters: new Map(),
    errors: 0,
    rebuildMs: null,
    summary: null,
    mass: null,
    triangles: 0,
    selected: null,
    hover: null,
    selection: [],
    editingEdges: false,
    leftTab: "features",
    commandBar: false,
    notice: null,
    theme:
      typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
    lang: detectLang(),
  };
}

export const createAppStore = () => createStore<AppState>()(() => initialState());
export type AppStore = ReturnType<typeof createAppStore>;
