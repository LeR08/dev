import { useEffect } from "react";
import { useStore } from "zustand";
import { FeatureTree } from "./components/FeatureTree.js";
import { PropertyPanel } from "./components/PropertyPanel.js";
import { Ribbon } from "./components/Ribbon.js";
import { StatusBar } from "./components/StatusBar.js";
import { ViewportPane } from "./components/ViewportPane.js";
import type { PartSession } from "./session.js";
import type { AppStore } from "./store.js";

export interface AppProps {
  session: PartSession;
  store: AppStore;
}

/** UI-01 layout: ribbon on top, feature tree left, viewport centre, properties right, status bar bottom. */
export function App({ session, store }: AppProps) {
  const theme = useStore(store, (s) => s.theme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <div className="app">
      <Ribbon session={session} store={store} />
      <FeatureTree store={store} />
      <ViewportPane session={session} store={store} />
      <PropertyPanel session={session} store={store} />
      <StatusBar store={store} />
    </div>
  );
}
