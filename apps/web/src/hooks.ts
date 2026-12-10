import { useStore } from "zustand";
import type { PartController } from "./controller.js";
import type { AppState } from "./store.js";

export function useApp<T>(c: PartController, sel: (s: AppState) => T): T {
  return useStore(c.store, sel);
}

/** Re-render on language change. */
export function useLang(c: PartController): void {
  useStore(c.store, (s) => s.lang);
}

export function download(bytes: Uint8Array, fileName: string, mime = "application/octet-stream"): void {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Open a file picker and resolve with the file's bytes (null if cancelled). */
export function pickFile(accept: string): Promise<{ bytes: Uint8Array; name: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.dataset.testid = "file-input";
    input.style.display = "none";
    input.onchange = async () => {
      const f = input.files?.[0];
      input.remove();
      resolve(f ? { bytes: new Uint8Array(await f.arrayBuffer()), name: f.name } : null);
    };
    document.body.appendChild(input);
    input.click();
  });
}
