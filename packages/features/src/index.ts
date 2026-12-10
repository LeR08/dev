export * from "./types.js";
export * from "./resolve.js";
export { OPERATION, combine } from "./combine.js";
export { FeatureRegistry, createDefaultRegistry } from "./registry.js";
export { RebuildEngine, type FeatureState, type FeatureStatus, type RebuildResult } from "./rebuild.js";
export { boxFeature } from "./defs/box.js";
export { cylinderFeature } from "./defs/cylinder.js";
export { sphereFeature } from "./defs/sphere.js";
export { linearPatternFeature } from "./defs/linear-pattern.js";
