import { createStore } from "zustand/vanilla";
import type { MassProperties, ShapeSummary } from "@forgecad/kernel";

/** M0 part: a single box, dimensions in millimetres (display units). */
export interface BoxParams {
  width: number;
  depth: number;
  height: number;
}

export type KernelStatus = "loading" | "ready" | "error";

export interface AppState {
  kernel: KernelStatus;
  kernelLoadMs: number | null;
  kernelError: string | null;
  params: BoxParams;
  summary: ShapeSummary | null;
  mass: MassProperties | null;
  /** Wall time of the last rebuild (make + tessellate + mass), ms. */
  rebuildMs: number | null;
  rebuildError: string | null;
  triangles: number;
  theme: "light" | "dark";
}

export const initialState: AppState = {
  kernel: "loading",
  kernelLoadMs: null,
  kernelError: null,
  params: { width: 60, depth: 40, height: 20 },
  summary: null,
  mass: null,
  rebuildMs: null,
  rebuildError: null,
  triangles: 0,
  theme:
    typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
};

export const appStore = createStore<AppState>()(() => initialState);
export type AppStore = typeof appStore;
