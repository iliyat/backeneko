import path from "node:path";
import { CANCEL_SYMBOL, isCancel } from "@clack/prompts";
import * as clack from "@clack/prompts";
import type { GraphQLSchema } from "graphql";
import { displayPath } from "./log.ts";
import {
  emptyKindError,
  isOperationName,
  kindLabel,
  listCandidates,
  listKinds,
  loadWorkspaceSchema,
  scaffold,
  type ScaffoldCandidate,
  type ScaffoldKind,
  type ScaffoldKindChoice,
  type ScaffoldResult,
  type ScaffoldSpec,
  type ScaffoldTarget,
  type ScaffoldWhat,
} from "./workspace/scaffold.ts";

// The interactive flow talks to the user only through this interface, so a
// scripted one can drive it without a terminal. A prompt answers null when the
// user cancelled.
export interface GeneratePrompts {
  what(): Promise<ScaffoldWhat | null>;
  kind(what: ScaffoldWhat, kinds: readonly ScaffoldKindChoice[]): Promise<ScaffoldKind | null>;
  name(kind: ScaffoldKind, candidates: readonly ScaffoldCandidate[]): Promise<string | null>;
  operationName(): Promise<string | null>;
  again(message: string): Promise<boolean | null>;
  report(result: ScaffoldResult, dir: string): void;
  cancelled(): void;
  finished(): void;
}

// Fills in what the command line left out: `what`, then the kind, then as many
// names as the user keeps adding, and starts over while they choose to.
export async function runInteractive(options: {
  dir: string;
  what: ScaffoldWhat | null;
  specs: readonly ScaffoldSpec[];
  force: boolean;
  prompts: GeneratePrompts;
}): Promise<void> {
  const { dir, prompts } = options;
  const schema = await loadWorkspaceSchema(dir);
  let what = options.what;
  let preset = options.specs[0] ?? null;

  for (;;) {
    what ??= await prompts.what();
    if (what === null) return prompts.cancelled();

    const kind = preset?.kind ?? (await prompts.kind(what, await listKinds(dir, what, schema)));
    preset = null;
    if (kind === null) return prompts.cancelled();

    const targets = await pickTargets(dir, what, kind, schema, prompts);
    if (targets === null) return prompts.cancelled();
    if (targets.length > 0) {
      prompts.report(await scaffold({ dir, what, targets, force: options.force, schema }), dir);
    }

    const again = await prompts.again("Create another?");
    if (again !== true) return again === null ? prompts.cancelled() : prompts.finished();
    what = null;
  }
}

async function pickTargets(
  dir: string,
  what: ScaffoldWhat,
  kind: ScaffoldKind,
  schema: GraphQLSchema,
  prompts: GeneratePrompts,
): Promise<ScaffoldTarget[] | null> {
  if (kind === "operations") {
    const name = await prompts.operationName();
    return name === null ? null : [{ kind, name }];
  }

  const candidates = await listCandidates(dir, what, kind, schema);
  if (candidates.length === 0) throw emptyKindError(kind);
  const targets: ScaffoldTarget[] = [];
  for (;;) {
    const name = await prompts.name(kind, candidates);
    if (name === null) return null;
    if (!candidates.some((candidate) => candidate.name === name)) continue;
    if (!targets.some((target) => target.name === name)) targets.push({ kind, name });
    const again = await prompts.again("Add another?");
    if (again !== true) return again === null ? null : targets;
  }
}

function picked<T>(value: T | typeof CANCEL_SYMBOL): T | null {
  return isCancel(value) ? null : (value as T);
}

export const clackPrompts: GeneratePrompts = {
  async what() {
    return picked(
      await clack.select({
        message: "What do you want to create?",
        options: [
          {
            value: "override",
            label: "override",
            hint: "a mock or resolver that replaces the generated file",
          },
          {
            value: "intercept",
            label: "intercept",
            hint: "before/after hooks around a request",
          },
        ],
      }),
    );
  },

  async kind(_what, kinds) {
    return picked(
      await clack.select({
        message: "Of what kind?",
        options: kinds.map((choice) => ({
          value: choice.kind,
          label: choice.kind,
          hint: choice.count === null ? "named after the operation" : `${choice.count} available`,
        })),
      }),
    );
  },

  // A searchable list rather than a multiselect: workspaces have hundreds of
  // entities and @clack/prompts only filters in `autocomplete`.
  async name(kind, candidates) {
    return picked(
      await clack.autocomplete({
        message: `Which ${kindLabel(kind)}?`,
        placeholder: "type to search",
        maxItems: 12,
        options: candidates.map((candidate) => ({
          value: candidate.name,
          label: candidate.name,
          hint: candidate.exists ? "already exists" : undefined,
        })),
      }),
    );
  },

  async operationName() {
    return picked(
      await clack.text({
        message: "Which operation? (default handles an unnamed operation)",
        placeholder: "GetUser",
        validate: (answer) =>
          answer !== undefined && isOperationName(answer) ? undefined : "expected a GraphQL name",
      }),
    );
  },

  async again(message) {
    return picked(await clack.confirm({ message }));
  },

  report(result, dir) {
    for (const file of result.created) {
      clack.log.success(`created ${displayPath(path.join(dir, file))}`);
    }
    for (const file of result.skipped) {
      clack.log.warn(
        `${displayPath(path.join(dir, file))} already exists, skipped (use --force to overwrite)`,
      );
    }
  },

  cancelled() {
    clack.cancel("Cancelled");
  },

  finished() {
    clack.outro("Done");
  },
};
