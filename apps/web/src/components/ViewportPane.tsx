import { useEffect, useRef } from "react";
import { DARK_THEME, LIGHT_THEME, Viewport } from "@forgecad/viewer";
import type { PartController } from "../controller.js";
import { useApp } from "../hooks.js";

export function ViewportPane({ c }: { c: PartController }) {
  const host = useRef<HTMLDivElement>(null);
  const vpRef = useRef<Viewport | null>(null);
  const theme = useApp(c, (s) => s.theme);

  useEffect(() => {
    const vp = new Viewport(host.current!, c.store.getState().theme === "dark" ? DARK_THEME : LIGHT_THEME);
    vpRef.current = vp;
    c.attachViewport(vp);
    return () => {
      c.attachViewport(null);
      vp.dispose();
      vpRef.current = null;
    };
  }, [c]);

  useEffect(() => {
    vpRef.current?.setTheme(theme === "dark" ? DARK_THEME : LIGHT_THEME);
  }, [theme]);

  return <main className="viewport" ref={host} data-testid="viewport" aria-label="3D viewport" />;
}
