import { useEffect } from "react";
import type { PartController } from "../controller.js";
import { useApp } from "../hooks.js";

export function Notice({ c }: { c: PartController }) {
  const notice = useApp(c, (s) => s.notice);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => c.store.setState({ notice: null }), notice.kind === "error" ? 8000 : 3000);
    return () => clearTimeout(id);
  }, [notice, c]);
  if (!notice) return null;
  return (
    <div className={`notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"} data-testid="notice" onClick={() => c.store.setState({ notice: null })}>
      {notice.text}
    </div>
  );
}
