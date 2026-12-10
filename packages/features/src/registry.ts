import { boxFeature } from "./defs/box.js";
import { chamferFeature } from "./defs/chamfer.js";
import { filletFeature } from "./defs/fillet.js";
import { cylinderFeature } from "./defs/cylinder.js";
import { linearPatternFeature } from "./defs/linear-pattern.js";
import { sphereFeature } from "./defs/sphere.js";
import type { AnyFeatureDefinition } from "./types.js";

/** Feature plugins by type. Plugins register here; the document only stores type names. */
export class FeatureRegistry {
  private readonly defs = new Map<string, AnyFeatureDefinition>();

  register(def: AnyFeatureDefinition): this {
    if (this.defs.has(def.type)) throw new Error(`Feature type "${def.type}" is already registered`);
    this.defs.set(def.type, def);
    return this;
  }

  get(type: string): AnyFeatureDefinition | undefined {
    return this.defs.get(type);
  }

  all(): AnyFeatureDefinition[] {
    return [...this.defs.values()];
  }
}

export function createDefaultRegistry(): FeatureRegistry {
  return new FeatureRegistry()
    .register(boxFeature as unknown as AnyFeatureDefinition)
    .register(cylinderFeature as unknown as AnyFeatureDefinition)
    .register(sphereFeature as unknown as AnyFeatureDefinition)
    .register(linearPatternFeature as unknown as AnyFeatureDefinition)
    .register(filletFeature as unknown as AnyFeatureDefinition)
    .register(chamferFeature as unknown as AnyFeatureDefinition);
}
