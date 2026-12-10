import { useStore } from "zustand";
import type { PartSession } from "../session.js";
import type { AppStore, BoxParams } from "../store.js";

const FIELDS: Array<[keyof BoxParams, string]> = [
  ["width", "Width (X)"],
  ["depth", "Depth (Y)"],
  ["height", "Height (Z)"],
];

const fmt = (v: number, digits = 3) => v.toLocaleString("en", { maximumFractionDigits: digits });

export function PropertyPanel({ session, store }: { session: PartSession; store: AppStore }) {
  const params = useStore(store, (s) => s.params);
  const mass = useStore(store, (s) => s.mass);
  const error = useStore(store, (s) => s.rebuildError);

  return (
    <aside className="props" aria-label="Properties">
      <h2>Box1</h2>
      {FIELDS.map(([key, label]) => (
        <label key={key}>
          <span>{label}</span>
          <input
            type="number"
            step="1"
            value={params[key]}
            data-testid={`param-${key}`}
            onChange={(e) => {
              const v = e.currentTarget.valueAsNumber;
              if (Number.isFinite(v)) session.setParams({ [key]: v });
            }}
          />
          <span className="unit">mm</span>
        </label>
      ))}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <h3>Mass properties</h3>
      {mass ? (
        <dl data-testid="mass">
          <dt>Volume</dt>
          <dd data-testid="volume">{fmt(mass.volume * 1e9)} mm³</dd>
          <dt>Area</dt>
          <dd>{fmt(mass.area * 1e6)} mm²</dd>
          <dt>Mass (Al, 2700 kg/m³)</dt>
          <dd>{fmt(mass.mass * 1e3)} g</dd>
          <dt>Centre of mass</dt>
          <dd>{mass.centreOfMass.map((c) => fmt(c * 1e3)).join(", ")} mm</dd>
        </dl>
      ) : (
        <p className="muted">—</p>
      )}
    </aside>
  );
}
