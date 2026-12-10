import { Fragment } from "react";
import type { PartController } from "../controller.js";
import { useApp, useLang } from "../hooks.js";
import { t } from "../i18n.js";

const ICON: Record<string, string> = { box: "▣", cylinder: "◎", sphere: "●", linearPattern: "⋯" };

/** Feature tree with the PRT-22 rollback bar (drag it, or use its arrow buttons). */
export function FeatureTree({ c }: { c: PartController }) {
  useLang(c);
  const doc = useApp(c, (s) => s.doc);
  const statuses = useApp(c, (s) => s.features);
  const selected = useApp(c, (s) => s.selected);
  const bar = doc.rollback ?? doc.features.length;

  const Bar = () => (
    <li
      className="rollback"
      draggable
      onDragStart={(e) => e.dataTransfer.setData("text/forgecad-rollback", "1")}
      data-testid="rollback-bar"
      aria-label={t("Rollback bar")}
    >
      <span className="rollback-line" />
      <button aria-label={t("Move the rollback bar up")} disabled={bar === 0} onClick={() => c.setRollback(bar - 1)} data-testid="rollback-up">▲</button>
      <button aria-label={t("Move the rollback bar down")} disabled={bar >= doc.features.length} onClick={() => c.setRollback(bar + 1)} data-testid="rollback-down">▼</button>
    </li>
  );

  const dropAt = (index: number) => ({
    onDragOver: (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes("text/forgecad-rollback")) e.preventDefault();
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      c.setRollback(index);
    },
  });

  return (
    <div className="tree" data-testid="feature-tree">
      <h2>{doc.name}</h2>
      <ul role="tree" aria-label={t("Features")}>
        <li className="muted" {...dropAt(0)}>⌖ {t("Origin")}</li>
        {doc.features.length === 0 && <li className="muted hint">{t("No features yet: add a Box from the ribbon.")}</li>}
        {bar === 0 && doc.features.length > 0 && <Bar />}
        {doc.features.map((f, i) => {
          const st = statuses[f.id];
          const cls = [
            "feature",
            f.id === selected ? "selected" : "",
            st?.state === "error" ? "error" : "",
            f.suppressed ? "suppressed" : "",
            i >= bar ? "rolled-back" : "",
          ].join(" ");
          return (
            <Fragment key={f.id}>
              <li
                role="treeitem"
                aria-selected={f.id === selected}
                tabIndex={0}
                className={cls}
                data-testid={`feature-${f.name}`}
                data-state={st?.state ?? "pending"}
                title={st?.message ?? `${f.type} · ${st ? `${st.ms.toFixed(0)} ms${st.cached ? " (cached)" : ""}` : ""}`}
                onClick={() => c.store.setState({ selected: f.id })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") c.store.setState({ selected: f.id });
                }}
                {...dropAt(i + 1)}
              >
                <span className="icon" aria-hidden>{st?.state === "error" ? "⚠" : (ICON[f.type] ?? "◆")}</span>
                <span className="name">{f.name}</span>
                <span className="row-actions">
                  <button aria-label={f.suppressed ? t("Unsuppress") : t("Suppress")} title={f.suppressed ? t("Unsuppress") : t("Suppress")} onClick={(e) => (e.stopPropagation(), c.toggleSuppressed(f.id))}>
                    {f.suppressed ? "◌" : "◉"}
                  </button>
                  <button aria-label={t("Move up")} title={t("Move up")} disabled={i === 0} onClick={(e) => (e.stopPropagation(), c.move(f.id, -1))}>↑</button>
                  <button aria-label={t("Move down")} title={t("Move down")} disabled={i === doc.features.length - 1} onClick={(e) => (e.stopPropagation(), c.move(f.id, 1))}>↓</button>
                  <button aria-label={t("Delete")} title={t("Delete")} onClick={(e) => (e.stopPropagation(), c.delete(f.id))} data-testid={`delete-${f.name}`}>✕</button>
                </span>
              </li>
              {i + 1 === bar && i + 1 < doc.features.length && <Bar />}
            </Fragment>
          );
        })}
        {bar === doc.features.length && doc.features.length > 0 && <Bar />}
      </ul>
    </div>
  );
}
