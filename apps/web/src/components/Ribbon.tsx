import type { StandardView } from "@forgecad/viewer";
import type { PartController } from "../controller.js";
import { useApp, useLang } from "../hooks.js";
import { setLang, t } from "../i18n.js";
import { actions } from "./actions.js";

const WORKSPACES = ["Sketch", "Part", "Assembly", "Drawing", "Print", "CAM", "Inspect"] as const;
const VIEWS: StandardView[] = ["iso", "front", "top", "right"];
const VIEW_LABEL: Record<string, string> = { iso: "Iso", front: "Front", top: "Top", right: "Right" };

/** UI-01 command ribbon. The Part workspace is live; others arrive with their milestones. */
export function Ribbon({ c }: { c: PartController }) {
  useLang(c);
  const theme = useApp(c, (s) => s.theme);
  const lang = useApp(c, (s) => s.lang);
  const canUndo = useApp(c, (s) => s.canUndo);
  const canRedo = useApp(c, (s) => s.canRedo);
  const undoLabel = useApp(c, (s) => s.undoLabel);
  const redoLabel = useApp(c, (s) => s.redoLabel);
  const hasBody = useApp(c, (s) => s.summary !== null);
  const ready = useApp(c, (s) => s.kernel === "ready");

  return (
    <header className="ribbon">
      <div className="ribbon-top">
        <div className="brand">ForgeCAD</div>
        <nav className="workspaces" role="tablist" aria-label="Workspaces">
          {WORKSPACES.map((w) => (
            <button
              key={w}
              role="tab"
              aria-selected={w === "Part"}
              disabled={w !== "Part"}
              title={w === "Part" ? undefined : t("Not available yet")}
            >
              {t(`ws.${w}`, w)}
            </button>
          ))}
        </nav>
        <div className="spacer" />
        <button onClick={() => c.store.setState({ commandBar: true })} title="Ctrl+K" data-testid="open-command-bar">
          {t("Commands")} <kbd>Ctrl K</kbd>
        </button>
        <button
          onClick={() => {
            const next = lang === "fr" ? "en" : "fr";
            setLang(next);
            c.store.setState({ lang: next });
          }}
          aria-label="Language"
          data-testid="lang"
        >
          {lang === "fr" ? "EN" : "FR"}
        </button>
        <button onClick={() => c.store.setState({ theme: theme === "dark" ? "light" : "dark" })} aria-label="Toggle theme">
          {theme === "dark" ? t("Light") : t("Dark")}
        </button>
      </div>
      <div className="ribbon-commands" role="toolbar" aria-label="Part">
        <div className="group">
          <button onClick={() => c.newDocument()} title="Ctrl+N">{t("New")}</button>
          <button onClick={() => void actions.open(c)} title="Ctrl+O">{t("Open")}</button>
          <button onClick={() => actions.save(c)} title="Ctrl+S" data-testid="save">{t("Save")}</button>
        </div>
        <div className="group">
          <button onClick={() => c.undo()} disabled={!canUndo} title={`Ctrl+Z ${undoLabel ?? ""}`} data-testid="undo">{t("Undo")}</button>
          <button onClick={() => c.redo()} disabled={!canRedo} title={`Ctrl+Y ${redoLabel ?? ""}`} data-testid="redo">{t("Redo")}</button>
        </div>
        <div className="group">
          {c.registry.all().map((def) => (
            <button key={def.type} onClick={() => c.addFeature(def.type)} disabled={!ready} data-testid={`add-${def.type}`}>
              {t(`feature.${def.type}`, def.label.replace(/([a-z])([A-Z])/g, "$1 $2"))}
            </button>
          ))}
        </div>
        <div className="group">
          <button onClick={() => void actions.step(c)} disabled={!hasBody} data-testid="export-step">{t("Export STEP")}</button>
          <button onClick={() => void actions.stl(c)} disabled={!hasBody} data-testid="export-stl">{t("Export STL")}</button>
          <button onClick={() => void actions.threemf(c)} disabled={!hasBody} data-testid="export-3mf">{t("Export 3MF")}</button>
        </div>
        <div className="group">
          {VIEWS.map((v) => (
            <button key={v} onClick={() => c.view?.setView(v)}>{t(VIEW_LABEL[v]!)}</button>
          ))}
          <button onClick={() => c.view?.fitAll()} title="F">{t("Fit")}</button>
        </div>
      </div>
    </header>
  );
}
