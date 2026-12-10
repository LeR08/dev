import type { PartController } from "../controller.js";
import { useApp, useLang } from "../hooks.js";
import { t } from "../i18n.js";

export function StatusBar({ c }: { c: PartController }) {
  useLang(c);
  const s = useApp(c, (x) => x);
  const kernel =
    s.kernel === "ready"
      ? `${t("Kernel ready")} (${Math.round(s.kernelLoadMs ?? 0)} ms)`
      : s.kernel === "loading"
        ? t("Loading kernel…")
        : `${t("Kernel error")}: ${s.kernelError}`;
  return (
    <footer className="status" data-testid="status" data-kernel={s.kernel} data-rebuilding={s.rebuilding}>
      <span>{t("Units")}: {s.doc.units.length}</span>
      <span data-testid="kernel-status">{kernel}</span>
      <span data-testid="rebuild-time">
        {s.rebuilding ? t("Rebuilding…") : `${t("Rebuild")}: ${s.rebuildMs == null ? "—" : `${s.rebuildMs.toFixed(0)} ms`}`}
      </span>
      {s.errors > 0 && <span className="error" data-testid="error-count">⚠ {s.errors} {t("errors")}</span>}
      <span>{t("Triangles")}: {s.triangles}</span>
      <span>DOF: —</span>
      <span className="spacer" />
      <span>{s.dirty ? "●" : ""} {s.fileName ?? s.doc.name}</span>
    </footer>
  );
}
