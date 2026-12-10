import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import KernelWorker from "@forgecad/kernel/worker?worker";
import { KernelClient, type Endpoint } from "@forgecad/kernel";
import { App } from "./App.js";
import { PartController } from "./controller.js";
import { setLang } from "./i18n.js";
import { createAppStore } from "./store.js";
import "./styles.css";

const store = createAppStore();
setLang(store.getState().lang);
const client = new KernelClient(new KernelWorker() as unknown as Endpoint);
const controller = new PartController(client, store);
void controller.start();

// Read-only hook for end-to-end tests and debugging in the console.
(globalThis as unknown as { __forgecad: unknown }).__forgecad = { store, controller };

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App c={controller} />
  </StrictMode>,
);
