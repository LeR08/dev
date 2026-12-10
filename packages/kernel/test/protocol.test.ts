import { MessageChannel } from "node:worker_threads";
import { afterEach, describe, expect, it } from "vitest";
import { attachKernelHost, KernelClient, KernelError, type Endpoint, type GeometryKernel } from "../src/index.js";
import { newKernel } from "./helpers.js";

/** Adapt a Node MessagePort to the DOM-style Endpoint used by the protocol. */
function endpoint(port: import("node:worker_threads").MessagePort): Endpoint {
  const map = new Map<(ev: MessageEvent) => void, (data: unknown) => void>();
  return {
    postMessage: (m, transfer) => port.postMessage(m, transfer as never),
    addEventListener: (_t, l) => {
      const w = (data: unknown) => l({ data } as MessageEvent);
      map.set(l, w);
      port.on("message", w);
    },
    removeEventListener: (_t, l) => {
      const w = map.get(l);
      if (w) port.off("message", w);
    },
  };
}

const open: Array<{ close(): void }> = [];
afterEach(() => open.splice(0).forEach((p) => p.close()));

function connect(createKernel: () => Promise<GeometryKernel>) {
  const { port1, port2 } = new MessageChannel();
  open.push(port1, port2);
  attachKernelHost(endpoint(port2), createKernel);
  return new KernelClient(endpoint(port1));
}

describe("kernel worker protocol", () => {
  it("KRN-08 queues requests sent before the kernel is ready and answers them in order", async () => {
    const client = connect(newKernel);
    const early = client.call("makeBox", 0.01, 0.01, 0.01); // sent before ready
    const ready = await client.ready();
    expect(ready.ok).toBe(true);
    const box = await early;
    expect(box.faces).toBe(6);
    const mp = await client.call("massProperties", box.id, 1000);
    expect(mp.volume).toBeCloseTo(1e-6, 12);
  });

  it("KRN-08 transfers mesh buffers as typed arrays", async () => {
    const client = connect(newKernel);
    await client.ready();
    const box = await client.call("makeBox", 0.01, 0.02, 0.03);
    const mesh = await client.call("tessellate", box.id, "coarse");
    expect(mesh.positions).toBeInstanceOf(Float32Array);
    expect(mesh.indices).toBeInstanceOf(Uint32Array);
    expect(mesh.indices.length).toBeGreaterThanOrEqual(36);
  });

  it("KRN-08 reports kernel errors as rejected promises without killing the worker", async () => {
    const client = connect(newKernel);
    await client.ready();
    await expect(client.call("makeBox", -1, 1, 1)).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    await expect(client.call("summary", "nope" as never)).rejects.toBeInstanceOf(KernelError);
    await expect(client.call("liveShapes")).resolves.toBe(0);
  });

  it("KRN-08 reports per-call timings", async () => {
    const client = connect(newKernel);
    await client.ready();
    const seen: string[] = [];
    client.onStats((s) => {
      expect(s.roundTripMs).toBeGreaterThanOrEqual(s.kernelMs - 1);
      seen.push(s.op);
    });
    await client.call("info");
    expect(seen).toEqual(["info"]);
  });

  it("KRN-08 surfaces a kernel load failure to the caller", async () => {
    const client = connect(() => Promise.reject(new Error("wasm missing")));
    await expect(client.ready()).rejects.toThrow(/wasm missing/);
    await expect(client.call("info")).rejects.toMatchObject({ code: "NOT_READY" });
  });
});
