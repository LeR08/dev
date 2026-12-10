import { useStore } from "zustand";
import type { StandardView } from "@forgecad/viewer";
import type { PartSession } from "../session.js";
import type { AppStore } from "../store.js";

const WORKSPACES = ["Sketch", "Part", "Assembly", "Drawing", "Print", "CAM", "Inspect"] as const;
const VIEWS: Array<[StandardView, string]> = [
  ["iso", "Iso"],
  ["front", "Front"],
  ["top", "Top"],
  ["right", "Right"],
];

/** UI-01 command ribbon. Only the Part workspace is live in M0. */
export function Ribbon({ session, store }: { session: PartSession; store: AppStore }) {
  const theme = useStore(store, (s) => s.theme);
  return (
    <header className="ribbon">
      <div className="brand">ForgeCAD</div>
      <nav className="workspaces" role="tablist" aria-label="Workspaces">
        {WORKSPACES.map((w) => (
          <button
            key={w}
            role="tab"
            aria-selected={w === "Part"}
            disabled={w !== "Part"}
            title={w === "Part" ? undefined : "Not available yet"}
          >
            {w}
          </button>
        ))}
      </nav>
      <div className="commands" role="toolbar" aria-label="View">
        {VIEWS.map(([v, label]) => (
          <button key={v} onClick={() => session.view?.setView(v)}>
            {label}
          </button>
        ))}
        <button onClick={() => session.view?.fitAll()}>Fit</button>
        <button
          aria-label="Toggle theme"
          onClick={() => store.setState({ theme: theme === "dark" ? "light" : "dark" })}
        >
          {theme === "dark" ? "Light" : "Dark"}
        </button>
      </div>
    </header>
  );
}
