import { createNodeKernel } from "../src/node.js";

/** Raw OCCT instance for tests that need it. */
export async function occtShared() {
  return ((await createNodeKernel()) as unknown as { oc: unknown }).oc;
}
