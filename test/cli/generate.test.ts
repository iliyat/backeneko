import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { generateWorkspace } from "../../src/workspace/generate.ts";

const CLI = path.join(import.meta.dir, "..", "..", "src", "cli.ts");

const SDL = `
type Query {
  users: [User!]!
}

type User {
  id: ID!
  name: String!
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

function run(...args: string[]): { code: number; stdout: string; stderr: string } {
  const child = Bun.spawnSync([process.execPath, CLI, ...args], {
    cwd: dir,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: child.exitCode, stdout: child.stdout.toString(), stderr: child.stderr.toString() };
}

describe("backeneko", () => {
  test("prints help when no subcommand is given", () => {
    const result = run();
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Usage: backeneko <command> [options]");
    expect(result.stdout).toContain("serve");
    expect(result.stdout).toContain("generate|g");
  });
});

describe("backeneko generate", () => {
  test("creates an override from the command line", async () => {
    const result = run("g", "override", "entity/user", "--dir", ".");

    expect(result.code).toBe(0);
    expect(result.stdout).toContain("created override/entities/User.ts");
    expect(await readFile(path.join(dir, "override", "entities", "User.ts"), "utf8")).toBe(
      await readFile(path.join(dir, "generated", "entities", "User.ts"), "utf8"),
    );
  });

  test("creates an interceptor for a query and for an operation", async () => {
    const result = run("generate", "intercept", "queries/users", "operations/UsersQuery", "--dir", ".");

    expect(result.code).toBe(0);
    expect(existsSync(path.join(dir, "intercept", "queries", "users.ts"))).toBe(true);
    expect(existsSync(path.join(dir, "intercept", "operations", "UsersQuery.ts"))).toBe(true);
  });

  test("explains an unknown name and creates nothing", async () => {
    const result = run("g", "override", "entities/Usr", "entities/User", "--dir", ".");

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('unknown entity "Usr"');
    expect(existsSync(path.join(dir, "override"))).toBe(false);
  });

  test("reports an existing file instead of overwriting it", async () => {
    run("g", "override", "entities/User", "--dir", ".");
    const result = run("g", "override", "entities/User", "--dir", ".");

    expect(result.code).toBe(0);
    expect(result.stderr).toContain("override/entities/User.ts already exists, skipped");
  });

  test("refuses the interactive flow without a terminal", async () => {
    const result = run("g", "override", "--dir", ".");

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("interactive mode needs a terminal");
  });

  test("prints the help of the subcommand", async () => {
    const result = run("g", "-h");

    expect(result.code).toBe(0);
    expect(result.stdout).toContain("backeneko generate override entities/User");
    expect(result.stdout).toContain("intercept kinds:");
  });

  test("rejects server options on generate", async () => {
    const result = run("g", "override", "entities/User", "--source=schemas");

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("unknown option '--source=schemas'");
  });

  test("rejects mixed named and bare targets instead of entering interactive mode", async () => {
    const result = run("g", "override", "entities/User", "queries");

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("ambiguous targets");
    expect(existsSync(path.join(dir, "override", "entities", "User.ts"))).toBe(false);
  });

  test("rejects several bare kinds instead of guessing one", async () => {
    const result = run("g", "override", "entities", "queries");

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("ambiguous targets");
    expect(existsSync(path.join(dir, "override"))).toBe(false);
  });
});
