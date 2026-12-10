import { useEffect, useRef } from "react";
import { useStore } from "zustand";
import { DARK_THEME, LIGHT_THEME, Viewport } from "@forgecad/viewer";
import type { PartSession } from "../session.js";
import type { AppStore } from "../store.js";

export function ViewportPane({ session, store }: { session: PartSession; store: AppStore }) {
  const host = useRef<HTMLDivElement>(null);
  const vpRef = useRef<Viewport | null>(null);
  const theme = useStore(store, (s) => s.theme);

  useEffect(() => {
    const vp = new Viewport(host.current!, store.getState().theme === "dark" ? DARK_THEME : LIGHT_THEME);
    vpRef.current = vp;
    session.attachViewport(vp);
    return () => {
      session.attachViewport(null);
      vp.dispose();
      vpRef.current = null;
    };
  }, [session, store]);

  useEffect(() => {
    vpRef.current?.setTheme(theme === "dark" ? DARK_THEME : LIGHT_THEME);
  }, [theme]);

  return <main className="viewport" ref={host} data-testid="viewport" aria-label="3D viewport" />;
}
