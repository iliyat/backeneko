import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { GraphQLObjectType } from "graphql";
import { generateWorkspace } from "../../src/workspace/generate.ts";
import {
  interceptFieldTemplate,
  interceptOperationTemplate,
  isNamedTarget,
  listCandidates,
  listKinds,
  loadWorkspaceSchema,
  parseSpecs,
  scaffold,
  type ScaffoldTarget,
} from "../../src/workspace/scaffold.ts";

const SDL = `
type Query {
  user(id: ID!, role: Role = VIEWER, limit: Int): User
  users: [User!]!
  health: String!
}

type Mutation {
  createUser(input: CreateUserInput!): User!
}

type Subscription {
  userChanged: User!
}

type User {
  id: ID!
  name: String!
  role: Role!
  posts: [Post!]!
}

type Post {
  id: ID!
  title: String!
  author: User
}

enum Role {
  ADMIN
  VIEWER
}

input CreateUserInput {
  name: String!
  email: String
}
`;

const SDL_WITHOUT_SUBSCRIPTION = SDL.replace(/type Subscription \{[\s\S]*?\}\n/, "");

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

async function read(...segments: string[]): Promise<string> {
  return readFile(workspace(...segments), "utf8");
}

function target(kind: ScaffoldTarget["kind"], name: string): ScaffoldTarget {
  return { kind, name };
}

async function create(
  what: "override" | "intercept",
  targets: ScaffoldTarget[],
  force = false,
): ReturnType<typeof scaffold> {
  return scaffold({ dir, what, targets, force });
}

describe("parseSpecs", () => {
  test("parses kind/name targets with singular aliases", () => {
    expect(parseSpecs("override", ["entity/User", "Query/user", "mutations/createUser"])).toEqual([
      { kind: "entities", name: "User" },
      { kind: "queries", name: "user" },
      { kind: "mutations", name: "createUser" },
    ]);
    expect(parseSpecs("intercept", ["operations/GetUser"])).toEqual([
      { kind: "operations", name: "GetUser" },
    ]);
  });

  test("leaves the name open for a bare kind", () => {
    const [spec] = parseSpecs("override", ["entities"]);

    expect(spec).toEqual({ kind: "entities", name: null });
    expect(isNamedTarget(spec!)).toBe(false);
    expect(isNamedTarget(parseSpecs("override", ["entities/User"])[0]!)).toBe(true);
  });

  test("rejects a target that is not kind/name", () => {
    expect(() => parseSpecs("override", ["User"])).toThrow('expected <kind>/<name>, got "User"');
    expect(() => parseSpecs("override", ["entities/User/extra"])).toThrow(
      'expected <kind>/<name>, got "entities/User/extra"',
    );
    expect(() => parseSpecs("override", ["types/User"])).toThrow('expected <kind>/<name>, got "types/User"');
  });

  test("rejects kinds the what does not support", () => {
    expect(() => parseSpecs("override", ["operations/GetUser"])).toThrow(
      'override supports entities, queries, mutations and subscriptions; got "operations"',
    );
    expect(() => parseSpecs("intercept", ["entities/User"])).toThrow(
      'intercept supports queries, mutations and operations; got "entities"',
    );
    expect(() => parseSpecs("intercept", ["subscription/userChanged"])).toThrow(
      "intercept/subscriptions is not supported yet",
    );
  });
});

describe("scaffold: override", () => {
  test("copies the generated entity and resolver byte for byte", async () => {
    const result = await create("override", [target("entities", "User"), target("queries", "user")]);

    expect(result).toEqual({
      created: ["override/entities/User.ts", "override/queries/user.ts"],
      skipped: [],
    });
    expect(await read("override", "entities", "User.ts")).toBe(await read("generated", "entities", "User.ts"));
    expect(await read("override", "queries", "user.ts")).toBe(await read("generated", "queries", "user.ts"));
  });

  test("resolves names without regard to case", async () => {
    const result = await create("override", [target("entities", "user"), target("queries", "USER")]);

    expect(result.created).toEqual(["override/entities/User.ts", "override/queries/user.ts"]);
  });

  test("copies a subscription resolver", async () => {
    const result = await create("override", [target("subscriptions", "userChanged")]);

    expect(result.created).toEqual(["override/subscriptions/userChanged.ts"]);
    expect(await read("override", "subscriptions", "userChanged.ts")).toBe(
      await read("generated", "subscriptions", "userChanged.ts"),
    );
  });

  test("keeps an existing file unless forced", async () => {
    await create("override", [target("entities", "User")]);
    await writeFile(workspace("override", "entities", "User.ts"), "export default { id: 'mine' };\n");

    const kept = await create("override", [target("entities", "User")]);
    expect(kept).toEqual({ created: [], skipped: ["override/entities/User.ts"] });
    expect(await read("override", "entities", "User.ts")).toBe("export default { id: 'mine' };\n");

    const forced = await create("override", [target("entities", "User")], true);
    expect(forced.created).toEqual(["override/entities/User.ts"]);
    expect(await read("override", "entities", "User.ts")).toBe(await read("generated", "entities", "User.ts"));
  });

  test("recognises an existing file by any module extension", async () => {
    await mkdir(workspace("override", "entities"), { recursive: true });
    await writeFile(workspace("override", "entities", "User.js"), "export default {};\n");

    const result = await create("override", [target("entities", "User")]);

    expect(result.skipped).toEqual(["override/entities/User.ts"]);
    expect(existsSync(workspace("override", "entities", "User.ts"))).toBe(false);
  });

  test("writes the same target only once", async () => {
    const result = await create("override", [target("entities", "User"), target("entities", "user")]);

    expect(result.created).toEqual(["override/entities/User.ts"]);
  });

  test("resolves every target before writing anything", async () => {
    await expect(
      create("override", [target("entities", "User"), target("entities", "Nope")]),
    ).rejects.toThrow('unknown entity "Nope"');
    expect(existsSync(workspace("override"))).toBe(false);
  });

  test("suggests names for an unknown target", async () => {
    await expect(create("override", [target("entities", "ost")])).rejects.toThrow(
      'unknown entity "ost" — did you mean Post?',
    );
    await expect(create("override", [target("queries", "ser")])).rejects.toThrow(
      'unknown query "ser" — did you mean user, users?',
    );
    await expect(create("override", [target("entities", "zzz")])).rejects.toThrow(
      'unknown entity "zzz"',
    );
  });

  test("explains a kind the schema cannot fill", async () => {
    const empty = await mkdtemp(path.join(os.tmpdir(), "backeneko-"));
    try {
      await generateWorkspace({ targetDir: empty, sdl: SDL_WITHOUT_SUBSCRIPTION });

      await expect(
        scaffold({ dir: empty, what: "override", targets: [target("subscriptions", "x")], force: false }),
      ).rejects.toThrow("the schema has no Subscription type");
      expect(existsSync(path.join(empty, "generated", "subscriptions"))).toBe(false);
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });

  test("needs a workspace with a schema", async () => {
    await expect(
      scaffold({
        dir: "missing-workspace",
        what: "override",
        targets: [target("entities", "User")],
        force: false,
      }),
    ).rejects.toThrow(
      "no workspace found at missing-workspace — run backeneko serve --source=<schema-directory> first",
    );
  });

  test("needs the generated file to copy from", async () => {
    await rm(workspace("generated", "entities", "User.ts"));

    await expect(create("override", [target("entities", "User")])).rejects.toThrow(
      'no generated file for entity "User" — regenerate the workspace with backeneko serve --source=<schema-directory>',
    );
    expect(existsSync(workspace("override"))).toBe(false);
  });
});

describe("scaffold: intercept", () => {
  test("types the skeleton from the field arguments and return type", async () => {
    const result = await create("intercept", [target("queries", "user")]);

    expect(result.created).toEqual(["intercept/queries/user.ts"]);
    expect(await read("intercept", "queries", "user.ts")).toBe(
      [
        "/**",
        " * Interceptor for Query.user.",
        " * before(payload, ctx) rewrites the outgoing payload, after(result, ctx) the response;",
        " * export match(ctx) to skip both hooks for a request.",
        " */",
        "type Variables = {",
        "  id: string;",
        "  role?: Backeneko.Schema.Role | null;",
        "  limit?: number | null;",
        "};",
        "type Context = Backeneko.Intercept.Context<Variables>;",
        "type Result = Backeneko.Intercept.Result<{ user: Backeneko.Schema.User | null }>;",
        "",
        "export function before(",
        "  payload: Backeneko.Proxy.Payload<Variables>,",
        "  _ctx: Context,",
        "): Backeneko.Proxy.Payload<Variables> {",
        "  return payload;",
        "}",
        "",
        "export function after(result: Result, _ctx: Context): Result {",
        "  return result;",
        "}",
        "",
      ].join("\n"),
    );
  });

  test("keeps a field without arguments loosely typed", async () => {
    const query = (await loadWorkspaceSchema(dir)).getType("Query") as GraphQLObjectType;
    const content = interceptFieldTemplate("Query", query.getFields()["users"]!);

    expect(content).not.toContain("type Variables");
    expect(content).toContain("type Context = Backeneko.Intercept.Context;");
    expect(content).toContain(
      "type Result = Backeneko.Intercept.Result<{ users: Backeneko.Schema.User[] }>;",
    );
    expect(content).toContain("payload: Backeneko.Proxy.Payload,");
  });

  test("refers input types and mutations to the schema namespace", async () => {
    await create("intercept", [target("mutations", "createUser")]);
    const content = await read("intercept", "mutations", "createUser.ts");

    expect(content).toContain(" * Interceptor for Mutation.createUser.");
    expect(content).toContain("  input: Backeneko.Schema.CreateUserInput;");
  });

  test("adds mode to an operation skeleton", async () => {
    const result = await create("intercept", [target("operations", "default")]);

    expect(result.created).toEqual(["intercept/operations/default.ts"]);
    expect(await read("intercept", "operations", "default.ts")).toBe(interceptOperationTemplate("default"));
    expect(await read("intercept", "operations", "default.ts")).toContain(
      'export const mode: Backeneko.Intercept.Mode = "auto";',
    );
  });

  test("rejects an invalid operation name", async () => {
    await expect(create("intercept", [target("operations", "Get User")])).rejects.toThrow(
      'invalid operation name "Get User"',
    );
  });

  test("rejects a kind intercept does not support", async () => {
    await expect(create("intercept", [target("subscriptions", "userChanged")])).rejects.toThrow(
      "intercept/subscriptions is not supported yet",
    );
    expect(existsSync(workspace("intercept"))).toBe(false);
  });

  test("keeps an existing interceptor unless forced", async () => {
    await create("intercept", [target("queries", "user")]);
    await writeFile(workspace("intercept", "queries", "user.ts"), "export const mode = 'local';\n");

    const kept = await create("intercept", [target("queries", "user")]);
    expect(kept.skipped).toEqual(["intercept/queries/user.ts"]);
    expect(await read("intercept", "queries", "user.ts")).toBe("export const mode = 'local';\n");

    const forced = await create("intercept", [target("queries", "user")], true);
    expect(forced.created).toEqual(["intercept/queries/user.ts"]);
    expect(await read("intercept", "queries", "user.ts")).toContain("export function before(");
  });

  test("generated files compile with the workspace types", async () => {
    await create("override", [target("entities", "User")]);
    await create("intercept", [
      target("queries", "user"),
      target("queries", "users"),
      target("mutations", "createUser"),
      target("operations", "GetUser"),
    ]);

    const tsc = path.join(import.meta.dir, "..", "..", "node_modules", ".bin", "tsc");
    const build = Bun.spawnSync([tsc, "--noEmit", "-p", dir], {
      stdout: "pipe",
      stderr: "pipe",
    });

    expect(build.stderr.toString()).toBe("");
    expect(build.exitCode).toBe(0);
  });
});

describe("listing", () => {
  test("offers the schema's names and marks the taken ones", async () => {
    await create("override", [target("entities", "User")]);
    const schema = await loadWorkspaceSchema(dir);

    expect(await listCandidates(dir, "override", "entities", schema)).toEqual([
      { name: "Post", exists: false },
      { name: "User", exists: true },
    ]);
    expect(await listCandidates(dir, "override", "queries", schema)).toEqual([
      { name: "health", exists: false },
      { name: "user", exists: false },
      { name: "users", exists: false },
    ]);
  });

  test("lists override kinds with counts, leaving out what the schema lacks", async () => {
    await create("override", [target("entities", "User")]);

    expect(await listKinds(dir, "override", await loadWorkspaceSchema(dir))).toEqual([
      { kind: "entities", count: 2 },
      { kind: "queries", count: 3 },
      { kind: "mutations", count: 1 },
      { kind: "subscriptions", count: 1 },
    ]);

    const empty = await mkdtemp(path.join(os.tmpdir(), "backeneko-"));
    try {
      await generateWorkspace({ targetDir: empty, sdl: SDL_WITHOUT_SUBSCRIPTION });

      const kinds = await listKinds(empty, "override", await loadWorkspaceSchema(empty));
      expect(kinds.map((choice) => choice.kind)).toEqual(["entities", "queries", "mutations"]);
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });

  test("lists intercept kinds and always offers operations", async () => {
    const kinds = await listKinds(dir, "intercept", await loadWorkspaceSchema(dir));

    expect(kinds).toEqual([
      { kind: "queries", count: 3 },
      { kind: "mutations", count: 1 },
      { kind: "operations", count: null },
    ]);
  });
});
