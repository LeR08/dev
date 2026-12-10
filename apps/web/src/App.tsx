import { useEffect } from "react";
import { CommandBar } from "./components/CommandBar.js";
import { LeftPanel } from "./components/LeftPanel.js";
import { Notice } from "./components/Notice.js";
import { PropertyPanel } from "./components/PropertyPanel.js";
import { Ribbon } from "./components/Ribbon.js";
import { StatusBar } from "./components/StatusBar.js";
import { ViewportPane } from "./components/ViewportPane.js";
import { actions } from "./components/actions.js";
import type { PartController } from "./controller.js";
import { useApp } from "./hooks.js";

const editable = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);

/** UI-01 layout: ribbon on top, tree left, viewport centre, properties right, status bar bottom. */
export function App({ c }: { c: PartController }) {
  const theme = useApp(c, (s) => s.theme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // UI-08 keyboard access; UI-05 undo/redo shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "k") {
        e.preventDefault();
        c.store.setState({ commandBar: true });
      } else if (mod && k === "s") {
        e.preventDefault();
        actions.save(c);
      } else if (mod && k === "o") {
        e.preventDefault();
        void actions.open(c);
      } else if (mod && !editable(e.target) && ((k === "z" && e.shiftKey) || k === "y")) {
        e.preventDefault();
        c.redo();
      } else if (mod && !editable(e.target) && k === "z") {
        e.preventDefault();
        c.undo();
      } else if (!mod && !editable(e.target)) {
        const sel = c.store.getState().selected;
        if ((k === "delete" || k === "backspace") && sel) c.delete(sel);
        else if (k === "escape") c.store.setState({ selected: null });
        else if (k === "f") c.view?.fitAll();
      }
    };
    const onUnload = () => c.flushAutosave();
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [c]);

  return (
    <div className="app">
      <Ribbon c={c} />
      <LeftPanel c={c} />
      <ViewportPane c={c} />
      <PropertyPanel c={c} />
      <StatusBar c={c} />
      <CommandBar c={c} />
      <Notice c={c} />
    </div>
  );
}
