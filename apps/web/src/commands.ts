/**
 * UI-04 command bar: plain-language search with a keyword and synonym index
 * (no LLM). "cylinder 12 cut" finds the Cylinder feature and pre-fills the
 * first length input with 12 and the operation with "cut".
 */
import type { AnyFeatureDefinition } from "@forgecad/features";

export interface Command {
  id: string;
  label: string;
  /** Extra words (synonyms, French) matched by the search. */
  keywords: readonly string[];
  /** Feature commands carry their definition so arguments can be parsed. */
  feature?: AnyFeatureDefinition;
}

export interface CommandMatch {
  command: Command;
  score: number;
  /** Pre-filled inputs parsed from the query (feature commands only). */
  inputs: Record<string, string>;
}

const OP_WORDS: Record<string, string> = {
  cut: "cut",
  remove: "cut",
  subtract: "cut",
  hole: "cut",
  pocket: "cut",
  enlever: "cut",
  enlèvement: "cut",
  trou: "cut",
  poche: "cut",
  add: "add",
  boss: "add",
  join: "add",
  ajouter: "add",
  bossage: "add",
  intersect: "intersect",
  common: "intersect",
  intersection: "intersect",
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

/** Split "M8x20" style tokens too: words and numbers (with optional unit). */
function tokens(q: string): string[] {
  return norm(q)
    .replace(/,/g, ".")
    .split(/[\s;/]+|(?<=[a-z])(?=\d)|(?<=\d)(?=x\d)/)
    .filter(Boolean);
}

export function searchCommands(query: string, commands: readonly Command[], limit = 8): CommandMatch[] {
  const toks = tokens(query);
  if (!toks.length) return commands.slice(0, limit).map((command) => ({ command, score: 0, inputs: {} }));
  const words = toks.filter((t) => !/^[\d.]/.test(t));
  const numbers = toks
    .map((t) => /^(\d+(?:\.\d+)?)(mm|cm|m|in|deg|°)?$/.exec(t.replace(/^x/, "")))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => (m[2] ? `${m[1]} ${m[2] === "°" ? "deg" : m[2]}` : m[1]!));
  const op = words.map((w) => OP_WORDS[w]).find(Boolean);

  const results: CommandMatch[] = [];
  for (const command of commands) {
    const hay = [command.label, command.id, ...command.keywords].map(norm);
    let score = 0;
    for (const w of words) {
      if (OP_WORDS[w] && !hay.some((h) => h === w)) continue; // operation words do not select commands
      if (hay.some((h) => h === w)) score += 3;
      else if (hay.some((h) => h.startsWith(w))) score += 2;
      else if (w.length > 2 && hay.some((h) => h.includes(w))) score += 1;
    }
    if (score === 0) continue;
    const inputs: Record<string, string> = {};
    if (command.feature) {
      const lengths = Object.entries(command.feature.inputs).filter(([, s]) => s.kind === "length");
      numbers.forEach((n, i) => {
        const slot = lengths[i];
        if (slot) inputs[slot[0]] = n;
      });
      if (op && "operation" in command.feature.inputs) inputs.operation = op;
    }
    results.push({ command, score, inputs });
  }
  return results.sort((a, b) => b.score - a.score || a.command.label.localeCompare(b.command.label)).slice(0, limit);
}
