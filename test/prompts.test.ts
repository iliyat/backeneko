import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runInteractive, type GeneratePrompts } from "../src/prompts.ts";
import { generateWorkspace } from "../src/workspace/generate.ts";
import {
  parseSpecs,
  scaffold,
  type ScaffoldCandidate,
  type ScaffoldKind,
  type ScaffoldKindChoice,
  type ScaffoldResult,
  type ScaffoldTarget,
  type ScaffoldWhat,
} from "../src/workspace/scaffold.ts";

const SDL = `
type Query {
  user(id: ID!): User
  users: [User!]!
  health: String!
}

type Mutation {
  createUser(name: String!): User!
}

type User {
  id: ID!
  name: String!
  posts: [Post!]!
}

type Post {
  id: ID!
  title: String!
}
`;

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "backeneko-"));
  await generateWorkspace({ targetDir: dir, sdl: SDL });
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function workspace(...segments: string[]): string {
  return path.join(dir, ...segments);
}

// Answers prompts from a script and records what the flow asked and reported;
// a prompt without a scripted answer fails the test.
function scripted(script: {
  what?: (ScaffoldWhat | null)[];
  kind?: (ScaffoldKind | null)[];
  name?: (string | null)[];
  operationName?: (string | null)[];
  again?: (boolean | null)[];
}): { prompts: GeneratePrompts; state: State } {
  const state: State = {
    reports: [],
    kinds: [],
    names: [],
    questions: [],
    cancelled: 0,
    finished: 0,
  };
  const next = <T>(answers: T[] | undefined, prompt: string): T => {
    const answer = answers?.shift();
    if (answer === undefined) throw new Error(`unexpected prompt: ${prompt}`);
    return answer;
  };

  return {
    state,
    prompts: {
      what: async () => next(script.what, "what"),
      kind: async (_what, kinds) => {
        state.kinds.push(kinds);
        return next(script.kind, "kind");
      },
      name: async (_kind, candidates) => {
        state.names.push(candidates);
        return next(script.name, "name");
      },
      operationName: async () => next(script.operationName, "operationName"),
      again: async (message) => {
        state.questions.push(message);
        return next(script.again, `again(${message})`);
      },
      report: (result) => {
        state.reports.push(result);
      },
      cancelled: () => {
        state.cancelled += 1;
      },
      finished: () => {
        state.finished += 1;
      },
    },
  };
}

interface State {
  reports: ScaffoldResult[];
  kinds: Array<ReadonlyArray<ScaffoldKindChoice>>;
  names: Array<ReadonlyArray<ScaffoldCandidate>>;
  questions: string[];
  cancelled: number;
  finished: number;
}

function flow(prompts: GeneratePrompts, options: { what: ScaffoldWhat; specs: string[]; force?: boolean }) {
  return runInteractive({
    dir,
    what: options.what,
    specs: parseSpecs(options.what, options.specs),
    force: options.force ?? false,
    prompts,
  });
}

describe("runInteractive", () => {
  test("asks for everything the command line left out and creates the pick", async () => {
    const { prompts, state } = scripted({
      what: ["override"],
      kind: ["entities"],
      name: ["User"],
      again: [false, false],
    });

    await runInteractive({ dir, what: null, specs: [], force: false, prompts });

    expect(await readFile(workspace("override", "entities", "User.ts"), "utf8")).toBe(
      await readFile(workspace("generated", "entities", "User.ts"), "utf8"),
    );
    expect(state.reports).toEqual([{ created: ["override/entities/User.ts"], skipped: [] }]);
    expect(state.finished).toBe(1);
    expect(state.cancelled).toBe(0);
  });

  test("offers the kinds the schema can fill", async () => {
    const { prompts, state } = scripted({
      what: ["override"],
      kind: ["entities"],
      name: ["User"],
      again: [false, false],
    });

    await runInteractive({ dir, what: null, specs: [], force: false, prompts });

    expect(state.kinds[0]).toEqual([
      { kind: "entities", count: 2 },
      { kind: "queries", count: 3 },
      { kind: "mutations", count: 1 },
    ]);
  });

  test("starts from a preset what and kind without asking for them", async () => {
    const { prompts, state } = scripted({ name: ["user"], again: [false, false] });

    await flow(prompts, { what: "intercept", specs: ["queries"] });

    expect(existsSync(workspace("intercept", "queries", "user.ts"))).toBe(true);
    expect(state.questions).toEqual(["Add another?", "Create another?"]);
  });

  test("adds several names, then starts over while asked to", async () => {
    const { prompts, state } = scripted({
      what: ["intercept"],
      kind: ["entities", "queries"],
      name: ["User", "Post", "user"],
      again: [true, false, true, false, false],
    });

    await flow(prompts, { what: "override", specs: [] });

    expect(existsSync(workspace("override", "entities", "User.ts"))).toBe(true);
    expect(existsSync(workspace("override", "entities", "Post.ts"))).toBe(true);
    expect(existsSync(workspace("intercept", "queries", "user.ts"))).toBe(true);
    expect(state.reports.map((report) => report.created)).toEqual([
      ["override/entities/User.ts", "override/entities/Post.ts"],
      ["intercept/queries/user.ts"],
    ]);
    expect(state.finished).toBe(1);
  });

  test("shows existing files as taken and leaves them alone", async () => {
    const target: ScaffoldTarget = { kind: "entities", name: "User" };
    await scaffold({ dir, what: "override", targets: [target], force: false });
    await writeFile(workspace("override", "entities", "User.ts"), "export default { id: 'mine' };\n");
    const { prompts, state } = scripted({ name: ["User"], again: [false, false] });

    await flow(prompts, { what: "override", specs: ["entities"] });

    expect(state.names[0]).toEqual([
      { name: "Post", exists: false },
      { name: "User", exists: true },
    ]);
    expect(state.reports).toEqual([{ created: [], skipped: ["override/entities/User.ts"] }]);
    expect(await readFile(workspace("override", "entities", "User.ts"), "utf8")).toBe(
      "export default { id: 'mine' };\n",
    );
  });

  test("overwrites an existing file when forced", async () => {
    await scaffold({
      dir,
      what: "override",
      targets: [{ kind: "entities", name: "User" }],
      force: false,
    });
    const { prompts, state } = scripted({ name: ["User"], again: [false, false] });

    await flow(prompts, { what: "override", specs: ["entities"], force: true });

    expect(state.reports[0]?.created).toEqual(["override/entities/User.ts"]);
    expect(await readFile(workspace("override", "entities", "User.ts"), "utf8")).toContain(
      'name: "Example"',
    );
  });

  test("writes nothing when a prompt is cancelled", async () => {
    const { prompts, state } = scripted({ name: [null] });

    await flow(prompts, { what: "override", specs: ["entities"] });

    expect(state.cancelled).toBe(1);
    expect(state.finished).toBe(0);
    expect(existsSync(workspace("override"))).toBe(false);
  });

  test("cancelling the last question keeps what was already created", async () => {
    const { prompts, state } = scripted({ name: ["User"], again: [false, null] });

    await flow(prompts, { what: "override", specs: ["entities"] });

    expect(existsSync(workspace("override", "entities", "User.ts"))).toBe(true);
    expect(state.cancelled).toBe(1);
    expect(state.finished).toBe(0);
  });

  test("asks for the name of an operation", async () => {
    const { prompts, state } = scripted({ operationName: ["GetUser"], again: [false, false] });

    await flow(prompts, { what: "intercept", specs: ["operations"] });

    expect(await readFile(workspace("intercept", "operations", "GetUser.ts"), "utf8")).toContain(
      'export const mode: Backeneko.Intercept.Mode = "auto";',
    );
    expect(state.names).toEqual([]);
  });

  test("fails for a preset kind the schema cannot fill", async () => {
    const { prompts } = scripted({});

    await expect(flow(prompts, { what: "override", specs: ["subscriptions"] })).rejects.toThrow(
      "the schema has no Subscription type",
    );
  });
});
