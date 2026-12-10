import type { PartController } from "../controller.js";
import { useApp, useLang } from "../hooks.js";
import { t } from "../i18n.js";
import { FeatureTree } from "./FeatureTree.js";
import { ParametersPanel } from "./ParametersPanel.js";

export function LeftPanel({ c }: { c: PartController }) {
  useLang(c);
  const tab = useApp(c, (s) => s.leftTab);
  return (
    <aside className="left" aria-label="Model">
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "features"} onClick={() => c.store.setState({ leftTab: "features" })} data-testid="tab-features">{t("Features")}</button>
        <button role="tab" aria-selected={tab === "parameters"} onClick={() => c.store.setState({ leftTab: "parameters" })} data-testid="tab-parameters">{t("Parameters")}</button>
      </div>
      {tab === "features" ? <FeatureTree c={c} /> : <ParametersPanel c={c} />}
    </aside>
  );
}
