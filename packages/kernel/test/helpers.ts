import { createNodeKernel } from "../src/node.js";
import { occtShared } from "./shared.js";

export { createNodeKernel as newKernel };
export const occt = occtShared;
