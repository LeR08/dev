import { formatQuantity } from "@forgecad/document";
import type { PartController } from "../controller.js";
import { useApp, useLang } from "../hooks.js";
import { t } from "../i18n.js";

/** PRT-20 global parameters table. */
export function ParametersPanel({ c }: { c: PartController }) {
  useLang(c);
  const doc = useApp(c, (s) => s.doc);
  const results = useApp(c, (s) => s.parameters);
  return (
    <div className="params" data-testid="parameters">
      {doc.parameters.length === 0 && <p className="muted small">{t("No parameters. Use them in any field: width/2 + 3")}</p>}
      <table>
        <thead>
          <tr>
            <th>{t("Name")}</th>
            <th>{t("Expression")}</th>
            <th>{t("Value")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {doc.parameters.map((p) => {
            const r = results.get(p.name);
            return (
              <tr key={p.name} data-testid={`param-${p.name}`}>
                <td>
                  <input
                    defaultValue={p.name}
                    key={p.name}
                    aria-label={t("Name")}
                    data-testid={`param-${p.name}-name`}
                    onBlur={(e) => e.currentTarget.value !== p.name && c.renameParameter(p.name, e.currentTarget.value)}
                    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  />
                </td>
                <td>
                  <input value={p.expr} aria-label={t("Expression")} data-testid={`param-${p.name}-expr`} spellCheck={false} onChange={(e) => c.setParameter(p.name, e.currentTarget.value, p.comment)} title={p.comment} />
                </td>
                <td className={r && !r.ok ? "error small" : "small"} title={r && !r.ok ? r.error : undefined} data-testid={`param-${p.name}-value`}>
                  {r ? (r.ok ? formatQuantity(r.quantity.value, r.quantity.dims, doc.units) : "⚠") : ""}
                </td>
                <td>
                  <button aria-label={t("Delete")} onClick={() => c.removeParameter(p.name)}>✕</button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button onClick={() => c.addParameter()} data-testid="add-parameter">+ {t("Add parameter")}</button>
    </div>
  );
}
