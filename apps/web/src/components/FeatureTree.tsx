import { useStore } from "zustand";
import type { AppStore } from "../store.js";

/** Feature tree placeholder (the document package arrives in M1). */
export function FeatureTree({ store }: { store: AppStore }) {
  const summary = useStore(store, (s) => s.summary);
  const error = useStore(store, (s) => s.rebuildError);
  return (
    <aside className="tree" aria-label="Feature tree">
      <h2>Part1</h2>
      <ul>
        <li className="muted">Origin</li>
        <li className={error ? "error" : undefined} data-testid="feature-box">
          Box1 {summary ? `(${summary.faces} faces)` : ""}
        </li>
      </ul>
    </aside>
  );
}
