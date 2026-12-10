import { useEffect, useMemo, useRef, useState } from "react";
import { searchCommands, type Command } from "../commands.js";
import type { PartController } from "../controller.js";
import { useApp, useLang } from "../hooks.js";
import { t } from "../i18n.js";
import { actions } from "./actions.js";

const ACTIONS: Array<Command & { run: (c: PartController) => void }> = [
  { id: "new", label: "New", keywords: ["nouveau", "document", "part", "pièce"], run: (c) => c.newDocument() },
  { id: "open", label: "Open", keywords: ["ouvrir", "load", "charger", "file", "fichier"], run: (c) => void actions.open(c) },
  { id: "save", label: "Save", keywords: ["enregistrer", "sauver", "fcpart"], run: (c) => actions.save(c) },
  { id: "undo", label: "Undo", keywords: ["annuler", "back"], run: (c) => c.undo() },
  { id: "redo", label: "Redo", keywords: ["rétablir", "refaire"], run: (c) => c.redo() },
  { id: "step", label: "Export STEP", keywords: ["step", "stp", "exporter", "cad"], run: (c) => void actions.step(c) },
  { id: "stl", label: "Export STL", keywords: ["stl", "print", "imprimer", "exporter", "3d"], run: (c) => void actions.stl(c) },
  { id: "3mf", label: "Export 3MF", keywords: ["3mf", "print", "imprimer", "exporter", "slicer", "trancheur"], run: (c) => void actions.threemf(c) },
  { id: "params", label: "Parameters", keywords: ["paramètres", "variables", "equations", "équations"], run: (c) => c.store.setState({ leftTab: "parameters" }) },
  { id: "fit", label: "Fit", keywords: ["zoom", "ajuster", "view", "vue"], run: (c) => c.view?.fitAll() },
];

/** UI-04 command bar (Ctrl+K) with plain-language search. */
export function CommandBar({ c }: { c: PartController }) {
  useLang(c);
  const open = useApp(c, (s) => s.commandBar);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const commands = useMemo<Command[]>(
    () => [
      ...c.registry.all().map((def) => ({
        id: `feature:${def.type}`,
        label: def.label,
        keywords: [...(def.keywords ?? []), t(`feature.${def.type}`, def.label)],
        feature: def,
      })),
      ...ACTIONS.map((a) => ({ ...a, keywords: [...a.keywords, t(a.label)] })),
    ],
    [c],
  );
  const matches = useMemo(() => searchCommands(q, commands), [q, commands]);

  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
      setTimeout(() => input.current?.focus(), 0);
    }
  }, [open]);
  if (!open) return null;

  const close = () => c.store.setState({ commandBar: false });
  const run = (i: number) => {
    const m = matches[i];
    if (!m) return;
    close();
    if (m.command.feature) c.addFeature(m.command.feature.type, m.inputs);
    else ACTIONS.find((a) => a.id === m.command.id)?.run(c);
  };

  return (
    <div className="overlay" onMouseDown={close}>
      <div className="command-bar" role="dialog" aria-label={t("Commands")} onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          value={q}
          placeholder={t('Type a command, e.g. "cylinder 10 cut"')}
          data-testid="command-input"
          onChange={(e) => {
            setQ(e.currentTarget.value);
            setSel(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
            else if (e.key === "ArrowDown") setSel((s) => Math.min(s + 1, matches.length - 1));
            else if (e.key === "ArrowUp") setSel((s) => Math.max(s - 1, 0));
            else if (e.key === "Enter") run(sel);
          }}
        />
        <ul role="listbox">
          {matches.length === 0 && <li className="muted">{t("No matching command")}</li>}
          {matches.map((m, i) => (
            <li
              key={m.command.id}
              role="option"
              aria-selected={i === sel}
              className={i === sel ? "active" : undefined}
              onMouseEnter={() => setSel(i)}
              onClick={() => run(i)}
            >
              <span>{m.command.feature ? t(`feature.${m.command.feature.type}`, m.command.label) : t(m.command.label)}</span>
              {Object.keys(m.inputs).length > 0 && (
                <span className="muted small">
                  {Object.entries(m.inputs)
                    .map(([k, v]) => `${k} = ${v}`)
                    .join(", ")}
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
