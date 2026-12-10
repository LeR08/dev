import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import KernelWorker from "@forgecad/kernel/worker?worker";
import { App } from "./App.js";
import { PartSession } from "./session.js";
import { appStore } from "./store.js";
import "./styles.css";

const session = PartSession.inWorker(appStore, new KernelWorker());
void session.start();

// Read-only hook for end-to-end tests and debugging in the console.
(globalThis as unknown as { __forgecad: unknown }).__forgecad = { store: appStore, session };

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App session={session} store={appStore} />
  </StrictMode>,
);
