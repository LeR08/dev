import {
  ANGLE,
  DIMLESS,
  LENGTH,
  coerce,
  evaluate,
  formatQuantity,
  parse,
  type DocumentUnits,
  type InputValue,
  type ParameterResult,
} from "@forgecad/document";
import type { InputSpec } from "@forgecad/features";
import type { PartController } from "../controller.js";
import { DEFAULT_DENSITY } from "../controller.js";
import { useApp, useLang } from "../hooks.js";
import { t } from "../i18n.js";
import { prettyName } from "../names.js";

/** Evaluate an expression for the live preview under a field. */
function preview(src: string, dims: typeof LENGTH, params: Map<string, ParameterResult>, units: DocumentUnits): { ok: boolean; text: string } {
  try {
    const q = evaluate(parse(src), (n) => {
      const p = params.get(n);
      return p?.ok ? p.quantity : undefined;
    }, units);
    const v = coerce(q, dims, units);
    return { ok: true, text: dims === DIMLESS ? String(Number(v.toFixed(6))) : formatQuantity(v, dims, units) };
  } catch (err) {
    return { ok: false, text: (err as Error).message };
  }
}

function ExprField(props: {
  id: string;
  label: string;
  value: string;
  dims: typeof LENGTH;
  testid: string;
  onChange: (v: string) => void;
  params: Map<string, ParameterResult>;
  units: DocumentUnits;
  invalid?: boolean;
}) {
  const p = preview(props.value, props.dims, props.params, props.units);
  const isLiteral = /^\s*-?[\d.]+\s*$/.test(props.value);
  return (
    <label className="field">
      <span className="field-label">{props.label}</span>
      <input
        id={props.id}
        value={props.value}
        spellCheck={false}
        aria-invalid={!p.ok || props.invalid}
        data-testid={props.testid}
        onChange={(e) => props.onChange(e.currentTarget.value)}
      />
      <span className={p.ok ? "field-hint" : "field-hint error"} data-testid={`${props.testid}-hint`}>
        {p.ok ? (isLiteral ? "" : `= ${p.text}`) : p.text}
      </span>
    </label>
  );
}

const asText = (v: InputValue | undefined, fallback: string): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : fallback);

export function PropertyPanel({ c }: { c: PartController }) {
  useLang(c);
  const doc = useApp(c, (s) => s.doc);
  const selected = useApp(c, (s) => s.selected);
  const statuses = useApp(c, (s) => s.features);
  const params = useApp(c, (s) => s.parameters);
  const mass = useApp(c, (s) => s.mass);
  const summary = useApp(c, (s) => s.summary);
  const node = doc.features.find((f) => f.id === selected);
  const def = node ? c.registry.get(node.type) : undefined;
  const status = node ? statuses[node.id] : undefined;
  const units = doc.units;

  const field = (key: string, spec: InputSpec) => {
    const label = t(`input.${node!.type}.${key}`, spec.label);
    const stored = node!.inputs[key];
    const tid = `input-${key}`;
    const invalid = status?.inputs?.includes(key);
    switch (spec.kind) {
      case "length":
      case "angle":
      case "number":
        return (
          <ExprField
            key={key}
            id={`${node!.id}-${key}`}
            label={label}
            value={asText(stored, spec.default)}
            dims={spec.kind === "length" ? LENGTH : spec.kind === "angle" ? ANGLE : DIMLESS}
            testid={tid}
            params={params}
            units={units}
            invalid={invalid}
            onChange={(v) => c.setInput(node!.id, key, v)}
          />
        );
      case "boolean":
        return (
          <label key={key} className="field check">
            <input type="checkbox" checked={stored === true} data-testid={tid} onChange={(e) => c.setInput(node!.id, key, e.currentTarget.checked)} />
            <span>{label}</span>
          </label>
        );
      case "enum":
        return (
          <label key={key} className="field">
            <span className="field-label">{label}</span>
            <select value={asText(stored, spec.default)} data-testid={tid} onChange={(e) => c.setInput(node!.id, key, e.currentTarget.value)}>
              {spec.options.map((o) => (
                <option key={o.value} value={o.value}>{t(`op.${o.value}`, o.label)}</option>
              ))}
            </select>
          </label>
        );
      case "point":
      case "direction": {
        const arr = Array.isArray(stored) && stored.length === 3 ? (stored as string[]) : [...spec.default];
        return (
          <fieldset key={key} className="triple">
            <legend>{label}</legend>
            {(["X", "Y", "Z"] as const).map((axis, i) => (
              <ExprField
                key={axis}
                id={`${node!.id}-${key}-${axis}`}
                label={axis}
                value={asText(arr[i], spec.default[i]!)}
                dims={spec.kind === "point" ? LENGTH : DIMLESS}
                testid={`${tid}-${axis.toLowerCase()}`}
                params={params}
                units={units}
                onChange={(v) => {
                  const next = [...arr];
                  next[i] = v;
                  c.setInput(node!.id, key, next);
                }}
              />
            ))}
          </fieldset>
        );
      }
      case "edges": {
        const refs = (Array.isArray(stored) ? stored : []) as Array<{ name: string }>;
        return (
          <fieldset key={key} className="edges" data-testid={tid}>
            <legend>
              {label} ({refs.length})
            </legend>
            <p className="muted small">{t("Click edges in the view to add or remove them.")}</p>
            {refs.length === 0 && <p className="muted small">{t("No edge selected")}</p>}
            <ul className="chips">
              {refs.map((r) => (
                <li key={r.name} className="chip" data-testid="edge-chip" title={r.name}>
                  <span>{prettyName(r.name, doc)}</span>
                  <button
                    aria-label={t("Remove")}
                    onClick={() => c.setInput(node!.id, key, refs.filter((x) => x.name !== r.name) as unknown as InputValue)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </fieldset>
        );
      }
    }
  };

  return (
    <aside className="props" aria-label="Properties" data-testid="properties">
      {node && def ? (
        <>
          <label className="field">
            <span className="field-label">{t("Name")}</span>
            <input defaultValue={node.name} key={node.id + node.name} data-testid="feature-name" onBlur={(e) => e.currentTarget.value !== node.name && c.rename(node.id, e.currentTarget.value)} />
          </label>
          <p className="muted small">{t(`feature.${node.type}`, def.label)}</p>
          {status?.state === "error" && (
            <p className="error" role="alert" data-testid="feature-error">
              {status.message}
            </p>
          )}
          {Object.entries(def.inputs).map(([k, spec]) => field(k, spec))}
        </>
      ) : node ? (
        <p className="error" role="alert">{statuses[node.id]?.message}</p>
      ) : (
        <>
          <h2>{t("Document")}</h2>
          <label className="field">
            <span className="field-label">{t("Name")}</span>
            <input defaultValue={doc.name} key={doc.name} data-testid="doc-name" onBlur={(e) => e.currentTarget.value !== doc.name && c.setName(e.currentTarget.value)} />
          </label>
          <label className="field">
            <span className="field-label">{t("Length unit")}</span>
            <select value={units.length} data-testid="unit-length" onChange={(e) => c.setUnits({ ...units, length: e.currentTarget.value as DocumentUnits["length"] })}>
              <option value="mm">mm</option>
              <option value="cm">cm</option>
              <option value="m">m</option>
              <option value="in">in</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">{t("Angle unit")}</span>
            <select value={units.angle} onChange={(e) => c.setUnits({ ...units, angle: e.currentTarget.value as DocumentUnits["angle"] })}>
              <option value="deg">deg</option>
              <option value="rad">rad</option>
            </select>
          </label>
        </>
      )}
      <h3>{t("Mass properties")}</h3>
      {mass && summary ? (
        <dl data-testid="mass">
          <dt>{t("Volume")}</dt>
          <dd data-testid="volume">{formatQuantity(mass.volume, { L: 3, A: 0 }, units)}</dd>
          <dt>{t("Area")}</dt>
          <dd>{formatQuantity(mass.area, { L: 2, A: 0 }, units)}</dd>
          <dt>{t("Mass")} (Al {DEFAULT_DENSITY} kg/m³)</dt>
          <dd>{(mass.mass * 1000).toFixed(1)} g</dd>
          <dt>{t("Centre of mass")}</dt>
          <dd>{mass.centreOfMass.map((v) => formatQuantity(v, LENGTH, units, 2).replace(/ \w+$/, "")).join(", ")}</dd>
          <dt>{t("Faces")} / {t("Edges")}</dt>
          <dd data-testid="topology">{summary.faces} / {summary.edges}</dd>
        </dl>
      ) : (
        <p className="muted">—</p>
      )}
    </aside>
  );
}
