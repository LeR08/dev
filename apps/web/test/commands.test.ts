import { describe, expect, it } from "vitest";
import { createDefaultRegistry } from "@forgecad/features";
import { searchCommands, type Command } from "../src/commands.js";
import { FRENCH } from "../src/i18n.js";

const registry = createDefaultRegistry();
const commands: Command[] = [
  ...registry.all().map((def) => ({ id: def.type, label: def.label, keywords: def.keywords ?? [], feature: def })),
  { id: "save", label: "Save", keywords: ["enregistrer"] },
  { id: "stl", label: "Export STL", keywords: ["stl", "print", "imprimer"] },
];

describe("command bar search", () => {
  it("UI-04 finds a feature by name, synonym or French word", () => {
    expect(searchCommands("cylinder", commands)[0]!.command.id).toBe("cylinder");
    expect(searchCommands("pin", commands)[0]!.command.id).toBe("cylinder");
    expect(searchCommands("cylindre", commands)[0]!.command.id).toBe("cylinder");
    expect(searchCommands("boîte", commands)[0]!.command.id).toBe("box");
    expect(searchCommands("boite", commands)[0]!.command.id).toBe("box"); // accents optional
    expect(searchCommands("cyl", commands)[0]!.command.id).toBe("cylinder");
    expect(searchCommands("imprimer", commands)[0]!.command.id).toBe("stl");
  });

  it("UI-04 pre-fills length inputs and the operation from the query", () => {
    const [m] = searchCommands("cylinder 12 cut", commands);
    expect(m!.inputs).toEqual({ diameter: "12", operation: "cut" });
    const [b] = searchCommands("box 30 20 10mm", commands);
    expect(b!.inputs).toEqual({ width: "30", depth: "20", height: "10 mm" });
    const [t] = searchCommands("trou 8,5", commands);
    expect(t!.command.id).toBe("cylinder");
    expect(t!.inputs).toEqual({ diameter: "8.5", operation: "cut" });
  });

  it("UI-04 operation words alone do not pick a command; nonsense finds nothing", () => {
    expect(searchCommands("xyzzy", commands)).toEqual([]);
    expect(searchCommands("cut", commands)).toEqual([]);
  });
});

describe("translations", () => {
  it("UI-06 every feature and input has a French label", () => {
    for (const def of registry.all()) {
      expect(FRENCH[`feature.${def.type}`], def.type).toBeTruthy();
      for (const key of Object.keys(def.inputs)) {
        const ok = FRENCH[`input.${def.type}.${key}`] ?? FRENCH[`input.*.${key}`];
        expect(ok, `${def.type}.${key}`).toBeTruthy();
      }
    }
  });
});
