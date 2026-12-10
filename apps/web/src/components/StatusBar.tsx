import { useStore } from "zustand";
import type { AppStore } from "../store.js";

export function StatusBar({ store }: { store: AppStore }) {
  const s = useStore(store);
  const kernel =
    s.kernel === "ready"
      ? `Kernel ready (${Math.round(s.kernelLoadMs ?? 0)} ms)`
      : s.kernel === "loading"
        ? "Loading kernel…"
        : `Kernel error: ${s.kernelError}`;
  return (
    <footer className="status" data-testid="status" data-kernel={s.kernel}>
      <span>Units: mm</span>
      <span data-testid="kernel-status">{kernel}</span>
      <span>Rebuild: {s.rebuildMs == null ? "—" : `${s.rebuildMs.toFixed(0)} ms`}</span>
      <span>Triangles: {s.triangles}</span>
      <span>DOF: —</span>
    </footer>
  );
}
